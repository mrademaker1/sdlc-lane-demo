// Tooling tests for the live pipeline view (live-view/). These are tooling tests, not spec tests:
// no spec ids or criteria in the titles. Written from the step 1 contract, not from the code.
// The log is stubbed with page.route, so no file on disk is needed.
// Time is driven with page.clock, so no test waits on a real replay.
import { test, expect } from '@playwright/test';

// The live view has its own server. baseURL stays on the board, so URLs here are absolute.
const VIEW = 'http://127.0.0.1:4174';

// Fixed event times (seconds after this origin). Replay offsets are relative to the first event.
const BASE = Date.parse('2026-12-09T10:00:00.000Z');
const iso = (s) => new Date(BASE + s * 1000).toISOString();

// Build one JSONL line.
function line(step, state, s, extra = {}) {
  const actor = step <= 3 ? 'human' : 'agent';
  return JSON.stringify({ v: 1, t: iso(s), run: 't-1', spec: 'SPEC-014', step, actor, state, ...extra });
}

// Small replay log:
//   0s  step 1 starts, 1s passes
//   2s  steps 4 and 5 start together (4 has a model badge)
//   5s  step 6 fails -> loop
//   6s  step 4 starts again (try 2)
//   9s  step 4 passes
//  10s  step 6 passes
const REPLAY = [
  line(1, 'started', 0),
  line(1, 'passed', 1),
  line(4, 'started', 2, { model: 'model-a', note: 'builder' }),
  line(5, 'started', 2, { model: 'model-b' }),
  line(6, 'failed', 5),
  line(4, 'started', 6, { model: 'model-a' }),
  line(4, 'passed', 9),
  line(6, 'passed', 10),
].join('\n');

// Answer any request under /logs/ with the given text. `body` can be a string or a function.
// A predicate is used (not a glob) so the page URL itself, which has "log=logs/..." in its query, never matches.
async function stubLog(page, body) {
  await page.route((url) => url.pathname.startsWith('/logs/'), (route) => {
    const text = typeof body === 'function' ? body() : body;
    if (text === null) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: text });
  });
}

// Install the fake clock and pause it BEFORE the page loads, so time only moves on runFor.
// (Pausing after load raced the clock's catch-up and could throw "fast-forward to the past".)
// The first render does not wait on a timer, so it still happens straight after the log loads.
async function openPaused(page, url) {
  await page.clock.install({ time: BASE });
  await page.clock.pauseAt(BASE + 1000);
  await page.goto(url);
}

// Open a replay and wait for the first render (step 1 is running, because the first event applies at load).
async function openReplay(page, query = 'mode=replay&log=logs/stub.jsonl') {
  await openPaused(page, `${VIEW}/?${query}`);
  await expect(page.locator('[data-step="1"]')).toHaveAttribute('data-state', 'running');
}

// Replay: all 12 steps render, 1 to 9 waiting (except step 1, which the first event starts), 10 to 12 inactive.
test('replay renders steps 1 to 9 and greys out 10 to 12', async ({ page }) => {
  await stubLog(page, REPLAY);
  await openReplay(page);

  await expect(page.locator('#mode')).toContainText('Replay');
  for (let n = 1; n <= 9; n++) await expect(page.locator(`[data-step="${n}"]`)).toHaveCount(1);
  // Fixed step descriptions show where they add something, e.g. what staging involves.
  await expect(page.locator('[data-step="8"] .detail')).toHaveText('deploy, browser tests');
  // Step 1 is started by the first event at load. Steps 2 to 9 have not been reached.
  for (let n = 2; n <= 9; n++) {
    await expect(page.locator(`[data-step="${n}"]`)).toHaveAttribute('data-state', 'waiting');
    await expect(page.locator(`[data-step="${n}"] .state`)).toHaveText('waiting');
  }
  for (let n = 10; n <= 12; n++) {
    await expect(page.locator(`[data-step="${n}"]`)).toHaveAttribute('data-state', 'inactive');
    await expect(page.locator(`[data-step="${n}"] .state`)).toHaveText('not in this demo yet');
  }
});

// Mid-replay: 4 and 5 run together, and 4 shows a model badge.
test('mid-replay steps 4 and 5 run at once and 4 shows its model', async ({ page }) => {
  await stubLog(page, REPLAY);
  await openReplay(page);
  await page.clock.runFor(3000);

  await expect(page.locator('[data-step="4"]')).toHaveAttribute('data-state', 'running');
  await expect(page.locator('[data-step="5"]')).toHaveAttribute('data-state', 'running');
  await expect(page.locator('[data-step="4"] .state')).toHaveText('running');
  await expect(page.locator('[data-step="4"] .icon')).toHaveText('●');
  await expect(page.locator('[data-step="4"] .model')).not.toBeEmpty();
  // The loop has not fired yet.
  await expect(page.locator('[data-edge="6-fix"]')).toHaveAttribute('data-lit', 'false');
});

// Notes show under the step: a short note as-is, a long one cut to 24 characters with an ellipsis.
test('notes show under the step, long ones cut with an ellipsis', async ({ page }) => {
  await stubLog(page, [
    line(1, 'started', 0, { note: 'spec ready' }),
    line(4, 'started', 0, { note: 'a builder note that is far too long to fit' }),
  ].join('\n'));
  await openReplay(page);

  await expect(page.locator('[data-step="1"] .note')).toHaveText('spec ready');
  await expect(page.locator('[data-step="4"] .note')).toHaveText('a builder note that is …');
  await expect(page.locator('[data-step="2"] .note')).toHaveText('');
});

// After a step 6 failure and step 4 restarting: loop edges and FIX node lit, step 4 on try 2.
test('after a step 6 failure the loop lights and step 4 shows try 2', async ({ page }) => {
  await stubLog(page, REPLAY);
  await openReplay(page);
  await page.clock.runFor(7000);

  await expect(page.locator('[data-edge="6-fix"]')).toHaveAttribute('data-lit', 'true');
  await expect(page.locator('[data-edge="fix-4"]')).toHaveAttribute('data-lit', 'true');
  await expect(page.locator('[data-node="fix"]')).toHaveAttribute('data-lit', 'true');
  await expect(page.locator('[data-step="4"] .attempt')).toHaveText('try 2 of 3');
  await expect(page.locator('[data-step="6"]')).toHaveAttribute('data-state', 'failed');
  await expect(page.locator('[data-step="6"] .icon')).toHaveText('✗');
});

// At the end: passed steps show a total time, and the loop edges stay lit.
test('at the end passed steps show a time', async ({ page }) => {
  await stubLog(page, REPLAY);
  await openReplay(page);
  await page.clock.runFor(15_000);

  for (const n of [1, 4]) {
    await expect(page.locator(`[data-step="${n}"]`)).toHaveAttribute('data-state', 'passed');
    await expect(page.locator(`[data-step="${n}"] .time`)).toHaveText(/\d+:\d\d/);
  }
  await expect(page.locator('[data-edge="6-fix"]')).toHaveAttribute('data-lit', 'true');
});

// Live mode: the stub grows between polls, and the page picks it up on the next 1 s poll.
test('live mode picks up a new line on the next poll', async ({ page }) => {
  let polls = 'one';
  await stubLog(page, () => (polls === 'one'
    ? line(1, 'started', 0)
    : [line(1, 'started', 0), line(1, 'passed', 1), line(2, 'started', 2)].join('\n')));

  // The first poll does not wait on a timer, so it runs even with the clock paused.
  await openPaused(page, `${VIEW}/?mode=live&log=logs/stub.jsonl`);
  await expect(page.locator('#mode')).toContainText('Live');
  await expect(page.locator('[data-step="1"]')).toHaveAttribute('data-state', 'running');
  await expect(page.locator('[data-step="2"]')).toHaveAttribute('data-state', 'waiting');

  polls = 'two';
  // One poll interval is 1 s. Run a little over it.
  await page.clock.runFor(1500);

  await expect(page.locator('[data-step="2"]')).toHaveAttribute('data-state', 'running');
  await expect(page.locator('[data-step="1"]')).toHaveAttribute('data-state', 'passed');
});

// Live mode with no log file yet: 404 means all steps waiting, no crash.
// The HTML already starts every step as "waiting", so the test also proves the page
// fetched the log and raised no script error. Otherwise it would pass on a dead page.
test('live mode with a missing log shows all steps waiting', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await stubLog(page, () => null);
  const logRequest = page.waitForRequest((req) => new URL(req.url()).pathname.startsWith('/logs/'));
  await page.goto(`${VIEW}/?mode=live&log=logs/stub.jsonl`);
  await logRequest;

  await expect(page.locator('#mode')).toContainText('Live');
  // Wait for something only render() sets: fitPill shrinks the pill from 46 to 34 high.
  // Otherwise the checks below could pass on the static HTML before render() ever ran.
  await expect(page.locator('[data-step="1"] .pill')).toHaveAttribute('height', '34');
  for (let n = 1; n <= 9; n++) {
    await expect(page.locator(`[data-step="${n}"]`)).toHaveAttribute('data-state', 'waiting');
  }
  expect(errors).toEqual([]);
});

// "needs a person" hides the time, so the wide word never overlaps it.
test('needs a person shows the word and hides the time', async ({ page }) => {
  await stubLog(page, [line(7, 'started', 0), line(7, 'needs-person', 1)].join('\n'));
  // Not openReplay: that waits for step 1, and this log has only step 7.
  await openPaused(page, `${VIEW}/?mode=replay&log=logs/stub.jsonl`);
  await expect(page.locator('[data-step="7"]')).toHaveAttribute('data-state', 'running');
  await page.clock.runFor(2000);

  await expect(page.locator('[data-step="7"] .state')).toHaveText('needs a person');
  await expect(page.locator('[data-step="7"] .time')).toBeHidden();
});

// A bad line is skipped and counted. No bad lines means the counter is hidden.
test('skipped counter shows for a bad line and hides when clean', async ({ page }) => {
  await stubLog(page, [line(1, 'started', 0), '{not json', line(1, 'passed', 1)].join('\n'));
  await page.goto(`${VIEW}/?mode=replay&log=logs/stub.jsonl`);
  await expect(page.locator('#skipped')).toBeVisible();
  await expect(page.locator('#skipped')).toHaveText(/1 lines? skipped/);

  // Same page, clean log. The newer route takes precedence over the first one.
  await stubLog(page,[line(1, 'started', 0), line(1, 'passed', 1)].join('\n'));
  await page.reload();
  await expect(page.locator('#skipped')).toBeHidden();
});

// Dark mode: the state words still render and are visible.
test.describe('dark mode', () => {
  test.use({ colorScheme: 'dark' });

  test('state words still render in dark mode', async ({ page }) => {
    await stubLog(page, REPLAY);
    await openReplay(page);
    await page.clock.runFor(3000);

    await expect(page.locator('[data-step="4"] .state')).toBeVisible();
    await expect(page.locator('[data-step="4"] .state')).toHaveText('running');
    await expect(page.locator('[data-step="2"] .state')).toHaveText('waiting');
    await expect(page.locator('[data-step="11"] .state')).toHaveText('not in this demo yet');
  });
});
