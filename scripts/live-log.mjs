// live-log.mjs: shared helpers for the live writers. Builds format-v1 events and appends them to
// live-view/logs/live.jsonl, and keeps the small state file that says which run is live.
// Format: docs/live-view-format.md. Node built-ins only. Env LIVE_DIR overrides the log folder (tests).

import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from '../live-view/events.js';

// Text that looks personal: a home path, a Windows drive path or an email address.
// The one list. The log hygiene test imports it too.
export const PERSONAL_PATTERNS = [/\/Users\//, /\/home\//, /[A-Za-z]:\\/, /[\w.+-]+@[\w-]+\.[\w.-]+/];

// True if any personal pattern matches the text.
export function hasPersonal(text) {
  const s = String(text);
  return PERSONAL_PATTERNS.some((re) => re.test(s));
}

// Folder for live files. Read at call time so a test can set LIVE_DIR after import.
export function liveDir() {
  if (process.env.LIVE_DIR) return process.env.LIVE_DIR;
  return resolve(dirname(fileURLToPath(import.meta.url)), '..', 'live-view', 'logs');
}

export function logFile() {
  return join(liveDir(), 'live.jsonl');
}

export function stateFile() {
  return join(liveDir(), 'live-state.json');
}

// Write the state file (creates the folder if needed).
export function writeState(state) {
  mkdirSync(liveDir(), { recursive: true });
  writeFileSync(stateFile(), JSON.stringify(state));
}

// Delete the state file. A missing file is fine.
export function clearState() {
  rmSync(stateFile(), { force: true });
}

const nonEmpty = (v) => typeof v === 'string' && v !== '';

// Read the state file. Returns null if it is missing, bad or expired.
export function readState(nowMs = Date.now()) {
  let s;
  try {
    s = JSON.parse(readFileSync(stateFile(), 'utf8'));
  } catch {
    return null;
  }
  if (s === null || typeof s !== 'object' || Array.isArray(s)) return null;
  if (s.v !== 1) return null;
  if (!nonEmpty(s.run) || !nonEmpty(s.spec) || !nonEmpty(s.specFile)) return null;
  if (typeof s.expiresMs !== 'number' || Number.isNaN(s.expiresMs)) return null;
  if (nowMs >= s.expiresMs) return null;
  return s;
}

// Cut text to max characters (emoji-safe).
const cut = (text, max) => Array.from(text).slice(0, max).join('');

// Build one event from the fields a mapper gave. Copies format fields only. Returns null if the
// result fails validate().
export function makeEvent(fields, state, nowMs = Date.now()) {
  const f = fields && typeof fields === 'object' ? fields : {};
  const event = {
    v: 1,
    t: f.t || new Date(nowMs).toISOString(),
    run: state.run,
    spec: state.spec,
    step: f.step,
    actor: f.actor,
    state: f.state,
  };
  if (f.model !== undefined) event.model = f.model;
  if (typeof f.note === 'string' && !hasPersonal(f.note)) event.note = cut(f.note, 80);
  if (f.ref !== undefined) event.ref = f.ref;

  // Facts: strings only, no personal text, 80 characters each, at most 6.
  if (Array.isArray(f.facts)) {
    const facts = f.facts
      .filter((x) => typeof x === 'string' && !hasPersonal(x))
      .map((x) => cut(x, 80))
      .slice(0, 6);
    if (facts.length > 0) event.facts = facts;
  }

  // Links: https only, a label, no personal text, at most 3.
  if (Array.isArray(f.links)) {
    const links = [];
    for (const l of f.links) {
      if (links.length >= 3) break;
      if (!l || typeof l !== 'object' || typeof l.label !== 'string' || l.label === '') continue;
      if (typeof l.url !== 'string' || !l.url.startsWith('https://') || hasPersonal(l.url)) continue;
      try {
        new URL(l.url);
      } catch {
        continue;
      }
      links.push({ label: cut(l.label, 40), url: l.url });
    }
    if (links.length > 0) event.links = links;
  }

  return validate(event).ok ? event : null;
}

// Append one event line to the log. Returns true or false. Never throws.
export function appendEvent(event) {
  try {
    mkdirSync(liveDir(), { recursive: true });
    appendFileSync(logFile(), `${JSON.stringify(event)}\n`);
    return true;
  } catch {
    return false;
  }
}
