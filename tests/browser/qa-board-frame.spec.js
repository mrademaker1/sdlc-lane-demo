// Tooling tests for the board frame on the live view v2 page: it loads the production Pages
// board, reloads once with a cache-buster when step 9 passes in Live mode, and the caption names
// the source and the load time. Tooling tests, not spec tests: no spec ids or criteria in the
// titles. Written from the approved contract, not from the code.
// Everything is stubbed with page.route, so no test reaches the real network: the log, the spec
// and the Pages host (https://mrademaker1.github.io/). Requests to the Pages host are counted.
// Time is driven with page.clock (paused before goto), so no test waits on a real 1 s poll.
import { test, expect } from '@playwright/test';

const VIEW = 'http://127.0.0.1:4174';
const LOG = 'log=logs/stub.jsonl';
const SPEC = 'spec=demo/SPEC-777-stub.md';
const SRC_PATTERN = /^https:\/\/mrademaker1\.github\.io\/sdlc-lane-demo\/\?cb=\d+$/;
const CAPTION_PATTERN = /loaded \d\d:\d\d:\d\d$/;

const BASE = Date.parse('2026-12-09T10:00:00.000Z');
const iso = (s) => new Date(BASE + s * 1000).toISOString();

// One JSONL line. Pass { run: 't-2' } in extra to override the run.
function line(step, state, s, extra = {}) {
  const actor = step <= 3 ? 'human' : 'agent';
  return JSON.stringify({ v: 1, t: iso(s), run: 't-1', spec: 'SPEC-777', step, actor, state, ...extra });
}

// Steps 1 to 8 passed for one run, one event each, starting at second `from`.
function steps1to8(from = 0, extra = {}) {
  const out = [];
  for (let n = 1; n <= 8; n++) out.push(line(n, 'passed', from + n, extra));
  return out;
}

// Answer any request under /logs/ with the text (a function is called on each request, so a test
// can switch the log). Counts log requests so a test can wait for a poll to land.
async function stubLog(page, body) {
  const seen = { count: 0 };
  await page.route((url) => url.pathname.startsWith('/logs/'), (route) => {
    seen.count += 1;
    const text = typeof body === 'function' ? body() : body;
    return route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: text });
  });
  return seen;
}

// Answer any request under /demo/ or /specs/ with a tiny spec.
async function stubSpec(page) {
  const text = '# SPEC-777: Stub spec\nQA review: pending\n\n## Acceptance criteria\n- AC-1: Dummy.\n';
  await page.route((url) => url.pathname.startsWith('/demo/') || url.pathname.startsWith('/specs/'), (route) =>
    route.fulfill({ status: 200, contentType: 'text/markdown; charset=utf-8', body: text }));
}

// Stub the Pages host and count every request to it. No test may reach the real network.
async function stubPages(page) {
  const seen = { count: 0 };
  await page.route('https://mrademaker1.github.io/**', (route) => {
    seen.count += 1;
    return route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: '<!doctype html><title>stub</title><p>production stub</p>',
    });
  });
  return seen;
}

// Fake clock installed and paused BEFORE the page loads. Time only moves on runFor.
async function openPaused(page, url) {
  await page.clock.install({ time: BASE });
  await page.clock.pauseAt(BASE + 1000);
  await page.goto(url);
}

// Open v2 in the QA layout with all stubs. `mode` is 'live' or 'replay'.
// Returns the counters. Waits until the page has rendered the first log (step 8 passed).
async function openQa(page, { mode, log }) {
  const pages = await stubPages(page);
  const logs = await stubLog(page, log);
  await stubSpec(page);
  await openPaused(page, `${VIEW}/v2/?mode=${mode}&${LOG}&${SPEC}&layout=qa`);
  if (mode === 'live') await expect(page.locator('[data-step="8"]')).toHaveAttribute('data-state', 'passed');
  // Only the page script fills #run, so this proves it ran (both modes).
  await expect(page.locator('#run')).not.toBeEmpty();
  return { pages, logs };
}

// Run the fake clock one poll and wait until that poll's log request has been served.
async function pollOnce(page, logs) {
  const before = logs.count;
  await page.clock.runFor(1000);
  await expect.poll(() => logs.count).toBeGreaterThan(before);
}

const frame = (page) => page.locator('#board-frame');
const caption = (page) => page.locator('#board-caption');

// ---------- load ----------

// Proves: in the QA layout the frame requests the production Pages host (once) and its src has the
// Pages URL with a numeric cache-buster.
test('QA layout: the board frame loads the production Pages URL with a cache-buster', async ({ page }) => {
  const { pages } = await openQa(page, { mode: 'live', log: steps1to8().join('\n') });

  await expect.poll(() => pages.count).toBe(1);
  await expect(frame(page)).toHaveAttribute('src', SRC_PATTERN);
  await expect(frame(page)).toHaveAttribute('title', 'Board (site under test)');
  await expect(frame(page)).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
});

// Proves: the caption names the production source and shows a HH:MM:SS load time.
test('QA layout: the caption names the source and the load time', async ({ page }) => {
  await openQa(page, { mode: 'live', log: steps1to8().join('\n') });

  await expect(caption(page)).toContainText('Board (production)');
  await expect(caption(page)).toContainText('mrademaker1.github.io/sdlc-lane-demo');
  await expect(caption(page)).toHaveText(CAPTION_PATTERN);
});

// ---------- replay ----------

// Proves: in Replay the frame loads once and never reloads, even when the replayed log has step 9
// pass. Counts requests to the Pages host and compares src before and after.
// Brittle: the final count is read after a fixed extra clock run; a late reload would need more time.
test('Replay: the frame is loaded once and not reloaded when step 9 passes', async ({ page }) => {
  const log = [...steps1to8(), line(9, 'started', 9), line(9, 'passed', 10)].join('\n');
  const { pages } = await openQa(page, { mode: 'replay', log });
  await expect.poll(() => pages.count).toBe(1);
  const before = await frame(page).getAttribute('src');

  // Past every event, then a few more ticks.
  await page.clock.runFor(12000);
  await expect(page.locator('[data-step="9"]')).toHaveAttribute('data-state', 'passed');
  await page.clock.runFor(3000);

  expect(pages.count).toBe(1);
  await expect(frame(page)).toHaveAttribute('src', before);
});

// ---------- live ----------

// Proves: in Live, step 9 going from waiting to passed reloads the frame once: a second request,
// a new src (new cache-buster) and a new caption time. A further poll with the same log does not.
// Brittle: relies on the fake clock moving the cache-buster by 1000 ms per poll; the caption time
// differs only because the clock moved at least 1 s.
test('Live: the frame reloads once when step 9 passes', async ({ page }) => {
  let current = steps1to8().join('\n');
  const { pages, logs } = await openQa(page, { mode: 'live', log: () => current });
  await expect.poll(() => pages.count).toBe(1);
  const firstSrc = await frame(page).getAttribute('src');
  const firstCaption = await caption(page).textContent();

  // Step 9 passes. The next poll sees it.
  current = [...steps1to8(), line(9, 'started', 9), line(9, 'passed', 10)].join('\n');
  await pollOnce(page, logs);

  await expect.poll(() => pages.count).toBe(2);
  await expect(frame(page)).toHaveAttribute('src', SRC_PATTERN);
  await expect(frame(page)).not.toHaveAttribute('src', firstSrc);
  await expect(caption(page)).not.toHaveText(firstCaption);
  await expect(caption(page)).toHaveText(CAPTION_PATTERN);

  // Same log again: no further reload. One extra poll so a late reload cannot slip past the read.
  await pollOnce(page, logs);
  await pollOnce(page, logs);
  await pollOnce(page, logs);
  expect(pages.count).toBe(2);
});

// Proves: if the first poll already shows step 9 passed (page opened after the deploy), the frame
// is not reloaded: one request only, even after further polls.
test('Live: step 9 already passed at first sight does not reload', async ({ page }) => {
  const log = [...steps1to8(), line(9, 'started', 9), line(9, 'passed', 10)].join('\n');
  const { pages, logs } = await openQa(page, { mode: 'live', log });
  await expect.poll(() => pages.count).toBe(1);
  const firstSrc = await frame(page).getAttribute('src');

  await pollOnce(page, logs);
  await pollOnce(page, logs);
  await pollOnce(page, logs);

  expect(pages.count).toBe(1);
  await expect(frame(page)).toHaveAttribute('src', firstSrc);
});

// Proves: a later run's step 9 reloads again, exactly once. Run t-1 has step 9 passed (first sight,
// no reload); run t-2 starts (step 9 waiting, no reload); t-2's step 9 passes (one reload).
// The page reads the latest run only (the run of the event with the greatest t), so t-2 events
// have later times than every t-1 event.
test('Live: a later run reloads again when its step 9 passes', async ({ page }) => {
  const run1 = [...steps1to8(), line(9, 'started', 9), line(9, 'passed', 10)];
  let current = run1.join('\n');
  const { pages, logs } = await openQa(page, { mode: 'live', log: () => current });
  await expect.poll(() => pages.count).toBe(1);

  // Run t-2 starts: later events, step 9 not reached.
  const run2Start = [line(1, 'started', 100, { run: 't-2' }), line(2, 'started', 101, { run: 't-2' })];
  current = [...run1, ...run2Start].join('\n');
  await pollOnce(page, logs);
  await expect(page.locator('[data-step="9"]')).not.toHaveAttribute('data-state', 'passed');
  expect(pages.count).toBe(1);

  // Run t-2 step 9 passes.
  const run2End = [line(9, 'started', 110, { run: 't-2' }), line(9, 'passed', 111, { run: 't-2' })];
  current = [...run1, ...run2Start, ...run2End].join('\n');
  await pollOnce(page, logs);
  await expect.poll(() => pages.count).toBe(2);

  // Same log again: still 2. One extra poll so a late reload cannot slip past the read.
  await pollOnce(page, logs);
  await pollOnce(page, logs);
  await pollOnce(page, logs);
  expect(pages.count).toBe(2);
});
