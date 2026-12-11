// v2/frame.js: pure helpers for the QA layout's board frame. No DOM, no side effects.

// The production board (GitHub Pages). The only address the QA frame loads.
export const PAGES_URL = 'https://mrademaker1.github.io/sdlc-lane-demo/';

// Frame address with a cache-buster, so each load asks the server again.
export function frameUrl(ms) {
  return `${PAGES_URL}?cb=${ms}`;
}

// Caption under the spec: names the source and when the frame last loaded.
export function captionText(clock) {
  return `Board (production) · mrademaker1.github.io/sdlc-lane-demo · loaded ${clock}`;
}

// Reload once when step 9 turns to passed. First sight (prev undefined) never reloads.
export function shouldReloadFrame(prev, next) {
  return prev !== undefined && prev !== 'passed' && next === 'passed';
}
