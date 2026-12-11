// spec-check.mjs: touchpoint 1. Checks that a spec is complete and low-risk.
// Usage: node scripts/spec-check.mjs [file ...]   (no args = every specs/SPEC-*.md)
// Prints one line per check per spec. Exit 1 on any failure, 0 otherwise.
// Node built-ins only. Env SPEC_ROOT overrides the repo root (used by tests).

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Repo root: env override for tests, otherwise the folder above scripts/.
const ROOT = process.env.SPEC_ROOT
  ? resolve(process.env.SPEC_ROOT)
  : resolve(dirname(fileURLToPath(import.meta.url)), '..');

// The five headings, in the required order.
const SECTIONS = ['Summary', 'Acceptance criteria', 'Signal', 'Rollback', 'Risk answers'];

// v2 form: the same five, with "Recovery" in place of "Rollback".
const SECTIONS_V2 = ['Summary', 'Acceptance criteria', 'Signal', 'Recovery', 'Risk answers'];

// The four stakes questions. Every answer must be "no".
const RISK_QUESTIONS = ['Harm members?', 'Lose data or money?', 'Impossible to undo?', 'Reaches customers?'];

// v2 form: same first three, the fourth is replaced (members and customers are the same people).
const RISK_QUESTIONS_V2 = ['Harm members?', 'Lose data or money?', 'Impossible to undo?', 'Touches login, permissions or personal data?'];

// Read signal names: every "## name" heading in quality/signal-list.md.
function loadSignals() {
  const file = join(ROOT, 'quality', 'signal-list.md');
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((l) => /^##\s+(.+?)\s*$/.exec(l))
    .filter(Boolean)
    .map((m) => m[1].toLowerCase());
}

// Split a spec into title, QA line and a map of section name -> body lines.
function parseSpec(text) {
  const lines = text.split(/\r?\n/);
  const first = lines.findIndex((l) => l.trim() !== '');
  const title = first >= 0 ? lines[first] : '';
  // QA review line = next non-blank line after the title.
  let qaLine = '';
  for (let i = first + 1; i < lines.length; i++) {
    if (lines[i].trim() !== '') { qaLine = lines[i]; break; }
  }
  const headings = []; // [{name, start}]
  lines.forEach((l, i) => {
    const m = /^##\s+(.+?)\s*$/.exec(l);
    if (m) headings.push({ name: m[1], start: i });
  });
  const bodies = {};
  headings.forEach((h, idx) => {
    const end = idx + 1 < headings.length ? headings[idx + 1].start : lines.length;
    if (!(h.name in bodies)) bodies[h.name] = lines.slice(h.start + 1, end);
  });
  return { title, qaLine, headings: headings.map((h) => h.name), bodies };
}

// Run all checks on one spec. Returns [{name, ok, msg}].
function checkSpec(file, signals) {
  const results = [];
  const add = (name, ok, msg) => results.push({ name, ok, msg });
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (e) {
    add('readable', false, `cannot read file (${e.code || 'error'})`);
    return results;
  }
  const spec = parseSpec(text);

  // Title: "# SPEC-NNN: text"; number must match the filename if it starts with SPEC-.
  const tm = /^#\s+SPEC-(\d+):\s*\S/.exec(spec.title);
  const fm = /^SPEC-(\d+)/.exec(basename(file));
  if (!tm) add('title', false, 'first line must be "# SPEC-NNN: title"');
  else if (fm && fm[1] !== tm[1]) add('title', false, `title says SPEC-${tm[1]} but file name says SPEC-${fm[1]}`);
  else add('title', true, `SPEC-${tm[1]}`);

  // QA review line directly under the title.
  const qm = /^QA review:\s*(\S+)\s*$/.exec(spec.qaLine);
  if (!qm) add('qa-review', false, 'missing "QA review: approved|pending" line under the title');
  else if (qm[1] !== 'approved') add('qa-review', false, `QA review is "${qm[1]}", must be "approved"`);
  else add('qa-review', true, 'approved');

  // Form of this spec: v2 if the Risk answers section has any checkbox line, else v1 (or none).
  const isV2 = (spec.bodies['Risk answers'] || []).some((l) => /^-\s+\[[ xX]\]/.test(l));
  const sections = isV2 ? SECTIONS_V2 : SECTIONS;

  // Sections: all present, exact names, right order, no extras.
  const missing = sections.filter((s) => !spec.headings.includes(s));
  const extra = spec.headings.filter((h) => !sections.includes(h));
  const inOrder = sections.every((s, i) => spec.headings[i] === s);
  if (missing.length) add('sections', false, `missing: ${missing.join(', ')}`);
  else if (extra.length) add('sections', false, `unexpected heading: ${extra.join(', ')}`);
  else if (!inOrder) add('sections', false, `wrong order, expected: ${sections.join(', ')}`);
  else add('sections', true, 'all 5 headings present, in order');

  // Summary must have content.
  const nonEmpty = (name) => (spec.bodies[name] || []).filter((l) => l.trim() !== '');
  if (spec.headings.includes('Summary')) {
    if (nonEmpty('Summary').length === 0) add('summary', false, 'Summary is empty');
    else add('summary', true, 'filled');
  } else add('summary', false, 'Summary section missing');

  // Acceptance criteria: format "- AC-<n>: text", unique, sequential from 1, at least one.
  if (!spec.headings.includes('Acceptance criteria')) {
    add('acceptance-criteria', false, 'section missing');
  } else {
    const acLines = nonEmpty('Acceptance criteria');
    const bad = acLines.filter((l) => !/^- AC-\d+:\s*\S/.test(l));
    const ids = acLines.map((l) => /^- AC-(\d+):/.exec(l)).filter(Boolean).map((m) => Number(m[1]));
    if (acLines.length === 0) add('acceptance-criteria', false, 'no criteria, need at least one');
    else if (bad.length) add('acceptance-criteria', false, `bad line, expected "- AC-<n>: text": "${bad[0].trim()}"`);
    else if (new Set(ids).size !== ids.length) add('acceptance-criteria', false, `duplicate AC id in: ${ids.join(', ')}`);
    else if (!ids.every((n, i) => n === i + 1)) add('acceptance-criteria', false, `ids must run AC-1, AC-2, ... in order, got: ${ids.map((n) => 'AC-' + n).join(', ')}`);
    else add('acceptance-criteria', true, `${ids.length} criteria, ids AC-1..AC-${ids.length}`);
  }

  // Signal: "Signal: <name>" and the name exists in quality/signal-list.md.
  if (!spec.headings.includes('Signal')) {
    add('signal', false, 'section missing');
  } else {
    const sm = nonEmpty('Signal').map((l) => /^Signal:\s*(.+?)\s*$/.exec(l)).find(Boolean);
    if (!sm) add('signal', false, 'no "Signal: <name>" line');
    else if (!signals.includes(sm[1].toLowerCase())) add('signal', false, `"${sm[1]}" not found in quality/signal-list.md`);
    else add('signal', true, sm[1]);
  }

  // v2 specs: Recovery section must be non-empty.
  if (isV2) {
    if (!spec.headings.includes('Recovery')) add('recovery', false, 'section missing');
    else if (nonEmpty('Recovery').length === 0) add('recovery', false, 'Recovery is empty');
    else add('recovery', true, 'filled');
  } else {
    // v1 specs (and no risk form): Rollback section must be non-empty.
    if (!spec.headings.includes('Rollback')) add('rollback', false, 'section missing');
    else if (nonEmpty('Rollback').length === 0) add('rollback', false, 'Rollback is empty');
    else add('rollback', true, 'filled');
  }

  // Risk answers: form chosen per spec. No checkbox lines = v1 (plain "- Question no").
  // Checkbox lines = v2 ("- [x] Question No"). Mixing the two fails.
  if (!spec.headings.includes('Risk answers')) {
    add('risk-answers', false, 'section missing');
  } else {
    const body = nonEmpty('Risk answers');
    const isBox = (l) => /^-\s+\[[ xX]\]/.test(l);
    const boxes = body.filter(isBox);
    const plain = body.filter((l) => /^- /.test(l) && !isBox(l));
    const problems = [];
    const esc = (q) => q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (boxes.length && plain.length) {
      problems.push('use one form: all checkboxes (v2) or all plain answers (v1)');
    } else if (boxes.length === 0) {
      // v1 rules, unchanged.
      for (const q of RISK_QUESTIONS) {
        const line = body.map((l) => new RegExp(`^-\\s+${q.replace('?', '\\?')}\\s*(\\S+)\\s*$`, 'i').exec(l)).find(Boolean);
        if (!line) problems.push(`"${q}" missing`);
        else if (line[1].toLowerCase() !== 'no') problems.push(`"${q}" is "${line[1]}", must be "no" (not this lane)`);
      }
    } else {
      // v2 rules: each question needs a ticked box and the answer No.
      for (const q of RISK_QUESTIONS_V2) {
        const line = boxes.map((l) => new RegExp(`^-\\s+\\[([ xX])\\]\\s*${esc(q)}\\s*(.*?)\\s*$`, 'i').exec(l)).find(Boolean);
        if (!line) problems.push(`"${q}" missing`);
        else if (line[1] === ' ') problems.push(`"${q}" not confirmed: not this lane`);
        else if (line[2].toLowerCase() !== 'no') problems.push(`"${q}" is "${line[2]}", must be "No" (not this lane)`);
      }
      // Any checkbox line whose question is not in the v2 list.
      for (const l of boxes) {
        const text = l.replace(/^-\s+\[[ xX]\]\s*/, '');
        if (!RISK_QUESTIONS_V2.some((q) => text.toLowerCase().startsWith(q.toLowerCase()))) {
          const asked = /^.*?\?/.exec(text);
          problems.push(`unknown risk question "${asked ? asked[0] : text}" (v2 questions: ${RISK_QUESTIONS_V2.join(' | ')})`);
        }
      }
    }
    if (problems.length) add('risk-answers', false, problems.join('; '));
    else add('risk-answers', true, `risk: low (all ${boxes.length ? RISK_QUESTIONS_V2.length : RISK_QUESTIONS.length} No)`);
  }

  return results;
}

// Pick files: args if given, else every specs/SPEC-*.md.
let files = process.argv.slice(2);
if (files.length === 0) {
  const dir = join(ROOT, 'specs');
  files = existsSync(dir)
    ? readdirSync(dir).filter((f) => /^SPEC-.*\.md$/.test(f)).sort().map((f) => join(dir, f))
    : [];
  if (files.length === 0) {
    console.log('spec-check: no specs/SPEC-*.md files found. Nothing to check.');
    process.exit(0);
  }
}

// Print results, track failures.
const signals = loadSignals();
let failed = 0;
for (const file of files) {
  const label = basename(file);
  for (const r of checkSpec(file, signals)) {
    if (!r.ok) failed++;
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${label}  ${r.name}: ${r.msg}`);
  }
}
console.log(failed ? `spec-check: ${failed} check(s) failed` : 'spec-check: all checks passed');
process.exit(failed ? 1 : 0);
