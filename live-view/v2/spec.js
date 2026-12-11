// spec.js: pure helpers for the v2 spec pane. No DOM, no I/O.
// The risk rule must agree with scripts/spec-check.mjs (its risk-answers check passes iff `low`).

// The four stakes questions of the v1 spec form.
export const RISK_QUESTIONS_V1 = ['Harm members?', 'Lose data or money?', 'Impossible to undo?', 'Reaches customers?'];

// The v2 list: the fourth question is replaced (members and customers are the same people).
export const RISK_QUESTIONS_V2 = ['Harm members?', 'Lose data or money?', 'Impossible to undo?', 'Touches login, permissions or personal data?'];

// Line kinds, exactly as scripts/spec-check.mjs reads them (raw lines, not trimmed):
// a checkbox line starts "- [ ]"/"- [x]"; a plain line starts "- " and is not a checkbox.
const IS_BOX = /^-\s+\[[ xX]\]/;
const isPlain = (l) => /^- /.test(l) && !IS_BOX.test(l);

// Escape a question for use inside a RegExp.
const esc = (q) => q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Parse the raw "Risk answers" lines into a form and display items. Indented lines are
// ignored, as spec-check ignores them.
function parseRisk(lines) {
  const items = [];
  let boxes = 0;
  let plain = 0;
  for (const line of lines) {
    if (IS_BOX.test(line)) {
      // Checkbox line: "- [x] Question? No"
      const m = /^-\s+\[([ xX])\]\s+(.+?)\s+(\S+)\s*$/.exec(line);
      if (!m) continue;
      boxes += 1;
      const ticked = m[1] !== ' ';
      items.push({ question: m[2], ticked, answer: m[3], ok: m[3].toLowerCase() === 'no' && ticked });
    } else if (isPlain(line)) {
      // Plain line (v1): "- Question? no"
      const m = /^-\s+(.+?)\s+(\S+)\s*$/.exec(line);
      if (!m) continue;
      plain += 1;
      items.push({ question: m[1], ticked: null, answer: m[2], ok: m[2].toLowerCase() === 'no' });
    }
  }
  let form = 'none';
  if (boxes > 0 && plain > 0) form = 'mixed';
  else if (boxes > 0) form = 'v2';
  else if (plain > 0) form = 'v1';
  return { form, items };
}

// Read a spec's text into title, QA status, sections, criteria and risk answers.
export function parseSpecText(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const first = lines.findIndex((l) => l.trim() !== '');

  // Title: text after "# " on the first non-blank line.
  let title = '';
  if (first >= 0) {
    const tm = /^# (.*)$/.exec(lines[first].trim());
    if (tm) title = tm[1].trim();
  }

  // QA status: the word after "QA review:" on the next non-blank line, lowercased.
  let qa = null;
  if (first >= 0) {
    const next = lines.slice(first + 1).find((l) => l.trim() !== '');
    const qm = next === undefined ? null : /^QA review:\s*(\S+)/.exec(next.trim());
    if (qm) qa = qm[1].toLowerCase();
  }

  // Sections: each "## name" heading with its non-blank, trimmed lines.
  const sections = [];
  for (const line of lines) {
    const hm = /^##\s+(.+?)\s*$/.exec(line);
    if (hm) sections.push({ name: hm[1], lines: [] });
    else if (sections.length > 0 && line.trim() !== '') sections[sections.length - 1].lines.push(line.trim());
  }

  // Acceptance criteria: "- AC-<n>: text".
  const criteria = [];
  const acSection = sections.find((s) => s.name === 'Acceptance criteria');
  for (const line of acSection ? acSection.lines : []) {
    const am = /^-\s+(AC-\d+):\s*(\S.*)$/.exec(line);
    if (am) criteria.push({ id: am[1], text: am[2].trim() });
  }

  // Risk answers: the RAW (untrimmed) non-blank lines of the first "Risk answers" section,
  // so the roll-up reads them exactly as spec-check does.
  const raw = [];
  let inRisk = false;
  let seenRisk = false;
  for (const line of lines) {
    const hm = /^##\s+(.+?)\s*$/.exec(line);
    if (hm) {
      inRisk = !seenRisk && hm[1] === 'Risk answers';
      if (inRisk) seenRisk = true;
    } else if (inRisk && line.trim() !== '') raw.push(line);
  }
  const risk = { ...parseRisk(raw), raw };

  return { title, qa, sections, criteria, risk };
}

// Roll the risk answers up: how many are confirmed, and is the spec low risk.
// This mirrors spec-check's risk-answers rule line for line (same regexes, raw lines, the
// FIRST matching line per question), so the badge never disagrees with the gate.
export function riskSummary(parsed) {
  const risk = parsed && parsed.risk ? parsed.risk : { form: 'none', items: [], raw: [] };
  const raw = Array.isArray(risk.raw) ? risk.raw : [];
  const boxes = raw.filter((l) => IS_BOX.test(l));
  const list = risk.form === 'v1' ? RISK_QUESTIONS_V1 : RISK_QUESTIONS_V2;
  let confirmed = 0;
  let unknown = false;
  if (risk.form === 'v2') {
    // v2: a ticked box and the answer "no", first match per question.
    for (const q of RISK_QUESTIONS_V2) {
      const re = new RegExp(`^-\\s+\\[([ xX])\\]\\s*${esc(q)}\\s*(.*?)\\s*$`, 'i');
      const m = boxes.map((l) => re.exec(l)).find(Boolean);
      if (m && m[1] !== ' ' && m[2].toLowerCase() === 'no') confirmed += 1;
    }
    // Any checkbox line that is not a v2 question fails the spec.
    unknown = boxes.some((l) => {
      const text = l.replace(/^-\s+\[[ xX]\]\s*/, '').toLowerCase();
      return !RISK_QUESTIONS_V2.some((q) => text.startsWith(q.toLowerCase()));
    });
  } else if (risk.form === 'v1') {
    // v1: "- Question? no", first match per question. Other bullets are ignored, as in spec-check.
    for (const q of RISK_QUESTIONS_V1) {
      const re = new RegExp(`^-\\s+${esc(q)}\\s*(\\S+)\\s*$`, 'i');
      const m = raw.map((l) => re.exec(l)).find(Boolean);
      if (m && m[1].toLowerCase() === 'no') confirmed += 1;
    }
  }
  const low = (risk.form === 'v1' || risk.form === 'v2') && confirmed === list.length && !unknown;
  return { form: risk.form, total: list.length, confirmed, low };
}

// Split text on backticks into plain and code parts. An unmatched backtick stays plain text.
export function inlineParts(text) {
  const parts = [];
  const add = (code, t) => {
    if (t !== '') parts.push({ code, text: t });
  };
  let rest = String(text ?? '');
  for (;;) {
    const open = rest.indexOf('`');
    const close = open < 0 ? -1 : rest.indexOf('`', open + 1);
    if (close < 0) {
      add(false, rest);
      break;
    }
    add(false, rest.slice(0, open));
    add(true, rest.slice(open + 1, close));
    rest = rest.slice(close + 1);
  }
  return parts;
}
