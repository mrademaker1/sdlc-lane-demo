// live.mjs: starts the live writers for one spec. Usage: npm run live -- specs/SPEC-NNN-name.md
// Watches the spec (steps 1 to 3) and polls GitHub through `gh` (steps 8 and 9). The hooks
// (steps 4, 5, 7) and the local checks (step 6) write to the same log while this runs.
// Logic lives in live-map.mjs and live-log.mjs. Node built-ins only. Ctrl-C stops it.

import { execFile, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { parseSpecText } from '../live-view/v2/spec.js';
import { appendEvent, clearState, hasPersonal, liveDir, logFile, makeEvent, readState, writeState } from './live-log.mjs';
import {
  failedStepFact, isRateLimited, needsSpecCheck, newRuns, parseOwnerRepo, runEvents, runId, specArg,
  specCheckEvents, specEvents, workflowRunsPath,
} from './live-map.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SPEC_POLL_MS = 500;
const GITHUB_POLL_MS = 5000;
const BACKOFF_MS = 60000;
const LIVE_HOURS = 3;
const run = promisify(execFile);

// Check the argument before touching any file.
const parsed = process.argv.length === 3 ? specArg(process.argv[2]) : null;
if (!parsed) {
  console.error('Usage: npm run live -- specs/SPEC-NNN-name.md');
  process.exit(1);
}

// Start a new run: keep any old log aside, then write the state the hooks and checks read.
// A failure prints one short line (no stack trace, no paths) and exits.
const startMs = Date.now();
const state = {
  v: 1,
  run: runId(startMs),
  spec: parsed.spec,
  specFile: parsed.file,
  startMs,
  expiresMs: startMs + LIVE_HOURS * 3600 * 1000,
};
try {
  if (readState()) console.error('live: another live run was active. This run replaces it; the old one stops itself.');
  // State first: an older run sees it is replaced before the log moves, so it never writes into the new log.
  writeState(state);
  if (existsSync(logFile())) renameSync(logFile(), join(liveDir(), `live-prev-${startMs}.jsonl`));
} catch (err) {
  console.error(`live: could not start (${(err && err.code) || 'error'}).`);
  process.exit(1);
}

// True while the state file is still this run's. A newer `npm run live` replaces it.
function ours() {
  const current = readState();
  return Boolean(current && current.run === state.run && current.startMs === startMs);
}

// Build one event from fields and append it to the log. If a newer run took over, stop quietly
// (without touching its state), so two runs never mix in one log.
function emit(fields) {
  if (!ours()) {
    console.error('live: a newer live run took over (or this one expired). Stopping.');
    process.exit(0);
  }
  const event = makeEvent(fields, state);
  if (event) appendEvent(event);
}

// ---- Steps 1 to 3: watch the spec ----

let prevSnap = null;
let prevText = null;
let lastStep3 = null; // state of the last step 3 result: 'passed' or 'bounced'

// Run spec-check on the spec: step 3 started, then the result.
function runSpecCheck() {
  emit({ step: 3, actor: 'automation', state: 'started' });
  const res = spawnSync(process.execPath, [join('scripts', 'spec-check.mjs'), parsed.file], { cwd: ROOT, encoding: 'utf8' });
  const fields = specCheckEvents(res.status === null ? 1 : res.status, res.stdout);
  lastStep3 = fields[0].state;
  for (const f of fields) emit(f);
}

// One look at the spec file. Also the takeover check: a replaced or expired run stops here,
// so it does not keep polling GitHub in the background.
function watchSpec() {
  if (!ours()) {
    console.error('live: a newer live run took over (or this one expired). Stopping.');
    process.exit(0);
  }
  let text;
  try {
    text = readFileSync(join(ROOT, parsed.file), 'utf8');
  } catch {
    text = null;
  }
  const curr = text === null ? { exists: false, qa: null } : { exists: true, qa: parseSpecText(text).qa };
  const fields = specEvents(prevSnap, curr);
  for (const f of fields) emit(f);

  // Check when step 2 passes, or when an approved spec changes after a bounce.
  if (needsSpecCheck(fields, prevText, text, curr, lastStep3)) runSpecCheck();
  prevSnap = curr;
  prevText = text;
}

// ---- Steps 8 and 9: poll GitHub through gh ----

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
const seen = new Map(); // run id -> { status }
const ACCEPT = ['-H', 'Accept: application/vnd.github+json'];

// Call gh with an argument array (no shell). Returns stdout.
async function gh(args) {
  const { stdout } = await run('gh', args, { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  return stdout;
}

// One line about a gh failure. Nothing personal or long is printed. Returns true on a rate refusal.
function ghFailure(err) {
  const raw = String((err && err.stderr) || (err && err.message) || 'unknown error');
  const line = raw.split(/\r?\n/).find((l) => l.trim() !== '') || 'unknown error';
  console.error(`gh error: ${hasPersonal(line) ? 'details hidden' : line.trim().slice(0, 120)}`);
  return isRateLimited(raw);
}

// Look at the runs of one workflow and write events for what changed.
async function pollWorkflow(slug, file, event, step, sinceIso) {
  const body = JSON.parse(await gh(['api', ...ACCEPT, workflowRunsPath(slug, file, event, sinceIso)]));
  for (const r of newRuns(body)) {
    const fields = runEvents(seen.get(r.id) || null, r, step);
    const end = fields.find((f) => f.state === 'failed');
    if (end) {
      try {
        const fact = failedStepFact(JSON.parse(await gh(['api', ...ACCEPT, `repos/${slug}/actions/runs/${r.id}/jobs`])));
        if (fact) end.facts = [fact];
      } catch {
        // no jobs detail: the end event goes out without a fact
      }
    }
    for (const f of fields) emit(f);
    seen.set(r.id, { status: r.status });
  }
}

// Read owner/repo from gh, retrying until it works. A blip at start must not switch polling off.
async function repoSlug() {
  let told = false;
  for (;;) {
    let wait = GITHUB_POLL_MS;
    try {
      const slug = parseOwnerRepo(await gh(['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner']));
      if (slug) {
        if (told) console.error('live: GitHub polling is on.');
        return slug;
      }
      if (!told) console.error('live: could not read the repository name. Retrying (steps 8 and 9 wait).');
    } catch (err) {
      if (!told) {
        if (ghFailure(err)) wait = BACKOFF_MS;
        console.error('live: retrying the repository name (steps 8 and 9 wait).');
      } else if (isRateLimited(String((err && err.stderr) || (err && err.message) || ''))) {
        wait = BACKOFF_MS;
      }
    }
    told = true;
    await sleep(wait);
  }
}

// Poll forever, one call at a time. A 403 or 429 waits a minute.
async function pollGithub() {
  const slug = await repoSlug();
  const sinceIso = `${new Date(startMs).toISOString().slice(0, 19)}Z`;
  for (;;) {
    let wait = GITHUB_POLL_MS;
    try {
      await pollWorkflow(slug, 'checks.yml', 'pull_request', 8, sinceIso);
      await pollWorkflow(slug, 'deploy.yml', null, 9, sinceIso);
    } catch (err) {
      if (ghFailure(err)) wait = BACKOFF_MS;
    }
    await sleep(wait);
  }
}

// ---- Start and stop ----

// Ctrl-C, a kill or a closed terminal: remove the state file if it is still ours, so the hooks and
// checks go quiet. A newer run's state is never removed.
function stop() {
  if (ours()) clearState();
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
process.on('SIGHUP', stop);

console.log(`live: run ${state.run} for ${state.spec}`);
console.log(`live: open http://127.0.0.1:4174/v2/?mode=live&log=logs/live.jsonl&spec=${parsed.file}`);
console.log('live: Ctrl-C to stop');

watchSpec();
setInterval(watchSpec, SPEC_POLL_MS);
pollGithub().catch(() => {
  console.error('live: GitHub polling stopped on an unexpected error (steps 8 and 9 will not light).');
});
