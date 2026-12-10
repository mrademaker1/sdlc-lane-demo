// view.js: loads the event log, runs replay or live polling, and paints the page. DOM only.
// Logic lives in events.js. Timing uses Date.now, setTimeout and setInterval only,
// so tests can drive it with a fake clock.

import { STEPS, parseLog, reduce, replaySchedule, formatDuration, shortNote } from './events.js';

const REPLAY_TICK_MS = 250;
const LIVE_POLL_MS = 1000;

// Words shown for each state.
const STATE_TEXT = {
  waiting: 'waiting',
  running: 'running',
  passed: 'passed',
  failed: 'failed',
  bounced: 'sent back',
  'needs-person': 'needs a person',
  inactive: 'not in this demo yet',
};

// Icon shown before the state word in the status pill: a second cue besides colour.
const STATE_ICON = {
  waiting: '○',
  running: '●',
  passed: '✓',
  failed: '✗',
  bounced: '↩',
  'needs-person': '!',
};

// Read the URL: mode (replay by default) and the log path, relative to this page.
const params = new URLSearchParams(window.location.search);

// Size a step's status pill to fit its icon and word. Position comes from the step's box.
function fitPill(el) {
  const rect = el.querySelector('.pill');
  const state = el.querySelector('.state');
  if (!rect || !state || !state.textContent) return;
  const box = state.getBBox();
  const left = Number(el.querySelector('.box').getAttribute('x')) + 8;
  const top = Number(el.querySelector('.box').getAttribute('y')) + 107;
  rect.setAttribute('x', String(left));
  rect.setAttribute('y', String(top));
  rect.setAttribute('height', '34');
  rect.setAttribute('rx', '17');
  rect.setAttribute('width', String(Math.ceil(box.x + box.width - left + 12)));
}
const mode = params.get('mode') === 'live' ? 'live' : 'replay';
const logPath = params.get('log') || 'logs/sample-run.jsonl';

// Only fetch logs from this page's own origin.
function logUrl() {
  const url = new URL(logPath, window.location.href);
  return url.origin === window.location.origin ? url : null;
}

// Fetch the log text. Any failure (404, network, other origin) means "no events".
async function fetchLog() {
  const url = logUrl();
  if (!url) return '';
  try {
    const res = await fetch(url, { cache: 'no-store' });
    return res.ok ? await res.text() : '';
  } catch {
    return '';
  }
}

// Set the text of an element if it exists.
function setText(el, text) {
  if (el) el.textContent = text;
}

// Paint one reduced state onto the page.
function render(view, skipped) {
  setText(document.getElementById('run'), view.run ? `${view.run} · ${view.spec}` : '');
  const skippedEl = document.getElementById('skipped');
  skippedEl.hidden = skipped === 0;
  setText(skippedEl, skipped === 0 ? '' : `${skipped} ${skipped === 1 ? 'line' : 'lines'} skipped`);

  for (const def of STEPS) {
    const el = document.querySelector(`[data-step="${def.step}"]`);
    if (!el) continue;
    if (!def.active) {
      el.dataset.state = 'inactive';
      setText(el.querySelector('.state'), STATE_TEXT.inactive);
      continue;
    }
    const s = view.steps[def.step];
    el.dataset.state = s.state;
    setText(el.querySelector('.icon'), STATE_ICON[s.state]);
    setText(el.querySelector('.state'), STATE_TEXT[s.state]);
    setText(el.querySelector('.model'), def.actor === 'agent' && s.model ? s.model : '');
    setText(el.querySelector('.time'), formatDuration(s.elapsedMs));
    setText(el.querySelector('.note'), shortNote(s.note));
    if (def.step === 4) setText(el.querySelector('.attempt'), s.attempt >= 2 ? `try ${s.attempt} of 3` : '');
    fitPill(el);
  }

  for (const [name, lit] of Object.entries(view.edges)) {
    const edge = document.querySelector(`[data-edge="${name}"]`);
    if (edge) edge.dataset.lit = String(lit);
  }
  const fix = document.querySelector('[data-node="fix"]');
  if (fix) fix.dataset.lit = String(view.fixLit);
}

// Replay: load once, then reveal events at their recorded gaps, re-rendering every 250 ms.
async function startReplay() {
  const { events, skipped } = parseLog(await fetchLog());
  const delays = replaySchedule(events);
  const start = Date.now();
  const tick = () => {
    const elapsed = Date.now() - start;
    let count = 0;
    while (count < events.length && delays[count] <= elapsed) count += 1;
    const base = events.length ? events[0].ms : 0;
    render(reduce(events.slice(0, count), base + elapsed), skipped);
  };
  tick();
  setInterval(tick, REPLAY_TICK_MS);
}

// Live: fetch now and every second. A missing or broken log just shows all steps waiting.
function startLive() {
  let seq = 0;
  const poll = async () => {
    seq += 1;
    const mine = seq;
    const text = await fetchLog();
    if (mine !== seq) return; // a newer poll already answered
    const { events, skipped } = parseLog(text);
    render(reduce(events, Date.now()), skipped);
  };
  poll();
  setInterval(poll, LIVE_POLL_MS);
}

setText(document.getElementById('mode'), mode === 'live' ? 'Live' : 'Replay');
if (mode === 'live') startLive();
else startReplay();
