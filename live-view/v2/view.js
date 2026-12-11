// v2/view.js: loads the event log and the spec, runs replay or live polling, and paints the page.
// DOM only. Logic lives in ../events.js and ./spec.js. Timing uses Date.now, setTimeout and
// setInterval only, so tests can drive it with a fake clock.
// All page text is set with textContent on elements made with createElement. No innerHTML.

import { STEPS, STEP_HELP, parseLog, reduce, replaySchedule, formatDuration, shortNote, stepHistory, focusStep } from '../events.js';
import { parseSpecText, riskSummary, inlineParts } from './spec.js';
import { frameUrl, captionText, shouldReloadFrame } from './frame.js';

const REPLAY_TICK_MS = 250;
const LIVE_POLL_MS = 1000;
const SPEC_POLL_MS = 1000;
const STAGE_W = 1920;
const STAGE_H = 1080;

// Words shown for each step state.
const STATE_TEXT = {
  waiting: 'waiting',
  running: 'running',
  passed: 'passed',
  failed: 'failed',
  bounced: 'sent back',
  'needs-person': 'needs a person',
  inactive: 'not in this demo yet',
};

// Icon shown before the state word: a second cue besides colour.
const STATE_ICON = {
  waiting: '○',
  running: '●',
  passed: '✓',
  failed: '✗',
  bounced: '↩',
  'needs-person': '!',
};

// A raw event state, in the same words and icons as the step states ("started" reads as "running").
const EVENT_STATE = { started: 'running', passed: 'passed', failed: 'failed', bounced: 'bounced', 'needs-person': 'needs-person' };

// Read the URL: mode (replay by default), log path, spec path, layout.
const params = new URLSearchParams(window.location.search);
const mode = params.get('mode') === 'live' ? 'live' : 'replay';
const logPath = params.get('log') || 'logs/sample-run-v2.jsonl';
const specPath = params.get('spec');

// Resolve a path against the site root. Only the page's own origin is allowed.
function siteUrl(path) {
  try {
    const url = new URL(path, `${window.location.origin}/`);
    return url.origin === window.location.origin ? url : null;
  } catch {
    return null;
  }
}

// Fetch text from the site. Returns null on any failure (404, network, other origin).
async function fetchText(path) {
  const url = siteUrl(path);
  if (!url) return null;
  try {
    const res = await fetch(url, { cache: 'no-store' });
    return res.ok ? await res.text() : null;
  } catch {
    return null;
  }
}

// Make an element with optional class and text.
function make(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

// Set the text of an element if it exists.
function setText(el, text) {
  if (el) el.textContent = text;
}

// ---- Stage: scale to fit the window, centred ----

const stage = document.getElementById('stage');

function fitStage() {
  const scale = Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H);
  stage.style.transform = `scale(${scale})`;
  stage.style.left = `${(window.innerWidth - STAGE_W * scale) / 2}px`;
  stage.style.top = `${(window.innerHeight - STAGE_H * scale) / 2}px`;
}

// ---- Pipeline (SVG) ----

// Size a step's status pill to fit its icon and word. Position comes from the step's box.
function fitPill(el) {
  const rect = el.querySelector('.pill');
  const state = el.querySelector('.state');
  if (!rect || !state || !state.textContent) return;
  let box;
  try {
    box = state.getBBox();
  } catch {
    return; // not rendered (QA layout hides the pipeline)
  }
  if (box.width === 0) return;
  const left = Number(el.querySelector('.box').getAttribute('x')) + 8;
  const top = Number(el.querySelector('.box').getAttribute('y')) + 107;
  rect.setAttribute('x', String(left));
  rect.setAttribute('y', String(top));
  rect.setAttribute('height', '34');
  rect.setAttribute('rx', '17');
  rect.setAttribute('width', String(Math.ceil(box.x + box.width - left + 12)));
}

// Paint one reduced state onto the pipeline.
function renderPipeline(view) {
  for (const def of STEPS) {
    const el = document.querySelector(`#pipeline [data-step="${def.step}"]`);
    if (!el) continue;
    // The pinned step gets a class (CSS draws the outline). Cleared on all others.
    el.classList.toggle('pinned', pinned === def.step);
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
    const edge = document.querySelector(`#pipeline [data-edge="${name}"]`);
    if (edge) edge.dataset.lit = String(lit);
  }
  const fix = document.querySelector('#pipeline [data-node="fix"]');
  if (fix) fix.dataset.lit = String(view.fixLit);
}

// ---- Detail pane ----

const detailEl = document.getElementById('detail');
let pinned = null; // step number pinned by a click, or null to follow the run
let lastDetailKey = null;

// Clock time of an event, local HH:MM:SS.
function clockTime(ms) {
  const d = new Date(ms);
  const two = (n) => String(n).padStart(2, '0');
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}

// Load the production board into the QA frame and say when it loaded.
function loadFrame() {
  const now = Date.now();
  const frame = document.getElementById('board-frame');
  if (frame) frame.setAttribute('src', frameUrl(now));
  setText(document.getElementById('board-caption'), captionText(clockTime(now)));
}

// Rebuild the detail pane for one step. Skipped when nothing in it changed.
function renderDetail(events) {
  const step = pinned !== null ? pinned : focusStep(events);
  const history = step === null ? [] : stepHistory(events)[step];
  const key = JSON.stringify([step, pinned !== null, history]);
  if (key === lastDetailKey) return;
  lastDetailKey = key;

  // data-detail-step, not data-step: [data-step] must only ever match the pipeline boxes.
  detailEl.dataset.detailStep = step === null ? '' : String(step);
  detailEl.dataset.pinned = String(pinned !== null);
  detailEl.replaceChildren();
  if (step === null) return;

  const def = STEPS.find((s) => s.step === step);
  detailEl.append(make('h2', 'detail-title', `Step ${step} · ${def ? def.label : ''}`));
  if (pinned !== null) detailEl.append(make('div', 'detail-pin', 'Pinned. Press Esc or click the step again to follow the run.'));
  detailEl.append(make('p', 'detail-help', STEP_HELP[step] || ''));
  if (history.length === 0) detailEl.append(make('div', 'detail-empty', 'No events for this step yet.'));

  // Newest first.
  for (const h of [...history].reverse()) {
    const row = make('div', 'history-row');
    row.dataset.state = h.state;
    const stateKey = EVENT_STATE[h.state] || h.state;
    const head = make('div', 'history-head');
    head.append(make('span', 'history-time', clockTime(h.ms)));
    const word = make('span', 'history-state');
    word.append(make('span', 'icon', STATE_ICON[stateKey] || ''), document.createTextNode(STATE_TEXT[stateKey] || h.state));
    head.append(word);
    row.append(head);
    if (h.note) row.append(make('div', 'history-note', h.note));
    for (const fact of h.facts) row.append(make('div', 'fact', fact));
    for (const link of h.links) {
      const a = make('a', 'link', link.label);
      a.href = link.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      row.append(a);
    }
    detailEl.append(row);
  }
}

// Click an active step to pin the detail pane to it. Click it again to unpin.
document.getElementById('pipeline').addEventListener('click', (e) => {
  const g = e.target instanceof Element ? e.target.closest('[data-step]') : null;
  if (!g || g.dataset.state === 'inactive') return;
  const step = Number(g.dataset.step);
  pinned = pinned === step ? null : step;
  repaint();
});

// ---- QA status line ----

function renderWhere(view, events) {
  const step = focusStep(events);
  if (step === null) {
    setText(document.getElementById('where'), 'Pipeline: waiting to start');
    return;
  }
  const def = STEPS.find((s) => s.step === step);
  const state = view.steps[step] ? STATE_TEXT[view.steps[step].state] : '';
  setText(document.getElementById('where'), `Pipeline: step ${step} of 12 · ${def ? def.label : ''} · ${state}`);
}

// ---- Paint everything from the events so far ----

let latest = null; // { events, skipped, nowMs }, kept so a click or layout change can repaint

function repaint() {
  if (!latest) return;
  const { events, skipped, nowMs } = latest;
  const view = reduce(events, nowMs);
  setText(document.getElementById('run'), view.run ? `${view.run} · ${view.spec}` : '');
  const skippedEl = document.getElementById('skipped');
  skippedEl.hidden = skipped === 0;
  setText(skippedEl, skipped === 0 ? '' : `${skipped} ${skipped === 1 ? 'line' : 'lines'} skipped`);
  renderPipeline(view);
  renderDetail(events);
  renderWhere(view, events);
}

function paint(events, skipped, nowMs) {
  latest = { events, skipped, nowMs };
  repaint();
}

// Replay: load once, then reveal events at their recorded gaps, repainting every 250 ms.
async function startReplay() {
  const { events, skipped } = parseLog((await fetchText(logPath)) || '');
  const delays = replaySchedule(events);
  const start = Date.now();
  const tick = () => {
    const elapsed = Date.now() - start;
    let count = 0;
    while (count < events.length && delays[count] <= elapsed) count += 1;
    const base = events.length ? events[0].ms : 0;
    paint(events.slice(0, count), skipped, base + elapsed);
  };
  tick();
  setInterval(tick, REPLAY_TICK_MS);
}

// Live: fetch now and every second. A missing or broken log just shows all steps waiting.
function startLive() {
  let seq = 0;
  let prev9; // step 9 state seen on the last poll; undefined until the first one
  const poll = async () => {
    seq += 1;
    const mine = seq;
    const text = await fetchText(logPath);
    if (mine !== seq) return; // a newer poll already answered
    const { events, skipped } = parseLog(text || '');
    const now = Date.now();
    // Production just updated: reload the frame once to show the shipped change.
    const state9 = reduce(events, now).steps[9].state;
    if (shouldReloadFrame(prev9, state9)) loadFrame();
    prev9 = state9;
    paint(events, skipped, now);
  };
  poll();
  setInterval(poll, LIVE_POLL_MS);
}

// ---- Spec pane ----

const specEl = document.getElementById('spec');
let lastSpecText;

// Section content, one kind at a time. Lines starting "- " become bullets, others paragraphs.
function addInline(parent, text) {
  for (const part of inlineParts(text)) {
    parent.append(part.code ? make('code', '', part.text) : document.createTextNode(part.text));
  }
}

function renderRiskItems(parsed, summary, section) {
  const list = make('div', 'risk-list');
  for (const item of parsed.risk.items) {
    const row = make('div', 'risk-item');
    // A ticked box confirms "No". Plain (v1) lines count as checked when the answer is No.
    const checked = item.ticked === null ? item.ok : item.ticked;
    row.dataset.checked = String(checked);
    // Order: question, answer, then the box ("Harm members? No ☑").
    row.append(make('span', 'question', item.question), make('span', 'answer', item.answer), make('span', 'box', checked ? '☑' : '☐'));
    list.append(row);
  }
  section.append(list);
}

// The risk roll-up badge. Shown at the top of the spec, beside the QA line, so the key
// moment ("Low risk: this lane") is visible even when the spec is taller than its pane.
function riskRollup(summary) {
  let text;
  if (summary.low) text = 'Low risk: this lane';
  else if (summary.form === 'mixed') text = 'Not low risk: use one form';
  else if (summary.form === 'none') text = 'Not low risk: no risk answers';
  else if (summary.total - summary.confirmed === 0) text = 'Not low risk: unknown question';
  else text = `Not low risk: ${summary.total - summary.confirmed} of ${summary.total} not confirmed`;
  const rollup = make('div', 'risk-rollup', text);
  rollup.dataset.low = String(summary.low);
  return rollup;
}

function renderSpec(text) {
  if (text === lastSpecText) return; // re-render only when the text changed
  lastSpecText = text;
  specEl.replaceChildren();
  if (text === null) {
    specEl.dataset.state = 'missing';
    delete specEl.dataset.qa;
    delete specEl.dataset.risk;
    specEl.textContent = 'Spec not written yet';
    return;
  }
  const parsed = parseSpecText(text);
  const summary = riskSummary(parsed);
  specEl.dataset.state = 'loaded';
  specEl.dataset.qa = parsed.qa || 'missing';
  specEl.dataset.risk = summary.low ? 'low' : 'not-low';

  specEl.append(make('h2', 'spec-title', parsed.title));
  const qa = make('div', 'spec-qa');
  qa.dataset.qa = parsed.qa || 'missing';
  // Mark: approved ✓, pending ○, anything else (missing, unknown) !
  const qaMark = parsed.qa === 'approved' ? '✓' : parsed.qa === 'pending' ? '○' : '!';
  qa.append(make('span', 'qa-mark', qaMark), document.createTextNode(`QA review: ${parsed.qa || 'missing'}`));
  // Status row under the title: QA status and the risk roll-up side by side.
  const status = make('div', 'spec-status');
  status.append(qa, riskRollup(summary));
  specEl.append(status);

  const body = make('div', 'spec-body');
  let hasRisk = false;
  for (const sec of parsed.sections) {
    const section = make('section', 'spec-section');
    section.dataset.name = sec.name;
    section.append(make('h3', '', sec.name));
    if (sec.name === 'Acceptance criteria') {
      for (const c of parsed.criteria) {
        const ac = make('div', 'ac');
        ac.dataset.ac = c.id;
        ac.append(make('b', '', `${c.id}: `));
        addInline(ac, c.text);
        section.append(ac);
      }
    } else if (sec.name === 'Risk answers') {
      hasRisk = true;
      renderRiskItems(parsed, summary, section);
    } else {
      for (const line of sec.lines) {
        const p = make('p');
        addInline(p, line.replace(/^-\s+/, ''));
        section.append(p);
      }
    }
    body.append(section);
  }
  // A spec with no "Risk answers" section still shows the roll-up.
  if (!hasRisk) {
    const section = make('section', 'spec-section');
    section.dataset.name = 'Risk answers';
    section.append(make('h3', '', 'Risk answers'));
    renderRiskItems(parsed, summary, section);
    body.append(section);
  }
  specEl.append(body);
}

// Fetch the spec now and every second. A failed fetch means "not written yet".
function startSpec() {
  if (!specPath) {
    specEl.dataset.state = 'none';
    specEl.textContent = 'No spec chosen. Add spec=… to the URL.';
    return;
  }
  specEl.dataset.state = 'loading';
  specEl.textContent = '';
  let seq = 0;
  const poll = async () => {
    seq += 1;
    const mine = seq;
    const text = await fetchText(specPath);
    if (mine !== seq) return;
    renderSpec(text);
  };
  poll();
  setInterval(poll, SPEC_POLL_MS);
}

// ---- Layout switch ----

const toggle = document.getElementById('layout-toggle');

function setLayout(layout) {
  stage.dataset.layout = layout;
  toggle.textContent = layout === 'qa' ? 'Pipeline view' : 'QA view';
  setText(document.querySelector('h1'), layout === 'qa' ? 'Low-risk lane: QA review' : 'Low-risk lane: pipeline');
  repaint(); // the pipeline needs a repaint after it was hidden (pill sizes)
}

function flipLayout() {
  setLayout(stage.dataset.layout === 'qa' ? 'l' : 'qa');
}

toggle.addEventListener('click', flipLayout);
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'v' || e.key === 'V') flipLayout();
  else if (e.key === 'Escape' && pinned !== null) {
    pinned = null;
    repaint();
  }
});

// ---- Start ----

window.addEventListener('resize', fitStage);
fitStage();
setText(document.getElementById('mode'), mode === 'live' ? 'Live' : 'Replay: recorded sample, nothing is running');
setLayout(params.get('layout') === 'qa' ? 'qa' : 'l');
loadFrame();
startSpec();
if (mode === 'live') startLive();
else startReplay();
