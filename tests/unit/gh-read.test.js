// Tests for scripts/gh-read-plan.mjs (pure helpers) and scripts/gh-read.mjs (runner).
// Written from the spec only (plan-gh-read.local.md, sections A, B, F). No network.
// The runner is only started from an empty temp folder that is not a git repo, and only with
// arguments that are refused before any git or network call. Node built-ins only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const plan = await import(pathToFileURL(join(REPO, 'scripts', 'gh-read-plan.mjs')).href);
const { ownerRepoFromRemote, parseTarget, buildUrl, requestOptions, USAGE } = plan;

const OWNER = 'octo';
const OWNER_REPO = 'octo/demo';
const SHA40 = '0123456789abcdef0123456789abcdef01234567';

// Parse args for the dummy owner. Returns the { path, query } result.
function parse(...args) {
  return parseTarget(args, OWNER);
}

// Assert parseTarget throws an Error whose message is exactly USAGE.
function refused(args, label = args.join(' ')) {
  assert.throws(
    () => parseTarget(args, OWNER),
    (e) => e instanceof Error && e.message === USAGE,
    `should be refused: ${label}`,
  );
}

// ---------- 1. ownerRepoFromRemote ----------

// Proves: the two accepted remote forms give owner/repo, with or without .git and trailing whitespace.
test('ownerRepoFromRemote: https with and without .git', () => {
  assert.equal(ownerRepoFromRemote('https://github.com/octo/demo.git'), OWNER_REPO);
  assert.equal(ownerRepoFromRemote('https://github.com/octo/demo'), OWNER_REPO);
});

test('ownerRepoFromRemote: trailing newline and spaces are trimmed', () => {
  assert.equal(ownerRepoFromRemote('https://github.com/octo/demo.git\n'), OWNER_REPO);
  assert.equal(ownerRepoFromRemote('  https://github.com/octo/demo \n'), OWNER_REPO);
});

test('ownerRepoFromRemote: ssh form with and without .git', () => {
  assert.equal(ownerRepoFromRemote('git@github.com:octo/demo.git'), OWNER_REPO);
  assert.equal(ownerRepoFromRemote('git@github.com:octo/demo'), OWNER_REPO);
});

// Proves: any other host, scheme, port, credentials or path shape gives null (fails closed).
test('ownerRepoFromRemote: another host gives null', () => {
  assert.equal(ownerRepoFromRemote('https://gitlab.com/octo/demo.git'), null);
  assert.equal(ownerRepoFromRemote('https://github.com.evil.example/octo/demo'), null);
  assert.equal(ownerRepoFromRemote('git@gitlab.com:octo/demo.git'), null);
});

test('ownerRepoFromRemote: http scheme gives null', () => {
  assert.equal(ownerRepoFromRemote('http://github.com/octo/demo.git'), null);
});

test('ownerRepoFromRemote: a port gives null', () => {
  assert.equal(ownerRepoFromRemote('https://github.com:8443/octo/demo.git'), null);
});

test('ownerRepoFromRemote: credentials in the https URL give null', () => {
  assert.equal(ownerRepoFromRemote('https://user@github.com/octo/demo.git'), null);
  assert.equal(ownerRepoFromRemote('https://user:pw@github.com/octo/demo.git'), null);
});

test('ownerRepoFromRemote: an extra path segment gives null', () => {
  assert.equal(ownerRepoFromRemote('https://github.com/octo/demo/extra'), null);
  assert.equal(ownerRepoFromRemote('https://github.com/octo/demo/extra.git'), null);
  assert.equal(ownerRepoFromRemote('git@github.com:octo/demo/extra.git'), null);
});

test('ownerRepoFromRemote: a .. part gives null', () => {
  assert.equal(ownerRepoFromRemote('https://github.com/../demo.git'), null);
  assert.equal(ownerRepoFromRemote('https://github.com/octo/...git'), null);
  assert.equal(ownerRepoFromRemote('git@github.com:../demo.git'), null);
});

test('ownerRepoFromRemote: empty and non-string input give null', () => {
  assert.equal(ownerRepoFromRemote(''), null);
  assert.equal(ownerRepoFromRemote('   \n'), null);
  for (const v of [undefined, null, 42, {}, [], ['https://github.com/octo/demo']]) {
    assert.equal(ownerRepoFromRemote(v), null, String(v));
  }
});

// ---------- 2. parseTarget: paths ----------

// Proves: each of the 6 allowed paths is accepted, with an empty query.
test('parseTarget: each of the 6 paths is accepted', () => {
  for (const path of [
    'pulls',
    'pulls/12',
    'commits/0123abc/check-runs',
    `commits/${SHA40}/check-runs`,
    'actions/runs',
    'actions/runs/123456789',
    'actions/runs/123456789/jobs',
  ]) {
    assert.deepEqual(parse(path), { path, query: [] }, path);
  }
});

test('parseTarget: the id and number limits are enforced', () => {
  assert.deepEqual(parse('pulls/9999999'), { path: 'pulls/9999999', query: [] });
  refused(['pulls/10000000'], 'pulls with 8 digits');
  assert.deepEqual(parse('actions/runs/1234567890123456'), { path: 'actions/runs/1234567890123456', query: [] });
  refused(['actions/runs/12345678901234567'], 'run id with 17 digits');
  refused(['actions/runs/12345678901234567/jobs'], 'run id with 17 digits, jobs');
});

// Proves: every refused form from spec A is refused with exactly USAGE.
test('parseTarget: refused paths', () => {
  const bad = [
    'issues',
    'pulls/0',
    'pulls/012',
    'pulls/abc',
    'pulls/1/files',
    'commits/abc123/check-runs', // 6 hex chars
    `commits/${SHA40}0/check-runs`, // 41 hex chars
    'commits/0123ABC/check-runs', // upper-case hex
    'commits/0123abc',
    'commits/0123abc/status',
    'actions/runs/0',
    'actions/runs/012',
    'actions/runs/1/logs',
    'actions/runs/1/jobs/2',
    'actions',
    'actions/workflows',
    '/pulls', // leading /
    'pulls/', // trailing /
    'actions/runs/', // trailing /
    'pulls/../pulls',
    'pulls/..',
    '../pulls',
    'pulls/%31',
    'pulls%2F1',
    'pulls#x',
    'pulls\\1',
    'pulls?state=open',
    'pulls&x',
    'pulls/1 ',
    ' pulls',
    'pul ls',
    'pulls\n',
    'actions//runs',
    'actions/runs//1',
    '',
  ];
  for (const p of bad) refused([p], JSON.stringify(p));
});

test('parseTarget: empty args array is refused', () => {
  refused([], 'no args');
});

test('parseTarget: an argument starting with - is refused, in any position', () => {
  refused(['--import=x']);
  refused(['-x']);
  refused(['pulls', '--per_page=1']);
  refused(['pulls', '-state=open']);
  refused(['--node-options=x', 'pulls']);
});

// ---------- 3. parseTarget: query ----------

// Proves: pairs come back as [key, value] arrays in argument order.
test('parseTarget: a valid pair for each query key', () => {
  const good = [
    ['state', 'open'], ['state', 'closed'], ['state', 'all'],
    ['head', 'octo:feature/x-1'],
    ['base', 'main'],
    ['branch', 'spec-014-due-date'],
    ['event', 'push'], ['event', 'pull_request'], ['event', 'workflow_dispatch'],
    ['status', 'completed'], ['status', 'in_progress'], ['status', 'queued'],
    ['status', 'success'], ['status', 'failure'],
    ['head_sha', SHA40],
    ['filter', 'latest'], ['filter', 'all'],
    ['per_page', '1'], ['per_page', '30'], ['per_page', '100'],
  ];
  for (const [k, v] of good) {
    assert.deepEqual(parse('actions/runs', `${k}=${v}`), { path: 'actions/runs', query: [[k, v]] }, `${k}=${v}`);
  }
});

test('parseTarget: several pairs keep argument order', () => {
  assert.deepEqual(parse('actions/runs', 'per_page=1', 'branch=main', 'event=push'), {
    path: 'actions/runs',
    query: [['per_page', '1'], ['branch', 'main'], ['event', 'push']],
  });
});

test('parseTarget: invalid values for each query key', () => {
  const bad = [
    'state=merged', 'state=OPEN', 'state=open,closed',
    'head=octo', 'head=octo:', 'head=:main', 'head=octo:-x', 'head=octo:a b',
    'base=-x', 'base=.hidden', 'base=a..b/%', 'base=a%2Fb', 'base=a?b',
    'branch=has space', 'branch=a&b=c', 'branch=a#b',
    'event=release', 'event=Push',
    'status=cancelled', 'status=SUCCESS',
    'head_sha=0123abc', `head_sha=${SHA40}0`, `head_sha=${SHA40.toUpperCase()}`, `head_sha=${SHA40.slice(0, 39)}`,
    'filter=none', 'filter=ALL',
    'per_page=abc', 'per_page=-1', 'per_page=1.5', 'per_page=1,2',
  ];
  for (const pair of bad) refused(['actions/runs', pair], pair);
});

test('parseTarget: base and branch accept 100 characters, refuse 101', () => {
  const ok = 'a'.repeat(100);
  const tooLong = 'a'.repeat(101);
  for (const key of ['base', 'branch']) {
    assert.deepEqual(parse('pulls', `${key}=${ok}`), { path: 'pulls', query: [[key, ok]] }, key);
    refused(['pulls', `${key}=${tooLong}`], `${key} with 101 chars`);
  }
});

test('parseTarget: per_page bounds', () => {
  for (const v of ['0', '101', '1e2', '05', '00', '+5', '1000']) refused(['actions/runs', `per_page=${v}`], `per_page=${v}`);
  assert.deepEqual(parse('actions/runs', 'per_page=100').query, [['per_page', '100']]);
});

test('parseTarget: head with another owner is refused, own owner is accepted', () => {
  refused(['pulls', 'head=other:feature']);
  refused(['pulls', 'head=octo2:feature']);
  refused(['pulls', 'head=Octo:feature']);
  assert.deepEqual(parse('pulls', 'head=octo:feature'), { path: 'pulls', query: [['head', 'octo:feature']] });
  // The owner argument decides: the same value is refused for a different owner.
  assert.throws(() => parseTarget(['pulls', 'head=octo:feature'], 'someone-else'), (e) => e.message === USAGE);
});

test('parseTarget: duplicate keys and unknown keys are refused', () => {
  refused(['pulls', 'state=open', 'state=closed']);
  refused(['pulls', 'state=open', 'state=open']);
  refused(['pulls', 'foo=1']);
  refused(['pulls', 'sort=created']);
  refused(['pulls', 'State=open']);
  refused(['pulls', 'state=open', 'foo=1']);
  // Inherited object keys are not allowlisted keys.
  refused(['pulls', '__proto__=x']);
  refused(['pulls', 'constructor=x']);
});

test('parseTarget: pair shape: missing =, two =, empty value, empty key', () => {
  refused(['pulls', 'state']);
  refused(['pulls', 'state=open=x']);
  refused(['pulls', 'state=']);
  refused(['pulls', '=open']);
  refused(['pulls', '=']);
});

test('parseTarget: characters outside the allowed set are refused anywhere', () => {
  refused(['pulls', 'state=open&per_page=1']);
  refused(['pulls', 'state=op en']);
  refused(['pulls', 'state=open%20']);
  refused(['pulls', 'state=open\n']);
  refused(['pulls', 'state=open;x']);
  refused(['pulls', 'state=$HOME']);
});

// ---------- 4. buildUrl ----------

// Proves: the URL is built exactly: fixed host, /repos/<o>/<r>/, pairs in order.
test('buildUrl: a path with no query', () => {
  assert.equal(buildUrl(OWNER_REPO, parse('pulls/12')), 'https://api.github.com/repos/octo/demo/pulls/12');
});

test('buildUrl: a check-runs path', () => {
  assert.equal(
    buildUrl(OWNER_REPO, parse(`commits/${SHA40}/check-runs`)),
    `https://api.github.com/repos/octo/demo/commits/${SHA40}/check-runs`,
  );
});

test('buildUrl: two pairs stay in argument order', () => {
  assert.equal(
    buildUrl(OWNER_REPO, parse('actions/runs', 'branch=main', 'per_page=1')),
    'https://api.github.com/repos/octo/demo/actions/runs?branch=main&per_page=1',
  );
  assert.equal(
    buildUrl(OWNER_REPO, parse('actions/runs', 'per_page=1', 'branch=main')),
    'https://api.github.com/repos/octo/demo/actions/runs?per_page=1&branch=main',
  );
});

// Proves: the final guard throws if owner/repo was tampered with.
test('buildUrl: a tampered owner/repo throws', () => {
  const target = parse('pulls');
  for (const bad of ['../x', 'a/b/c', '..', '', 'octo', 'octo/', '/demo', 'octo/..', '../demo', 'a b/c', 'octo/demo?x=1', 'x@evil.example/y']) {
    assert.throws(() => buildUrl(bad, target), Error, JSON.stringify(bad));
  }
  assert.throws(() => buildUrl(null, target), Error);
  assert.throws(() => buildUrl(undefined, target), Error);
});

// ---------- 5. requestOptions ----------

// Proves: GET only, redirects refused, the exact headers, and no Authorization header.
test('requestOptions: method GET and redirect error', () => {
  const o = requestOptions();
  assert.equal(o.method, 'GET');
  assert.equal(o.redirect, 'error');
});

test('requestOptions: exact headers, no Authorization in any case', () => {
  const o = requestOptions();
  assert.deepEqual(o.headers, {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'sdlc-lane-demo-gh-read',
    'X-GitHub-Api-Version': '2022-11-28',
  });
  for (const key of Object.keys(o.headers)) assert.notEqual(key.toLowerCase(), 'authorization');
});

test('requestOptions: no body and no extra keys', () => {
  const o = requestOptions();
  assert.equal(o.body, undefined);
  assert.deepEqual(Object.keys(o).sort(), ['headers', 'method', 'redirect']);
});

// ---------- 6. USAGE ----------

// Proves: USAGE starts with the exact usage line and names the 6 paths and the 9 query keys.
test('USAGE: first line, paths and keys', () => {
  assert.equal(typeof USAGE, 'string');
  assert.ok(USAGE.startsWith('Usage: npm run gh:read <path> [key=value ...]'), USAGE);
  for (const p of ['pulls', 'pulls/<n>', 'commits/<sha>/check-runs', 'actions/runs', 'actions/runs/<id>', 'actions/runs/<id>/jobs']) {
    assert.ok(USAGE.includes(p), `USAGE misses path ${p}`);
  }
  for (const k of ['state', 'head', 'base', 'branch', 'event', 'status', 'head_sha', 'filter', 'per_page']) {
    assert.ok(USAGE.includes(k), `USAGE misses key ${k}`);
  }
});

// ---------- 7. Runner (no git, no network) ----------

// Run the runner from an empty temp folder that is not a git repo. Every case below is refused at
// step 1 (argument shape), before git or fetch. If a refusal ever broke, git would fail here and
// the output would say "origin is not a github.com repo" instead of the usage line.
function runnerInEmptyDir(args) {
  const cwd = mkdtempSync(join(tmpdir(), 'gh-read-run-'));
  try {
    const r = spawnSync(process.execPath, [join(REPO, 'scripts', 'gh-read.mjs'), ...args], {
      cwd,
      encoding: 'utf8',
      // GIT_CEILING_DIRECTORIES: git never looks above the temp folder, so even a broken refusal
      // cannot find a parent repo with a GitHub origin and reach the network.
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_CEILING_DIRECTORIES: tmpdir() },
    });
    return { code: r.status, out: (r.stdout || '') + (r.stderr || ''), stdout: r.stdout || '', stderr: r.stderr || '' };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

const USAGE_LINE = 'Usage: npm run gh:read <path> [key=value ...]';

// Proves: refused input exits 1, prints the usage line to stderr, prints nothing to stdout, no HTTP, no stack.
test('runner refuses bad input with exit 1 and the usage line', () => {
  const cases = [
    { label: 'no argument', args: [] },
    { label: 'refused path', args: ['issues'] },
    { label: 'unknown pair', args: ['pulls', 'foo=1'] },
    { label: 'pair without =', args: ['pulls', 'state'] },
    { label: 'pair with two =', args: ['pulls', 'state=open=x'] },
    { label: 'node-style flag', args: ['--import=x'] },
  ];
  for (const { label, args } of cases) {
    const r = runnerInEmptyDir(args);
    assert.equal(r.code, 1, `${label}: ${r.out}`);
    assert.ok(r.stderr.includes(USAGE_LINE), `${label}: usage line missing: ${r.out}`);
    assert.equal(r.stdout, '', `${label}: stdout must stay empty`);
    assert.ok(!r.out.includes('HTTP'), `${label}: must not reach the network: ${r.out}`);
    assert.ok(!r.out.includes('    at '), `${label}: stack trace printed: ${r.out}`);
    assert.ok(!r.out.includes('origin is not a github.com repo'), `${label}: must refuse before git: ${r.out}`);
  }
});
