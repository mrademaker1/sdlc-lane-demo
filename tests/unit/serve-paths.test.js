// Tests for scripts/serve-paths.mjs. Pure functions: no ports, no files read.
// Node built-ins only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveRequest, MOUNT_NAME } from '../../scripts/serve-paths.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

// Mounts serve the right absolute paths on the live-view root.
test('live-view mounts /demo/ and /specs/ to the repo folders', () => {
  assert.deepEqual(resolveRequest('live-view', '/demo/SPEC-014-due-date-v2.md'), { file: join(REPO, 'demo', 'SPEC-014-due-date-v2.md') });
  assert.deepEqual(resolveRequest('live-view', '/specs/SPEC-001-heading.md'), { file: join(REPO, 'specs', 'SPEC-001-heading.md') });
});

// Anything off the name pattern under a mount is 404 (decoded forms of the attacks included).
for (const p of [
  '/specs/../package.json',
  '/specs/..%2fpackage.json',
  '/specs/sub/SPEC-001-x.md',
  '/specs/SPEC-001-heading.txt',
  '/specs/notes.md',
  '/specs/SPEC-1-short.md',
  '/specs/SPEC-001-a\\b.md',
  '/demo/.git',
  '/demo/../package.json',
  '/specs/',
  '/specs/index.html',
]) {
  test(`live-view refuses mount path "${p}" with 404`, () => {
    assert.deepEqual(resolveRequest('live-view', p), { status: 404 });
  });
}

// The board root never mounts the repo folders.
test('site root does not map /specs/ into the repo specs folder', () => {
  const r = resolveRequest('site', '/specs/SPEC-001-heading.md');
  assert.deepEqual(r, { file: join(REPO, 'site', 'specs', 'SPEC-001-heading.md') });
  assert.notEqual(r.file, join(REPO, 'specs', 'SPEC-001-heading.md'));
});

test('site root does not map /demo/ into the repo demo folder', () => {
  const r = resolveRequest('site', '/demo/SPEC-014-due-date-v2.md');
  assert.notEqual(r.file, join(REPO, 'demo', 'SPEC-014-due-date-v2.md'));
});

// Normal traversal is still 403 on both roots.
for (const root of ['site', 'live-view']) {
  test(`${root} root: ../ traversal is still 403`, () => {
    assert.deepEqual(resolveRequest(root, '/../package.json'), { status: 403 });
  });
  test(`${root} root: /index.html maps inside the root`, () => {
    assert.deepEqual(resolveRequest(root, '/index.html'), { file: join(REPO, root, 'index.html') });
  });
}

// The exported pattern accepts real names and rejects separators and odd characters.
test('MOUNT_NAME accepts spec names only', () => {
  assert.ok(MOUNT_NAME.test('SPEC-014-due-date-v2.md'));
  assert.ok(MOUNT_NAME.test('SPEC-001.md'));
  for (const bad of ['a/SPEC-001.md', '..', 'SPEC-001.md\n', 'SPEC-001%2e.md', 'spec-001.md']) {
    assert.ok(!MOUNT_NAME.test(bad), bad);
  }
});
