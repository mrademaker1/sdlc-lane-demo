// Tests for scripts/spec-check.mjs and scripts/criteria-gate.mjs.
// Broken specs are made from one good fixture by editing a copy in a temp dir.
// Nothing is written to specs/ in the repo. Node built-ins only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const GOOD = readFileSync(join(REPO, 'tests', 'fixtures', 'specs', 'SPEC-901-good.md'), 'utf8');

// Run a script with node, optionally with a different repo root (SPEC_ROOT).
function run(script, args = [], root) {
  const env = { ...process.env };
  if (root) env.SPEC_ROOT = root;
  const r = spawnSync(process.execPath, [join(REPO, 'scripts', script), ...args], { env, encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
}

// Make a temp dir, run fn(dir), always clean up.
function withTemp(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'sdlc-lane-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Write a spec file (named SPEC-901-*.md) in a temp dir and run spec-check on it.
function checkText(text) {
  return withTemp((dir) => {
    const file = join(dir, 'SPEC-901-case.md');
    writeFileSync(file, text);
    return run('spec-check.mjs', [file]);
  });
}

// Fail case helper: edit the good spec, expect exit 1 and a FAIL line naming the check.
function expectFail(label, edit, checkName) {
  test(`spec-check fails: ${label}`, () => {
    const edited = edit(GOOD);
    assert.notEqual(edited, GOOD, 'test setup: edit changed nothing');
    const r = checkText(edited);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, new RegExp(`FAIL .*${checkName}:`), r.out);
  });
}

test('spec-check passes a good spec', () => {
  const r = checkText(GOOD);
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /FAIL/);
});

expectFail('QA review pending', (t) => t.replace('QA review: approved', 'QA review: pending'), 'qa-review');
expectFail('QA review line missing', (t) => t.replace('QA review: approved\n', ''), 'qa-review');
expectFail('Summary section missing', (t) => t.replace('## Summary\nDummy spec used only by script tests.\n\n', ''), 'sections');
expectFail('Rollback section missing', (t) => t.replace(/## Rollback[\s\S]*?(?=## Risk)/, ''), 'sections');
expectFail('sections in wrong order', (t) => t.replace('## Signal\nSignal: card-open check\n\n## Rollback\nRedeploy previous version. Last used: drill, 30 Oct.\n', '## Rollback\nRedeploy previous version. Last used: drill, 30 Oct.\n\n## Signal\nSignal: card-open check\n'), 'sections');
expectFail('no acceptance criteria', (t) => t.replace(/- AC-1:.*\n- AC-2:.*\n/, ''), 'acceptance-criteria');
expectFail('AC line without ID', (t) => t.replace('- AC-2: Second', '- Second'), 'acceptance-criteria');
expectFail('duplicate AC id', (t) => t.replace('- AC-2:', '- AC-1:'), 'acceptance-criteria');
expectFail('AC ids skip a number', (t) => t.replace('- AC-2:', '- AC-3:'), 'acceptance-criteria');
expectFail('signal not in signal list', (t) => t.replace('Signal: card-open check', 'Signal: made-up check'), 'signal');
expectFail('signal line missing', (t) => t.replace('Signal: card-open check', 'card-open check'), 'signal');
expectFail('rollback empty', (t) => t.replace('Redeploy previous version. Last used: drill, 30 Oct.\n', ''), 'rollback');
expectFail('a risk answer is yes', (t) => t.replace('- Harm members? no', '- Harm members? yes'), 'risk-answers');
expectFail('a risk answer is missing', (t) => t.replace('- Reaches customers? no\n', ''), 'risk-answers');
expectFail('title number differs from file name', (t) => t.replace('# SPEC-901:', '# SPEC-902:'), 'title');

test('spec-check with no specs prints a message and exits 0', () => {
  withTemp((dir) => {
    const r = run('spec-check.mjs', [], dir);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /no specs\/SPEC-\*\.md files found/);
  });
});

test('spec-check with no args checks every specs/SPEC-*.md in the root', () => {
  withTemp((dir) => {
    mkdirSync(join(dir, 'quality'));
    mkdirSync(join(dir, 'specs'));
    writeFileSync(join(dir, 'quality', 'signal-list.md'), '# Signals\n\n## card-open check\n');
    writeFileSync(join(dir, 'specs', 'SPEC-901-good.md'), GOOD);
    const r = run('spec-check.mjs', [], dir);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /SPEC-901-good\.md/);
  });
});

// Build a temp repo root with one spec (ACs AC-1, AC-2) and the given test files.
// Test files are written with titles built at run time so this file holds no real AC tokens.
function gateRoot(dir, unitTitles, { fixtureTitles = [] } = {}) {
  mkdirSync(join(dir, 'specs'));
  mkdirSync(join(dir, 'tests', 'unit'), { recursive: true });
  mkdirSync(join(dir, 'tests', 'fixtures'), { recursive: true });
  writeFileSync(join(dir, 'specs', 'SPEC-901-demo.md'), GOOD);
  const body = (titles) => titles.map((t) => `test(${JSON.stringify(t)}, () => {});\n`).join('');
  writeFileSync(join(dir, 'tests', 'unit', 'demo.test.js'), body(unitTitles));
  writeFileSync(join(dir, 'tests', 'fixtures', 'decoy.test.js'), body(fixtureTitles));
}

test('criteria-gate passes when every AC has a test', () => {
  withTemp((dir) => {
    gateRoot(dir, ['SPEC-901 AC-1 first thing', 'SPEC-901 AC-2 second thing']);
    const r = run('criteria-gate.mjs', [], dir);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /\| SPEC-901 AC-1 \| tests\/unit\/demo\.test\.js \|/);
    assert.match(r.out, /PASS/);
  });
});

test('criteria-gate fails when an AC has no test, and names it', () => {
  withTemp((dir) => {
    gateRoot(dir, ['SPEC-901 AC-1 first thing']);
    const r = run('criteria-gate.mjs', [], dir);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /SPEC-901 AC-2/);
    assert.doesNotMatch(r.out, /- SPEC-901 AC-1/);
  });
});

test('criteria-gate ignores tests/fixtures/', () => {
  withTemp((dir) => {
    gateRoot(dir, ['SPEC-901 AC-1 first thing'], { fixtureTitles: ['SPEC-901 AC-2 only in a fixture'] });
    const r = run('criteria-gate.mjs', [], dir);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /SPEC-901 AC-2/);
  });
});

test('criteria-gate does not let AC-1 match AC-10', () => {
  withTemp((dir) => {
    gateRoot(dir, ['SPEC-901 AC-10 wrong one', 'SPEC-901 AC-2 second thing']);
    const r = run('criteria-gate.mjs', [], dir);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /SPEC-901 AC-1\b/);
  });
});

// Run the gate on a temp repo where AC-1 has a real test and AC-2 is only "covered" by raw text.
function gateWithRawTestBody(raw) {
  return withTemp((dir) => {
    gateRoot(dir, ['SPEC-901 AC-1 first thing']);
    writeFileSync(join(dir, 'tests', 'unit', 'extra.test.js'), raw);
    return run('criteria-gate.mjs', [], dir);
  });
}

test('criteria-gate does not count a commented-out test', () => {
  const r = gateWithRawTestBody("// test('SPEC-901 AC-2 commented out', () => {});\n/* test('SPEC-901 AC-2 block', () => {}); */\n");
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /SPEC-901 AC-2/);
});

test('criteria-gate does not count skipped, fixme, todo or describe titles', () => {
  const r = gateWithRawTestBody(
    "test.skip('SPEC-901 AC-2 skipped', () => {});\ntest.fixme('SPEC-901 AC-2 fixme', () => {});\ntest.todo('SPEC-901 AC-2 todo');\ntest.describe('SPEC-901 AC-2 group', () => {});\n",
  );
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /SPEC-901 AC-2/);
});

test('criteria-gate still counts a real test next to comments', () => {
  const r = gateWithRawTestBody("// note\ntest('SPEC-901 AC-2 real one', () => {});\n");
  assert.equal(r.code, 0, r.out);
});

test('criteria-gate with no specs prints a message and exits 0', () => {
  withTemp((dir) => {
    const r = run('criteria-gate.mjs', [], dir);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /no specs/);
  });
});

// ---- v2 checkbox risk answers ----
const GOOD_V2 = readFileSync(join(REPO, 'tests', 'fixtures', 'specs', 'SPEC-902-good-v2.md'), 'utf8');

// Write a spec named SPEC-902-*.md (matches the v2 fixture title) in a temp dir and run spec-check.
function checkTextV2(text) {
  return withTemp((dir) => {
    const file = join(dir, 'SPEC-902-case.md');
    writeFileSync(file, text);
    return run('spec-check.mjs', [file]);
  });
}

// Pass case helper: edit the v2 fixture, expect exit 0 and a PASS risk-answers line.
function expectPassV2(label, edit) {
  test(`spec-check v2 passes: ${label}`, () => {
    const edited = edit(GOOD_V2);
    const r = checkTextV2(edited);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /PASS .*risk-answers: risk: low \(all 4 No\)/, r.out);
  });
}

// Fail case helper: edit the v2 fixture, expect exit 1 and a FAIL risk-answers line matching `msg`.
function expectFailV2(label, edit, msg) {
  test(`spec-check v2 fails: ${label}`, () => {
    const edited = edit(GOOD_V2);
    assert.notEqual(edited, GOOD_V2, 'test setup: edit changed nothing');
    const r = checkTextV2(edited);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /FAIL .*risk-answers:/, r.out);
    assert.match(r.out, msg, r.out);
  });
}

test('spec-check v2 fixture passes and reports risk: low', () => {
  const r = checkTextV2(GOOD_V2);
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /FAIL/);
  assert.match(r.out, /risk: low/);
});

// A v2 spec with "## Rollback" instead of "## Recovery" fails the recovery check.
test('spec-check v2 fails: Rollback heading instead of Recovery', () => {
  const edited = GOOD_V2.replace('## Recovery', '## Rollback');
  assert.notEqual(edited, GOOD_V2, 'test setup: edit changed nothing');
  const r = checkTextV2(edited);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /FAIL .*recovery: section missing/, r.out);
});

// A v2 spec with an empty Recovery section fails the recovery check.
test('spec-check v2 fails: Recovery is empty', () => {
  const edited = GOOD_V2.replace('Redeploy previous version. Last used: drill, 30 Oct.\n', '');
  assert.notEqual(edited, GOOD_V2, 'test setup: edit changed nothing');
  const r = checkTextV2(edited);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /FAIL .*recovery: Recovery is empty/, r.out);
});

test('spec-check v1 good fixture reports risk: low', () => {
  const r = checkText(GOOD);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /risk: low \(all 4 No\)/);
});

expectPassV2('capital X in the box', (t) => t.replace('- [x] Harm members?', '- [X] Harm members?'));
expectPassV2('lowercase "no" answer', (t) => t.replace('- [x] Harm members? No', '- [x] Harm members? no'));
expectFailV2('an unticked box', (t) => t.replace('- [x] Harm members?', '- [ ] Harm members?'), /"Harm members\?" not confirmed: not this lane/);
expectFailV2('an answer is Yes', (t) => t.replace('Lose data or money? No', 'Lose data or money? Yes'), /"Lose data or money\?" is "Yes", must be "No"/);
expectFailV2('a question is missing', (t) => t.replace('- [x] Impossible to undo? No\n', ''), /"Impossible to undo\?" missing/);
expectFailV2(
  'a v1-only question in a v2 spec',
  (t) => t.replace('- [x] Touches login, permissions or personal data? No', '- [x] Reaches customers? No'),
  /unknown risk question "Reaches customers\?"/,
);
expectFailV2(
  'both forms in one spec',
  (t) => t.replace('- [x] Impossible to undo? No', '- Impossible to undo? no'),
  /use one form/,
);
