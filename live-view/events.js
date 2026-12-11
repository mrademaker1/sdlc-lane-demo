// events.js: pure logic for the live pipeline view. No DOM, no I/O.
// Format: docs/live-view-format.md. Browser and Node both import this file.

// The 12 steps of the tier 1 flow. Steps 10 to 12 are not in this demo yet.
export const STEPS = [
  { step: 1, label: 'Write the spec', actor: 'human', active: true },
  { step: 2, label: 'QA reviews spec', actor: 'human', active: true },
  { step: 3, label: 'Spec check', actor: 'automation', active: true },
  { step: 4, label: 'Builder agent', actor: 'agent', active: true },
  { step: 5, label: 'Test agent', actor: 'agent', active: true },
  { step: 6, label: 'Code checks', actor: 'automation', active: true },
  { step: 7, label: 'Reviewer agent', actor: 'agent', active: true },
  { step: 8, label: 'Staging', actor: 'automation', active: true },
  { step: 9, label: 'Production', actor: 'automation', active: true },
  { step: 10, label: 'Signal healthy?', actor: 'automation', active: false },
  { step: 11, label: 'Auto rollback', actor: 'automation', active: false },
  { step: 12, label: 'Escape trace', actor: 'human', active: false },
];

const ACTORS = ['human', 'agent', 'automation'];
const STATES = ['started', 'passed', 'failed', 'bounced', 'needs-person'];
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z$/;
const NOTE_MAX = 80;

// Check one parsed object against the v1 format. Returns { ok } or { ok:false, reason }.
export function validate(obj) {
  const bad = (reason) => ({ ok: false, reason });
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return bad('not an object');
  if (obj.v !== 1) return bad('v must be 1');
  if (typeof obj.t !== 'string' || !ISO_UTC.test(obj.t) || Number.isNaN(Date.parse(obj.t))) {
    return bad('t must be an ISO 8601 UTC string ending in Z');
  }
  if (typeof obj.run !== 'string' || obj.run === '') return bad('run must be a non-empty string');
  if (typeof obj.spec !== 'string' || !/^SPEC-\d{3}$/.test(obj.spec)) return bad('spec must look like SPEC-014');
  if (!Number.isInteger(obj.step) || obj.step < 1 || obj.step > 12) return bad('step must be an integer 1 to 12');
  if (!ACTORS.includes(obj.actor)) return bad('actor must be human, agent or automation');
  if (!STATES.includes(obj.state)) return bad('state is not one of the allowed values');
  if (obj.model !== undefined && typeof obj.model !== 'string') return bad('model must be a string');
  if (obj.ref !== undefined && typeof obj.ref !== 'string') return bad('ref must be a string');
  if (obj.note !== undefined && (typeof obj.note !== 'string' || Array.from(obj.note).length > NOTE_MAX)) {
    return bad(`note must be a string of ${NOTE_MAX} characters or fewer`);
  }
  return { ok: true };
}

// One-line "what happens here" text per step, for the v2 detail pane.
// Wording comes from docs/tier1-picture.md and the step descriptions on the v1 page.
export const STEP_HELP = {
  1: 'Write the spec: acceptance criteria with IDs, the signal that watches it, how to roll it back.',
  2: 'QA reviews the spec: testable? right signal? recovery real?',
  3: 'Spec check: template complete, risk = low.',
  4: 'The builder agent writes the code from the spec.',
  5: 'The test agent writes tests from the spec, not from the code.',
  6: 'Code checks: lint, unit tests, security scan, every criterion has a passing test.',
  7: 'The reviewer agent checks the code against the spec and the review checklist.',
  8: 'Staging: deploy, browser tests.',
  9: 'Production: merge and deploy.',
  10: 'Not in this demo yet.',
  11: 'Not in this demo yet.',
  12: 'Not in this demo yet.',
};

const FACT_MAX = 80;
const FACT_COUNT = 6;
const LINK_LABEL_MAX = 40;
const LINK_COUNT = 3;

// Cut a string to `max` characters (by character, so an emoji is never cut in half).
function cutChars(text, max) {
  const chars = Array.from(text);
  return chars.length <= max ? text : chars.slice(0, max).join('');
}

// True for a usable link URL: starts with https:// and parses.
function isHttpsUrl(url) {
  if (typeof url !== 'string' || !url.startsWith('https://')) return false;
  try {
    new URL(url);
    return true;
  } catch {
    return false;
  }
}

// Clean the optional facts and links of a raw event. Never throws.
// facts: strings only, each cut to 80 characters, first 6.
// links: { label, url } with a non-empty label (cut to 40) and an https:// url, first 3.
export function sanitizeExtras(obj) {
  let facts = [];
  let links = [];
  try {
    const rawFacts = obj ? obj.facts : undefined;
    if (Array.isArray(rawFacts)) {
      facts = rawFacts.filter((f) => typeof f === 'string').map((f) => cutChars(f, FACT_MAX)).slice(0, FACT_COUNT);
    }
    const rawLinks = obj ? obj.links : undefined;
    if (Array.isArray(rawLinks)) {
      links = rawLinks
        .filter((l) => l !== null && typeof l === 'object' && !Array.isArray(l)
          && typeof l.label === 'string' && l.label !== '' && isHttpsUrl(l.url))
        .map((l) => ({ label: cutChars(l.label, LINK_LABEL_MAX), url: l.url }))
        .slice(0, LINK_COUNT);
    }
  } catch {
    return { facts: [], links: [] };
  }
  return { facts, links };
}

// Stable sort by ms (Array.prototype.sort is stable in modern engines; the index is a safety net).
function sortByMs(events) {
  return events
    .map((e, i) => [e, i])
    .sort((a, b) => a[0].ms - b[0].ms || a[1] - b[1])
    .map(([e]) => e);
}

// Parse JSONL text. Bad and invalid lines are counted, never thrown. Blank lines are ignored.
export function parseLog(text) {
  const events = [];
  let skipped = 0;
  for (const line of String(text ?? '').split('\n')) {
    if (line.trim() === '') continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      skipped += 1;
      continue;
    }
    // A note over 80 characters is cut to 80, so a chatty writer never loses a state change.
    // Array.from splits by character, not UTF-16 unit, so an emoji is never cut in half.
    if (obj && typeof obj.note === 'string' && Array.from(obj.note).length > NOTE_MAX) {
      obj = { ...obj, note: Array.from(obj.note).slice(0, NOTE_MAX).join('') };
    }
    if (!validate(obj).ok) {
      skipped += 1;
      continue;
    }
    // Optional facts and links (read by the v2 page): replace with the cleaned arrays, and
    // drop the key when nothing is left. A bad field never costs the event.
    const event = { ...obj, ms: Date.parse(obj.t) };
    const extras = sanitizeExtras(obj);
    if (extras.facts.length > 0) event.facts = extras.facts;
    else delete event.facts;
    if (extras.links.length > 0) event.links = extras.links;
    else delete event.links;
    events.push(event);
  }
  return { events: sortByMs(events), skipped };
}

// Fresh state for one step before any event.
function blankStep() {
  return { state: 'waiting', model: null, note: null, startedAt: null, elapsedMs: null, attempt: 0 };
}

// Turn events into per-step state, lit edges and the FIX flag. Latest run only.
export function reduce(events, nowMs) {
  const steps = {};
  for (let n = 1; n <= 12; n += 1) steps[n] = blankStep();
  const edges = { '6-fix': false, '7-fix': false, '8-fix': false, 'fix-4': false, '3-1': false };
  const result = { run: null, spec: null, steps, edges, fixLit: false };
  if (!events || events.length === 0) return result;

  const sorted = sortByMs(events);
  const last = sorted[sorted.length - 1];
  result.run = last.run;
  result.spec = last.spec;

  // Last event ms per step, used for elapsed on ended steps.
  const endMs = {};
  // True after a 6/7/8 failure, until the builder (step 4) starts again.
  let loopPending = false;
  for (const e of sorted) {
    if (e.run !== last.run) continue;
    const s = steps[e.step];
    if (e.state === 'started') {
      s.state = 'running';
      s.startedAt = e.ms;
      if (e.step === 4) {
        // Builder tries: the first start is try 1. Only a restart after a loop failure is a
        // new try, so a duplicate start (e.g. from a hook) never shows "try 2" by itself.
        if (s.attempt === 0) s.attempt = 1;
        else if (loopPending) s.attempt += 1;
        // A builder restart after a loop failure lights the way back to step 4.
        if (loopPending) edges['fix-4'] = true;
        loopPending = false;
      } else {
        s.attempt += 1;
      }
    } else {
      s.state = e.state;
      endMs[e.step] = e.ms;
    }
    // The model badge persists across events. The note belongs to this event only,
    // so a later event without a note clears it (no stale "test failed" under a passed step).
    if (e.model) s.model = e.model;
    s.note = e.note || null;
    if (e.state === 'failed' || e.state === 'bounced') {
      if (e.step === 6 || e.step === 7 || e.step === 8) {
        edges[`${e.step}-fix`] = true;
        loopPending = true;
      }
      if (e.step === 3 && e.state === 'bounced') edges['3-1'] = true;
    }
  }

  // Elapsed: running = now minus start. Ended = end minus start, only if a start came earlier.
  for (let n = 1; n <= 12; n += 1) {
    const s = steps[n];
    if (s.state === 'running') {
      s.elapsedMs = Math.max(0, nowMs - s.startedAt);
    } else if (s.state !== 'waiting' && s.startedAt !== null && s.startedAt < endMs[n]) {
      s.elapsedMs = endMs[n] - s.startedAt;
    }
  }
  result.fixLit = edges['6-fix'] || edges['7-fix'] || edges['8-fix'];
  return result;
}

// Per-step history of the latest run, oldest first: { 1: [{ ms, state, note, facts, links }], ... }.
// Used by the v2 detail pane. Accepts unsorted input.
export function stepHistory(events) {
  const history = {};
  for (let n = 1; n <= 12; n += 1) history[n] = [];
  if (!events || events.length === 0) return history;
  const sorted = sortByMs(events);
  const run = sorted[sorted.length - 1].run;
  for (const e of sorted) {
    if (e.run !== run || !history[e.step]) continue;
    history[e.step].push({
      ms: e.ms,
      state: e.state,
      note: typeof e.note === 'string' && e.note !== '' ? e.note : null,
      facts: Array.isArray(e.facts) ? e.facts : [],
      links: Array.isArray(e.links) ? e.links : [],
    });
  }
  return history;
}

// Step number of the last event of the latest run, or null when there are no events.
export function focusStep(events) {
  if (!events || events.length === 0) return null;
  const sorted = sortByMs(events);
  return sorted[sorted.length - 1].step;
}

// Delay of each event from the first one, in ms. Used to replay a recorded run in real time.
export function replaySchedule(events) {
  if (!events || events.length === 0) return [];
  return events.map((e) => e.ms - events[0].ms);
}

// Short form of a note for the page: cut to `max` characters with an ellipsis. null -> "".
export function shortNote(note, max = 24) {
  if (typeof note !== 'string' || note === '') return '';
  const chars = Array.from(note); // by character, so an emoji is never cut in half
  return chars.length <= max ? note : `${chars.slice(0, max - 1).join('')}…`;
}

// 15000 -> "0:15", 62000 -> "1:02", null -> "".
export function formatDuration(ms) {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return '';
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
