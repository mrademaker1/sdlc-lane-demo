// Tests for scripts/serve.mjs argument checks. Only the refusals are tested here: each one
// exits before the server opens a port, so these run without local port binding
// (sandboxed sessions and CI alike). The Host header check needs a running server, so it
// lives in tests/browser/serve.spec.js. Node built-ins only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SERVE = join(REPO, 'scripts', 'serve.mjs');

// Run serve.mjs with the given args. A 5 s timeout stops a test hanging if a refusal is
// ever broken and the server starts listening instead.
function serve(args) {
  const r = spawnSync(process.execPath, [SERVE, ...args], { encoding: 'utf8', timeout: 5000 });
  return { code: r.status, out: r.stdout + r.stderr };
}

// Every root outside the allowlist exits 1 with a short message and no path or stack trace.
for (const root of ['.git', '.claude', 'node_modules', 'scripts', '.', '..', 'site/../.git', '/etc']) {
  test(`serve refuses root "${root}"`, () => {
    const r = serve([root]);
    assert.equal(r.code, 1);
    assert.match(r.out, /root must be one of: site, live-view/);
    assert.doesNotMatch(r.out, /\/Users\/|\/home\/|at .*\(.*:\d+:\d+\)/);
  });
}

// A bad port exits 1 before listening.
for (const port of ['0', '70000', 'abc', '4173.5']) {
  test(`serve refuses port "${port}"`, () => {
    const r = serve(['site', port]);
    assert.equal(r.code, 1);
    assert.match(r.out, /port must be a whole number/);
  });
}
