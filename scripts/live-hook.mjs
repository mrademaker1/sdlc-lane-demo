// live-hook.mjs: Claude Code hook for the live view. Reads one hook payload on stdin and, while
// `npm run live` is running, appends the matching events (steps 4, 5, 7) to the live log.
// Prints nothing and always exits 0: exit 2 on SubagentStop would stop the agent from finishing.
// The modules load inside the try, so even a broken import cannot exit non-zero or print a trace.

import { readFileSync } from 'node:fs';

try {
  // Read the whole payload first (file descriptor 0), so the sender never writes to a closed pipe.
  const raw = readFileSync(0, 'utf8');
  const { appendEvent, makeEvent, readState } = await import('./live-log.mjs');
  const { hookEvents } = await import('./live-map.mjs');

  // No live run (or an expired one): do nothing.
  const state = readState();
  if (state) {
    for (const fields of hookEvents(JSON.parse(raw), (p) => readFileSync(p, 'utf8'))) {
      const event = makeEvent(fields, state);
      if (event) appendEvent(event);
    }
  }
} catch {
  // Any failure is ignored on purpose: a hook must never get in the agent's way.
}
process.exit(0);
