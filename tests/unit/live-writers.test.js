// Tooling tests for the live writers: scripts/live-log.mjs, scripts/live-map.mjs and the
// CLIs scripts/live-hook.mjs and scripts/live.mjs. Tooling tests, not spec tests: no spec ids
// or criteria in the titles. Written from the step 2 contract in plan-live-view-step2.local.md,
// not from the code. Node built-ins only. Dummy data only.
//
// Never spawned here: scripts/live-checks.mjs (it would run npm test from inside npm test) and
// scripts/live.mjs with a valid argument (it would start the pollers).
// Personal-looking strings (home paths, drive paths, emails) are built at runtime so this file
// stays clean for any repo-wide scan.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, isAbsolute, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLog, reduce, validate } from '../../live-view/events.js';
import {
  PERSONAL_PATTERNS, hasPersonal, liveDir, logFile, stateFile, writeState, clearState,
  readState, makeEvent, appendEvent,
} from '../../scripts/live-log.mjs';
import {
  AGENT_STEPS, specArg, runId, parseOwnerRepo, specEvents, specCheckEvents, verdict, fixLines,
  hookEvents, runEvents, failedStepFact, checksEvents,
  needsSpecCheck, workflowRunsPath, newRuns, isRateLimited,
} from '../../scripts/live-map.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIXTURES = join(REPO, 'tests', 'fixtures', 'live');
const HOOK = join(REPO, 'scripts', 'live-hook.mjs');
const LIVE = join(REPO, 'scripts', 'live.mjs');

// Personal-looking strings, built at runtime.
const HOME_MAC = ['', 'Us' + 'ers', 'someone', 'x.js'].join('/');
const HOME_LINUX = ['', 'ho' + 'me', 'someone', 'x.js'].join('/');
const DRIVE = 'C:' + '\\' + 'dir' + '\\' + 'x.js';
const EMAIL = ['someone', 'example.com'].join('@');

// Fixed clock and a valid state object.
const NOW = Date.parse('2026-12-11T10:00:00.000Z');
const HOUR = 3_600_000;
const STATE = {
  v: 1, run: 'live-20261211-1000', spec: 'SPEC-014', specFile: 'specs/SPEC-014-due-date.md',
  startMs: NOW, expiresMs: NOW + 3 * HOUR,
};
const at = (s) => new Date(NOW + s * 1000).toISOString();

// One temp root for the whole file. Each test gets its own sub folder via fresh().
const ROOT = mkdtempSync(join(tmpdir(), 'live-writers-'));
const savedLiveDir = process.env.LIVE_DIR;
let counter = 0;
after(() => {
  if (savedLiveDir === undefined) delete process.env.LIVE_DIR;
  else process.env.LIVE_DIR = savedLiveDir;
  rmSync(ROOT, { recursive: true, force: true });
});

// Make a new empty folder and point LIVE_DIR at it for this process.
function fresh() {
  counter += 1;
  const dir = join(ROOT, `d${counter}`);
  mkdirSync(dir);
  process.env.LIVE_DIR = dir;
  return dir;
}

// Lines of a file as parsed objects. Empty list when the file is missing.
function readLines(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter((l) => l !== '').map((l) => JSON.parse(l));
}

// ---------- live-log: PERSONAL_PATTERNS and hasPersonal ----------

// Proves: the pattern list is exactly the contract list (the hygiene test shares it).
test('PERSONAL_PATTERNS is the exact contract list', () => {
  assert.deepEqual(PERSONAL_PATTERNS, [
    /\/Users\//, /\/home\//, /[A-Za-z]:\\/, /[\w.+-]+@[\w-]+\.[\w.-]+/,
  ]);
});

// Proves: each pattern is detected, clean text is not, and a repeated call gives the same answer.
test('hasPersonal detects each pattern and passes clean text', () => {
  assert.equal(hasPersonal(`opened ${HOME_MAC}`), true);
  assert.equal(hasPersonal(`opened ${HOME_LINUX}`), true);
  assert.equal(hasPersonal(`opened ${DRIVE}`), true);
  assert.equal(hasPersonal(`mail ${EMAIL}`), true);
  assert.equal(hasPersonal('lint passed in /x/project'), false);
  assert.equal(hasPersonal(''), false);
  // No global flag state: the same input twice gives the same result.
  assert.equal(hasPersonal(`mail ${EMAIL}`), true);
  assert.equal(hasPersonal(`mail ${EMAIL}`), true);
});

// Proves: non-string input is coerced, not thrown on.
test('hasPersonal coerces non-strings', () => {
  assert.equal(hasPersonal(undefined), false);
  assert.equal(hasPersonal(42), false);
});

// ---------- live-log: paths and state ----------

// Proves: LIVE_DIR is read at call time, and the file names are as specified.
test('liveDir, logFile and stateFile follow LIVE_DIR at call time', () => {
  const a = fresh();
  assert.equal(liveDir(), a);
  assert.equal(logFile(), join(a, 'live.jsonl'));
  assert.equal(stateFile(), join(a, 'live-state.json'));
  const b = fresh();
  assert.equal(liveDir(), b);
  assert.equal(logFile(), join(b, 'live.jsonl'));
});

// Proves: without LIVE_DIR the default is the repo's live-view/logs folder.
test('liveDir defaults to live-view/logs in the repo', () => {
  fresh();
  delete process.env.LIVE_DIR;
  assert.equal(liveDir(), join(REPO, 'live-view', 'logs'));
  assert.ok(isAbsolute(liveDir()));
});

// Proves: state round-trips, and clearState deletes it and ignores a missing file.
test('writeState, readState and clearState round-trip', () => {
  fresh();
  assert.equal(readState(NOW), null, 'missing file');
  writeState(STATE);
  assert.ok(existsSync(stateFile()));
  assert.equal(basename(stateFile()), 'live-state.json');
  assert.deepEqual(readState(NOW), STATE);
  clearState();
  assert.equal(existsSync(stateFile()), false);
  assert.doesNotThrow(() => clearState(), 'a second clear on a missing file');
  assert.equal(readState(NOW), null);
});

// Proves: expiry is exclusive at expiresMs and valid just before it.
test('readState expires at expiresMs', () => {
  fresh();
  writeState(STATE);
  assert.deepEqual(readState(STATE.expiresMs - 1), STATE);
  assert.equal(readState(STATE.expiresMs), null);
  assert.equal(readState(STATE.expiresMs + 1), null);
});

// Proves: a bad state file gives null (not JSON, wrong version, bad strings, bad expiry).
test('readState returns null for a bad state file', () => {
  fresh();
  const bad = [
    'not json at all',
    '',
    '[]',
    JSON.stringify({ ...STATE, v: 2 }),
    JSON.stringify({ ...STATE, v: undefined }),
    JSON.stringify({ ...STATE, run: '' }),
    JSON.stringify({ ...STATE, run: 7 }),
    JSON.stringify({ ...STATE, spec: '' }),
    JSON.stringify({ ...STATE, spec: null }),
    JSON.stringify({ ...STATE, specFile: '' }),
    JSON.stringify({ ...STATE, specFile: undefined }),
    JSON.stringify({ ...STATE, expiresMs: String(STATE.expiresMs) }),
    JSON.stringify({ ...STATE, expiresMs: undefined }),
  ];
  for (const text of bad) {
    writeFileSync(stateFile(), text);
    assert.equal(readState(NOW), null, `should be null for: ${text}`);
  }
});

// ---------- live-log: makeEvent ----------

// Proves: the minimal event has the contract keys in the contract order, with run and spec from state.
test('makeEvent builds the minimal event in key order', () => {
  const ev = makeEvent({ step: 4, actor: 'agent', state: 'started' }, STATE, NOW);
  assert.deepEqual(ev, {
    v: 1, t: '2026-12-11T10:00:00.000Z', run: STATE.run, spec: 'SPEC-014', step: 4, actor: 'agent', state: 'started',
  });
  assert.deepEqual(Object.keys(ev), ['v', 't', 'run', 'spec', 'step', 'actor', 'state']);
  assert.equal(validate(ev).ok, true);
});

// Proves: fields.t wins over the clock, and the optional keys follow in contract order.
test('makeEvent keeps t and orders the optional keys', () => {
  const ev = makeEvent({
    links: [{ label: 'Workflow run', url: 'https://github.com/x/y/actions/runs/1' }],
    facts: ['one'], ref: '99', note: 'hello', model: 'model-a',
    step: 8, actor: 'automation', state: 'passed', t: '2026-12-11T10:00:05Z',
  }, STATE, NOW);
  assert.equal(ev.t, '2026-12-11T10:00:05Z');
  assert.deepEqual(Object.keys(ev), [
    'v', 't', 'run', 'spec', 'step', 'actor', 'state', 'model', 'note', 'ref', 'facts', 'links',
  ]);
});

// Proves: only format fields get through. State supplies run and spec. Other keys are ignored.
test('makeEvent ignores non-format keys', () => {
  const ev = makeEvent({
    step: 4, actor: 'agent', state: 'started',
    cwd: '/x/project', session_id: 's-1', agent_id: 'a-1', transcript_path: '/x/project/t.jsonl',
    v: 2, run: 'evil', spec: 'SPEC-999', extra: 'nope',
  }, STATE, NOW);
  assert.deepEqual(Object.keys(ev), ['v', 't', 'run', 'spec', 'step', 'actor', 'state']);
  assert.equal(ev.v, 1);
  assert.equal(ev.run, STATE.run);
  assert.equal(ev.spec, 'SPEC-014');
  assert.doesNotMatch(JSON.stringify(ev), /session_id|cwd|agent_id|transcript|evil|nope/);
});

// Proves: an event that fails validate() gives null (bad step, actor, state or t).
test('makeEvent returns null when the result is not valid', () => {
  assert.equal(makeEvent({ step: 13, actor: 'agent', state: 'started' }, STATE, NOW), null);
  assert.equal(makeEvent({ step: 4, actor: 'robot', state: 'started' }, STATE, NOW), null);
  assert.equal(makeEvent({ step: 4, actor: 'agent', state: 'running' }, STATE, NOW), null);
  assert.equal(makeEvent({ step: 4, actor: 'agent', state: 'started', t: 'yesterday' }, STATE, NOW), null);
  assert.equal(makeEvent({ actor: 'agent', state: 'started' }, STATE, NOW), null);
  assert.equal(makeEvent({ step: 4, actor: 'agent', state: 'started' }, { ...STATE, spec: 'bad' }, NOW), null);
});

// Proves: a note with personal data is dropped, a long note is cut to 80 by character.
test('makeEvent drops personal notes and cuts long ones', () => {
  const base = { step: 6, actor: 'automation', state: 'failed' };
  for (const bad of [HOME_MAC, HOME_LINUX, DRIVE, EMAIL]) {
    const ev = makeEvent({ ...base, note: `failed in ${bad}` }, STATE, NOW);
    assert.ok(ev, 'the event survives');
    assert.equal('note' in ev, false, `note with ${bad.slice(0, 4)} is dropped`);
  }
  const long = makeEvent({ ...base, note: 'n'.repeat(120) }, STATE, NOW);
  assert.equal(long.note, 'n'.repeat(80));
  // 79 letters then two emoji: 81 characters, cut to 80, so one whole emoji is kept.
  const emoji = makeEvent({ ...base, note: `${'a'.repeat(79)}\u{1F600}\u{1F600}` }, STATE, NOW);
  assert.equal(emoji.note, `${'a'.repeat(79)}\u{1F600}`);
  assert.equal(Array.from(emoji.note).length, 80);
  assert.equal(makeEvent({ ...base, note: 'unit failed' }, STATE, NOW).note, 'unit failed');
});

// Proves: facts keep strings only, drop personal ones, cut each to 80, keep 6, and vanish when empty.
test('makeEvent cleans facts', () => {
  const base = { step: 7, actor: 'agent', state: 'bounced' };
  const mixed = makeEvent({
    ...base,
    facts: ['keep me', 42, null, { a: 1 }, `see ${HOME_MAC}`, `mail ${EMAIL}`, 'y'.repeat(100)],
  }, STATE, NOW);
  assert.deepEqual(mixed.facts, ['keep me', 'y'.repeat(80)]);

  const many = makeEvent({ ...base, facts: ['1', '2', '3', '4', '5', '6', '7', '8'] }, STATE, NOW);
  assert.deepEqual(many.facts, ['1', '2', '3', '4', '5', '6']);

  const none = makeEvent({ ...base, facts: [HOME_LINUX, 7] }, STATE, NOW);
  assert.equal('facts' in none, false);
  const empty = makeEvent({ ...base, facts: [] }, STATE, NOW);
  assert.equal('facts' in empty, false);
});

// Proves: links keep only a non-empty label with a clean parseable https:// url, cut labels, max 3.
test('makeEvent cleans links', () => {
  const base = { step: 8, actor: 'automation', state: 'passed' };
  const good = { label: 'Workflow run', url: 'https://github.com/x/y/actions/runs/1' };
  const ev = makeEvent({
    ...base,
    links: [
      good,
      { label: '', url: 'https://example.com/a' },
      { label: 'plain http', url: 'http://example.com/a' },
      { label: 'script', url: 'javascript:alert(1)' },
      { label: 'personal', url: `https://example.com/${HOME_MAC}` },
      { label: 'no host', url: 'https://' },
      { label: 7, url: 'https://example.com/a' },
      'a string',
      null,
      { label: 'L'.repeat(60), url: 'https://example.com/long' },
    ],
  }, STATE, NOW);
  assert.deepEqual(ev.links, [good, { label: 'L'.repeat(40), url: 'https://example.com/long' }]);

  const four = makeEvent({
    ...base,
    links: [1, 2, 3, 4].map((n) => ({ label: `l${n}`, url: `https://example.com/${n}` })),
  }, STATE, NOW);
  assert.equal(four.links.length, 3);
  assert.deepEqual(four.links.map((l) => l.label), ['l1', 'l2', 'l3']);

  const none = makeEvent({ ...base, links: [{ label: 'x', url: 'http://example.com' }] }, STATE, NOW);
  assert.equal('links' in none, false);
});

// ---------- live-log: appendEvent ----------

// Proves: appendEvent writes one JSON line per call, each ending in a newline, and returns true.
test('appendEvent appends one line per call', () => {
  fresh();
  const a = makeEvent({ step: 1, actor: 'human', state: 'passed' }, STATE, NOW);
  const b = makeEvent({ step: 2, actor: 'human', state: 'started' }, STATE, NOW + 1000);
  assert.equal(appendEvent(a), true);
  assert.equal(appendEvent(b), true);
  const text = readFileSync(logFile(), 'utf8');
  assert.ok(text.endsWith('\n'));
  assert.equal(text, `${JSON.stringify(a)}\n${JSON.stringify(b)}\n`);
});

// Proves: a failing write returns false and never throws (the folder path is under a plain file).
test('appendEvent returns false instead of throwing', () => {
  const dir = fresh();
  const blocker = join(dir, 'blocker');
  writeFileSync(blocker, 'x');
  process.env.LIVE_DIR = join(blocker, 'inside');
  const ev = makeEvent({ step: 1, actor: 'human', state: 'passed' }, STATE, NOW);
  let result;
  assert.doesNotThrow(() => { result = appendEvent(ev); });
  assert.equal(result, false);
});

// ---------- live-map: constants and small helpers ----------

// Proves: the agent to step table.
test('AGENT_STEPS maps the three agents to their steps', () => {
  assert.deepEqual(AGENT_STEPS, { builder: 4, 'test-writer': 5, reviewer: 7 });
});

// Proves: only specs/SPEC-NNN*.md is accepted.
test('specArg accepts a spec path under specs/', () => {
  assert.deepEqual(specArg('specs/SPEC-014-due-date.md'), { file: 'specs/SPEC-014-due-date.md', spec: 'SPEC-014' });
  assert.deepEqual(specArg('specs/SPEC-099.md'), { file: 'specs/SPEC-099.md', spec: 'SPEC-099' });
  assert.deepEqual(specArg('specs/SPEC-901-Good-V2.md'), { file: 'specs/SPEC-901-Good-V2.md', spec: 'SPEC-901' });
});

// Proves: traversal, absolute paths, backslashes, wrong ids, wrong extension and missing input are refused.
test('specArg rejects traversal, absolute paths and bad names', () => {
  const bad = [
    'specs/../SPEC-014-x.md',
    'specs/../../etc/SPEC-014-x.md',
    '../specs/SPEC-014-x.md',
    '/x/project/specs/SPEC-014-x.md',
    '/specs/SPEC-014-x.md',
    'specs\\SPEC-014-x.md',
    'specs/sub/SPEC-014-x.md',
    'specs/SPEC-14-x.md',
    'specs/spec-014-x.md',
    'specs/SPEC-014-x.txt',
    'specs/SPEC-014-x.md.txt',
    'specs/SPEC-014..md',
    'specs/SPEC-014-x',
    'SPEC-014-x.md',
    'demo/SPEC-014-x.md',
    'specs/',
    '',
    undefined,
    null,
    42,
  ];
  for (const arg of bad) assert.equal(specArg(arg), null, `should reject ${String(arg)}`);
});

// Proves: the run id is live-YYYYMMDD-HHMM in UTC.
test('runId formats the time in UTC', () => {
  assert.equal(runId(Date.parse('2026-12-11T10:05:59.999Z')), 'live-20261211-1005');
  assert.equal(runId(Date.parse('2026-01-02T03:04:00Z')), 'live-20260102-0304');
  assert.equal(runId(Date.parse('2026-12-31T23:59:00Z')), 'live-20261231-2359');
});

// Proves: parseOwnerRepo trims and accepts only owner/repo.
test('parseOwnerRepo accepts owner/repo and nothing else', () => {
  assert.equal(parseOwnerRepo('some-owner/my.repo_1\n'), 'some-owner/my.repo_1');
  assert.equal(parseOwnerRepo('  a/b  '), 'a/b');
  for (const bad of ['', '\n', 'owner', 'a/b/c', 'a/', '/b', 'a b/c', 'a/b c', 'a/b;rm', 'https://x/y', 'a\\b']) {
    assert.equal(parseOwnerRepo(bad), null, `should reject ${JSON.stringify(bad)}`);
  }
});

// Proves: "." and ".." parts are refused, so the slug cannot walk to another API path.
test('parseOwnerRepo refuses dot and dot-dot parts', () => {
  for (const bad of ['../..', './x', 'x/..', '../x', 'x/.']) {
    assert.equal(parseOwnerRepo(bad), null, `should reject ${JSON.stringify(bad)}`);
  }
  assert.equal(parseOwnerRepo('.github/x.y'), '.github/x.y');
});

// ---------- live-map: when spec-check runs again ----------

// Proves: spec-check runs when step 2 passes, and re-runs only on an edit of an approved spec after a bounce.
test('needsSpecCheck: step 2 passing triggers a check', () => {
  const fields = [{ step: 2, actor: 'human', state: 'passed' }];
  assert.equal(needsSpecCheck(fields, 'a', 'b', { exists: true, qa: 'approved' }, null), true);
  assert.equal(needsSpecCheck(fields, null, 'b', { exists: true, qa: 'approved' }, null), true);
});

test('needsSpecCheck: an edit after a bounce triggers a re-check', () => {
  assert.equal(needsSpecCheck([], 'old', 'new', { exists: true, qa: 'approved' }, 'bounced'), true);
});

test('needsSpecCheck: no re-check without a change, a bounce or approval', () => {
  const approved = { exists: true, qa: 'approved' };
  assert.equal(needsSpecCheck([], 'same', 'same', approved, 'bounced'), false, 'unchanged text');
  assert.equal(needsSpecCheck([], 'old', 'new', approved, 'passed'), false, 'last check passed');
  assert.equal(needsSpecCheck([], 'old', 'new', approved, null), false, 'never checked');
  assert.equal(needsSpecCheck([], 'old', 'new', { exists: true, qa: 'pending' }, 'bounced'), false, 'not approved');
  assert.equal(needsSpecCheck([], null, 'new', approved, 'bounced'), false, 'first look');
  assert.equal(needsSpecCheck([], 'old', null, { exists: false, qa: null }, 'bounced'), false, 'file gone');
});

// ---------- live-map: GitHub polling helpers ----------

// Proves: the runs path filters by event and start time, with ">=" URL-encoded.
test('workflowRunsPath builds the runs query', () => {
  assert.equal(
    workflowRunsPath('o/r', 'checks.yml', 'pull_request', '2026-12-11T09:00:00Z'),
    'repos/o/r/actions/workflows/checks.yml/runs?event=pull_request&created=%3E%3D2026-12-11T09:00:00Z&per_page=10',
  );
  assert.equal(
    workflowRunsPath('o/r', 'deploy.yml', null, '2026-12-11T09:00:00Z'),
    'repos/o/r/actions/workflows/deploy.yml/runs?created=%3E%3D2026-12-11T09:00:00Z&per_page=10',
  );
});

// Proves: runs come oldest first by id, and GitHub's own Pages build runs are skipped.
test('newRuns sorts by id and skips Pages build runs', () => {
  const body = { workflow_runs: [
    { id: 30, name: 'deploy' },
    { id: 10, name: 'deploy' },
    { id: 20, name: 'pages build and deployment' },
    null,
  ] };
  assert.deepEqual(newRuns(body).map((r) => r.id), [10, 30]);
  assert.deepEqual(newRuns({}), []);
  assert.deepEqual(newRuns(null), []);
});

// Proves: 403, 429 and "rate limit" text count as a rate refusal; other errors and look-alike numbers do not.
test('isRateLimited spots 403, 429 and rate-limit text only', () => {
  assert.equal(isRateLimited('HTTP 403: API rate limit exceeded'), true);
  assert.equal(isRateLimited('gh: HTTP 429 Too Many Requests'), true);
  assert.equal(isRateLimited('GraphQL: API rate limit exceeded for user'), true);
  assert.equal(isRateLimited('HTTP 404: Not Found'), false);
  assert.equal(isRateLimited('run 14035 failed'), false);
  assert.equal(isRateLimited(undefined), false);
});

// ---------- live-map: specEvents (steps 1 to 2) ----------

const NO_FILE = { exists: false, qa: null };

// Proves: the file appearing passes step 1 and starts step 2.
test('specEvents: file appears without approval', () => {
  const want = [
    { step: 1, actor: 'human', state: 'passed' },
    { step: 2, actor: 'human', state: 'started' },
  ];
  assert.deepEqual(specEvents(null, { exists: true, qa: null }), want);
  assert.deepEqual(specEvents(NO_FILE, { exists: true, qa: null }), want);
  assert.deepEqual(specEvents(NO_FILE, { exists: true, qa: 'pending' }), want);
});

// Proves: a file that appears already approved also passes step 2.
test('specEvents: file appears already approved', () => {
  assert.deepEqual(specEvents(null, { exists: true, qa: 'approved' }), [
    { step: 1, actor: 'human', state: 'passed' },
    { step: 2, actor: 'human', state: 'started' },
    { step: 2, actor: 'human', state: 'passed' },
  ]);
});

// Proves: the QA flip to approved passes step 2, from any other QA value.
test('specEvents: QA flips to approved', () => {
  const want = [{ step: 2, actor: 'human', state: 'passed' }];
  assert.deepEqual(specEvents({ exists: true, qa: null }, { exists: true, qa: 'approved' }), want);
  assert.deepEqual(specEvents({ exists: true, qa: 'pending' }, { exists: true, qa: 'approved' }), want);
});

// Proves: no change, a QA move away from approved, a deleted file and an absent file give nothing.
test('specEvents: otherwise nothing', () => {
  assert.deepEqual(specEvents({ exists: true, qa: 'approved' }, { exists: true, qa: 'approved' }), []);
  assert.deepEqual(specEvents({ exists: true, qa: null }, { exists: true, qa: null }), []);
  assert.deepEqual(specEvents({ exists: true, qa: 'approved' }, { exists: true, qa: 'pending' }), []);
  assert.deepEqual(specEvents({ exists: true, qa: 'approved' }, { exists: true, qa: null }), []);
  assert.deepEqual(specEvents({ exists: true, qa: 'approved' }, NO_FILE), []);
  assert.deepEqual(specEvents({ exists: true, qa: null }, NO_FILE), []);
  assert.deepEqual(specEvents(null, NO_FILE), []);
  assert.deepEqual(specEvents(NO_FILE, NO_FILE), []);
});

// ---------- live-map: specCheckEvents (step 3) ----------

// Proves: exit 0 passes step 3 with no facts.
test('specCheckEvents: exit 0 passes', () => {
  assert.deepEqual(specCheckEvents(0, 'PASS  specs/x.md  template: ok\nspec-check: all checks passed\n'), [
    { step: 3, actor: 'automation', state: 'passed' },
  ]);
});

// Proves: a non-zero exit bounces with the unique failed check names, in order, from FAIL lines only.
test('specCheckEvents: failure lists unique failed check names in order', () => {
  const out = [
    'PASS  specs/SPEC-014-x.md  template: ok',
    'FAIL  specs/SPEC-014-x.md  risk-low: risk is not low',
    'FAIL  specs/SPEC-014-x.md  criteria-ids: missing ids',
    'FAIL  specs/SPEC-015-y.md  risk-low: risk is not low',
    'PASS  specs/SPEC-014-x.md  signal: ok',
    'spec-check: 3 check(s) failed',
  ].join('\n');
  assert.deepEqual(specCheckEvents(1, out), [{
    step: 3, actor: 'automation', state: 'bounced', facts: ['failed: risk-low', 'failed: criteria-ids'],
  }]);
});

// Proves: a failure with no FAIL lines still bounces, with the fallback fact.
test('specCheckEvents: failure without FAIL lines gets the fallback fact', () => {
  const want = [{ step: 3, actor: 'automation', state: 'bounced', facts: ['spec check failed'] }];
  assert.deepEqual(specCheckEvents(1, ''), want);
  assert.deepEqual(specCheckEvents(2, 'something else went wrong\n'), want);
  assert.deepEqual(specCheckEvents(1, 'PASS  specs/x.md  template: ok\n'), want);
});

// ---------- live-map: verdict and fixLines ----------

// Proves: the verdict reads the first non-blank line, ignores markdown decoration and case.
test('verdict reads approved and changes variants', () => {
  assert.equal(verdict('Approved'), 'approved');
  assert.equal(verdict('approved'), 'approved');
  assert.equal(verdict('APPROVED'), 'approved');
  assert.equal(verdict('**Approved**'), 'approved');
  assert.equal(verdict('## Approved.'), 'approved');
  assert.equal(verdict('> _Approved_'), 'approved');
  assert.equal(verdict('\n\n  Approved  \nmore text'), 'approved');
  assert.equal(verdict('Changes needed'), 'changes');
  assert.equal(verdict('Changes needed:'), 'changes');
  assert.equal(verdict('**Changes needed:**'), 'changes');
  assert.equal(verdict('changes needed'), 'changes');
  assert.equal(verdict('CHANGES NEEDED.\n1. fix it'), 'changes');
});

// Proves: anything else, a verdict on a later line, an empty text or a non-string gives null.
test('verdict returns null when there is no verdict line', () => {
  assert.equal(verdict('Approved with notes'), null);
  assert.equal(verdict('Not approved'), null);
  assert.equal(verdict('Looks fine to me'), null);
  assert.equal(verdict('Looks fine\nApproved'), null);
  assert.equal(verdict(''), null);
  assert.equal(verdict('   \n \n'), null);
  assert.equal(verdict(undefined), null);
  assert.equal(verdict(null), null);
  assert.equal(verdict(42), null);
  assert.equal(verdict({ text: 'Approved' }), null);
});

// Proves: fixLines takes numbered items, both "1." and "1)", trimmed, cut to 80, at most 3.
test('fixLines takes up to three numbered items', () => {
  const text = [
    'Changes needed',
    '',
    '1. First thing',
    '  2) Second thing   ',
    'not numbered',
    '3. Third thing',
    '4. Fourth thing',
  ].join('\n');
  assert.deepEqual(fixLines(text), ['First thing', 'Second thing', 'Third thing']);
  assert.deepEqual(fixLines(`1. ${'z'.repeat(100)}`), ['z'.repeat(80)]);
  assert.deepEqual(fixLines('Changes needed\nno list here'), []);
});

// ---------- live-map: hookEvents ----------

// A readFile stub that must not be called.
const NO_READ = () => { throw new Error('readFile should not be called'); };

// Proves: SubagentStart for each known agent starts its step, and nothing else is added.
test('hookEvents: SubagentStart starts the agent step', () => {
  for (const [agent, step] of [['builder', 4], ['test-writer', 5], ['reviewer', 7]]) {
    assert.deepEqual(
      hookEvents({ hook_event_name: 'SubagentStart', agent_type: agent }, NO_READ),
      [{ step, actor: 'agent', state: 'started' }],
    );
  }
});

// Proves: SubagentStart and SubagentStop for any other agent give nothing.
test('hookEvents: unknown agents are ignored', () => {
  for (const name of ['SubagentStart', 'SubagentStop']) {
    assert.deepEqual(hookEvents({ hook_event_name: name, agent_type: 'Explore' }, NO_READ), []);
    assert.deepEqual(hookEvents({ hook_event_name: name, agent_type: 'general-purpose' }, NO_READ), []);
    assert.deepEqual(hookEvents({ hook_event_name: name }, NO_READ), []);
  }
});

// Proves: an async launch starts the step and carries the model. Both tool names work.
test('hookEvents: async_launched PostToolUse starts the step with the model', () => {
  for (const tool of ['Agent', 'Task']) {
    assert.deepEqual(hookEvents({
      hook_event_name: 'PostToolUse',
      tool_name: tool,
      tool_input: { subagent_type: 'builder' },
      tool_response: { status: 'async_launched', agentId: 'a-1', resolvedModel: 'model-a' },
    }, NO_READ), [{ step: 4, actor: 'agent', state: 'started', model: 'model-a' }]);
  }
  assert.deepEqual(hookEvents({
    hook_event_name: 'PostToolUse',
    tool_name: 'Agent',
    tool_input: { subagent_type: 'test-writer' },
    tool_response: { status: 'async_launched', resolvedModel: 'model-b' },
  }, NO_READ), [{ step: 5, actor: 'agent', state: 'started', model: 'model-b' }]);
});

// Proves: the model key is left out when resolvedModel is missing, empty or not a string.
test('hookEvents: no model key without a usable resolvedModel', () => {
  for (const response of [
    { status: 'async_launched' },
    { status: 'async_launched', resolvedModel: '' },
    { status: 'async_launched', resolvedModel: 7 },
    { status: 'async_launched', resolvedModel: null },
  ]) {
    const out = hookEvents({
      hook_event_name: 'PostToolUse',
      tool_name: 'Agent',
      tool_input: { subagent_type: 'reviewer' },
      tool_response: response,
    }, NO_READ);
    assert.deepEqual(out, [{ step: 7, actor: 'agent', state: 'started' }]);
    assert.equal('model' in out[0], false);
  }
});

// Proves: any status other than async_launched, other tools and other agents give nothing.
test('hookEvents: a completed Agent call and other PostToolUse calls give nothing', () => {
  const ok = { tool_name: 'Agent', tool_input: { subagent_type: 'builder' } };
  const post = (extra) => hookEvents({ hook_event_name: 'PostToolUse', ...ok, ...extra }, NO_READ);
  assert.deepEqual(post({ tool_response: { status: 'completed', resolvedModel: 'model-a' } }), []);
  assert.deepEqual(post({ tool_response: { resolvedModel: 'model-a' } }), []);
  assert.deepEqual(post({ tool_response: {} }), []);
  assert.deepEqual(post({ tool_response: undefined }), []);
  assert.deepEqual(post({ tool_name: 'Bash', tool_response: { status: 'async_launched' } }), []);
  assert.deepEqual(post({ tool_input: { subagent_type: 'Explore' }, tool_response: { status: 'async_launched' } }), []);
  assert.deepEqual(post({ tool_input: {}, tool_response: { status: 'async_launched' } }), []);
  assert.deepEqual(post({ tool_input: undefined, tool_response: { status: 'async_launched' } }), []);
});

// Proves: the duplicate start (hook plus launch call) gives two "started" field sets for the same step.
// The page ignores the repeat; see the reduce case below.
test('hookEvents: SubagentStart then async launch both start the same step', () => {
  const a = hookEvents({ hook_event_name: 'SubagentStart', agent_type: 'builder' }, NO_READ);
  const b = hookEvents({
    hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_input: { subagent_type: 'builder' },
    tool_response: { status: 'async_launched', resolvedModel: 'model-a' },
  }, NO_READ);
  assert.equal(a[0].step, 4);
  assert.equal(b[0].step, 4);
  assert.equal(a[0].state, 'started');
  assert.equal(b[0].state, 'started');
});

// Proves: builder and test-writer stops pass their step. No reader is needed.
test('hookEvents: SubagentStop passes builder and test-writer', () => {
  assert.deepEqual(
    hookEvents({ hook_event_name: 'SubagentStop', agent_type: 'builder', last_assistant_message: 'Done' }, NO_READ),
    [{ step: 4, actor: 'agent', state: 'passed' }],
  );
  assert.deepEqual(
    hookEvents({ hook_event_name: 'SubagentStop', agent_type: 'test-writer', last_assistant_message: 'Done' }, NO_READ),
    [{ step: 5, actor: 'agent', state: 'passed' }],
  );
});

const stopReviewer = (message, extra = {}) => ({
  hook_event_name: 'SubagentStop', agent_type: 'reviewer', last_assistant_message: message, ...extra,
});

// Proves: an Approved first line passes step 7, and the transcript is not read.
test('hookEvents: reviewer Approved passes step 7', () => {
  assert.deepEqual(hookEvents(stopReviewer('**Approved**\nAll good.', { agent_transcript_path: '/x/project/t.jsonl' }), NO_READ), [
    { step: 7, actor: 'agent', state: 'passed', facts: ['verdict: Approved'] },
  ]);
  assert.deepEqual(hookEvents(stopReviewer('approved'), NO_READ), [
    { step: 7, actor: 'agent', state: 'passed', facts: ['verdict: Approved'] },
  ]);
});

// Proves: Changes needed bounces step 7 with the verdict fact then up to three numbered fixes.
test('hookEvents: reviewer Changes needed bounces step 7 with fixes', () => {
  const message = 'Changes needed:\n1. Fix the label\n2. Add a test\n3. Rename it\n4. Too many';
  assert.deepEqual(hookEvents(stopReviewer(message), NO_READ), [{
    step: 7, actor: 'agent', state: 'bounced',
    facts: ['verdict: Changes needed', 'Fix the label', 'Add a test', 'Rename it'],
  }]);
  assert.deepEqual(hookEvents(stopReviewer('changes needed'), NO_READ), [
    { step: 7, actor: 'agent', state: 'bounced', facts: ['verdict: Changes needed'] },
  ]);
});

// Proves: no verdict and no transcript path means needs-person.
test('hookEvents: reviewer without a verdict needs a person', () => {
  const want = [{ step: 7, actor: 'agent', state: 'needs-person', facts: ['verdict line not found'] }];
  assert.deepEqual(hookEvents(stopReviewer('I looked at it and it seems fine.'), NO_READ), want);
  assert.deepEqual(hookEvents(stopReviewer(''), NO_READ), want);
  assert.deepEqual(hookEvents({ hook_event_name: 'SubagentStop', agent_type: 'reviewer' }, NO_READ), want);
});

// Proves: with no usable message, the last SubagentHandback in the transcript decides (approved wins
// over an earlier "Changes needed").
test('hookEvents: transcript fallback uses the last SubagentHandback (approved)', () => {
  const path = '/x/project/transcript.jsonl';
  const seen = [];
  const readFile = (p) => {
    seen.push(p);
    return readFileSync(join(FIXTURES, 'transcript-approved.jsonl'), 'utf8');
  };
  assert.deepEqual(hookEvents(stopReviewer('Done.', { agent_transcript_path: path }), readFile), [
    { step: 7, actor: 'agent', state: 'passed', facts: ['verdict: Approved'] },
  ]);
  assert.deepEqual(seen, [path]);
});

// Proves: the fallback also feeds fixLines from the handback text (Changes needed wins over an
// earlier "Approved"; the fourth item is cut).
test('hookEvents: transcript fallback uses the last SubagentHandback (changes)', () => {
  const readFile = () => readFileSync(join(FIXTURES, 'transcript-changes.jsonl'), 'utf8');
  assert.deepEqual(hookEvents(stopReviewer(undefined, { agent_transcript_path: '/x/project/t.jsonl' }), readFile), [{
    step: 7, actor: 'agent', state: 'bounced',
    facts: [
      'verdict: Changes needed',
      'Add an aria-label to the due date input',
      'Cover the empty date case in a test',
      'Rename the helper to match the spec',
    ],
  }]);
});

// Proves: the handback is found at any depth, not just in the shape of the fixture files.
test('hookEvents: transcript fallback finds a handback at any depth', () => {
  const deep = JSON.stringify({ a: [{ b: { c: [{ name: 'SubagentHandback', input: { message: 'Approved' } }] } }] });
  assert.deepEqual(hookEvents(stopReviewer('', { agent_transcript_path: '/x/project/t.jsonl' }), () => deep), [
    { step: 7, actor: 'agent', state: 'passed', facts: ['verdict: Approved'] },
  ]);
});

// Proves: an unreadable transcript, a missing handback, a handback without a message and a
// verdict-less handback all keep the verdict null, and nothing throws.
test('hookEvents: unusable transcript leaves the reviewer needing a person', () => {
  const want = [{ step: 7, actor: 'agent', state: 'needs-person', facts: ['verdict line not found'] }];
  const withPath = stopReviewer('Done.', { agent_transcript_path: '/x/project/t.jsonl' });
  assert.deepEqual(hookEvents(withPath, () => { throw new Error('ENOENT'); }), want);
  assert.deepEqual(hookEvents(withPath, () => readFileSync(join(FIXTURES, 'transcript-no-handback.jsonl'), 'utf8')), want);
  assert.deepEqual(hookEvents(withPath, () => 'this is not json\n{broken'), want);
  assert.deepEqual(hookEvents(withPath, () => ''), want);
  const unclear = JSON.stringify({ name: 'SubagentHandback', input: { message: 'Looks fine to me' } });
  assert.deepEqual(hookEvents(withPath, () => unclear), want);
  // Path is not a string: the reader is never called.
  assert.deepEqual(hookEvents(stopReviewer('Done.', { agent_transcript_path: 12 }), NO_READ), want);
});

// Proves: other events and bad input give an empty list and never throw.
test('hookEvents never throws and ignores other events', () => {
  for (const payload of [
    undefined, null, 'text', 42, [], {}, { hook_event_name: 'UserPromptSubmit' },
    { hook_event_name: 'PostToolUse' }, { hook_event_name: 'SubagentStart', agent_type: 7 },
    { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_input: null, tool_response: null },
  ]) {
    let out;
    assert.doesNotThrow(() => { out = hookEvents(payload, NO_READ); }, `payload ${JSON.stringify(payload)}`);
    assert.deepEqual(out, []);
  }
});

// Proves: a missing reader does not make the reviewer path throw.
test('hookEvents does not throw when the reader is missing', () => {
  let out;
  assert.doesNotThrow(() => {
    out = hookEvents(stopReviewer('Done.', { agent_transcript_path: '/x/project/t.jsonl' }), undefined);
  });
  assert.equal(out[0].state, 'needs-person');
});

// Proves: paths and ids from the payload never reach the fields, for every event kind.
test('hookEvents never copies cwd, paths or ids', () => {
  const noise = {
    cwd: '/x/project', transcript_path: '/x/project/main.jsonl', session_id: 'sess-123', agent_id: 'agent-456',
    agent_transcript_path: '/x/project/agent.jsonl',
  };
  const readFile = () => JSON.stringify({ name: 'SubagentHandback', input: { message: 'Approved' } });
  const payloads = [
    { hook_event_name: 'SubagentStart', agent_type: 'builder', ...noise },
    { hook_event_name: 'SubagentStop', agent_type: 'test-writer', ...noise },
    { hook_event_name: 'SubagentStop', agent_type: 'reviewer', last_assistant_message: 'Done.', ...noise },
    {
      hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_input: { subagent_type: 'builder' },
      tool_response: { status: 'async_launched', agentId: 'agent-456', resolvedModel: 'model-a' }, ...noise,
    },
  ];
  for (const p of payloads) {
    const out = hookEvents(p, readFile);
    assert.equal(out.length, 1);
    const text = JSON.stringify(out);
    assert.doesNotMatch(text, /x\/project|sess-123|agent-456|cwd|session_id|agent_id|transcript/);
  }
});

// ---------- live-map: runEvents (steps 8 and 9) ----------

const RUN = {
  id: 123456, status: 'in_progress', conclusion: null,
  created_at: '2026-12-11T10:00:00Z', run_started_at: '2026-12-11T10:00:02Z', updated_at: '2026-12-11T10:00:40Z',
  html_url: 'https://github.com/x/y/actions/runs/123456',
};
const tail = { actor: 'automation', ref: '123456', links: [{ label: 'Workflow run', url: RUN.html_url }] };

// Proves: first sight of a running run gives one started event at run_started_at.
test('runEvents: first sight of a running run', () => {
  assert.deepEqual(runEvents(null, RUN, 8), [{ step: 8, state: 'started', t: '2026-12-11T10:00:02Z', ...tail }]);
  assert.deepEqual(runEvents(null, { ...RUN, status: 'queued' }, 9), [
    { step: 9, state: 'started', t: '2026-12-11T10:00:02Z', ...tail },
  ]);
});

// Proves: started falls back to created_at when run_started_at is missing.
test('runEvents: started falls back to created_at', () => {
  const run = { ...RUN, run_started_at: null };
  assert.equal(runEvents(null, run, 8)[0].t, '2026-12-11T10:00:00Z');
  delete run.run_started_at;
  assert.equal(runEvents(null, run, 8)[0].t, '2026-12-11T10:00:00Z');
});

// Proves: first sight of an already completed run gives started then the end, at updated_at.
test('runEvents: first sight of a completed run gives start and end', () => {
  const done = { ...RUN, status: 'completed', conclusion: 'success' };
  assert.deepEqual(runEvents(null, done, 8), [
    { step: 8, state: 'started', t: '2026-12-11T10:00:02Z', ...tail },
    { step: 8, state: 'passed', t: '2026-12-11T10:00:40Z', ...tail },
  ]);
});

// Proves: a transition to completed gives only the end; success passes, anything else fails.
test('runEvents: transition to completed gives the end only', () => {
  for (const prev of [{ status: 'queued' }, { status: 'in_progress' }]) {
    assert.deepEqual(
      runEvents(prev, { ...RUN, status: 'completed', conclusion: 'success' }, 9),
      [{ step: 9, state: 'passed', t: '2026-12-11T10:00:40Z', ...tail }],
    );
    for (const conclusion of ['failure', 'cancelled', 'timed_out', 'skipped', null]) {
      const out = runEvents(prev, { ...RUN, status: 'completed', conclusion }, 9);
      assert.equal(out.length, 1);
      assert.equal(out[0].state, 'failed', `conclusion ${conclusion}`);
    }
  }
});

// Proves: no change gives nothing, and a completed run is never reported twice.
test('runEvents: no change gives nothing', () => {
  assert.deepEqual(runEvents({ status: 'in_progress' }, RUN, 8), []);
  assert.deepEqual(runEvents({ status: 'queued' }, { ...RUN, status: 'in_progress' }, 8), []);
  const done = { ...RUN, status: 'completed', conclusion: 'success' };
  assert.deepEqual(runEvents({ status: 'completed' }, done, 8), []);
});

// Proves: ref is the run id as a string, and every event has the Workflow run link.
test('runEvents: ref is a string and the link is the run url', () => {
  const [ev] = runEvents(null, RUN, 8);
  assert.equal(ev.ref, '123456');
  assert.equal(typeof ev.ref, 'string');
  assert.deepEqual(ev.links, [{ label: 'Workflow run', url: 'https://github.com/x/y/actions/runs/123456' }]);
  assert.equal(ev.actor, 'automation');
});

// ---------- live-map: failedStepFact ----------

// Proves: the first failed step across jobs in order is named.
test('failedStepFact names the first failed step', () => {
  const jobs = {
    jobs: [
      { name: 'a', steps: [{ name: 'Checkout', conclusion: 'success' }, { name: 'Setup', conclusion: 'success' }] },
      {
        name: 'b',
        steps: [{ name: 'Lint', conclusion: 'success' }, { name: 'Unit tests', conclusion: 'failure' }, { name: 'Audit', conclusion: 'failure' }],
      },
      { name: 'c', steps: [{ name: 'Later', conclusion: 'failure' }] },
    ],
  };
  assert.equal(failedStepFact(jobs), 'failed at: Unit tests');
});

// Proves: no failed step gives null (cancelled and skipped are not failures).
test('failedStepFact returns null when nothing failed', () => {
  assert.equal(failedStepFact({ jobs: [] }), null);
  assert.equal(failedStepFact({ jobs: [{ name: 'a', steps: [] }] }), null);
  assert.equal(failedStepFact({
    jobs: [{ name: 'a', steps: [{ name: 'x', conclusion: 'success' }, { name: 'y', conclusion: 'cancelled' }, { name: 'z', conclusion: 'skipped' }] }],
  }), null);
});

// ---------- live-map: checksEvents (step 6) ----------

// Proves: all passing gives one passed field set with a fact per check and no note.
test('checksEvents: all pass', () => {
  const out = checksEvents([
    { name: 'lint', ok: true }, { name: 'unit', ok: true }, { name: 'audit', ok: true }, { name: 'criteria gate', ok: true },
  ]);
  assert.deepEqual(out, {
    step: 6, actor: 'automation', state: 'passed',
    facts: ['lint: passed', 'unit: passed', 'audit: passed', 'criteria gate: passed'],
  });
  assert.equal('note' in out, false);
});

// Proves: a failure gives failed, every fact in order, and a note naming the first failed check.
test('checksEvents: failure names the first failed check', () => {
  const out = checksEvents([
    { name: 'lint', ok: true }, { name: 'unit', ok: false }, { name: 'audit', ok: true }, { name: 'criteria gate', ok: false },
  ]);
  assert.deepEqual(out, {
    step: 6, actor: 'automation', state: 'failed',
    facts: ['lint: passed', 'unit: failed', 'audit: passed', 'criteria gate: failed'],
    note: 'unit failed',
  });
});

// ---------- end to end: writer output through parseLog and reduce ----------

// Turn field sets into a log text through makeEvent, one line per set, at the given seconds.
function logText(items) {
  return items
    .map(([fields, s]) => {
      const ev = makeEvent({ ...fields, t: at(s) }, STATE, NOW);
      assert.ok(ev, `makeEvent gave null for ${JSON.stringify(fields)}`);
      return JSON.stringify(ev);
    })
    .join('\n');
}

const hook = (payload) => hookEvents(payload, NO_READ);
const start = (agent) => ({ hook_event_name: 'SubagentStart', agent_type: agent });
const stop = (agent) => ({ hook_event_name: 'SubagentStop', agent_type: agent, last_assistant_message: 'ok' });

// Proves: a step 6 failure then a builder restart lights the way back to step 4, with try 2.
test('end to end: 6 failed then 4 started lights the fix edge', () => {
  const items = [
    [hook(start('builder'))[0], 0],
    [hook(start('test-writer'))[0], 1],
    [hook(stop('builder'))[0], 10],
    [hook(stop('test-writer'))[0], 11],
    [{ step: 6, actor: 'automation', state: 'started' }, 12],
    [checksEvents([{ name: 'lint', ok: true }, { name: 'unit', ok: false }]), 20],
    [hook(start('builder'))[0], 30],
  ];
  const { events, skipped } = parseLog(logText(items));
  assert.equal(skipped, 0);
  const r = reduce(events, NOW + 40_000);
  assert.equal(r.run, STATE.run);
  assert.equal(r.steps[6].state, 'failed');
  assert.equal(r.steps[6].note, 'unit failed');
  assert.equal(r.edges['6-fix'], true);
  assert.equal(r.edges['fix-4'], true);
  assert.equal(r.fixLit, true);
  assert.equal(r.steps[4].state, 'running');
  assert.equal(r.steps[4].attempt, 2);
});

// Proves: builder and test agent starts close together are both running.
test('end to end: 4 and 5 started together are both running', () => {
  const items = [[hook(start('builder'))[0], 0], [hook(start('test-writer'))[0], 0.5]];
  const r = reduce(parseLog(logText(items)).events, NOW + 5000);
  assert.equal(r.steps[4].state, 'running');
  assert.equal(r.steps[5].state, 'running');
  assert.equal(r.edges['fix-4'], false);
});

// Proves: the duplicate step 4 start (hook then async launch) is one try, not try 2, and the
// launch call's model reaches the badge.
test('end to end: a duplicate step 4 start does not show try 2', () => {
  const launch = {
    hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_input: { subagent_type: 'builder' },
    tool_response: { status: 'async_launched', resolvedModel: 'model-a' },
  };
  const items = [[hook(start('builder'))[0], 0], [hook(launch)[0], 0.4]];
  const r = reduce(parseLog(logText(items)).events, NOW + 5000);
  assert.equal(r.steps[4].state, 'running');
  assert.equal(r.steps[4].attempt, 1);
  assert.equal(r.steps[4].model, 'model-a');
  assert.equal(r.edges['fix-4'], false);
});

// Proves: every mapping row produces lines that the page's own parser accepts (none skipped).
test('end to end: every source row parses with nothing skipped', () => {
  const run = { ...RUN, status: 'completed', conclusion: 'failure' };
  const items = [
    ...specEvents(null, { exists: true, qa: 'approved' }).map((f, i) => [f, i]),
    ...specCheckEvents(1, 'FAIL  specs/x.md  risk-low: no\n').map((f) => [f, 4]),
    ...specCheckEvents(0, '').map((f) => [f, 5]),
    ...hook(start('reviewer')).map((f) => [f, 6]),
    ...hookEvents(stopReviewer('Changes needed\n1. Fix it'), NO_READ).map((f) => [f, 7]),
    ...runEvents(null, run, 8).map((f) => [{ ...f, facts: [failedStepFact({ jobs: [{ steps: [{ name: 'Unit tests', conclusion: 'failure' }] }] })] }, 8]),
    ...runEvents(null, { ...run, conclusion: 'success' }, 9).map((f) => [f, 9]),
  ];
  const text = logText(items);
  const { events, skipped } = parseLog(text);
  assert.equal(skipped, 0);
  assert.equal(events.length, items.length);
  assert.equal(PERSONAL_PATTERNS.some((p) => p.test(text)), false);
});

// ---------- live-hook CLI ----------

// Run the hook with the given stdin. LIVE_DIR points at `dir`. Returns the spawn result.
function runHook(dir, input) {
  return spawnSync(process.execPath, [HOOK], {
    input, encoding: 'utf8', timeout: 15_000, env: { ...process.env, LIVE_DIR: dir },
  });
}

// Write a valid state file into dir (plain JSON, not through the module).
function putState(dir, overrides = {}) {
  writeFileSync(join(dir, 'live-state.json'), JSON.stringify({
    ...STATE, startMs: Date.now(), expiresMs: Date.now() + HOUR, ...overrides,
  }));
}

const START_BUILDER = JSON.stringify({ hook_event_name: 'SubagentStart', agent_type: 'builder' });

// Proves: with no state file the hook exits 0, prints nothing and creates no log.
test('live-hook with no state exits 0 and writes nothing', () => {
  const dir = fresh();
  const r = runHook(dir, START_BUILDER);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.deepEqual(readdirSync(dir), []);
});

// Proves: expired and corrupt state behave like no state.
test('live-hook with expired or corrupt state exits 0 and writes nothing', () => {
  const dir = fresh();
  putState(dir, { expiresMs: Date.now() - 1000 });
  let r = runHook(dir, START_BUILDER);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.equal(existsSync(join(dir, 'live.jsonl')), false);

  writeFileSync(join(dir, 'live-state.json'), '{not json');
  r = runHook(dir, START_BUILDER);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  assert.equal(existsSync(join(dir, 'live.jsonl')), false);
});

// Proves: with a valid state, a start payload appends exactly one valid event with only format keys.
test('live-hook with valid state appends the expected line', () => {
  const dir = fresh();
  putState(dir);
  const before = Date.now();
  const r = runHook(dir, JSON.stringify({
    hook_event_name: 'SubagentStart', agent_type: 'builder',
    cwd: '/x/project', session_id: 'sess-123', agent_id: 'agent-456', transcript_path: '/x/project/t.jsonl',
  }));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  const lines = readLines(join(dir, 'live.jsonl'));
  assert.equal(lines.length, 1);
  const [ev] = lines;
  assert.deepEqual(Object.keys(ev), ['v', 't', 'run', 'spec', 'step', 'actor', 'state']);
  assert.equal(ev.v, 1);
  assert.equal(ev.run, STATE.run);
  assert.equal(ev.spec, 'SPEC-014');
  assert.equal(ev.step, 4);
  assert.equal(ev.actor, 'agent');
  assert.equal(ev.state, 'started');
  assert.equal(validate(ev).ok, true);
  assert.ok(Date.parse(ev.t) >= before - 1000, 't is the current time');
  assert.doesNotMatch(readFileSync(join(dir, 'live.jsonl'), 'utf8'), /sess-123|agent-456|x\/project|cwd/);
});

// Proves: several calls append, in order.
test('live-hook appends one line per call', () => {
  const dir = fresh();
  putState(dir);
  runHook(dir, JSON.stringify({ hook_event_name: 'SubagentStart', agent_type: 'builder' }));
  runHook(dir, JSON.stringify({ hook_event_name: 'SubagentStart', agent_type: 'test-writer' }));
  runHook(dir, JSON.stringify({ hook_event_name: 'SubagentStop', agent_type: 'builder' }));
  const lines = readLines(join(dir, 'live.jsonl'));
  assert.deepEqual(lines.map((l) => [l.step, l.state]), [[4, 'started'], [5, 'started'], [4, 'passed']]);
});

// Proves: the async launch carries the model onto the event.
test('live-hook writes the model from an async launch', () => {
  const dir = fresh();
  putState(dir);
  const r = runHook(dir, JSON.stringify({
    hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_input: { subagent_type: 'test-writer' },
    tool_response: { status: 'async_launched', resolvedModel: 'model-b' },
  }));
  assert.equal(r.status, 0);
  const [ev] = readLines(join(dir, 'live.jsonl'));
  assert.equal(ev.step, 5);
  assert.equal(ev.model, 'model-b');
});

// Proves: events for other agents and other hook events write nothing.
test('live-hook ignores unrelated events', () => {
  const dir = fresh();
  putState(dir);
  for (const payload of [
    { hook_event_name: 'SubagentStart', agent_type: 'Explore' },
    { hook_event_name: 'UserPromptSubmit' },
    { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_input: { subagent_type: 'builder' }, tool_response: { status: 'completed' } },
  ]) {
    const r = runHook(dir, JSON.stringify(payload));
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
  }
  assert.equal(existsSync(join(dir, 'live.jsonl')), false);
});

// Proves: the reviewer verdict is read from the real transcript file, and personal text in a fix
// line is dropped by the writer (the event still lands).
test('live-hook reads the transcript fallback and drops personal facts', () => {
  const dir = fresh();
  putState(dir);
  const r = runHook(dir, JSON.stringify({
    hook_event_name: 'SubagentStop', agent_type: 'reviewer', last_assistant_message: 'Done.',
    agent_transcript_path: join(FIXTURES, 'transcript-changes.jsonl'),
  }));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
  const [ev] = readLines(join(dir, 'live.jsonl'));
  assert.equal(ev.step, 7);
  assert.equal(ev.state, 'bounced');
  assert.equal(ev.facts[0], 'verdict: Changes needed');
  assert.equal(ev.facts.length, 4);

  const dir2 = fresh();
  putState(dir2);
  runHook(dir2, JSON.stringify({
    hook_event_name: 'SubagentStop', agent_type: 'reviewer',
    last_assistant_message: `Changes needed\n1. Edit ${HOME_MAC}\n2. Add a test`,
  }));
  const [ev2] = readLines(join(dir2, 'live.jsonl'));
  assert.deepEqual(ev2.facts, ['verdict: Changes needed', 'Add a test']);
  assert.doesNotMatch(readFileSync(join(dir2, 'live.jsonl'), 'utf8'), /someone/);
});

// Proves: bad stdin never fails the hook, never prints, and never writes.
test('live-hook with malformed stdin exits 0 with empty stdout', () => {
  const dir = fresh();
  putState(dir);
  for (const input of ['', 'not json', '{', '[]', 'null', '42', '"text"', '{"hook_event_name":', '\u0000\u0001']) {
    const r = runHook(dir, input);
    assert.equal(r.status, 0, `exit for ${JSON.stringify(input)}`);
    assert.equal(r.stdout, '', `stdout for ${JSON.stringify(input)}`);
  }
  assert.equal(existsSync(join(dir, 'live.jsonl')), false);
});

// Proves: the hook survives a log folder it cannot write to (exit 0, no stdout).
test('live-hook exits 0 when it cannot write the log', () => {
  const dir = fresh();
  putState(dir);
  // Make live.jsonl a folder so the append fails.
  mkdirSync(join(dir, 'live.jsonl'));
  const r = runHook(dir, START_BUILDER);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});

// ---------- live CLI (bad arguments only) ----------

// Run live.mjs with a bad argument list. LIVE_DIR is a temp folder.
function runLive(dir, args) {
  return spawnSync(process.execPath, [LIVE, ...args], {
    encoding: 'utf8', timeout: 15_000, env: { ...process.env, LIVE_DIR: dir },
  });
}

// Proves: a bad or missing argument exits 1 with a usage message and touches no file, not even
// an existing live.jsonl (it is not renamed) and no state file is written.
test('live.mjs with a bad argument exits 1 and touches nothing', () => {
  const dir = fresh();
  writeFileSync(join(dir, 'live.jsonl'), 'existing\n');
  const bads = [
    [],
    [''],
    ['SPEC-014'],
    ['specs/../SPEC-014-x.md'],
    ['/x/project/specs/SPEC-014-x.md'],
    ['specs\\SPEC-014-x.md'],
    ['specs/SPEC-14-x.md'],
    ['specs/SPEC-014-x.txt'],
  ];
  for (const args of bads) {
    const r = runLive(dir, args);
    assert.equal(r.status, 1, `exit for ${JSON.stringify(args)}`);
    assert.notEqual(`${r.stdout}${r.stderr}`.trim(), '', `usage for ${JSON.stringify(args)}`);
    assert.deepEqual(readdirSync(dir), ['live.jsonl'], `files after ${JSON.stringify(args)}`);
    assert.equal(readFileSync(join(dir, 'live.jsonl'), 'utf8'), 'existing\n');
  }
});

// Proves: the usage output holds no absolute path.
test('live.mjs usage prints no absolute paths', () => {
  const dir = fresh();
  const r = runLive(dir, []);
  assert.equal(r.status, 1);
  const out = `${r.stdout}${r.stderr}`;
  assert.doesNotMatch(out, new RegExp(REPO.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.equal(PERSONAL_PATTERNS.some((p) => p.test(out)), false);
});
