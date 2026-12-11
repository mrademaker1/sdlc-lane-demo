// Tooling tests for live-view/events.js. These are tooling tests, not spec tests:
// no spec ids or criteria in the titles. Written from the step 1 contract, not from the code.
// Node built-ins only. Dummy data only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STEPS, validate, parseLog, reduce, replaySchedule, formatDuration, shortNote } from '../../live-view/events.js';
import { PERSONAL_PATTERNS } from '../../scripts/live-log.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LOG_DIR = join(REPO, 'live-view', 'logs');

// Fixed clock origin for all fixtures.
const BASE = Date.parse('2026-12-09T10:00:00.000Z');

// Build an ISO timestamp `s` seconds after BASE.
function at(s) {
  return new Date(BASE + s * 1000).toISOString();
}

// Build one raw event object (not yet parsed). Extra fields override defaults.
function raw(step, state, s, extra = {}) {
  const actor = step === 1 || step === 2 || step === 3 ? 'human' : 'agent';
  return { v: 1, t: at(s), run: 't-1', spec: 'SPEC-014', step, actor, state, ...extra };
}

// Turn raw objects into parsed events via parseLog (so tests use the public path).
function parsed(objs) {
  return parseLog(objs.map((o) => JSON.stringify(o)).join('\n')).events;
}

// ---------- STEPS ----------

// 12 steps, numbered 1..12, inactive only for 10, 11, 12.
test('STEPS has 12 entries and only 10 to 12 are inactive', () => {
  assert.equal(STEPS.length, 12);
  STEPS.forEach((s, i) => {
    assert.equal(s.step, i + 1);
    assert.ok(['human', 'agent', 'automation'].includes(s.actor));
    assert.equal(typeof s.label, 'string');
    assert.equal(s.active, s.step <= 9);
  });
});

// ---------- validate ----------

// A good line passes.
test('validate accepts a good line', () => {
  assert.deepEqual(validate(raw(4, 'started', 0)), { ok: true });
});

// Optional fields are accepted, and note of exactly 80 chars is the limit.
test('validate accepts optional fields and an 80 char note', () => {
  const r = validate(raw(4, 'started', 0, { model: 'm-1', ref: 'abc123', note: 'x'.repeat(80) }));
  assert.equal(r.ok, true);
});

// Each required field, when removed, is rejected with a reason.
for (const field of ['v', 't', 'run', 'spec', 'step', 'actor', 'state']) {
  test(`validate rejects a missing ${field}`, () => {
    const o = raw(4, 'started', 0);
    delete o[field];
    const r = validate(o);
    assert.equal(r.ok, false);
    assert.equal(typeof r.reason, 'string');
    assert.ok(r.reason.length > 0);
  });
}

// Table of bad values, one reject each.
const BAD = [
  ['a bad state', { state: 'done' }],
  ['step 0', { step: 0 }],
  ['step 13', { step: 13 }],
  ['a non-integer step', { step: 2.5 }],
  ['a bad actor', { actor: 'robot' }],
  ['a bad t', { t: 'not-a-date' }],
  ['a t without Z', { t: '2026-12-09T10:00:00.000' }],
  ['a t that Date.parse rejects', { t: '2026-13-45T10:00:00.000Z' }],
  ['a wrong version', { v: 2 }],
  ['an empty run', { run: '' }],
  ['a bad spec id', { spec: 'SPEC-14' }],
  ['a note over 80 chars', { note: 'x'.repeat(81) }],
  ['a non-string model', { model: 5 }],
];
for (const [name, patch] of BAD) {
  test(`validate rejects ${name}`, () => {
    const r = validate({ ...raw(4, 'started', 0), ...patch });
    assert.equal(r.ok, false);
    assert.equal(typeof r.reason, 'string');
  });
}

// ---------- parseLog ----------

// Blank lines are ignored and not counted as skipped.
test('parseLog ignores blank lines', () => {
  const text = '\n' + JSON.stringify(raw(1, 'started', 0)) + '\n   \n\n' + JSON.stringify(raw(1, 'passed', 1)) + '\n';
  const { events, skipped } = parseLog(text);
  assert.equal(events.length, 2);
  assert.equal(skipped, 0);
});

// Bad JSON and invalid events are skipped and counted.
test('parseLog skips and counts malformed and invalid lines', () => {
  const text = [
    JSON.stringify(raw(1, 'started', 0)),
    '{not json',
    JSON.stringify({ ...raw(2, 'started', 1), step: 13 }),
    JSON.stringify(raw(2, 'passed', 2)),
  ].join('\n');
  const { events, skipped } = parseLog(text);
  assert.equal(events.length, 2);
  assert.equal(skipped, 2);
});

// Events gain ms = Date.parse(t).
test('parseLog adds ms from t', () => {
  const { events } = parseLog(JSON.stringify(raw(1, 'started', 3)));
  assert.equal(events[0].ms, BASE + 3000);
});

// Out-of-order lines come back sorted by time.
test('parseLog sorts out-of-order lines by t', () => {
  const text = [raw(2, 'passed', 5), raw(1, 'started', 0), raw(1, 'passed', 2)].map((o) => JSON.stringify(o)).join('\n');
  const { events } = parseLog(text);
  assert.deepEqual(events.map((e) => e.ms), [BASE, BASE + 2000, BASE + 5000]);
});

// Equal timestamps keep file order (stable sort).
test('parseLog sort is stable for equal timestamps', () => {
  const text = [raw(4, 'started', 1), raw(5, 'started', 1)].map((o) => JSON.stringify(o)).join('\n');
  const { events } = parseLog(text);
  assert.deepEqual(events.map((e) => e.step), [4, 5]);
});

// All runs are kept by parseLog; only reduce narrows to one.
// A note over 80 characters is cut to 80 on parse. The event is kept, not skipped.
test('parseLog cuts a long note to 80 and keeps the event', () => {
  const { events, skipped } = parseLog(JSON.stringify(raw(4, 'started', 0, { note: 'x'.repeat(100) })));
  assert.equal(skipped, 0);
  assert.equal(events.length, 1);
  assert.equal(events[0].note.length, 80);
  assert.equal(events[0].state, 'started');
});

// shortNote: short notes unchanged, long notes cut to the max with an ellipsis, empty for none.
test('shortNote cuts long notes with an ellipsis', () => {
  assert.equal(shortNote('builder'), 'builder');
  assert.equal(shortNote('a'.repeat(24)), 'a'.repeat(24));
  assert.equal(shortNote('a'.repeat(40)), `${'a'.repeat(23)}…`);
  assert.equal(shortNote('a'.repeat(40)).length, 24);
  // Emoji count as one character and are never cut in half.
  assert.equal(shortNote('🙂'.repeat(30)), `${'🙂'.repeat(23)}…`);
  assert.equal(parseLog(JSON.stringify(raw(4, 'started', 0, { note: '🙂'.repeat(90) }))).events[0].note, '🙂'.repeat(80));
  assert.equal(shortNote(null), '');
  assert.equal(shortNote(''), '');
});

test('parseLog keeps events from all runs', () => {
  const { events } = parseLog([raw(1, 'started', 0), raw(1, 'started', 9, { run: 't-2' })].map((o) => JSON.stringify(o)).join('\n'));
  assert.equal(events.length, 2);
});

// ---------- reduce ----------

// Empty input: everything waiting, run and spec null, no edges lit.
test('reduce of no events gives all waiting and null run', () => {
  const r = reduce([], BASE);
  assert.equal(r.run, null);
  assert.equal(r.spec, null);
  for (let n = 1; n <= 12; n++) assert.equal(r.steps[n].state, 'waiting');
  assert.equal(r.fixLit, false);
  for (const k of ['6-fix', '7-fix', '8-fix', 'fix-4', '3-1']) assert.equal(r.edges[k], false);
});

// Plain sequence: passed totals, a running step with elapsed from nowMs, waiting rest.
test('reduce plain sequence gives states and elapsed totals', () => {
  const events = parsed([
    raw(1, 'started', 0, { note: 'spec ready' }),
    raw(1, 'passed', 2),
    raw(2, 'started', 3),
    raw(2, 'passed', 7),
    raw(3, 'started', 8, { model: 'm-1' }),
  ]);
  const r = reduce(events, BASE + 10_000);
  assert.equal(r.run, 't-1');
  assert.equal(r.spec, 'SPEC-014');
  assert.equal(r.steps[1].state, 'passed');
  assert.equal(r.steps[1].elapsedMs, 2000);
  assert.equal(r.steps[1].startedAt, BASE);
  assert.equal(r.steps[1].attempt, 1);
  assert.equal(r.steps[1].note, null); // the "passed" event had no note, so it cleared "spec ready"
  assert.equal(r.steps[2].state, 'passed');
  assert.equal(r.steps[2].elapsedMs, 4000);
  assert.equal(r.steps[3].state, 'running');
  assert.equal(r.steps[3].elapsedMs, 2000);
  assert.equal(r.steps[3].model, 'm-1');
  assert.equal(r.steps[5].state, 'waiting');
  assert.equal(r.fixLit, false);
});

// Running elapsed follows nowMs.
test('reduce running elapsed uses nowMs', () => {
  const events = parsed([raw(4, 'started', 0)]);
  assert.equal(reduce(events, BASE + 1000).steps[4].elapsedMs, 1000);
  assert.equal(reduce(events, BASE + 61_000).steps[4].elapsedMs, 61_000);
});

// reduce sorts defensively: reversed input gives the same result as sorted input.
test('reduce sorts out-of-order input by time', () => {
  const sorted = parsed([raw(4, 'started', 0), raw(4, 'passed', 5), raw(6, 'failed', 6)]);
  const reversed = [...sorted].reverse();
  const r = reduce(reversed, BASE + 10_000);
  assert.equal(r.steps[4].state, 'passed');
  assert.equal(r.steps[4].elapsedMs, 5000);
  assert.equal(r.steps[6].state, 'failed');
  assert.deepEqual(r, reduce(sorted, BASE + 10_000));
});

// Steps 4 and 5 overlap.
test('reduce shows steps 4 and 5 running at the same time', () => {
  const events = parsed([raw(4, 'started', 0), raw(5, 'started', 1)]);
  const r = reduce(events, BASE + 5000);
  assert.equal(r.steps[4].state, 'running');
  assert.equal(r.steps[5].state, 'running');
});

// passed with no started: no duration.
test('reduce passed with no started gives null elapsed', () => {
  const r = reduce(parsed([raw(2, 'passed', 3)]), BASE + 9000);
  assert.equal(r.steps[2].state, 'passed');
  assert.equal(r.steps[2].elapsedMs, null);
});

// Latest non-empty model and note win, even if the last event has none.
// The model badge persists (latest non-empty). The note belongs to the step's latest event only,
// so "1 unit test failed" does not linger under a step that has since passed.
test('reduce keeps the latest model, but the note only from the latest event', () => {
  const starts = [
    raw(4, 'started', 0, { model: 'm-1', note: 'first' }),
    raw(4, 'started', 1, { model: 'm-2', note: 'second' }),
  ];
  const running = reduce(parsed(starts), BASE + 5000).steps[4];
  assert.equal(running.model, 'm-2');
  assert.equal(running.note, 'second');

  const done = reduce(parsed([...starts, raw(4, 'passed', 2)]), BASE + 5000).steps[4];
  assert.equal(done.model, 'm-2');
  assert.equal(done.note, null);
});

// Step 6 fail lights 6-fix and fixLit. fix-4 only after step 4 restarts. Edges stay lit.
test('reduce loop: 6 failed, then 4 restarts, edges stay lit after 6 passes', () => {
  const base = [raw(4, 'started', 0), raw(4, 'passed', 2), raw(6, 'started', 3), raw(6, 'failed', 4)];

  // After the failure, before step 4 restarts.
  const a = reduce(parsed(base), BASE + 5000);
  assert.equal(a.steps[6].state, 'failed');
  assert.equal(a.edges['6-fix'], true);
  assert.equal(a.fixLit, true);
  assert.equal(a.edges['fix-4'], false);
  assert.equal(a.steps[4].attempt, 1);

  // Step 4 restarts.
  const b = reduce(parsed([...base, raw(4, 'started', 5)]), BASE + 6000);
  assert.equal(b.edges['fix-4'], true);
  assert.equal(b.steps[4].attempt, 2);
  assert.equal(b.steps[4].state, 'running');

  // Step 6 later passes: edges and fixLit stay lit.
  const c = reduce(parsed([...base, raw(4, 'started', 5), raw(4, 'passed', 7), raw(6, 'started', 8), raw(6, 'passed', 9)]), BASE + 10_000);
  assert.equal(c.steps[6].state, 'passed');
  assert.equal(c.edges['6-fix'], true);
  assert.equal(c.edges['fix-4'], true);
  assert.equal(c.fixLit, true);
});

// A duplicate step 4 start with no loop failure in between is not a new try.
test('reduce step 4 duplicate start without a failure stays try 1', () => {
  const r = reduce(parsed([raw(4, 'started', 0), raw(4, 'started', 1)]), BASE + 2000);
  assert.equal(r.steps[4].attempt, 1);
  assert.equal(r.edges['fix-4'], false);
});

// Two loops (6 fails, then 7 sends back) make try 3. A duplicate restart in between does not count.
test('reduce step 4 counts one try per loop failure', () => {
  const r = reduce(parsed([
    raw(4, 'started', 0), raw(4, 'passed', 1),
    raw(6, 'failed', 2), raw(4, 'started', 3), raw(4, 'started', 4), raw(4, 'passed', 5),
    raw(7, 'bounced', 6), raw(4, 'started', 7),
  ]), BASE + 8000);
  assert.equal(r.steps[4].attempt, 3);
  assert.equal(r.edges['fix-4'], true);
});

// A first start of step 4 before any failure does not light fix-4.
test('reduce fix-4 stays off when step 4 only started before any failure', () => {
  const r = reduce(parsed([raw(4, 'started', 0), raw(4, 'passed', 1)]), BASE + 2000);
  assert.equal(r.edges['fix-4'], false);
  assert.equal(r.fixLit, false);
});

// 7 bounced lights 7-fix only (not 6-fix or 8-fix).
test('reduce 7 bounced lights 7-fix', () => {
  const r = reduce(parsed([raw(7, 'started', 0), raw(7, 'bounced', 1)]), BASE + 2000);
  assert.equal(r.steps[7].state, 'bounced');
  assert.equal(r.edges['7-fix'], true);
  assert.equal(r.edges['6-fix'], false);
  assert.equal(r.edges['8-fix'], false);
  assert.equal(r.fixLit, true);
});

// 8 failed lights 8-fix.
test('reduce 8 failed lights 8-fix', () => {
  const r = reduce(parsed([raw(8, 'started', 0), raw(8, 'failed', 1)]), BASE + 2000);
  assert.equal(r.edges['8-fix'], true);
});

// 3 bounced lights 3-1 and does not light the fix loop.
test('reduce 3 bounced lights 3-1 only', () => {
  const r = reduce(parsed([raw(3, 'started', 0), raw(3, 'bounced', 1)]), BASE + 2000);
  assert.equal(r.edges['3-1'], true);
  assert.equal(r.fixLit, false);
});

// needs-person is passed through as its own state.
test('reduce passes needs-person through', () => {
  const r = reduce(parsed([raw(2, 'started', 0), raw(2, 'needs-person', 1)]), BASE + 2000);
  assert.equal(r.steps[2].state, 'needs-person');
});

// Only the latest run (the one holding the greatest ms) is used.
test('reduce uses only the latest run', () => {
  const events = parsed([
    raw(1, 'started', 0, { run: 't-1' }),
    raw(1, 'passed', 1, { run: 't-1' }),
    raw(6, 'failed', 2, { run: 't-1' }),
    raw(2, 'started', 100, { run: 't-2', spec: 'SPEC-015' }),
  ]);
  const r = reduce(events, BASE + 101_000);
  assert.equal(r.run, 't-2');
  assert.equal(r.spec, 'SPEC-015');
  assert.equal(r.steps[1].state, 'waiting');
  assert.equal(r.steps[2].state, 'running');
  assert.equal(r.edges['6-fix'], false);
  assert.equal(r.fixLit, false);
});

// ---------- replaySchedule ----------

// Delays are gaps from the first event.
test('replaySchedule gives delays from the first event', () => {
  const events = parsed([raw(1, 'started', 10), raw(1, 'passed', 12.5), raw(2, 'started', 30)]);
  assert.deepEqual(replaySchedule(events), [0, 2500, 20_000]);
});

// No events, no delays.
test('replaySchedule of no events is empty', () => {
  assert.deepEqual(replaySchedule([]), []);
});

// ---------- formatDuration ----------

// m:ss format, null gives empty string.
test('formatDuration formats m:ss', () => {
  assert.equal(formatDuration(15_000), '0:15');
  assert.equal(formatDuration(62_000), '1:02');
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(600_000), '10:00');
  assert.equal(formatDuration(null), '');
});

// ---------- log hygiene ----------

// Every tracked sample log is valid and free of personal data. Guards recorded runs in step 2.
// Only sample-*.jsonl is listed: live.jsonl and live-prev-*.jsonl are written by the live writers
// and are gitignored.
// A missing folder gives an empty list, so the "at least one" test fails instead of the whole file.
let logFiles = [];
try {
  logFiles = readdirSync(LOG_DIR).filter((f) => /^sample-.*\.jsonl$/.test(f));
} catch {
  logFiles = [];
}

test('at least one sample log file exists', () => {
  assert.ok(logFiles.length >= 1, 'no sample-*.jsonl in live-view/logs');
});

for (const file of logFiles) {
  test(`log hygiene: ${file} is valid and has no personal data`, () => {
    const text = readFileSync(join(LOG_DIR, file), 'utf8');
    const lines = text.split('\n').filter((l) => l.trim() !== '');
    assert.ok(lines.length > 0, 'log has no lines');
    lines.forEach((line, i) => {
      let obj;
      assert.doesNotThrow(() => { obj = JSON.parse(line); }, `line ${i + 1} is not JSON`);
      const r = validate(obj);
      assert.equal(r.ok, true, `line ${i + 1} invalid: ${r.reason}`);
    });
    for (const pattern of PERSONAL_PATTERNS) {
      assert.doesNotMatch(text, pattern);
    }
  });
}
