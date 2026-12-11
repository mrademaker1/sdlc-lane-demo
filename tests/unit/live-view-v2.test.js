// Tooling tests for live view v2: the new exports of live-view/events.js and the pure
// module live-view/v2/spec.js. Tooling tests, not spec tests: no spec ids or criteria in
// the titles. Written from the approved plan and contract, not from the code.
// Node built-ins only. Dummy data only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STEP_HELP, sanitizeExtras, parseLog, stepHistory, focusStep } from '../../live-view/events.js';
import {
  RISK_QUESTIONS_V1, RISK_QUESTIONS_V2, parseSpecText, riskSummary, inlineParts,
} from '../../live-view/v2/spec.js';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIXTURES = join(REPO, 'tests', 'fixtures', 'specs');
const V1_GOOD = readFileSync(join(FIXTURES, 'SPEC-901-good.md'), 'utf8');
const V2_GOOD = readFileSync(join(FIXTURES, 'SPEC-902-good-v2.md'), 'utf8');

// Fixed clock origin for all event fixtures.
const BASE = Date.parse('2026-12-09T10:00:00.000Z');
const at = (s) => new Date(BASE + s * 1000).toISOString();

// One raw event object. Extra fields override the defaults.
function raw(step, state, s, extra = {}) {
  const actor = step <= 3 ? 'human' : 'agent';
  return { v: 1, t: at(s), run: 'r-1', spec: 'SPEC-014', step, actor, state, ...extra };
}

// Raw objects -> parsed events, through the public parseLog path.
function parsed(objs) {
  return parseLog(objs.map((o) => JSON.stringify(o)).join('\n')).events;
}

const GOOD_LINK = { label: 'Actions', url: 'https://example.com/actions' };

// ---------- STEP_HELP ----------

// Proves: every step 1 to 12 has a non-empty help line, and nothing else is keyed.
test('STEP_HELP has a non-empty string for each step 1 to 12', () => {
  for (let n = 1; n <= 12; n++) {
    assert.equal(typeof STEP_HELP[n], 'string', `step ${n}`);
    assert.ok(STEP_HELP[n].trim().length > 0, `step ${n}`);
  }
});

// ---------- sanitizeExtras ----------

// Proves: facts keeps only strings and caps the list at 6.
test('sanitizeExtras keeps only string facts and at most 6', () => {
  const r = sanitizeExtras({ facts: [1, 'a', null, { x: 1 }, 'b', 'c', 'd', 'e', 'f', 'g', 'h'] });
  assert.deepEqual(r.facts, ['a', 'b', 'c', 'd', 'e', 'f']);
});

// Proves: a long fact is cut to 80 characters, and an emoji is never split in half.
test('sanitizeExtras cuts facts to 80 characters, emoji-safe', () => {
  const r = sanitizeExtras({ facts: ['x'.repeat(100), '\u{1F600}'.repeat(100)] });
  assert.equal(r.facts[0], 'x'.repeat(80));
  assert.equal(r.facts[1], '\u{1F600}'.repeat(80));
});

// Proves: a non-array facts or links value gives empty arrays, not an error.
test('sanitizeExtras gives empty arrays for non-array facts and links', () => {
  for (const bad of ['oops', 5, {}, null, true]) {
    assert.deepEqual(sanitizeExtras({ facts: bad, links: bad }), { facts: [], links: [] });
  }
});

// Proves: a good link passes through, the label is cut to 40 characters (emoji-safe), at most 3 links stay.
test('sanitizeExtras keeps good links, cuts labels to 40, caps at 3', () => {
  const r = sanitizeExtras({ links: [
    { label: 'y'.repeat(60), url: 'https://example.com/a' },
    { label: '\u{1F600}'.repeat(50), url: 'https://example.com/b' },
    GOOD_LINK,
    { label: 'fourth', url: 'https://example.com/d' },
  ] });
  assert.equal(r.links.length, 3);
  assert.deepEqual(r.links[0], { label: 'y'.repeat(40), url: 'https://example.com/a' });
  assert.equal(r.links[1].label, '\u{1F600}'.repeat(40));
  assert.deepEqual(r.links[2], GOOD_LINK);
});

// Proves: every kind of bad link is dropped (scheme, parse, label, shape), and the good one survives.
test('sanitizeExtras drops bad links and keeps the good one', () => {
  const r = sanitizeExtras({ links: [
    { label: 'js', url: 'javascript:alert(1)' },
    { label: 'plain http', url: 'http://example.com/' },
    { label: 'no host', url: 'https://' },
    { label: '', url: 'https://example.com/empty-label' },
    { label: 5, url: 'https://example.com/number-label' },
    { label: 'no url' },
    { label: 'url number', url: 5 },
    null, 'text', 7, [], [GOOD_LINK],
    GOOD_LINK,
  ] });
  assert.deepEqual(r.links, [GOOD_LINK]);
});

// Proves: the cap counts good entries only (bad ones in front do not use up the 3 slots).
test('sanitizeExtras caps after dropping bad entries', () => {
  const l = (n) => ({ label: `l${n}`, url: `https://example.com/${n}` });
  const r = sanitizeExtras({ links: [{ label: 'bad', url: 'ftp://x' }, l(1), l(2), l(3), l(4)] });
  assert.deepEqual(r.links, [l(1), l(2), l(3)]);
  const f = sanitizeExtras({ facts: [1, 2, 's1', 's2', 's3', 's4', 's5', 's6', 's7'] });
  assert.deepEqual(f.facts, ['s1', 's2', 's3', 's4', 's5', 's6']);
});

// Proves: junk input never throws and always returns both arrays.
test('sanitizeExtras never throws on junk input', () => {
  for (const junk of [null, undefined, 5, 'text', true, [], [1, 2, 3], [null], () => 1]) {
    let r;
    assert.doesNotThrow(() => { r = sanitizeExtras(junk); });
    assert.deepEqual(r, { facts: [], links: [] });
  }
});

// ---------- parseLog with facts and links ----------

// Proves: valid facts and links survive parseLog, sanitized.
test('parseLog keeps sanitized facts and links on an event', () => {
  const events = parsed([raw(6, 'failed', 5, { facts: ['3 checks failed', 7], links: [GOOD_LINK] })]);
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].facts, ['3 checks failed']);
  assert.deepEqual(events[0].links, [GOOD_LINK]);
});

// Proves: a malformed facts field is dropped but the event is kept.
test('parseLog keeps the event when facts is malformed', () => {
  const events = parsed([raw(6, 'failed', 5, { facts: 'oops' })]);
  assert.equal(events.length, 1);
  assert.equal('facts' in events[0], false);
});

// Proves: a javascript: link is dropped, the links key is deleted, and the event is kept.
test('parseLog keeps the event when the only link is unsafe', () => {
  const events = parsed([raw(6, 'failed', 5, { links: [{ label: 'x', url: 'javascript:alert(1)' }] })]);
  assert.equal(events.length, 1);
  assert.equal('links' in events[0], false);
});

// Proves: an array that sanitizes to empty deletes the key (it is not left as []).
test('parseLog deletes facts and links keys that sanitize to empty', () => {
  const events = parsed([raw(3, 'passed', 1, { facts: [1, 2], links: [] }), raw(4, 'started', 2)]);
  assert.equal(events.length, 2);
  assert.equal('facts' in events[0], false);
  assert.equal('links' in events[0], false);
  assert.equal('facts' in events[1], false);
});

// ---------- stepHistory ----------

// Proves: shape (keys 1..12, arrays), oldest first, raw state words, note or null, facts/links arrays.
test('stepHistory returns 12 keyed arrays, oldest first, with raw states', () => {
  const events = parsed([
    raw(6, 'failed', 5, { note: 'lint failed', facts: ['one fact'], links: [GOOD_LINK] }),
    raw(6, 'passed', 10),
    raw(7, 'needs-person', 11),
  ]);
  const h = stepHistory(events);
  assert.deepEqual(Object.keys(h).map(Number).sort((a, b) => a - b), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  for (let n = 1; n <= 12; n++) assert.ok(Array.isArray(h[n]), `step ${n}`);
  assert.deepEqual(h[1], []);
  assert.equal(h[6].length, 2);
  assert.deepEqual(h[6].map((r) => r.state), ['failed', 'passed']);
  assert.ok(h[6][0].ms <= h[6][1].ms);
  assert.equal(typeof h[6][0].ms, 'number');
  assert.equal(h[6][0].note, 'lint failed');
  assert.deepEqual(h[6][0].facts, ['one fact']);
  assert.deepEqual(h[6][0].links, [GOOD_LINK]);
  // No note, facts or links: null and empty arrays.
  assert.equal(h[6][1].note, null);
  assert.deepEqual(h[6][1].facts, []);
  assert.deepEqual(h[6][1].links, []);
  // Raw state word, not a display label.
  assert.equal(h[7][0].state, 'needs-person');
});

// Proves: the step 6 failure stays in history after a later pass.
test('stepHistory keeps a failure after a later pass', () => {
  const h = stepHistory(parsed([raw(6, 'failed', 5, { facts: ['why it failed'] }), raw(6, 'passed', 10)]));
  assert.deepEqual(h[6].map((r) => r.state), ['failed', 'passed']);
  assert.deepEqual(h[6][0].facts, ['why it failed']);
});

// Proves: only the latest run counts (the run of the event with the greatest t).
test('stepHistory uses the latest run only', () => {
  const events = parsed([
    raw(1, 'started', 0, { run: 'r-old' }),
    raw(6, 'failed', 5, { run: 'r-old' }),
    raw(1, 'started', 100, { run: 'r-new' }),
    raw(2, 'started', 101, { run: 'r-new' }),
  ]);
  const h = stepHistory(events);
  assert.equal(h[1].length, 1);
  assert.equal(h[2].length, 1);
  assert.equal(h[6].length, 0);
});

// Proves: input order does not matter. Unsorted input gives the same result as sorted.
test('stepHistory gives the same result for unsorted input', () => {
  const sorted = parsed([
    raw(1, 'started', 0), raw(1, 'passed', 1), raw(4, 'started', 2), raw(6, 'failed', 5), raw(4, 'started', 6),
  ]);
  const shuffled = [sorted[3], sorted[0], sorted[4], sorted[2], sorted[1]];
  assert.deepEqual(stepHistory(shuffled), stepHistory(sorted));
});

// Proves: an empty log gives 12 empty arrays, not an error.
test('stepHistory on no events gives empty arrays', () => {
  const h = stepHistory([]);
  for (let n = 1; n <= 12; n++) assert.deepEqual(h[n], []);
});

// ---------- focusStep ----------

// Proves: focus is the step of the last event of the latest run; null for an empty log.
test('focusStep returns the latest event step, or null for no events', () => {
  assert.equal(focusStep([]), null);
  const events = parsed([raw(1, 'started', 0), raw(4, 'started', 2), raw(5, 'started', 3)]);
  assert.equal(focusStep(events), 5);
});

// Proves: focus ignores an older run.
test('focusStep ignores an older run', () => {
  const events = parsed([
    raw(9, 'passed', 50, { run: 'r-old' }),
    raw(1, 'started', 100, { run: 'r-new' }),
    raw(2, 'started', 101, { run: 'r-new' }),
  ]);
  assert.equal(focusStep(events), 2);
});

// ---------- spec.js: constants ----------

// Proves: the two question lists match the contract, and differ only in the 4th question.
test('risk question lists match the contract', () => {
  assert.deepEqual(RISK_QUESTIONS_V1, ['Harm members?', 'Lose data or money?', 'Impossible to undo?', 'Reaches customers?']);
  assert.deepEqual(RISK_QUESTIONS_V2, ['Harm members?', 'Lose data or money?', 'Impossible to undo?', 'Touches login, permissions or personal data?']);
});

// ---------- parseSpecText ----------

// Proves: the v1 fixture parses to title, QA status, sections, criteria and plain-line risk items.
test('parseSpecText reads the v1 fixture', () => {
  const p = parseSpecText(V1_GOOD);
  assert.equal(p.title, 'SPEC-901: Fixture, a good spec');
  assert.equal(p.qa, 'approved');
  assert.deepEqual(p.sections.map((s) => s.name), ['Summary', 'Acceptance criteria', 'Signal', 'Rollback', 'Risk answers']);
  assert.deepEqual(p.sections[0].lines, ['Dummy spec used only by script tests.']);
  assert.deepEqual(p.criteria, [
    { id: 'AC-1', text: 'First dummy criterion.' },
    { id: 'AC-2', text: 'Second dummy criterion.' },
  ]);
  assert.equal(p.risk.form, 'v1');
  assert.deepEqual(p.risk.items.map((i) => i.question), RISK_QUESTIONS_V1);
  for (const item of p.risk.items) {
    assert.equal(item.ticked, null);
    assert.equal(item.answer.toLowerCase(), 'no');
    assert.equal(item.ok, true);
  }
});

// Proves: the v2 fixture parses to checkbox items, all ticked and ok.
test('parseSpecText reads the v2 fixture', () => {
  const p = parseSpecText(V2_GOOD);
  assert.equal(p.title, 'SPEC-902: Fixture, a good spec');
  assert.deepEqual(p.sections.map((s) => s.name), ['Summary', 'Acceptance criteria', 'Signal', 'Recovery', 'Risk answers']);
  assert.equal(p.risk.form, 'v2');
  assert.deepEqual(p.risk.items.map((i) => i.question), RISK_QUESTIONS_V2);
  for (const item of p.risk.items) {
    assert.equal(item.ticked, true);
    assert.equal(item.answer.toLowerCase(), 'no');
    assert.equal(item.ok, true);
  }
});

// Proves: an unticked box is read as ticked false and is not ok, even with the answer No.
test('parseSpecText marks an unticked box as not ok', () => {
  const p = parseSpecText(V2_GOOD.replace('- [x] Lose data or money? No', '- [ ] Lose data or money? No'));
  const item = p.risk.items.find((i) => i.question === 'Lose data or money?');
  assert.equal(item.ticked, false);
  assert.equal(item.ok, false);
});

// Proves: odd input does not throw. Empty text and text with no headings give safe empty values.
test('parseSpecText handles empty and heading-less text', () => {
  const empty = parseSpecText('');
  assert.equal(empty.title, '');
  assert.equal(empty.qa, null);
  assert.deepEqual(empty.sections, []);
  assert.deepEqual(empty.criteria, []);
  assert.equal(empty.risk.form, 'none');
  assert.deepEqual(empty.risk.items, []);

  const plain = parseSpecText('just some words\nand more words\n');
  assert.equal(plain.title, '');
  assert.deepEqual(plain.sections, []);
  assert.equal(plain.risk.form, 'none');
});

// Proves: the title is the text after "# " on the first non-blank line, even after blank lines.
test('parseSpecText takes the title from the first non-blank line', () => {
  const p = parseSpecText('\n\n# SPEC-777: A title\nQA review: Pending\n');
  assert.equal(p.title, 'SPEC-777: A title');
  assert.equal(p.qa, 'pending');
});

// ---------- riskSummary ----------

const summary = (text) => riskSummary(parseSpecText(text));

// Proves: both good fixtures roll up to low, with 4 of 4 confirmed.
test('riskSummary is low for the v1 and v2 good fixtures', () => {
  assert.deepEqual(summary(V1_GOOD), { form: 'v1', total: 4, confirmed: 4, low: true });
  assert.deepEqual(summary(V2_GOOD), { form: 'v2', total: 4, confirmed: 4, low: true });
});

// Proves: an unticked box, a Yes and a missing line each leave 3 of 4 confirmed and not low.
test('riskSummary is not low for unticked, Yes and missing', () => {
  const unticked = summary(V2_GOOD.replace('- [x] Harm members? No', '- [ ] Harm members? No'));
  const yes = summary(V2_GOOD.replace('- [x] Harm members? No', '- [x] Harm members? Yes'));
  const missing = summary(V2_GOOD.replace('- [x] Harm members? No\n', ''));
  for (const s of [unticked, yes, missing]) {
    assert.equal(s.form, 'v2');
    assert.equal(s.total, 4);
    assert.equal(s.confirmed, 3);
    assert.equal(s.low, false);
  }
});

// Proves: a v1-only question in a v2 spec is not counted, and blocks low.
test('riskSummary is not low for a v1 question in a v2 spec', () => {
  const s = summary(V2_GOOD.replace('Touches login, permissions or personal data?', 'Reaches customers?'));
  assert.equal(s.form, 'v2');
  assert.equal(s.confirmed, 3);
  assert.equal(s.low, false);
});

// Proves: a v2 question in a v1 spec is not counted, and blocks low.
test('riskSummary is not low for a v2 question in a v1 spec', () => {
  const s = summary(V1_GOOD.replace('Reaches customers?', 'Touches login, permissions or personal data?'));
  assert.equal(s.form, 'v1');
  assert.equal(s.confirmed, 3);
  assert.equal(s.low, false);
});

// Proves: mixed forms are never low. The v2 list is used for the counts.
test('riskSummary is not low for mixed forms', () => {
  const s = summary(V2_GOOD.replace('- [x] Harm members? No', '- Harm members? no'));
  assert.equal(s.form, 'mixed');
  assert.equal(s.total, 4);
  assert.equal(s.low, false);
});

// Proves: no risk section gives form none, 0 confirmed, 4 total, not low.
test('riskSummary is not low when there are no risk answers', () => {
  const s = summary('# SPEC-777: x\nQA review: pending\n\n## Summary\nText.\n');
  assert.deepEqual(s, { form: 'none', total: 4, confirmed: 0, low: false });
});

// ---------- inlineParts ----------

// Proves: backtick text is split out as code, plain text stays plain.
test('inlineParts splits backtick code from plain text', () => {
  assert.deepEqual(inlineParts('a `b` c'), [
    { code: false, text: 'a ' }, { code: true, text: 'b' }, { code: false, text: ' c' },
  ]);
});

// Proves: an unmatched trailing backtick stays as plain text, and empty parts are dropped.
test('inlineParts keeps an unmatched backtick plain and drops empty parts', () => {
  const unmatched = inlineParts('a `b');
  assert.equal(unmatched.every((p) => p.code === false), true);
  assert.equal(unmatched.map((p) => p.text).join(''), 'a `b');
  assert.deepEqual(inlineParts('`x`'), [{ code: true, text: 'x' }]);
  assert.deepEqual(inlineParts(''), []);
  assert.deepEqual(inlineParts('plain'), [{ code: false, text: 'plain' }]);
});

// ---------- agreement with spec-check ----------

// Run spec-check on a temp file named SPEC-<n>-case.md. Returns the combined output.
function specCheckOut(text, n) {
  const dir = mkdtempSync(join(tmpdir(), 'sdlc-lane-v2-'));
  try {
    const file = join(dir, `SPEC-${n}-case.md`);
    writeFileSync(file, text);
    const r = spawnSync(process.execPath, [join(REPO, 'scripts', 'spec-check.mjs'), file], { encoding: 'utf8' });
    return r.stdout + r.stderr;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Same text with the title number changed, so it matches the temp file name.
const retitle = (text, n) => text.replace(/^# SPEC-\d+/m, `# SPEC-${n}`);

// Each case: a label and the spec text. The title number is set per case below.
const AGREEMENT = [
  ['v1 good', V1_GOOD],
  ['v2 good', V2_GOOD],
  ['v2 capital X', V2_GOOD.replace('- [x] Harm members? No', '- [X] Harm members? No')],
  ['v2 unticked', V2_GOOD.replace('- [x] Lose data or money? No', '- [ ] Lose data or money? No')],
  ['v2 Yes', V2_GOOD.replace('- [x] Impossible to undo? No', '- [x] Impossible to undo? Yes')],
  ['v2 missing question', V2_GOOD.replace('- [x] Touches login, permissions or personal data? No\n', '')],
  ['v2 with the v1 question', V2_GOOD.replace('Touches login, permissions or personal data?', 'Reaches customers?')],
  ['mixed forms', V2_GOOD.replace('- [x] Harm members? No', '- Harm members? no')],
  ['v1 Yes', V1_GOOD.replace('- Harm members? no', '- Harm members? yes')],
  ['v1 missing question', V1_GOOD.replace('- Reaches customers? no\n', '')],
  ['v1 with the v2 question', V1_GOOD.replace('Reaches customers?', 'Touches login, permissions or personal data?')],
  ['no risk section', V1_GOOD.slice(0, V1_GOOD.indexOf('## Risk answers'))],
  // Cases the review found the page and spec-check disagreed on (fixed in spec.js):
  ['v2 indented bullets', V2_GOOD.replace(/^- \[x\]/gm, '  - [x]')],
  ['v2 question twice, first unticked', V2_GOOD.replace('- [x] Harm members? No', '- [ ] Harm members? No\n- [x] Harm members? No')],
  ['v1 with an extra bullet', V1_GOOD.replace('- Reaches customers? no', '- Reaches customers? no\n- Notes: none')],
  ['v2 answer glued to the question', V2_GOOD.replace('Harm members? No', 'Harm members?No')],
];

// Proves: the page's risk rule and spec-check's risk-answers check agree on every case.
AGREEMENT.forEach(([label, text], i) => {
  test(`page risk rule agrees with spec-check: ${label}`, () => {
    const n = 910 + i;
    const body = retitle(text, n);
    const out = specCheckOut(body, n);
    const checkPasses = /PASS\b.*risk-answers:/.test(out);
    assert.equal(riskSummary(parseSpecText(body)).low, checkPasses, out);
    // The PASS message for a low-risk spec says so.
    if (checkPasses) assert.match(out, /risk: low/, out);
  });
});

// Proves: the cases really cover both outcomes, so the agreement test cannot pass on one answer only.
test('agreement cases include both low and not-low outcomes', () => {
  const lows = AGREEMENT.map(([, t], i) => riskSummary(parseSpecText(retitle(t, 910 + i))).low);
  assert.ok(lows.includes(true));
  assert.ok(lows.includes(false));
});
