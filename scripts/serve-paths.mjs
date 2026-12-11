// serve-paths.mjs: pure path rules for scripts/serve.mjs. No ports, no file reads.
// resolveRequest(rootArg, pathname) -> { file } (absolute path) or { status: 403 | 404 }.
// pathname is already URL-decoded, with index.html appended for a trailing slash.
// Node built-ins only.

import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Repo root, from this module's own location (scripts/..).
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Spec file names allowed under a mount: no "/", "..", "\" or "%".
export const MOUNT_NAME = /^SPEC-\d{3}[A-Za-z0-9-]*\.md$/;

// Mount prefixes, live-view server only: URL prefix -> repo folder.
const MOUNTS = { '/specs/': 'specs', '/demo/': 'demo' };

export function resolveRequest(rootArg, pathname) {
  // Mounts: only for the live-view root. Strict name check, else 404.
  if (rootArg === 'live-view') {
    for (const [prefix, folder] of Object.entries(MOUNTS)) {
      if (pathname.startsWith(prefix)) {
        const name = pathname.slice(prefix.length);
        if (!MOUNT_NAME.test(name)) return { status: 404 };
        return { file: resolve(REPO, folder, name) };
      }
    }
  }
  // Normal paths: resolve inside the served root, 403 if the result escapes it.
  const root = resolve(REPO, rootArg);
  const target = resolve(root, '.' + sep + pathname);
  if (target !== root && !target.startsWith(root + sep)) return { status: 403 };
  return { file: target };
}
