// Tests for scripts/ship-plan.mjs (pure helpers) and scripts/ship.mjs (runner).
// Written from the Design only. No network. The runner is only ever started with --dry-run,
// a bad argument, or with cwd set to a throwaway repo that has no remote and fails at a local check.
// Node built-ins only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const plan = await import(pathToFileURL(join(REPO, 'scripts', 'ship-plan.mjs')).href);
const base = await import(pathToFileURL(join(REPO, 'scripts', 'demo-reset-plan.mjs')).href);
const {
  parseArgs, preflightLocal, branchProblem, headSha, fetchMain, aheadCount, commitIdentities, badIdentities,
  ghLogin, findOpenPr, prFromList, prHead, headMatches, steps, formatCommand,
} = plan;

const BRANCH = 'spec-014-due-date';
const SHA = '0123456789abcdef0123456789abcdef01234567';
const GOOD = 'test@users.noreply.github.com';

// Find one step by name.
function step(name, branch = BRANCH) {
  const s = steps(branch, SHA).find((x) => x.name === name);
  assert.ok(s, `step missing: ${name}`);
  return s;
}

// ---------- 1. Pure helpers ----------

// Proves: only --dry-run is accepted; anything else throws the exact usage line.
test('parseArgs: no args means a live run', () => {
  assert.deepEqual(parseArgs([]), { dryRun: false });
});

test('parseArgs: --dry-run sets dryRun', () => {
  assert.deepEqual(parseArgs(['--dry-run']), { dryRun: true });
});

test('parseArgs: unknown arg throws the exact usage error', () => {
  assert.throws(
    () => parseArgs(['--bogus']),
    (e) => e instanceof Error && e.message === 'Usage: npm run ship [-- --dry-run] (unknown argument: --bogus)',
  );
});

test('parseArgs: a good arg next to a bad one still throws', () => {
  assert.throws(() => parseArgs(['--dry-run', '--force']), /unknown argument: --force/);
});

// Proves: the local pre-flight list is exact and in order (clean tree, branch, email).
test('preflightLocal: exact commands in order', () => {
  assert.deepEqual(preflightLocal(), [
    { name: 'clean tree', cmd: 'git', args: ['status', '--porcelain'] },
    { name: 'branch', cmd: 'git', args: ['branch', '--show-current'] },
    { name: 'email', cmd: 'git', args: ['config', 'user.email'] },
  ]);
});

// Proves: branchProblem refuses empty (detached) and main, trimming whitespace.
test('branchProblem: empty name (detached HEAD) gives a reason string', () => {
  const r = branchProblem('');
  assert.equal(typeof r, 'string');
  assert.ok(r.length > 0);
});

test('branchProblem: whitespace-only name gives a reason string', () => {
  assert.equal(typeof branchProblem('  \n'), 'string');
});

test('branchProblem: main gives a reason string', () => {
  const r = branchProblem('main');
  assert.equal(typeof r, 'string');
  assert.ok(r.length > 0);
});

test('branchProblem: main with a trailing newline is still main', () => {
  assert.equal(typeof branchProblem('main\n'), 'string');
});

test('branchProblem: a feature branch gives null', () => {
  assert.equal(branchProblem('spec-014-due-date'), null);
  assert.equal(branchProblem('spec-014-due-date\n'), null);
});

test('branchProblem: names that only contain main are usable', () => {
  assert.equal(branchProblem('main-fix'), null);
  assert.equal(branchProblem('domain'), null);
  assert.equal(branchProblem('feature/a.b_c-1'), null);
});

// Proves: a leading "+" (a force-push refspec), a leading "-" and shell characters are refused.
test('branchProblem: unsafe branch names give a reason string', () => {
  for (const name of ['+x', '-x', '.x', 'a b', 'x;y', '$x', '`x`', 'x"y', 'x\\y']) {
    assert.equal(typeof branchProblem(name), 'string', name);
  }
});

// Proves: headSha reads the full local commit hash.
test('headSha has the exact shape', () => {
  assert.deepEqual(headSha(), { name: 'head sha', cmd: 'git', args: ['rev-parse', 'HEAD'] });
});

// Proves: the network-side command shapes are exact.
test('fetchMain, aheadCount, commitIdentities, ghLogin, findOpenPr, prHead have the exact shape', () => {
  assert.deepEqual(fetchMain(), { name: 'fetch', cmd: 'git', args: ['fetch', 'origin', 'main'] });
  assert.deepEqual(aheadCount(), {
    name: 'ahead check', cmd: 'git', args: ['rev-list', '--count', 'origin/main..HEAD'],
  });
  assert.deepEqual(commitIdentities(), {
    name: 'commit identities', cmd: 'git', args: ['log', '--format=%h%x09%ae%x09%ce', 'origin/main..HEAD'],
  });
  assert.deepEqual(ghLogin(), { name: 'gh login', cmd: 'gh', args: ['auth', 'status'] });
  assert.deepEqual(findOpenPr(BRANCH), {
    name: 'find PR',
    cmd: 'gh',
    args: [
      'pr', 'list', '--head', BRANCH, '--base', 'main', '--state', 'open',
      '--json', 'number,headRefOid,isCrossRepository',
    ],
  });
  assert.deepEqual(prHead(), {
    name: 'PR head', cmd: 'gh', args: ['pr', 'view', '<n>', '--json', 'headRefOid,baseRefName,isCrossRepository,state'],
  });
});

// Proves: badIdentities returns only the offending lines, and fails closed on short lines.
test('badIdentities: all good gives an empty array', () => {
  const text = `abc1234\t${GOOD}\t${GOOD}\ndef5678\t123+x@users.noreply.github.com\t${GOOD}\n`;
  assert.deepEqual(badIdentities(text), []);
});

test('badIdentities: empty text gives an empty array', () => {
  assert.deepEqual(badIdentities(''), []);
  assert.deepEqual(badIdentities('\n\n'), []);
});

test('badIdentities: one bad author is returned', () => {
  const bad = 'bbb2222\tperson@example.com\t' + GOOD;
  const text = `aaa1111\t${GOOD}\t${GOOD}\n${bad}\n`;
  assert.deepEqual(badIdentities(text), [bad]);
});

test('badIdentities: one bad committer is returned', () => {
  const bad = `ccc3333\t${GOOD}\tperson@example.com`;
  const text = `${bad}\naaa1111\t${GOOD}\t${GOOD}\n`;
  assert.deepEqual(badIdentities(text), [bad]);
});

test('badIdentities: a line with fewer than 3 fields is bad', () => {
  assert.deepEqual(badIdentities(`ddd4444\t${GOOD}`), [`ddd4444\t${GOOD}`]);
  assert.deepEqual(badIdentities('eee5555'), ['eee5555']);
});

test('badIdentities: an empty-local-part noreply address is bad', () => {
  const bad = 'fff6666\t@users.noreply.github.com\t' + GOOD;
  assert.deepEqual(badIdentities(bad), [bad]);
});

test('badIdentities: several bad lines all come back, in order', () => {
  const b1 = 'bbb2222\tx@example.com\t' + GOOD;
  const b2 = `ccc3333\t${GOOD}\ty@example.com`;
  assert.deepEqual(badIdentities(`${b1}\naaa1111\t${GOOD}\t${GOOD}\n${b2}\n`), [b1, b2]);
});

// A PR list item as gh prints it. same = true means the PR is from this repo, not a fork.
function item(number, same = true) {
  return { number, headRefOid: SHA, isCrossRepository: !same };
}

// Proves: prFromList reads the first same-repo number, and returns null for anything unusable.
test('prFromList: empty array gives null', () => {
  assert.equal(prFromList('[]'), null);
});

test('prFromList: first same-repo item number is returned', () => {
  assert.equal(prFromList(JSON.stringify([item(26)])), 26);
  assert.equal(prFromList(JSON.stringify([item(26), item(27)]) + '\n'), 26);
});

test('prFromList: fork PRs are skipped', () => {
  assert.equal(prFromList(JSON.stringify([item(30, false)])), null);
  assert.equal(prFromList(JSON.stringify([item(30, false), item(26)])), 26);
});

test('prFromList: an item without isCrossRepository is skipped (fails closed)', () => {
  assert.equal(prFromList('[{"number":26}]'), null);
});

test('prFromList: bad JSON, empty text and a non-array give null', () => {
  assert.equal(prFromList('not json'), null);
  assert.equal(prFromList(''), null);
  assert.equal(prFromList('{}'), null);
  assert.equal(prFromList('{"number":26,"isCrossRepository":false}'), null);
});

test('prFromList: missing or non-integer number gives null', () => {
  assert.equal(prFromList('[{"isCrossRepository":false}]'), null);
  assert.equal(prFromList('[{"number":"26","isCrossRepository":false}]'), null);
  assert.equal(prFromList('[{"number":1.5,"isCrossRepository":false}]'), null);
  assert.equal(prFromList('[{"number":null,"isCrossRepository":false}]'), null);
  assert.equal(prFromList('[null]'), null);
});

// A gh pr view result. Fields can be overridden per test.
function view(over = {}) {
  return JSON.stringify({ headRefOid: SHA, baseRefName: 'main', isCrossRepository: false, state: 'OPEN', ...over });
}

// Proves: headMatches is true only for an open same-repo PR into main whose head is the local commit.
test('headMatches: open same-repo PR into main at the local commit is true', () => {
  assert.equal(headMatches(view(), SHA), true);
  assert.equal(headMatches(view() + '\n', SHA), true);
});

test('headMatches: a different head commit is false', () => {
  assert.equal(headMatches(view({ headRefOid: 'f'.repeat(40) }), SHA), false);
});

test('headMatches: another base, a fork, or a PR that is not open is false', () => {
  assert.equal(headMatches(view({ baseRefName: 'release' }), SHA), false);
  assert.equal(headMatches(view({ isCrossRepository: true }), SHA), false);
  assert.equal(headMatches(view({ state: 'MERGED' }), SHA), false);
  assert.equal(headMatches(view({ state: 'CLOSED' }), SHA), false);
});

test('headMatches: bad JSON, an array, missing fields or an empty sha is false', () => {
  assert.equal(headMatches('not json', SHA), false);
  assert.equal(headMatches('[]', SHA), false);
  assert.equal(headMatches('{}', SHA), false);
  assert.equal(headMatches(view({ headRefOid: '' }), ''), false);
  assert.equal(headMatches(view(), undefined), false);
});

// Proves: the run steps are exact, in order, with literal <n> and the branch filled in.
test('steps: names are in order', () => {
  assert.deepEqual(
    steps(BRANCH, SHA).map((s) => s.name),
    ['push', 'pr create', 'watch checks', 'merge', 'return to main', 'pull', 'delete local branch'],
  );
});

test('steps: exact cmd and args, with literal <n> placeholders', () => {
  const expected = {
    push: ['git', ['push', '-u', 'origin', BRANCH]],
    'pr create': ['gh', ['pr', 'create', '--base', 'main', '--fill']],
    'watch checks': ['gh', ['pr', 'checks', '<n>', '--watch', '--fail-fast']],
    merge: ['gh', ['pr', 'merge', '<n>', '--merge', '--delete-branch', '--match-head-commit', SHA]],
    'return to main': ['git', ['switch', 'main']],
    pull: ['git', ['pull', '--ff-only']],
    'delete local branch': ['git', ['branch', '-d', BRANCH]],
  };
  const all = steps(BRANCH, SHA);
  assert.equal(all.length, Object.keys(expected).length);
  for (const s of all) {
    assert.ok(expected[s.name], `unexpected step: ${s.name}`);
    assert.equal(s.cmd, expected[s.name][0], s.name);
    assert.deepEqual(s.args, expected[s.name][1], s.name);
  }
});

test('steps: the branch name and commit are taken from the arguments', () => {
  assert.ok(steps('other-branch', SHA).find((s) => s.name === 'push').args.includes('other-branch'));
  assert.ok(steps('other-branch', SHA).find((s) => s.name === 'delete local branch').args.includes('other-branch'));
  const merge = steps(BRANCH, 'abc').find((s) => s.name === 'merge').args;
  assert.equal(merge[merge.indexOf('--match-head-commit') + 1], 'abc');
});

test('steps: --fill and --ff-only are present', () => {
  assert.ok(step('pr create').args.includes('--fill'));
  assert.ok(step('pull').args.includes('--ff-only'));
});

test('steps: watch checks comes before merge, and there is no auto-merge', () => {
  const names = steps(BRANCH, SHA).map((s) => s.name);
  assert.ok(names.indexOf('watch checks') >= 0 && names.indexOf('merge') >= 0);
  assert.ok(names.indexOf('watch checks') < names.indexOf('merge'));
  for (const s of steps(BRANCH, SHA)) assert.ok(!s.args.includes('--auto'), `${s.name} has --auto`);
});

// Every command source the plan exposes.
function allSources() {
  return [
    ...steps(BRANCH, SHA), ...preflightLocal(), headSha(), fetchMain(), aheadCount(), commitIdentities(),
    ghLogin(), findOpenPr(BRANCH), prHead(),
  ];
}

// Proves: no force, rebase, reset or other history-rewriting argument in any command.
test('no step uses --force, -f, rebase or reset', () => {
  const forbidden = ['--force', '-f', '--force-with-lease', 'rebase', 'reset', '-D', '--admin', '--hard', '--no-verify'];
  for (const s of allSources()) {
    for (const a of s.args) assert.ok(!forbidden.includes(a), `${s.name} has forbidden arg ${a}`);
  }
});

test('no push step targets main', () => {
  const pushes = allSources().filter((s) => s.cmd === 'git' && s.args.includes('push'));
  assert.ok(pushes.length >= 1, 'expected a push step');
  for (const s of pushes) assert.ok(!s.args.includes('main'), `${s.name} pushes main`);
});

// Proves: ship-plan.mjs re-exports the very same functions as demo-reset-plan.mjs (import, not copy).
test('re-exports equal the demo-reset-plan.mjs functions', () => {
  for (const name of ['isNoreply', 'prNumberFromUrl', 'shouldMerge', 'branchExists', 'formatCommand']) {
    assert.equal(typeof plan[name], 'function', `${name} not re-exported`);
    assert.equal(plan[name], base[name], `${name} is not the same function`);
  }
});

test('formatCommand (re-exported) prints a step as a pasteable line', () => {
  assert.equal(formatCommand(step('push')), `git push -u origin ${BRANCH}`);
  assert.equal(formatCommand(step('watch checks')), 'gh pr checks <n> --watch --fail-fast');
});

// ---------- 2. Runner ----------

// Step names from the Design that --dry-run must print.
const DRY_RUN_NAMES = [
  'clean tree', 'branch', 'email', 'head sha', 'fetch', 'ahead check', 'commit identities', 'gh login',
  'push', 'find PR', 'pr create', 'PR head', 'watch checks', 'merge', 'return to main', 'pull',
  'delete local branch',
];

// Run the runner in cwd. Always with --dry-run, a bad argument, or a throwaway repo cwd.
// gh gets an empty config folder, so it is logged out: if a gh step ever ran before the local
// checks, the run would stop at "gh login" instead of the local step the test expects.
function runner(args, cwd) {
  const ghConfig = mkdtempSync(join(tmpdir(), 'ship-gh-'));
  try {
    const r = spawnSync(process.execPath, [join(REPO, 'scripts', 'ship.mjs'), ...args], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, GH_CONFIG_DIR: ghConfig, GH_TOKEN: '', GITHUB_TOKEN: '', GIT_TERMINAL_PROMPT: '0' },
    });
    return { code: r.status, out: (r.stdout || '') + (r.stderr || ''), stdout: r.stdout || '' };
  } finally {
    rmSync(ghConfig, { recursive: true, force: true });
  }
}

// Run the runner from an empty temp folder that is not a git repo. If --dry-run ever broke and
// fell through to the live path, the first git command would fail here instead of acting on this repo.
function runnerInEmptyDir(args) {
  const cwd = mkdtempSync(join(tmpdir(), 'ship-run-'));
  try {
    return runner(args, cwd);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

function porcelain() {
  const r = spawnSync('git', ['status', '--porcelain'], { cwd: REPO, encoding: 'utf8' });
  return r.stdout;
}

// Proves: --dry-run exits 0, prints the banner, every step name and the placeholders, runs nothing.
test('runner --dry-run prints the banner, every step and the placeholders, changes nothing', () => {
  const before = porcelain();
  const r = runnerInEmptyDir(['--dry-run']);
  const after = porcelain();
  assert.equal(r.code, 0, r.out);
  assert.equal(after, before, 'git status changed during dry run');
  assert.ok(r.stdout.includes('DRY RUN: nothing is executed.'), 'banner missing');
  for (const name of DRY_RUN_NAMES) assert.ok(r.stdout.includes(`[${name}]`), `missing step name: [${name}]`);
  const shown = [
    ...preflightLocal(), headSha(), fetchMain(), aheadCount(), commitIdentities(), ghLogin(),
    findOpenPr('<branch>'), prHead(), ...steps('<branch>', '<sha>'),
  ];
  for (const s of shown) {
    assert.ok(r.stdout.includes(formatCommand(s)), `missing command: ${formatCommand(s)}`);
  }
  assert.ok(r.stdout.includes('<n>'), 'placeholder <n> missing');
  assert.ok(r.stdout.includes('<branch>'), 'placeholder <branch> missing');
  assert.ok(r.stdout.includes('--match-head-commit <sha>'), 'merge must name the checked commit');
});

// Proves: a bad argument exits 1 with the usage line, and does not start a run.
test('runner rejects an unknown argument with the usage line and exit 1', () => {
  const r = runnerInEmptyDir(['--bogus']);
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes('Usage: npm run ship [-- --dry-run] (unknown argument: --bogus)'), r.out);
  assert.ok(!r.out.includes('FAILED at step'), 'must not reach the pre-flight');
});

// ---------- 3. Runner in a throwaway repo (no remote) ----------

// Dummy identity; signing and hooks off so a global git config cannot break the throwaway commit.
const GIT_ID = [
  '-c', 'user.name=test', '-c', 'user.email=test@users.noreply.github.com',
  '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null',
];

// Run git in a directory. Returns { code, out }.
function git(cwd, args) {
  const r = spawnSync('git', [...GIT_ID, ...args], { cwd, encoding: 'utf8' });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

// Make a temp repo on main with one commit and no remote, run fn(dir), always clean up.
function withRepo(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'sdlc-ship-'));
  try {
    assert.equal(git(dir, ['init', '-q', '-b', 'main']).code, 0);
    writeFileSync(join(dir, 'a.txt'), 'one\n');
    assert.equal(git(dir, ['add', 'a.txt']).code, 0);
    const c = git(dir, ['commit', '-q', '-m', 'first']);
    assert.equal(c.code, 0, c.out);
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Proves: on main with a clean tree the runner stops at "branch". There is no remote, so any
// network step would fail with a different message; the local check must come first.
test('runner on main exits 1 at step "branch", before any network step', () => {
  withRepo((dir) => {
    const r = runner([], dir);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes('FAILED at step "branch"'), r.out);
    assert.ok(!r.out.includes('$ git fetch'), 'reached the network');
  });
});

// Proves: on a feature branch with an uncommitted file the runner stops at "clean tree".
test('runner with an uncommitted file exits 1 at step "clean tree", before any network step', () => {
  withRepo((dir) => {
    assert.equal(git(dir, ['switch', '-q', '-c', BRANCH]).code, 0);
    writeFileSync(join(dir, 'dirty.txt'), 'uncommitted\n');
    const r = runner([], dir);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes('FAILED at step "clean tree"'), r.out);
    assert.ok(!r.out.includes('$ git fetch'), 'reached the network');
  });
});

// Proves: the clean-tree refusal lists the dirty files (git status --porcelain lines), still stops at "clean tree", never fetches.
test('runner clean-tree refusal lists the uncommitted files', () => {
  withRepo((dir) => {
    assert.equal(git(dir, ['switch', '-q', '-c', BRANCH]).code, 0);
    writeFileSync(join(dir, 'dirty.txt'), 'uncommitted\n');
    const r = runner([], dir);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes('Uncommitted changes'), r.out);
    assert.ok(r.out.includes('?? dirty.txt'), r.out);
    // out = stdout + stderr, so absent from stdout means the listing went to stderr.
    assert.ok(!r.stdout.includes('?? dirty.txt'), 'the listing must go to stderr');
    assert.ok(r.out.includes('FAILED at step "clean tree"'), r.out);
    assert.ok(!r.out.includes('$ git fetch'), 'reached the network');
  });
});

// Proves: the dirty-tree refusal also applies on main (clean tree is checked first).
test('runner on main with an uncommitted file exits 1 at step "clean tree"', () => {
  withRepo((dir) => {
    writeFileSync(join(dir, 'dirty.txt'), 'uncommitted\n');
    const r = runner([], dir);
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes('FAILED at step "clean tree"'), r.out);
  });
});
