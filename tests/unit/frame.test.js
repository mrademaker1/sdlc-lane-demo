// Tooling tests for the pure module live-view/v2/frame.js (board frame URL, caption, reload rule).
// Tooling tests, not spec tests: no spec ids or criteria in the titles. Written from the approved
// contract, not from the code. Node built-ins only. Dummy data only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAGES_URL, frameUrl, captionText, shouldReloadFrame } from '../../live-view/v2/frame.js';

// ---------- PAGES_URL ----------

test('PAGES_URL is the production Pages address', () => {
  assert.equal(PAGES_URL, 'https://mrademaker1.github.io/sdlc-lane-demo/');
});

test('PAGES_URL is https and ends with a slash', () => {
  assert.ok(PAGES_URL.startsWith('https://'));
  assert.ok(PAGES_URL.endsWith('/'));
});

// ---------- frameUrl ----------

test('frameUrl adds the cache-buster to the Pages URL', () => {
  assert.equal(frameUrl(1234), 'https://mrademaker1.github.io/sdlc-lane-demo/?cb=1234');
});

test('frameUrl uses the number it is given', () => {
  assert.equal(frameUrl(1781000000000), `${PAGES_URL}?cb=1781000000000`);
  assert.notEqual(frameUrl(1), frameUrl(2));
});

// ---------- captionText ----------

test('captionText names the source and the load time', () => {
  assert.equal(
    captionText('10:42:03'),
    'Board (production) · mrademaker1.github.io/sdlc-lane-demo · loaded 10:42:03',
  );
});

test('captionText says production and carries the clock it is given', () => {
  const text = captionText('01:02:03');
  assert.ok(text.includes('production'));
  assert.ok(text.endsWith('loaded 01:02:03'));
});

// ---------- shouldReloadFrame ----------

// [prev, next, expected]
const TABLE = [
  [undefined, 'passed', false],
  [undefined, 'waiting', false],
  ['waiting', 'passed', true],
  ['running', 'passed', true],
  ['failed', 'passed', true],
  ['bounced', 'passed', true],
  ['passed', 'passed', false],
  ['passed', 'waiting', false],
  ['passed', 'running', false],
  ['waiting', 'waiting', false],
  ['running', 'failed', false],
];

for (const [prev, next, expected] of TABLE) {
  test(`shouldReloadFrame(${String(prev)}, ${next}) is ${expected}`, () => {
    assert.equal(shouldReloadFrame(prev, next), expected);
  });
}
