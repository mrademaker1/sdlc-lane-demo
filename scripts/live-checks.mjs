// live-checks.mjs: npm run checks:local. Runs the four local code checks in order and, while
// `npm run live` is running, writes step 6 to the live log. Runs all four even after a failure.
// Exits 1 if any check failed. Node built-ins only.

import { spawnSync } from 'node:child_process';
import { appendEvent, makeEvent, readState } from './live-log.mjs';
import { checksEvents } from './live-map.mjs';

// The checks: a name for the log and the npm arguments to run.
const CHECKS = [
  { name: 'lint', args: ['run', 'lint'] },
  { name: 'unit', args: ['test'] },
  { name: 'audit', args: ['audit', '--audit-level=high'] },
  { name: 'criteria gate', args: ['run', 'criteria-gate'] },
];

// Write one event if a live run is active.
function emit(fields) {
  const state = readState();
  if (!state) return;
  const event = makeEvent(fields, state);
  if (event) appendEvent(event);
}

emit({ step: 6, actor: 'automation', state: 'started' });

// Run each check with its output on this terminal.
const results = [];
for (const check of CHECKS) {
  const res = spawnSync('npm', check.args, { stdio: 'inherit' });
  results.push({ name: check.name, ok: res.status === 0 });
}

emit(checksEvents(results));
process.exit(results.every((r) => r.ok) ? 0 : 1);
