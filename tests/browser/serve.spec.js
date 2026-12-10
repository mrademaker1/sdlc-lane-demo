// Tooling tests for the Host header check in scripts/serve.mjs, on both servers Playwright
// starts. Not spec tests: no spec ids or criteria in the titles.
// A request whose Host is not 127.0.0.1 or localhost (on the right port) gets 403. This is the
// DNS-rebinding guard: a page on another site cannot read these files via its own hostname.
import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SERVE = fileURLToPath(new URL('../../scripts/serve.mjs', import.meta.url));

// Playwright already runs the live view on 4174, so a second start must fail cleanly:
// exit 1 and one short line, not a Node error trace. Lives here because it needs the port held.
test('a second server on a busy port exits with a short message', () => {
  const r = spawnSync(process.execPath, [SERVE, 'live-view', '4174'], { encoding: 'utf8', timeout: 5000 });
  expect(r.status).toBe(1);
  expect(r.stderr).toContain('port 4174 is already in use');
  expect(r.stderr).not.toContain('node:events');
});

const SERVERS = [
  { name: 'board', port: 4173 },
  { name: 'live view', port: 4174 },
];

for (const { name, port } of SERVERS) {
  // Loopback names on the right port are answered.
  test(`${name} server answers Host 127.0.0.1 and localhost`, async ({ request }) => {
    for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, `LOCALHOST:${port}`]) {
      const res = await request.get(`http://127.0.0.1:${port}/`, { headers: { Host: host } });
      expect(res.status(), host).toBe(200);
    }
  });

  // Any other Host, or the right name on the wrong port, is refused.
  test(`${name} server refuses a foreign Host`, async ({ request }) => {
    // Includes look-alikes: a suffix after the port, a trailing dot, IPv6 loopback, no port.
    for (const host of [`attacker.example:${port}`, `127.0.0.1:9999`, 'attacker.example',
      `127.0.0.1:${port}.evil`, `localhost.:${port}`, `[::1]:${port}`, '127.0.0.1']) {
      const res = await request.get(`http://127.0.0.1:${port}/`, { headers: { Host: host } });
      expect(res.status(), host).toBe(403);
    }
  });
}
