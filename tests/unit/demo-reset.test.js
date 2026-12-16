// Tests for scripts/demo-reset-plan.mjs (pure plan) and scripts/demo-reset.mjs (runner).
// Git behaviour is proven in a throwaway repo under the OS temp dir. No network.
// The runner is only ever started with --dry-run or a bad argument. Node built-ins only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const plan = await import(pathToFileURL(join(REPO, 'scripts', 'demo-reset-plan.mjs')).href);
const {
  TAG_PATTERN, PATHS, pickBaselineTag, parseArgs, branchName, steps, preflight, skipCheck,
  aheadCheck, resetCheck, fetchTags, branchExists, shouldMerge, prNumberFromUrl, isNoreply, nextDemoText, formatCommand,
  guardLog, parseGuardLog, parseMergeSubject, isDemoMerge, guardTouches, guardProblems, nextTagName, guardAdvice,
} = plan;

const BRANCH = 'reset-demo-20261214-1641';
const TAG = 'demo-baseline-2';

// Find one step by name.
function step(name, branch = BRANCH, tag = TAG) {
  const s = steps(branch, tag).find((x) => x.name === name);
  assert.ok(s, `step missing: ${name}`);
  return s;
}

// ---------- 1. Pure plan ----------

test('PATHS is site, specs and tests', () => {
  assert.deepEqual(PATHS, ['site', 'specs', 'tests']);
});

test('TAG_PATTERN matches plain and numbered baseline tags only', () => {
  for (const ok of ['demo-baseline', 'demo-baseline-2', 'demo-baseline-10']) assert.match(ok, TAG_PATTERN);
  for (const bad of ['demo-baseline-x', 'demo-baseline-2-old', 'other', 'xdemo-baseline', 'demo-baseline-'])
    assert.doesNotMatch(bad, TAG_PATTERN);
});

test('pickBaselineTag: no names gives null', () => {
  assert.equal(pickBaselineTag([]), null);
});

test('pickBaselineTag: plain tag is picked when alone', () => {
  assert.equal(pickBaselineTag(['demo-baseline']), 'demo-baseline');
});

test('pickBaselineTag: highest number wins, numerically', () => {
  assert.equal(pickBaselineTag(['demo-baseline', 'demo-baseline-2', 'demo-baseline-10']), 'demo-baseline-10');
  assert.equal(pickBaselineTag(['demo-baseline-10', 'demo-baseline-9', 'demo-baseline']), 'demo-baseline-10');
});

test('pickBaselineTag: plain tag counts as number 1', () => {
  assert.equal(pickBaselineTag(['demo-baseline', 'demo-baseline-2']), 'demo-baseline-2');
});

test('pickBaselineTag: ignores names that do not match', () => {
  assert.equal(pickBaselineTag(['demo-baseline-x', 'demo-baseline-2-old', 'other']), null);
  assert.equal(
    pickBaselineTag(['demo-baseline-x', 'demo-baseline-2-old', 'other', 'demo-baseline']),
    'demo-baseline',
  );
});

test('parseArgs: no args means a live run', () => {
  assert.deepEqual(parseArgs([]), { dryRun: false });
});

test('parseArgs: --dry-run sets dryRun', () => {
  assert.deepEqual(parseArgs(['--dry-run']), { dryRun: true });
});

test('parseArgs: unknown arg throws a Usage error', () => {
  assert.throws(() => parseArgs(['--bogus']), (e) => e instanceof Error && e.message.startsWith('Usage:'));
});

test('branchName: fixed UTC time gives the exact name', () => {
  assert.equal(branchName(Date.UTC(2026, 11, 14, 9, 5)), 'reset-demo-20261214-0905');
});

test('branchName: near midnight uses UTC, not local time', () => {
  assert.equal(branchName(Date.UTC(2026, 11, 14, 23, 59)), 'reset-demo-20261214-2359');
  assert.equal(branchName(Date.UTC(2027, 0, 1, 0, 0)), 'reset-demo-20270101-0000');
});

test('steps: names are in order', () => {
  assert.deepEqual(
    steps(BRANCH, TAG).map((s) => s.name),
    [
      'switch main', 'pull', 'branch', 'restore', 'commit', 'push', 'pr create',
      'watch checks', 'merge', 'return to main', 'pull again', 'delete local branch', 'reset check',
    ],
  );
});

test('steps: exact cmd and args', () => {
  const expected = {
    'switch main': ['git', ['switch', 'main']],
    pull: ['git', ['pull', '--ff-only']],
    branch: ['git', ['switch', '-c', BRANCH]],
    restore: ['git', ['restore', `--source=${TAG}`, '--staged', '--worktree', '--', 'site', 'specs', 'tests']],
    commit: ['git', ['commit', '-m', `Reset site, specs and tests to ${TAG}`]],
    push: ['git', ['push', '-u', 'origin', BRANCH]],
    'pr create': ['gh', ['pr', 'create', '--base', 'main', '--fill']],
    'watch checks': ['gh', ['pr', 'checks', '<n>', '--watch', '--fail-fast']],
    merge: ['gh', ['pr', 'merge', '<n>', '--merge', '--delete-branch']],
    'return to main': ['git', ['switch', 'main']],
    'pull again': ['git', ['pull', '--ff-only']],
    'delete local branch': ['git', ['branch', '-d', BRANCH]],
    'reset check': ['git', ['--no-pager', 'diff', '--stat', TAG, 'main', '--', 'site', 'specs', 'tests']],
  };
  const all = steps(BRANCH, TAG);
  assert.equal(all.length, Object.keys(expected).length);
  for (const s of all) {
    assert.ok(expected[s.name], `unexpected step: ${s.name}`);
    assert.equal(s.cmd, expected[s.name][0], s.name);
    assert.deepEqual(s.args, expected[s.name][1], s.name);
  }
});

test('steps: the tag appears in restore, commit and reset check', () => {
  assert.ok(step('restore').args.includes(`--source=${TAG}`));
  assert.ok(step('commit').args.some((a) => a.endsWith(TAG)));
  assert.ok(step('reset check').args.includes(TAG));
});

test('steps: watch checks comes before merge, and there is no auto-merge', () => {
  const names = steps(BRANCH, TAG).map((s) => s.name);
  assert.ok(names.indexOf('watch checks') >= 0 && names.indexOf('merge') >= 0);
  assert.ok(names.indexOf('watch checks') < names.indexOf('merge'));
  assert.ok(!names.includes('auto-merge'));
  for (const s of steps(BRANCH, TAG)) assert.ok(!s.args.includes('--auto'), `${s.name} has --auto`);
});

test('steps: the last step equals resetCheck(tag)', () => {
  const all = steps(BRANCH, TAG);
  assert.deepEqual(all[all.length - 1], resetCheck(TAG));
});

test('preflight: exact commands in order', () => {
  assert.deepEqual(preflight(), [
    { name: 'clean tree', cmd: 'git', args: ['status', '--porcelain'] },
    { name: 'email', cmd: 'git', args: ['config', 'user.email'] },
    { name: 'gh login', cmd: 'gh', args: ['auth', 'status'] },
    { name: 'tags', cmd: 'git', args: ['tag', '--list', 'demo-baseline*'] },
  ]);
});

test('skipCheck, aheadCheck and resetCheck have the exact shape', () => {
  assert.deepEqual(skipCheck(TAG), {
    name: 'skip check', cmd: 'git', args: ['diff', '--quiet', TAG, 'HEAD', '--', 'site', 'specs', 'tests'],
  });
  assert.deepEqual(aheadCheck(), {
    name: 'ahead check', cmd: 'git', args: ['rev-list', '--count', 'origin/main..main'],
  });
  assert.deepEqual(resetCheck(TAG), {
    name: 'reset check', cmd: 'git', args: ['--no-pager', 'diff', '--stat', TAG, 'main', '--', 'site', 'specs', 'tests'],
  });
});

test('fetchTags and branchExists have the exact shape', () => {
  assert.deepEqual(fetchTags(), { name: 'fetch tags', cmd: 'git', args: ['fetch', 'origin', '--tags'] });
  assert.deepEqual(branchExists(BRANCH), {
    name: 'branch exists', cmd: 'git', args: ['rev-parse', '--verify', '--quiet', `refs/heads/${BRANCH}`],
  });
});

test('shouldMerge is true only for the number 0', () => {
  assert.equal(shouldMerge(0), true);
  for (const v of [null, undefined, 1, 8, -1, '0', NaN, false]) {
    assert.equal(shouldMerge(v), false, `shouldMerge(${String(v)})`);
  }
});

// Every command source the plan exposes.
function allSources() {
  return [
    ...steps(BRANCH, TAG), ...preflight(), skipCheck(TAG), aheadCheck(), resetCheck(TAG),
    fetchTags(), branchExists(BRANCH), guardLog(TAG), guardTouches('abc123'),
  ];
}

test('no forbidden args in any step from any source', () => {
  const forbidden = ['--force', '-f', '-D', '--admin', '--hard', '--no-verify', '--auto'];
  for (const s of allSources()) {
    for (const a of s.args) assert.ok(!forbidden.includes(a), `${s.name} has forbidden arg ${a}`);
  }
});

test('no push step targets main', () => {
  const all = allSources();
  const pushes = all.filter((s) => s.cmd === 'git' && s.args.includes('push'));
  assert.ok(pushes.length >= 1, 'expected a push step');
  for (const s of pushes) assert.ok(!s.args.includes('main'), `${s.name} pushes main`);
});

test('prNumberFromUrl: reads the number from a PR URL', () => {
  assert.equal(prNumberFromUrl('https://github.com/example-owner/example-repo/pull/18'), 18);
});

test('prNumberFromUrl: tolerates a trailing newline', () => {
  assert.equal(prNumberFromUrl('https://github.com/example-owner/example-repo/pull/123\n'), 123);
});

test('prNumberFromUrl: no number gives null', () => {
  assert.equal(prNumberFromUrl('no url here'), null);
  assert.equal(prNumberFromUrl('https://github.com/example-owner/example-repo/pull/'), null);
});

test('isNoreply: accepts a valid noreply address', () => {
  assert.equal(isNoreply('test@users.noreply.github.com'), true);
  assert.equal(isNoreply('123+test@users.noreply.github.com'), true);
});

test('isNoreply: rejects empty local part, other domain, empty string', () => {
  assert.equal(isNoreply('@users.noreply.github.com'), false);
  assert.equal(isNoreply('test@example.com'), false);
  assert.equal(isNoreply(''), false);
});

test('isNoreply: trims surrounding whitespace', () => {
  assert.equal(isNoreply('  test@users.noreply.github.com\n'), true);
});

test('nextDemoText: contains the next-demo commands and URL', () => {
  const t = nextDemoText();
  assert.equal(typeof t, 'string');
  for (const part of [
    'npm run live-view',
    'npm run live -- specs/SPEC-014-due-date.md',
    'http://127.0.0.1:4174/v2/?mode=live&log=logs/live.jsonl&spec=specs/SPEC-014-due-date.md&layout=qa',
    'demo/SPEC-014-due-date-v2.md',
  ]) {
    assert.ok(t.includes(part), `missing: ${part}`);
  }
});

test('formatCommand: joins cmd and args with spaces', () => {
  assert.equal(
    formatCommand({ name: 'pull', cmd: 'git', args: ['pull', '--ff-only'] }),
    'git pull --ff-only',
  );
  assert.equal(formatCommand(step('push')), `git push -u origin ${BRANCH}`);
});

test('formatCommand: wraps args containing a space in double quotes', () => {
  assert.equal(
    formatCommand(step('commit', BRANCH, 'demo-baseline')),
    'git commit -m "Reset site, specs and tests to demo-baseline"',
  );
  assert.equal(
    formatCommand({ name: 'x', cmd: 'git', args: ['a b', 'c'] }),
    'git "a b" c',
  );
});

// ---------- 2. Restore in a temp git repo ----------

const GIT_ID = ['-c', 'user.name=test', '-c', 'user.email=test@users.noreply.github.com'];

// Run git in a directory. Returns { code, out }.
function git(cwd, args) {
  const r = spawnSync('git', [...GIT_ID, ...args], { cwd, encoding: 'utf8' });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

// Write a file, making parent dirs.
function put(dir, rel, text) {
  mkdirSync(dirname(join(dir, rel)), { recursive: true });
  writeFileSync(join(dir, rel), text);
}

// Commit everything under the three paths with a message.
function commitAll(dir, msg) {
  assert.equal(git(dir, ['add', ...PATHS]).code, 0);
  const c = git(dir, ['commit', '-q', '-m', msg]);
  assert.equal(c.code, 0, c.out);
}

// Make a temp repo with a baseline commit tagged demo-baseline, run fn(dir), always clean up.
function withBaselineRepo(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'sdlc-reset-'));
  try {
    assert.equal(git(dir, ['init', '-q', '-b', 'main']).code, 0);
    put(dir, 'site/a.txt', 'baseline\n');
    put(dir, 'specs/s.md', 'spec\n');
    put(dir, 'tests/t.txt', 'test\n');
    commitAll(dir, 'baseline');
    assert.equal(git(dir, ['tag', 'demo-baseline']).code, 0);
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// List the baseline tags in a repo the way pre-flight does, then pick one.
function pickedTag(dir) {
  const p = preflight().find((s) => s.name === 'tags');
  const r = git(dir, p.args);
  assert.equal(r.code, 0, r.out);
  return pickBaselineTag(r.out.split('\n').map((l) => l.trim()).filter(Boolean));
}

test('restore step returns site, specs and tests to the baseline', () => {
  withBaselineRepo((dir) => {
    put(dir, 'site/a.txt', 'changed\n');
    put(dir, 'site/new.txt', 'new\n');
    commitAll(dir, 'drift');
    assert.equal(git(dir, skipCheck('demo-baseline').args).code, 1, 'drift should show');

    const res = git(dir, step('restore', BRANCH, 'demo-baseline').args);
    assert.equal(res.code, 0, res.out);
    assert.equal(existsSync(join(dir, 'site', 'new.txt')), false, 'new file should be gone');
    assert.equal(readFileSync(join(dir, 'site', 'a.txt'), 'utf8'), 'baseline\n');

    const msg = step('commit', BRANCH, 'demo-baseline').args[2];
    const c = git(dir, ['commit', '-q', '-m', msg]);
    assert.equal(c.code, 0, c.out);
    assert.equal(git(dir, skipCheck('demo-baseline').args).code, 0, 'no diff after reset commit');
  });
});

test('skip check exits 0 on a fresh baseline (nothing to reset)', () => {
  withBaselineRepo((dir) => {
    assert.equal(git(dir, skipCheck('demo-baseline').args).code, 0);
  });
});

test('skip check exits 1 after a change', () => {
  withBaselineRepo((dir) => {
    put(dir, 'specs/s.md', 'edited\n');
    commitAll(dir, 'edit');
    assert.equal(git(dir, skipCheck('demo-baseline').args).code, 1);
  });
});

test('branch exists check exits 0 for a real branch and non-zero for a missing one', () => {
  withBaselineRepo((dir) => {
    assert.equal(git(dir, ['branch', BRANCH]).code, 0);
    assert.equal(git(dir, branchExists(BRANCH).args).code, 0);
    assert.notEqual(git(dir, branchExists('reset-demo-19990101-0000').args).code, 0);
  });
});

test('a newer numbered tag keeps its legitimate change through a reset', () => {
  withBaselineRepo((dir) => {
    // Commit 2: a deliberate new test, re-baselined as demo-baseline-2.
    put(dir, 'tests/new-test.txt', 'kept\n');
    commitAll(dir, 'add a test');
    assert.equal(git(dir, ['tag', 'demo-baseline-2']).code, 0);
    // Demo commit after the new baseline.
    put(dir, 'site/a.txt', 'demo change\n');
    commitAll(dir, 'demo');

    const tag = pickedTag(dir);
    assert.equal(tag, 'demo-baseline-2');
    assert.equal(git(dir, skipCheck(tag).args).code, 1, 'demo change should show');

    const res = git(dir, step('restore', BRANCH, tag).args);
    assert.equal(res.code, 0, res.out);
    assert.equal(existsSync(join(dir, 'tests', 'new-test.txt')), true, 'legitimate change must survive');
    assert.equal(readFileSync(join(dir, 'site', 'a.txt'), 'utf8'), 'baseline\n');

    const c = git(dir, ['commit', '-q', '-m', step('commit', BRANCH, tag).args[2]]);
    assert.equal(c.code, 0, c.out);
    assert.equal(git(dir, skipCheck(tag).args).code, 0);
  });
});

// ---------- 3. Runner ----------

// Run the runner from an empty temp folder that is not a git repo. Never the live mode.
// If --dry-run ever broke and fell through to the live path, the first git command
// (git status) would fail here instead of acting on this repo.
function runner(args) {
  const cwd = mkdtempSync(join(tmpdir(), 'demo-reset-run-'));
  try {
    const r = spawnSync(process.execPath, [join(REPO, 'scripts', 'demo-reset.mjs'), ...args], {
      cwd,
      encoding: 'utf8',
    });
    return { code: r.status, out: (r.stdout || '') + (r.stderr || ''), stdout: r.stdout || '' };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

function porcelain() {
  const r = spawnSync('git', ['status', '--porcelain'], { cwd: REPO, encoding: 'utf8' });
  return r.stdout;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

test('runner --dry-run prints pre-flight, every step and the next-demo text, changes nothing', () => {
  const before = porcelain();
  const r = runner(['--dry-run']);
  const after = porcelain();
  assert.equal(r.code, 0, r.out);
  assert.equal(after, before, 'git status changed during dry run');

  // Branch is time based, so match it by regex. Tag and PR number print as literal <tag> and <n>.
  const MARK = 'BRANCHMARK';
  const lines = [...preflight(), ...steps(MARK, '<tag>')];
  for (const s of lines) {
    const re = new RegExp(escapeRe(formatCommand(s)).replace(MARK, 'reset-demo-\\d{8}-\\d{4}'));
    assert.match(r.stdout, re, `missing in output: ${s.name}`);
  }
  assert.ok(r.stdout.includes('git commit -m "Reset site, specs and tests to <tag>"'), 'quoted commit line');

  // Fetch tags prints after the ahead check and before the skip check.
  const fetchLine = '[fetch tags] git fetch origin --tags';
  const iAhead = r.stdout.indexOf(formatCommand(aheadCheck()));
  const iFetch = r.stdout.indexOf(fetchLine);
  const iSkip = r.stdout.indexOf(formatCommand(skipCheck('<tag>')));
  assert.ok(iAhead >= 0, 'ahead check line missing');
  assert.ok(iFetch >= 0, 'fetch tags line missing');
  assert.ok(iSkip >= 0, 'skip check line missing');
  assert.ok(iAhead < iFetch && iFetch < iSkip, 'order: ahead check, fetch tags, skip check');
  assert.ok(r.stdout.includes('npm run live-view'), 'next-demo text missing');
  assert.ok(r.stdout.includes('demo/SPEC-014-due-date-v2.md'), 'next-demo text missing');
});

test('runner rejects an unknown argument with Usage', () => {
  const r = runner(['--bogus']);
  assert.notEqual(r.code, 0);
  assert.match(r.out, /Usage:/);
});

// ---------- 4. Real-work guard: pure helpers ----------

// Proves: the two guard git commands have the exact shape the runner and tests rely on.
test('guardLog and guardTouches have the exact shape', () => {
  assert.deepEqual(guardLog('demo-baseline-3'), {
    name: 'guard',
    cmd: 'git',
    args: ['log', '--first-parent', '--reverse', '--format=%H%x09%P%x09%s', 'demo-baseline-3..HEAD'],
  });
  assert.deepEqual(guardTouches('abc123'), {
    name: 'guard touches',
    cmd: 'git',
    args: ['diff', '--quiet', 'abc123^1', 'abc123', '--', 'site', 'specs', 'tests'],
  });
});

// Proves: parseGuardLog reads sha, parents and subject, ignores blanks, keeps tabs in the subject.
test('parseGuardLog: merge and plain commit, trailing newline, blank line', () => {
  const out = [
    'aaa111\tp1 p2\tMerge pull request #5 from example-owner/spec-x',
    '',
    'bbb222\tp3\tFix a thing',
    '',
  ].join('\n');
  assert.deepEqual(parseGuardLog(out), [
    { sha: 'aaa111', parents: ['p1', 'p2'], subject: 'Merge pull request #5 from example-owner/spec-x' },
    { sha: 'bbb222', parents: ['p3'], subject: 'Fix a thing' },
  ]);
});

test('parseGuardLog: a subject with a tab keeps everything after the second tab', () => {
  assert.deepEqual(parseGuardLog('ccc333\tp1\tone\ttwo\tthree\n'), [
    { sha: 'ccc333', parents: ['p1'], subject: 'one\ttwo\tthree' },
  ]);
});

test('parseGuardLog: empty output gives an empty list, no parents gives an empty array', () => {
  assert.deepEqual(parseGuardLog(''), []);
  assert.deepEqual(parseGuardLog('ddd444\t\troot commit\n'), [
    { sha: 'ddd444', parents: [], subject: 'root commit' },
  ]);
});

// Proves: only GitHub's merge subject parses, and the branch keeps any slash.
test('parseMergeSubject: GitHub subject gives pr and branch', () => {
  assert.deepEqual(parseMergeSubject('Merge pull request #34 from example-owner/reset-demo-20261216-0300'), {
    pr: 34,
    branch: 'reset-demo-20261216-0300',
  });
});

test('parseMergeSubject: a branch containing a slash keeps everything after the first slash', () => {
  assert.deepEqual(parseMergeSubject('Merge pull request #7 from example-owner/feature/sub-part'), {
    pr: 7,
    branch: 'feature/sub-part',
  });
});

test('parseMergeSubject: other subjects give null', () => {
  assert.equal(parseMergeSubject("Merge branch 'x'"), null);
  assert.equal(parseMergeSubject(''), null);
  assert.equal(parseMergeSubject('Merge pull request 34 from example-owner/spec-x'), null);
});

// Proves: only a 2-parent GitHub merge from spec-* or reset-demo-* counts as demo work.
function entryFor(branch, parents = ['p1', 'p2']) {
  return { sha: 'sha-' + branch, parents, subject: `Merge pull request #1 from example-owner/${branch}` };
}

test('isDemoMerge: spec-* and reset-demo-* merges are demo work', () => {
  assert.equal(isDemoMerge(entryFor('spec-014-due-date')), true);
  assert.equal(isDemoMerge(entryFor('reset-demo-20261216-0300')), true);
});

test('isDemoMerge: other branches, look-alikes, one parent and unparseable subjects are not', () => {
  assert.equal(isDemoMerge(entryFor('feature-x')), false);
  assert.equal(isDemoMerge(entryFor('xspec-1')), false);
  assert.equal(isDemoMerge(entryFor('spec-014', ['p1'])), false);
  assert.equal(isDemoMerge({ sha: 's', parents: ['p1', 'p2'], subject: "Merge branch 'spec-x'" }), false);
});

// Proves: a touched non-demo entry is a problem (fail closed), a demo merge never is, order is kept.
function touchedEntry(sha, subject, parents, touched) {
  return { sha, parents, subject, touched };
}
const MERGE = (n, branch) => `Merge pull request #${n} from example-owner/${branch}`;

test('guardProblems: empty input gives an empty list', () => {
  assert.deepEqual(guardProblems([]), []);
});

test('guardProblems: touched non-demo merge is reported, untouched one is not', () => {
  const touchedMerge = touchedEntry('m1', MERGE(1, 'feature-x'), ['a', 'b'], true);
  const untouchedMerge = touchedEntry('m2', MERGE(2, 'docs-x'), ['a', 'b'], false);
  assert.deepEqual(guardProblems([touchedMerge, untouchedMerge]), [touchedMerge]);
});

test('guardProblems: touched direct commit and touched unparseable subject are reported', () => {
  const direct = touchedEntry('d1', 'Edit a test', ['a'], true);
  const odd = touchedEntry('u1', "Merge branch 'x'", ['a', 'b'], true);
  assert.deepEqual(guardProblems([direct, odd]), [direct, odd]);
});

test('guardProblems: a touched demo merge is not a problem', () => {
  const demo = touchedEntry('s1', MERGE(3, 'spec-x'), ['a', 'b'], true);
  const reset = touchedEntry('r1', MERGE(4, 'reset-demo-x'), ['a', 'b'], true);
  assert.deepEqual(guardProblems([demo, reset]), []);
});

test('guardProblems: input order is kept', () => {
  const p1 = touchedEntry('p1', MERGE(5, 'feature-a'), ['a', 'b'], true);
  const ok = touchedEntry('o1', MERGE(6, 'spec-x'), ['a', 'b'], true);
  const p2 = touchedEntry('p2', 'Direct edit', ['a'], true);
  assert.deepEqual(guardProblems([p1, ok, p2]), [p1, p2]);
});

// Proves: nextTagName counts numerically and rejects names that are not baseline tags.
test('nextTagName: plain, numbered, and two-digit rollover', () => {
  assert.equal(nextTagName('demo-baseline'), 'demo-baseline-2');
  assert.equal(nextTagName('demo-baseline-3'), 'demo-baseline-4');
  assert.equal(nextTagName('demo-baseline-9'), 'demo-baseline-10');
});

test('nextTagName: a bad name throws', () => {
  assert.throws(() => nextTagName('other'));
  assert.throws(() => nextTagName('demo-baseline-x'));
});

// Proves: guardAdvice tags the newest real change when the board was at the baseline,
// and says "manual" when a real change merged while a spec was live.
const ADVICE_TAG = 'demo-baseline-3';
const specMerge = () => touchedEntry('spec1', MERGE(10, 'spec-014-due-date'), ['a', 'b'], false);
const resetMerge = () => touchedEntry('reset1', MERGE(11, 'reset-demo-20261216-0300'), ['a', 'b'], false);
const realMerge = (sha) => touchedEntry(sha, MERGE(12, 'feature-x'), ['a', 'b'], true);

function adviceFor(entries) {
  return guardAdvice(entries, guardProblems(entries), ADVICE_TAG);
}

test('guardAdvice: spec, reset, then a real change gives a tag at that change', () => {
  assert.deepEqual(adviceFor([specMerge(), resetMerge(), realMerge('real1')]), {
    kind: 'tag',
    tag: 'demo-baseline-4',
    sha: 'real1',
    commands: ['git tag demo-baseline-4 real1', 'git push origin demo-baseline-4'],
  });
});

test('guardAdvice: spec then a real change (no reset between) is manual', () => {
  assert.deepEqual(adviceFor([specMerge(), realMerge('real1')]), { kind: 'manual' });
});

test('guardAdvice: a real change alone gives a tag at that change', () => {
  const a = adviceFor([realMerge('real1')]);
  assert.equal(a.kind, 'tag');
  assert.equal(a.tag, 'demo-baseline-4');
  assert.equal(a.sha, 'real1');
});

test('guardAdvice: two real changes after a reset tag the newest', () => {
  const a = adviceFor([resetMerge(), realMerge('real1'), realMerge('real2')]);
  assert.equal(a.kind, 'tag');
  assert.equal(a.sha, 'real2');
  assert.deepEqual(a.commands, ['git tag demo-baseline-4 real2', 'git push origin demo-baseline-4']);
});

test('guardAdvice: real change, spec, reset, real change tags the last one', () => {
  const a = adviceFor([realMerge('real1'), specMerge(), resetMerge(), realMerge('real2')]);
  assert.equal(a.kind, 'tag');
  assert.equal(a.sha, 'real2');
});

// ---------- 5. Real-work guard: in a temp git repo ----------

// Make a branch off main with one change, then merge it into main with a GitHub-style message.
function mergeBranch(dir, n, branch, rel) {
  assert.equal(git(dir, ['switch', '-q', '-c', branch, 'main']).code, 0);
  put(dir, rel, `${branch}\n`);
  assert.equal(git(dir, ['add', rel]).code, 0);
  const c = git(dir, ['commit', '-q', '-m', `work on ${branch}`]);
  assert.equal(c.code, 0, c.out);
  assert.equal(git(dir, ['switch', '-q', 'main']).code, 0);
  const m = git(dir, ['merge', '--no-ff', '-q', '-m', `Merge pull request #${n} from example-owner/${branch}`, branch]);
  assert.equal(m.code, 0, m.out);
  return git(dir, ['rev-parse', 'HEAD']).out.trim();
}

// Do what the runner does: run guardLog, parse it, run guardTouches for non-demo entries only.
function guardEntries(dir, tag) {
  const log = guardLog(tag);
  const r = spawnSync(log.cmd, log.args, { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return parseGuardLog(r.stdout).map((e) => {
    if (isDemoMerge(e)) return { ...e, touched: false };
    const t = guardTouches(e.sha);
    const tr = spawnSync(t.cmd, t.args, { cwd: dir, encoding: 'utf8' });
    assert.ok(tr.status === 0 || tr.status === 1, `guard touches failed: ${tr.stderr}`);
    return { ...e, touched: tr.status === 1 };
  });
}

// Proves: with real merges in a repo, exactly the non-demo merge that touched the folders is a problem,
// and the advice is a tag at that merge.
test('guard in a repo: only the touching non-demo merge is a problem, advice tags it', () => {
  withBaselineRepo((dir) => {
    mergeBranch(dir, 1, 'spec-x', 'site/spec-x.txt');
    mergeBranch(dir, 2, 'reset-demo-x', 'site/reset.txt');
    mergeBranch(dir, 3, 'docs-x', 'README.md');
    const featureSha = mergeBranch(dir, 4, 'feature-x', 'tests/feature.txt');

    const entries = guardEntries(dir, 'demo-baseline');
    assert.equal(entries.length, 4);
    const problems = guardProblems(entries);
    assert.equal(problems.length, 1);
    assert.equal(problems[0].sha, featureSha);

    const advice = guardAdvice(entries, problems, 'demo-baseline');
    assert.equal(advice.kind, 'tag');
    assert.equal(advice.sha, featureSha);
    assert.equal(advice.tag, 'demo-baseline-2');
  });
});

// Proves: demo merges and a docs-only merge produce no problems.
test('guard in a repo: spec, reset and docs-only merges give no problems', () => {
  withBaselineRepo((dir) => {
    mergeBranch(dir, 1, 'spec-x', 'site/spec-x.txt');
    mergeBranch(dir, 2, 'reset-demo-x', 'site/reset.txt');
    mergeBranch(dir, 3, 'docs-x', 'README.md');
    assert.deepEqual(guardProblems(guardEntries(dir, 'demo-baseline')), []);
  });
});

// ---------- 6. Real-work guard: runner dry run ----------

// Proves: --dry-run prints the guard line after the skip check, still changes nothing.
test('runner --dry-run prints the guard line after the skip check and changes nothing', () => {
  const before = porcelain();
  const r = runner(['--dry-run']);
  assert.equal(r.code, 0, r.out);
  assert.equal(porcelain(), before, 'git status changed during dry run');

  const guardLine = r.stdout.split('\n').find((l) => l.includes('[guard]'));
  assert.ok(guardLine, 'guard line missing');
  assert.ok(guardLine.includes('git log --first-parent'), guardLine);
  assert.ok(guardLine.includes(formatCommand(guardLog('<tag>'))), guardLine);

  const iSkip = r.stdout.indexOf(formatCommand(skipCheck('<tag>')));
  const iGuard = r.stdout.indexOf('[guard]');
  assert.ok(iSkip >= 0 && iSkip < iGuard, 'order: skip check, then guard');
});
