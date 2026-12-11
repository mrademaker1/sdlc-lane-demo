// Tooling tests for the live view v2 page (/v2/ on the live-view server). Tooling tests, not
// spec tests: no spec ids or criteria in the titles. Written from the approved plan and
// contract, not from the code.
// The log and the spec are stubbed with page.route, so no file on disk is needed.
// Time is driven with page.clock, so no test waits on a real replay or a real 1 s poll.
// The board iframe loads the production Pages board; the Pages host is stubbed in beforeEach,
// so no test here reaches the real network.
import { test, expect } from '@playwright/test';

// Stub the Pages host with a tiny page for every test in this file.
test.beforeEach(async ({ page }) => {
  await page.route('https://mrademaker1.github.io/**', (route) => route.fulfill({
    status: 200,
    contentType: 'text/html',
    body: '<!doctype html><title>stub</title><p>production stub</p>',
  }));
});

const VIEW = 'http://127.0.0.1:4174';
const LOG = 'log=logs/stub.jsonl';
const SPEC = 'spec=demo/SPEC-777-stub.md';

const BASE = Date.parse('2026-12-09T10:00:00.000Z');
const iso = (s) => new Date(BASE + s * 1000).toISOString();

// One JSONL line.
function line(step, state, s, extra = {}) {
  const actor = step <= 3 ? 'human' : 'agent';
  return JSON.stringify({ v: 1, t: iso(s), run: 't-1', spec: 'SPEC-777', step, actor, state, ...extra });
}

const ACTIONS_LINK = { label: 'Actions run', url: 'https://github.com/example/repo/actions' };

// Replay with facts and links. All event times are distinct so "latest" is never a tie.
//   0s step 1 starts, 1s passes
//   2s step 4 starts, 3s step 5 starts
//   5s step 6 fails (with a fact and a link)
//   6s step 4 starts again (try 2), 9s step 4 passes
//  10s step 6 passes (with a fact)
const REPLAY = [
  line(1, 'started', 0),
  line(1, 'passed', 1),
  line(4, 'started', 2, { model: 'model-a' }),
  line(5, 'started', 3, { model: 'model-b' }),
  line(6, 'failed', 5, { facts: ['3 of 12 checks failed'], links: [ACTIONS_LINK] }),
  line(4, 'started', 6, { model: 'model-a' }),
  line(4, 'passed', 9),
  line(6, 'passed', 10, { facts: ['all checks passed'] }),
].join('\n');

// Build a v2 spec. `risk` is the list of risk lines; `qa` is the QA status word.
const RISK_OK = [
  '- [x] Harm members? No',
  '- [x] Lose data or money? No',
  '- [x] Impossible to undo? No',
  '- [x] Touches login, permissions or personal data? No',
];
function specText({ qa = 'pending', risk = RISK_OK, ac1 = 'Shows the `due date` on the card.', riskHeading = true } = {}) {
  return [
    '# SPEC-777: Stub spec',
    `QA review: ${qa}`,
    '',
    '## Summary',
    'Dummy spec used only by browser tests.',
    '',
    '## Acceptance criteria',
    `- AC-1: ${ac1}`,
    '- AC-2: Second dummy criterion.',
    '',
    '## Signal',
    'Signal: card-open check',
    '',
    '## Recovery',
    'Redeploy previous version.',
    '',
    ...(riskHeading ? ['## Risk answers', ...risk, ''] : []),
  ].join('\n');
}

// Answer any request under /logs/ with the text (string, or function returning string or null for 404).
// A predicate on url.pathname is used so the page URL (which has "log=logs/..." in its query) never matches.
async function stubLog(page, body) {
  await page.route((url) => url.pathname.startsWith('/logs/'), (route) => {
    const text = typeof body === 'function' ? body() : body;
    if (text === null) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: text });
  });
}

// Answer any request under /demo/ or /specs/ the same way.
async function stubSpec(page, body) {
  await page.route((url) => url.pathname.startsWith('/demo/') || url.pathname.startsWith('/specs/'), (route) => {
    const text = typeof body === 'function' ? body() : body;
    if (text === null) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ status: 200, contentType: 'text/markdown; charset=utf-8', body: text });
  });
}

// Fake clock installed and paused BEFORE the page loads. Time only moves on runFor.
async function openPaused(page, url) {
  await page.clock.install({ time: BASE });
  await page.clock.pauseAt(BASE + 1000);
  await page.goto(url);
}

// Open v2 in replay with both stubs. Waits for the first render (step 1 running).
async function openV2(page, { log = REPLAY, spec = specText(), query = '' } = {}) {
  await stubLog(page, log);
  await stubSpec(page, spec);
  await openPaused(page, `${VIEW}/v2/?mode=replay&${LOG}&${SPEC}${query ? `&${query}` : ''}`);
  await expect(page.locator('[data-step="1"]')).toHaveAttribute('data-state', 'running');
}

// ---------- layouts ----------

// Proves: default is the L layout with the pipeline and detail shown, and the QA-only parts hidden.
test('default is the L layout with pipeline and detail, QA parts hidden', async ({ page }) => {
  await openV2(page);

  await expect(page.locator('#stage')).toHaveAttribute('data-layout', 'l');
  await expect(page.locator('#layout-toggle')).toHaveText('QA view');
  await expect(page.locator('[data-step="4"]')).toBeVisible();
  await expect(page.locator('#detail')).toBeVisible();
  await expect(page.locator('#spec')).toBeVisible();
  await expect(page.locator('#where')).toBeHidden();
  await expect(page.locator('#board-frame')).toBeHidden();
  await expect(page.locator('#mode')).toHaveText('Replay: recorded sample, nothing is running');
});

// Proves: the header button switches layouts both ways and relabels itself.
test('the layout button toggles between L and QA', async ({ page }) => {
  await openV2(page);

  await page.locator('#layout-toggle').click();
  await expect(page.locator('#stage')).toHaveAttribute('data-layout', 'qa');
  await expect(page.locator('#layout-toggle')).toHaveText('Pipeline view');

  await page.locator('#layout-toggle').click();
  await expect(page.locator('#stage')).toHaveAttribute('data-layout', 'l');
  await expect(page.locator('#layout-toggle')).toHaveText('QA view');
});

// Proves: the v key toggles layouts.
test('the v key toggles the layout', async ({ page }) => {
  await openV2(page);

  await page.keyboard.press('v');
  await expect(page.locator('#stage')).toHaveAttribute('data-layout', 'qa');
  await page.keyboard.press('v');
  await expect(page.locator('#stage')).toHaveAttribute('data-layout', 'l');
});

// Proves: layout=qa opens in QA. The board frame and status line show, the pipeline and detail hide.
test('layout=qa opens in QA with the board frame, hiding pipeline and detail', async ({ page }) => {
  await openV2(page, { query: 'layout=qa' });

  await expect(page.locator('#stage')).toHaveAttribute('data-layout', 'qa');
  await expect(page.locator('#layout-toggle')).toHaveText('Pipeline view');
  await expect(page.locator('#board-frame')).toBeVisible();
  await expect(page.locator('#board-frame')).toHaveAttribute('src', /^https:\/\/mrademaker1\.github\.io\/sdlc-lane-demo\/\?cb=\d+$/);
  await expect(page.locator('#where')).toBeVisible();
  await expect(page.locator('#spec')).toBeVisible();
  await expect(page.locator('[data-step="4"]')).toBeHidden();
  await expect(page.locator('#detail')).toBeHidden();
});

// Proves: the page title names the layout: "QA review" in QA, "pipeline" in L.
test('the page title follows the layout', async ({ page }) => {
  await openV2(page);
  await expect(page.locator('h1')).toHaveText('Low-risk lane: pipeline');

  await page.locator('#layout-toggle').click();
  await expect(page.locator('h1')).toHaveText('Low-risk lane: QA review');

  await page.locator('#layout-toggle').click();
  await expect(page.locator('h1')).toHaveText('Low-risk lane: pipeline');
});

// Proves: the QA status line names the step, its label and the state word.
test('the QA status line shows the current step and state word', async ({ page }) => {
  const log = [line(1, 'started', 0), line(1, 'passed', 1), line(2, 'started', 2), line(2, 'needs-person', 3)].join('\n');
  await openV2(page, { log, query: 'layout=qa' });
  await page.clock.runFor(4000);

  await expect(page.locator('#where')).toHaveText('Pipeline: step 2 of 12 · QA reviews spec · needs a person');
});

// Proves: with no events the status line says the pipeline is waiting to start (and the page does not crash).
test('the QA status line says waiting to start with no events', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await stubLog(page, () => null);
  await stubSpec(page, specText());
  const logRequest = page.waitForRequest((req) => new URL(req.url()).pathname.startsWith('/logs/'));
  await page.goto(`${VIEW}/v2/?mode=live&${LOG}&${SPEC}&layout=qa`);
  await logRequest;

  await expect(page.locator('#where')).toHaveText('Pipeline: waiting to start');
  expect(errors).toEqual([]);
});

// ---------- spec pane ----------

// Proves: no spec param means the pane says "none".
test('spec pane is none when there is no spec parameter', async ({ page }) => {
  await stubLog(page, REPLAY);
  await openPaused(page, `${VIEW}/v2/?mode=replay&${LOG}`);
  await expect(page.locator('[data-step="1"]')).toHaveAttribute('data-state', 'running');
  // "none" is also the static HTML value, so first prove the page script ran: only it fills #run.
  await expect(page.locator('#run')).not.toBeEmpty();

  await expect(page.locator('#spec')).toHaveAttribute('data-state', 'none');
});

// Proves: a 404 spec means "missing" (the plan's text is "Spec not written yet").
test('spec pane is missing when the spec returns 404', async ({ page }) => {
  await openV2(page, { spec: null });

  await expect(page.locator('#spec')).toHaveAttribute('data-state', 'missing');
  await expect(page.locator('#spec')).toContainText('Spec not written yet');
});

// Proves: a loaded v2 spec shows title, QA status, criteria, inline code, 4 ticked items, and the low roll-up.
test('spec pane shows a loaded spec with a low risk roll-up', async ({ page }) => {
  await openV2(page);

  const spec = page.locator('#spec');
  await expect(spec).toHaveAttribute('data-state', 'loaded');
  await expect(spec).toHaveAttribute('data-qa', 'pending');
  await expect(spec).toHaveAttribute('data-risk', 'low');
  await expect(spec.locator('.spec-title')).toContainText('Stub spec');
  await expect(spec.locator('.spec-qa')).toContainText(/pending/i);
  await expect(spec.locator('.ac[data-ac="AC-1"]')).toHaveCount(1);
  await expect(spec.locator('.ac[data-ac="AC-2"]')).toHaveCount(1);
  await expect(spec.locator('.ac[data-ac="AC-1"] code')).toHaveText('due date');
  await expect(spec.locator('.risk-item')).toHaveCount(4);
  await expect(spec.locator('.risk-item[data-checked="true"]')).toHaveCount(4);
  await expect(spec.locator('.risk-rollup')).toHaveText('Low risk: this lane');
});

// Proves: a pending QA review shows a grey circle mark, not the warning mark.
test('spec pane shows a circle mark for a pending QA review', async ({ page }) => {
  await openV2(page);

  await expect(page.locator('#spec .spec-qa .qa-mark')).toHaveText('○');
});

// Proves: a risk row reads question, then answer, then the box.
test('a risk row is ordered question, answer, box', async ({ page }) => {
  await openV2(page);

  const kids = page.locator('#spec .risk-item').first().locator(':scope > *');
  await expect(kids).toHaveCount(3);
  await expect(kids.nth(0)).toHaveClass('question');
  await expect(kids.nth(1)).toHaveClass('answer');
  await expect(kids.nth(2)).toHaveClass('box');
  await expect(kids.nth(2)).toHaveText('☑');
});

// Proves: an approved QA review is shown as approved.
test('spec pane shows QA approved', async ({ page }) => {
  await openV2(page, { spec: specText({ qa: 'approved' }) });

  await expect(page.locator('#spec')).toHaveAttribute('data-qa', 'approved');
});

// Proves: the roll-up text and data-risk for each not-low case, and for the v1 form that is low.
const RISK_CASES = [
  {
    name: 'an unticked box',
    risk: ['- [x] Harm members? No', '- [ ] Lose data or money? No', '- [x] Impossible to undo? No',
      '- [x] Touches login, permissions or personal data? No'],
    risk_attr: 'not-low', rollup: 'Not low risk: 1 of 4 not confirmed', unchecked: 1,
  },
  {
    name: 'a Yes answer',
    risk: ['- [x] Harm members? Yes', '- [x] Lose data or money? No', '- [x] Impossible to undo? No',
      '- [x] Touches login, permissions or personal data? No'],
    risk_attr: 'not-low', rollup: 'Not low risk: 1 of 4 not confirmed',
  },
  {
    name: 'a missing question',
    risk: ['- [x] Harm members? No', '- [x] Lose data or money? No', '- [x] Impossible to undo? No'],
    risk_attr: 'not-low', rollup: 'Not low risk: 1 of 4 not confirmed',
  },
  {
    name: 'the v1 question in the v2 form',
    risk: ['- [x] Harm members? No', '- [x] Lose data or money? No', '- [x] Impossible to undo? No',
      '- [x] Reaches customers? No'],
    risk_attr: 'not-low', rollup: 'Not low risk: 1 of 4 not confirmed',
  },
  {
    name: 'mixed forms',
    risk: ['- [x] Harm members? No', '- Lose data or money? no', '- [x] Impossible to undo? No',
      '- [x] Touches login, permissions or personal data? No'],
    risk_attr: 'not-low', rollup: 'Not low risk: use one form',
  },
  {
    name: 'the v1 plain-line form, all No',
    risk: ['- Harm members? no', '- Lose data or money? no', '- Impossible to undo? no', '- Reaches customers? no'],
    risk_attr: 'low', rollup: 'Low risk: this lane',
  },
];
for (const c of RISK_CASES) {
  test(`risk roll-up for ${c.name}`, async ({ page }) => {
    await openV2(page, { spec: specText({ risk: c.risk }) });

    await expect(page.locator('#spec')).toHaveAttribute('data-risk', c.risk_attr);
    await expect(page.locator('#spec .risk-rollup')).toHaveText(c.rollup);
    if (c.unchecked) await expect(page.locator('#spec .risk-item[data-checked="false"]')).toHaveCount(c.unchecked);
  });
}

// Proves: a spec with no risk section is not low, and says so.
test('risk roll-up when there are no risk answers', async ({ page }) => {
  await openV2(page, { spec: specText({ riskHeading: false }) });

  await expect(page.locator('#spec')).toHaveAttribute('data-risk', 'not-low');
  await expect(page.locator('#spec .risk-rollup')).toHaveText('Not low risk: no risk answers');
});

// Proves: the spec is re-fetched about every 1 s, so a changed file shows without a reload.
test('the spec pane refreshes when the spec changes', async ({ page }) => {
  let current = specText({ qa: 'pending' });
  await openV2(page, { spec: () => current });
  await expect(page.locator('#spec')).toHaveAttribute('data-qa', 'pending');

  current = specText({ qa: 'approved' });
  await page.clock.runFor(1500);

  await expect(page.locator('#spec')).toHaveAttribute('data-qa', 'approved');
});

// Proves: spec text is rendered as text. HTML in it makes no element and runs no script.
test('spec text is rendered as text, never as HTML', async ({ page }) => {
  const evil = '<img src=x onerror="window.__xss=1"> and `code`';
  await openV2(page, { spec: specText({ ac1: evil }) });

  await expect(page.locator('#spec')).toHaveAttribute('data-state', 'loaded');
  await expect(page.locator('#spec .ac[data-ac="AC-1"]')).toContainText('<img src=x');
  await expect(page.locator('#spec img')).toHaveCount(0);
  expect(await page.evaluate(() => globalThis.__xss)).toBeUndefined();
});

// ---------- detail pane ----------

// Proves: unpinned, the detail follows the step of the latest event as the replay moves.
test('the detail pane follows the latest step during replay', async ({ page }) => {
  await openV2(page);

  const detail = page.locator('#detail');
  await expect(detail).toHaveAttribute('data-pinned', 'false');
  await expect(detail).toHaveAttribute('data-detail-step', '1');
  await expect(detail.locator('.detail-title')).not.toBeEmpty();
  await expect(detail.locator('.detail-help')).not.toBeEmpty();

  await page.clock.runFor(3500);
  await expect(detail).toHaveAttribute('data-detail-step', '5');

  // 3.5 s + 3 s = 6.5 s: the latest event is step 4 restarting at 6 s (step 6 failed at 5 s).
  await page.clock.runFor(3000);
  await expect(detail).toHaveAttribute('data-detail-step', '4');
});

// Proves: the history of a step shows its facts and a safe, new-tab link.
test('the detail shows facts and a link with safe attributes', async ({ page }) => {
  await openV2(page);
  await page.clock.runFor(5500);

  const detail = page.locator('#detail');
  await expect(detail).toHaveAttribute('data-detail-step', '6');
  await expect(detail.locator('.history-row')).toHaveCount(1);
  await expect(detail.locator('.history-row').first()).toHaveAttribute('data-state', 'failed');
  await expect(detail.locator('.fact')).toHaveText('3 of 12 checks failed');
  const link = detail.locator('a.link');
  await expect(link).toHaveCount(1);
  await expect(link).toHaveText('Actions run');
  await expect(link).toHaveAttribute('href', ACTIONS_LINK.url);
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', /noopener/);
});

// Proves: a bad link is not rendered, malformed facts are ignored, and the event still shows in history.
test('a bad link is not rendered and the event is still shown', async ({ page }) => {
  const log = [
    line(1, 'started', 0),
    line(3, 'passed', 1, {
      facts: 'oops',
      links: [{ label: 'bad', url: 'javascript:alert(1)' }, { label: 'good', url: 'https://example.com/ok' }],
    }),
  ].join('\n');
  await openV2(page, { log });
  await page.clock.runFor(1500);

  const detail = page.locator('#detail');
  await expect(detail).toHaveAttribute('data-detail-step', '3');
  await expect(detail.locator('.history-row')).toHaveCount(1);
  await expect(detail.locator('a.link')).toHaveCount(1);
  await expect(detail.locator('a.link')).toHaveText('good');
  await expect(detail.locator('a[href^="javascript"]')).toHaveCount(0);
  await expect(detail.locator('.fact')).toHaveCount(0);
});

// Proves: clicking an active step pins the detail to it. It stays there while later events arrive,
// and the step 6 failure is still in its history (newest first) after step 6 later passes.
test('pinned to step 6 keeps the failure in history after step 6 passes', async ({ page }) => {
  await openV2(page);
  await page.clock.runFor(5500);
  await page.locator('[data-step="6"]').click();

  const detail = page.locator('#detail');
  await expect(detail).toHaveAttribute('data-pinned', 'true');
  await expect(detail).toHaveAttribute('data-detail-step', '6');

  // Later events (4 passes at 9s, 6 passes at 10s) do not move a pinned detail.
  await page.clock.runFor(6000);
  await expect(detail).toHaveAttribute('data-detail-step', '6');
  const rows = detail.locator('.history-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toHaveAttribute('data-state', 'passed');
  await expect(rows.nth(1)).toHaveAttribute('data-state', 'failed');
  await expect(rows.nth(0).locator('.fact')).toHaveText('all checks passed');
  await expect(rows.nth(1).locator('.fact')).toHaveText('3 of 12 checks failed');
});

// Proves: clicking the pinned step again unpins, and the detail follows the latest step again.
test('clicking the pinned step again unpins', async ({ page }) => {
  await openV2(page);
  await page.clock.runFor(5500);
  await page.locator('[data-step="6"]').click();
  await expect(page.locator('#detail')).toHaveAttribute('data-pinned', 'true');

  // By 9.5s the latest event is step 4 passing. Pinned stays on 6.
  await page.clock.runFor(4000);
  await expect(page.locator('#detail')).toHaveAttribute('data-detail-step', '6');

  await page.locator('[data-step="6"]').click();
  await expect(page.locator('#detail')).toHaveAttribute('data-pinned', 'false');
  await expect(page.locator('#detail')).toHaveAttribute('data-detail-step', '4');
});

// Proves: Escape unpins too.
test('Escape unpins the detail', async ({ page }) => {
  await openV2(page);
  await page.clock.runFor(5500);
  await page.locator('[data-step="6"]').click();
  await expect(page.locator('#detail')).toHaveAttribute('data-pinned', 'true');

  await page.clock.runFor(4000);
  await page.keyboard.press('Escape');
  await expect(page.locator('#detail')).toHaveAttribute('data-pinned', 'false');
  await expect(page.locator('#detail')).toHaveAttribute('data-detail-step', '4');
});

// Proves: the pinned step box gets the class "pinned" (and only that one), and Esc removes it.
test('the pinned step gets the pinned class and loses it on Escape', async ({ page }) => {
  await openV2(page);
  await page.clock.runFor(5500);
  await expect(page.locator('#pipeline .pinned')).toHaveCount(0);

  await page.locator('[data-step="6"]').click();
  await expect(page.locator('[data-step="6"]')).toHaveClass(/pinned/);
  await expect(page.locator('#pipeline .pinned')).toHaveCount(1);

  await page.keyboard.press('Escape');
  await expect(page.locator('[data-step="6"]')).not.toHaveClass(/pinned/);
  await expect(page.locator('#pipeline .pinned')).toHaveCount(0);
});

// Proves: an inactive step (11) cannot be pinned. force skips the actionability wait, because an
// inactive step may not take pointer events; the click lands and must change nothing.
test('clicking an inactive step does nothing', async ({ page }) => {
  await openV2(page);
  await page.clock.runFor(3500);
  await page.locator('[data-step="11"]').click({ force: true });

  await expect(page.locator('#detail')).toHaveAttribute('data-pinned', 'false');
  await expect(page.locator('#detail')).toHaveAttribute('data-detail-step', '5');
});

// ---------- pipeline smoke ----------

// Proves: the step 1 hooks still render on v2. Steps 4 and 5 run together, steps 10 to 12 are
// inactive, and after a step 6 failure the loop lights and step 4 shows try 2.
test('existing step hooks render: 4 and 5 together, loop lit after a step 6 failure', async ({ page }) => {
  await openV2(page);
  // The static HTML pill is already 34 high on v2, so check something only render() sets:
  // the detail pane follows step 1.
  await expect(page.locator('#detail')).toHaveAttribute('data-detail-step', '1');
  for (let n = 10; n <= 12; n++) await expect(page.locator(`[data-step="${n}"]`)).toHaveAttribute('data-state', 'inactive');

  await page.clock.runFor(3500);
  await expect(page.locator('[data-step="4"]')).toHaveAttribute('data-state', 'running');
  await expect(page.locator('[data-step="5"]')).toHaveAttribute('data-state', 'running');
  await expect(page.locator('[data-step="4"] .state')).toHaveText('running');
  await expect(page.locator('[data-step="4"] .icon')).toHaveText('●');
  await expect(page.locator('[data-step="4"] .model')).not.toBeEmpty();
  await expect(page.locator('[data-edge="6-fix"]')).toHaveAttribute('data-lit', 'false');

  await page.clock.runFor(3000);
  await expect(page.locator('[data-edge="6-fix"]')).toHaveAttribute('data-lit', 'true');
  await expect(page.locator('[data-node="fix"]')).toHaveAttribute('data-lit', 'true');
  await expect(page.locator('[data-step="4"] .attempt')).toHaveText('try 2 of 3');
  await expect(page.locator('[data-step="6"]')).toHaveAttribute('data-state', 'failed');
});

// ---------- fit ----------

// Proves: the real demo spec (v2 SPEC-014) fits the spec pane in the L layout, with no scrolling
// either way. Uses the real file through the /demo/ mount, not a stub, so a longer spec or a
// layout change that makes it overflow fails here instead of on stage.
// Brittle by design: fonts differ by OS, so CI (Linux) may wrap text differently from macOS.
test('the demo spec fits the spec pane in the L layout without scrolling', async ({ page }) => {
  await stubLog(page, REPLAY);
  await openPaused(page, `${VIEW}/v2/?mode=replay&${LOG}&spec=demo/SPEC-014-due-date-v2.md`);
  await expect(page.locator('#spec')).toHaveAttribute('data-state', 'loaded');
  await expect(page.locator('#spec .risk-item')).toHaveCount(4);

  // Read the pane's content size against its visible size.
  const size = await page.locator('#spec').evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(size.scrollHeight).toBeLessThanOrEqual(size.clientHeight);
  expect(size.scrollWidth).toBeLessThanOrEqual(size.clientWidth);
});

// Proves: the main parts still render and are visible in dark mode.
test.describe('dark mode', () => {
  test.use({ colorScheme: 'dark' });

  test('v2 parts still render in dark mode', async ({ page }) => {
    await openV2(page);
    await page.clock.runFor(3500);

    await expect(page.locator('[data-step="4"] .state')).toBeVisible();
    await expect(page.locator('[data-step="4"] .state')).toHaveText('running');
    await expect(page.locator('#spec .spec-title')).toBeVisible();
    await expect(page.locator('#spec .risk-rollup')).toBeVisible();
    await expect(page.locator('#detail .detail-title')).toBeVisible();
  });
});
