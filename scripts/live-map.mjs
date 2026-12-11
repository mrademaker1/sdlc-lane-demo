// live-map.mjs: pure mapping from real-world signals to event fields for the live writers.
// No I/O except through the readFile argument. makeEvent (live-log.mjs) turns fields into events.
// Source to step table: docs/live-view-format.md, section "Writers".

// Which step each hooked agent type drives.
export const AGENT_STEPS = { builder: 4, 'test-writer': 5, reviewer: 7 };

// Check the spec argument. Returns { file, spec } for specs/SPEC-NNN-name.md, else null.
// The character set leaves no room for "..", slashes beyond the first, backslashes or absolute paths.
export function specArg(arg) {
  if (typeof arg !== 'string') return null;
  const m = /^specs\/(SPEC-(\d{3})[A-Za-z0-9-]*\.md)$/.exec(arg);
  return m ? { file: `specs/${m[1]}`, spec: `SPEC-${m[2]}` } : null;
}

// Run id from a time: live-YYYYMMDD-HHMM, in UTC.
export function runId(nowMs) {
  const iso = new Date(nowMs).toISOString(); // 2026-12-11T09:05:00.000Z
  return `live-${iso.slice(0, 10).replace(/-/g, '')}-${iso.slice(11, 16).replace(':', '')}`;
}

// "owner/repo" text from gh, or null if it does not look like that. "." and ".." parts are refused,
// so the text can never walk to another API path.
export function parseOwnerRepo(text) {
  const s = String(text ?? '').trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(s)) return null;
  return s.split('/').some((part) => part === '.' || part === '..') ? null : s;
}

// ---- Steps 1 to 3: the spec ----

// Fields for what changed between two spec snapshots { exists, qa }. prev may be null.
export function specEvents(prev, curr) {
  const before = prev || { exists: false, qa: null };
  if (!curr.exists) return [];
  const out = [];
  if (!before.exists) {
    out.push({ step: 1, actor: 'human', state: 'passed' }, { step: 2, actor: 'human', state: 'started' });
    if (curr.qa === 'approved') out.push({ step: 2, actor: 'human', state: 'passed' });
  } else if (before.qa !== 'approved' && curr.qa === 'approved') {
    out.push({ step: 2, actor: 'human', state: 'passed' });
  }
  return out;
}

// Fields for the spec-check result. Failed check names come from "FAIL  <spec>  <check>: ..." lines.
export function specCheckEvents(exitCode, stdout) {
  if (exitCode === 0) return [{ step: 3, actor: 'automation', state: 'passed' }];
  const names = [];
  for (const m of String(stdout ?? '').matchAll(/^FAIL\s+\S+\s+([\w-]+):/gm)) {
    if (!names.includes(m[1])) names.push(m[1]);
  }
  const facts = names.length > 0 ? names.map((n) => `failed: ${n}`) : ['spec check failed'];
  return [{ step: 3, actor: 'automation', state: 'bounced', facts }];
}

// Should spec-check run now? Yes when step 2 just passed, or when an approved spec was edited
// after the last step 3 result bounced. fields = this look's specEvents output.
export function needsSpecCheck(fields, prevText, text, curr, lastStep3) {
  const approvedNow = fields.some((f) => f.step === 2 && f.state === 'passed');
  const edited = Boolean(curr && curr.exists && curr.qa === 'approved')
    && prevText !== null && text !== prevText && lastStep3 === 'bounced';
  return approvedNow || edited;
}

// ---- Step 7: the reviewer's verdict ----

// Read the verdict from the first non-blank line: 'approved', 'changes' or null.
export function verdict(text) {
  if (typeof text !== 'string') return null;
  const line = text.split(/\r?\n/).find((l) => l.trim() !== '');
  if (line === undefined) return null;
  const word = line.replace(/^[#*_>\s]+/, '').replace(/[*_.:\s]+$/, '').toLowerCase();
  if (word === 'approved') return 'approved';
  if (word === 'changes needed') return 'changes';
  return null;
}

// Up to 3 numbered lines ("1. fix this") from a review, each cut to 80 characters.
export function fixLines(text) {
  if (typeof text !== 'string') return [];
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    if (m) out.push(Array.from(m[1].trim()).slice(0, 80).join(''));
    if (out.length >= 3) break;
  }
  return out;
}

// The last SubagentHandback message in a transcript (JSON lines, or one JSON document), or null.
function handbackMessage(text) {
  let found = null;
  // Walk any value, depth first, in document order. The last match wins.
  const walk = (node, depth) => {
    if (depth > 50 || node === null || typeof node !== 'object') return;
    if (node.name === 'SubagentHandback' && node.input && typeof node.input.message === 'string') {
      found = node.input.message;
    }
    for (const child of Array.isArray(node) ? node : Object.values(node)) walk(child, depth + 1);
  };
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    try {
      walk(JSON.parse(line), 0);
    } catch {
      // not a JSON line: skip it
    }
  }
  if (found === null) {
    try {
      walk(JSON.parse(text), 0);
    } catch {
      // not one JSON document either
    }
  }
  return found;
}

// ---- Steps 4, 5, 7: Claude Code subagent hooks ----

// Fields for one hook payload. Never throws. Copies no path or id from the payload.
export function hookEvents(payload, readFile) {
  try {
    if (!payload || typeof payload !== 'object') return [];
    const name = payload.hook_event_name;
    const has = (type) => typeof type === 'string' && Object.prototype.hasOwnProperty.call(AGENT_STEPS, type);

    if (name === 'SubagentStart') {
      if (!has(payload.agent_type)) return [];
      return [{ step: AGENT_STEPS[payload.agent_type], actor: 'agent', state: 'started' }];
    }

    if (name === 'PostToolUse') {
      if (payload.tool_name !== 'Agent' && payload.tool_name !== 'Task') return [];
      const type = payload.tool_input && payload.tool_input.subagent_type;
      const resp = payload.tool_response;
      if (!has(type) || !resp || resp.status !== 'async_launched') return [];
      const fields = { step: AGENT_STEPS[type], actor: 'agent', state: 'started' };
      if (typeof resp.resolvedModel === 'string' && resp.resolvedModel !== '') fields.model = resp.resolvedModel;
      return [fields];
    }

    if (name === 'SubagentStop') {
      const type = payload.agent_type;
      if (!has(type)) return [];
      if (type !== 'reviewer') return [{ step: AGENT_STEPS[type], actor: 'agent', state: 'passed' }];

      // Reviewer: read the verdict from the last message, else from the handback in the transcript.
      let text = payload.last_assistant_message;
      let v = verdict(text);
      if (v === null && typeof payload.agent_transcript_path === 'string') {
        try {
          const msg = handbackMessage(readFile(payload.agent_transcript_path));
          if (msg !== null) {
            text = msg;
            v = verdict(msg);
          }
        } catch {
          v = null;
        }
      }
      if (v === 'approved') return [{ step: 7, actor: 'agent', state: 'passed', facts: ['verdict: Approved'] }];
      if (v === 'changes') {
        return [{ step: 7, actor: 'agent', state: 'bounced', facts: ['verdict: Changes needed', ...fixLines(text)] }];
      }
      return [{ step: 7, actor: 'agent', state: 'needs-person', facts: ['verdict line not found'] }];
    }
    return [];
  } catch {
    return [];
  }
}

// ---- Steps 8 and 9: GitHub workflow runs ----

// API path for one workflow's runs created at or after sinceIso. ">=" is sent URL-encoded.
export function workflowRunsPath(slug, file, event, sinceIso) {
  const query = `${event ? `event=${event}&` : ''}created=%3E%3D${sinceIso}&per_page=10`;
  return `repos/${slug}/actions/workflows/${file}/runs?${query}`;
}

// The runs to look at from a runs-list body: oldest first, without GitHub's own Pages build runs.
export function newRuns(body) {
  const list = body && Array.isArray(body.workflow_runs) ? body.workflow_runs : [];
  return list.filter((r) => r && r.name !== 'pages build and deployment').sort((a, b) => a.id - b.id);
}

// True if a gh error text says the API refused for rate reasons (HTTP 403 or 429, or "rate limit").
export function isRateLimited(text) {
  return /\b(403|429)\b|rate limit/i.test(String(text ?? ''));
}

// Fields for a workflow run seen again. prev is the last seen { status } for this run id, or null.
export function runEvents(prev, run, step) {
  const common = { step, actor: 'automation' };
  const extras = { ref: String(run.id), links: [{ label: 'Workflow run', url: run.html_url }] };
  const started = { ...common, state: 'started', t: run.run_started_at || run.created_at, ...extras };
  const end = {
    ...common,
    state: run.conclusion === 'success' ? 'passed' : 'failed',
    t: run.updated_at,
    ...extras,
  };
  const done = run.status === 'completed';
  if (prev === null || prev === undefined) return done ? [started, end] : [started];
  if (prev.status !== 'completed' && done) return [end];
  return [];
}

// "failed at: <step>" for the first failed step across the jobs, or null.
export function failedStepFact(jobs) {
  const list = jobs && Array.isArray(jobs.jobs) ? jobs.jobs : [];
  for (const job of list) {
    const steps = job && Array.isArray(job.steps) ? job.steps : [];
    for (const s of steps) {
      if (s && s.conclusion === 'failure') return `failed at: ${s.name}`;
    }
  }
  return null;
}

// ---- Step 6: local code checks ----

// One fields object for the check results [{ name, ok }].
export function checksEvents(results) {
  const failed = results.find((r) => !r.ok);
  const fields = {
    step: 6,
    actor: 'automation',
    state: failed ? 'failed' : 'passed',
    facts: results.map((r) => `${r.name}: ${r.ok ? 'passed' : 'failed'}`),
  };
  if (failed) fields.note = `${failed.name} failed`;
  return fields;
}
