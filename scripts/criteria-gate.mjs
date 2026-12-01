// criteria-gate.mjs: every acceptance criterion needs at least one test.
// Usage: node scripts/criteria-gate.mjs
//
// HONEST SIMPLIFICATION: this script only checks that each AC is REFERENCED by a
// test title (text "SPEC-NNN AC-n") in tests/unit/*.test.js or tests/browser/*.spec.js.
// It does not run the tests. "Passing" holds because CI runs this gate AFTER the
// unit and browser test jobs have passed: referenced AND the earlier test step succeeded.
// Commented-out tests and test.skip / fixme / todo / describe titles do not count as references.
// Not caught: a test that skips itself from inside its body.
//
// Does not scan tests/fixtures/. Exit 1 lists uncovered ACs. Exit 0 prints AC -> files.
// Node built-ins only. Env SPEC_ROOT overrides the repo root (used by tests).

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Repo root: env override for tests, otherwise the folder above scripts/.
const ROOT = process.env.SPEC_ROOT
  ? resolve(process.env.SPEC_ROOT)
  : resolve(dirname(fileURLToPath(import.meta.url)), '..');

// List files in a folder matching a pattern (empty if folder is missing).
function list(sub, pattern) {
  const dir = join(ROOT, sub);
  return existsSync(dir) ? readdirSync(dir).filter((f) => pattern.test(f)).sort().map((f) => join(dir, f)) : [];
}

// Collect every AC from every spec: [{spec: "SPEC-014", ac: "AC-1"}].
const acs = [];
for (const file of list('specs', /^SPEC-.*\.md$/)) {
  const text = readFileSync(file, 'utf8');
  const num = /^#\s+SPEC-(\d+):/m.exec(text)?.[1] ?? /^SPEC-(\d+)/.exec(file.split('/').pop())?.[1];
  if (!num) continue;
  // Only look inside the "Acceptance criteria" section.
  const section = /^##\s+Acceptance criteria\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/m.exec(text)?.[1] ?? '';
  for (const m of section.matchAll(/^- (AC-\d+):/gm)) acs.push({ spec: `SPEC-${num}`, ac: m[1] });
}

if (acs.length === 0) {
  console.log('criteria-gate: no specs/SPEC-*.md files with criteria found. Nothing to check.');
  process.exit(0);
}

// Collect test titles per file: test('...') and it('...') with ' " or ` quotes.
// Plain calls only: test.skip / test.fixme / test.todo / test.describe do not count.
// Comments are stripped first (block comments, and lines that are only a // comment),
// so a commented-out test does not count either.
const testFiles = [...list('tests/unit', /\.test\.js$/), ...list('tests/browser', /\.spec\.js$/)];
const titles = []; // [{file, title}]
for (const file of testFiles) {
  const text = readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  for (const m of text.matchAll(/\b(?:test|it)\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)) {
    titles.push({ file, title: m[2] });
  }
}

// Match "SPEC-014 AC-3" as a whole token (so AC-1 does not match AC-10).
let uncovered = 0;
const rows = [];
for (const { spec, ac } of acs) {
  const re = new RegExp(`${spec} ${ac}(?!\\d)`);
  const files = [...new Set(titles.filter((t) => re.test(t.title)).map((t) => t.file.slice(ROOT.length + 1)))];
  if (files.length === 0) uncovered++;
  rows.push({ key: `${spec} ${ac}`, files });
}

// Report.
if (uncovered) {
  console.log('criteria-gate: FAIL. These criteria have no test with the ID in its title:');
  for (const r of rows.filter((r) => r.files.length === 0)) console.log(`  - ${r.key}`);
  console.log('Name the test like: "SPEC-014 AC-3 clearing the field removes the date"');
  process.exit(1);
}
console.log('| Criterion | Test files |');
console.log('|---|---|');
for (const r of rows) console.log(`| ${r.key} | ${r.files.join(', ')} |`);
console.log(`criteria-gate: PASS. ${rows.length} criteria, all referenced by a test. (Passing = referenced and earlier test jobs succeeded.)`);
process.exit(0);
