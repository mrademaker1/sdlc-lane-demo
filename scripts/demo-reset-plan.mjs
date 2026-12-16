// demo-reset-plan.mjs: pure helpers for scripts/demo-reset.mjs. No I/O, no spawn.
// Holds the single list of commands that both the run and --dry-run use. Node built-ins only.

// The folders the demo changes. Baseline tags are demo-baseline (counts as 1) or demo-baseline-N.
export const PATHS = ['site', 'specs', 'tests'];
export const TAG_PATTERN = /^demo-baseline(?:-(\d+))?$/;

// Parse argv (without node and script). Only --dry-run is allowed.
export function parseArgs(argv) {
  let dryRun = false;
  for (const arg of argv) {
    if (arg === '--dry-run') dryRun = true;
    else throw new Error(`Usage: npm run demo:reset [-- --dry-run] (unknown argument: ${arg})`);
  }
  return { dryRun };
}

// Branch name from a time in ms, in UTC: reset-demo-YYYYMMDD-HHMM.
export function branchName(nowMs) {
  const iso = new Date(nowMs).toISOString(); // 2026-12-14T09:05:00.000Z
  const date = iso.slice(0, 10).replace(/-/g, '');
  const time = iso.slice(11, 16).replace(':', '');
  return `reset-demo-${date}-${time}`;
}

// The newest baseline tag name from a list of tag names, or null. Plain demo-baseline is number 1.
export function pickBaselineTag(names) {
  let best = null;
  let bestNum = -1;
  for (const name of names) {
    const match = TAG_PATTERN.exec(name);
    if (!match) continue;
    const num = match[1] === undefined ? 1 : Number(match[1]);
    if (num > bestNum) {
      best = name;
      bestNum = num;
    }
  }
  return best;
}

// Pre-flight steps, in order. The runner checks the output of each.
export function preflight() {
  return [
    { name: 'clean tree', cmd: 'git', args: ['status', '--porcelain'] },
    { name: 'email', cmd: 'git', args: ['config', 'user.email'] },
    { name: 'gh login', cmd: 'gh', args: ['auth', 'status'] },
    { name: 'tags', cmd: 'git', args: ['tag', '--list', 'demo-baseline*'] },
  ];
}

// After pull: local main must not be ahead of origin/main. Output must be 0.
export function aheadCheck() {
  return { name: 'ahead check', cmd: 'git', args: ['rev-list', '--count', 'origin/main..main'] };
}

// Fetch tags from origin, so the newest baseline tag is found after the pull.
export function fetchTags() {
  return { name: 'fetch tags', cmd: 'git', args: ['fetch', 'origin', '--tags'] };
}

// Exit 0 means the local branch still exists (gh may have deleted it already).
export function branchExists(branch) {
  return {
    name: 'branch exists',
    cmd: 'git',
    args: ['rev-parse', '--verify', '--quiet', 'refs/heads/' + branch],
  };
}

// Merge gate: true only when the watch exited with the number 0.
export function shouldMerge(watchStatus) {
  return watchStatus === 0;
}

// Exit 0 means the three folders already match the tag: nothing to reset.
export function skipCheck(tag) {
  return { name: 'skip check', cmd: 'git', args: ['diff', '--quiet', tag, 'HEAD', '--', ...PATHS] };
}

// Real-work guard. List the merges on main since the tag, oldest first, first parent only.
// Each line is: <sha> TAB <parent shas, space-separated> TAB <subject>.
export function guardLog(tag) {
  return {
    name: 'guard',
    cmd: 'git',
    args: ['log', '--first-parent', '--reverse', '--format=%H%x09%P%x09%s', tag + '..HEAD'],
  };
}

// Parse the guardLog output into [{ sha, parents, subject }], in input order. Blank lines are
// skipped. Everything after the second tab is the subject (it may hold tabs itself).
export function parseGuardLog(stdout) {
  const entries = [];
  for (const line of String(stdout).split('\n')) {
    if (line.trim() === '') continue;
    const first = line.indexOf('\t');
    const second = first === -1 ? -1 : line.indexOf('\t', first + 1);
    if (second === -1) continue;
    const parents = line.slice(first + 1, second).split(' ').filter(Boolean);
    entries.push({ sha: line.slice(0, first), parents, subject: line.slice(second + 1) });
  }
  return entries;
}

// { pr, branch } from "Merge pull request #<n> from <owner>/<branch>", else null.
// The owner has no "/" or whitespace. The branch is everything after the first "/", no whitespace.
export function parseMergeSubject(subject) {
  const match = /^Merge pull request #(\d+) from ([^/\s]+)\/(\S+)$/.exec(String(subject));
  return match ? { pr: Number(match[1]), branch: match[3] } : null;
}

// True only for a two-parent merge of a spec-* (demo run) or reset-demo-* (reset) branch.
export function isDemoMerge(entry) {
  if (entry.parents.length !== 2) return false;
  const parsed = parseMergeSubject(entry.subject);
  return parsed !== null && (/^spec-/.test(parsed.branch) || /^reset-demo-/.test(parsed.branch));
}

// Exit 0: the merge did not touch the three folders. 1: it did. Anything else: git error.
export function guardTouches(sha) {
  return {
    name: 'guard touches',
    cmd: 'git',
    args: ['diff', '--quiet', sha + '^1', sha, '--', ...PATHS],
  };
}

// The entries that are real work: not a demo merge, and touched the folders. Fails closed:
// direct commits and unparseable subjects that touched the folders count. Input order kept.
export function guardProblems(entries) {
  return entries.filter((entry) => !isDemoMerge(entry) && entry.touched === true);
}

// The next baseline tag name: demo-baseline -> demo-baseline-2, demo-baseline-N -> -(N+1).
export function nextTagName(tag) {
  const match = TAG_PATTERN.exec(tag);
  if (!match) throw new Error(`Not a baseline tag name: ${tag}`);
  const num = match[1] === undefined ? 1 : Number(match[1]);
  return `demo-baseline-${num + 1}`;
}

// What to do about the problems. Walk the entries in order, tracking whether demo work is live
// (a spec-* merge turns it on, a reset-demo-* merge turns it off). A problem reached while demo
// work is live means mixed history: manual revert only. Otherwise tag the newest problem.
export function guardAdvice(entries, problems, tag) {
  const problemShas = new Set(problems.map((p) => p.sha));
  let demoLive = false;
  for (const entry of entries) {
    if (isDemoMerge(entry)) {
      const kind = parseMergeSubject(entry.subject).branch;
      demoLive = kind.startsWith('spec-');
    } else if (demoLive && problemShas.has(entry.sha)) {
      return { kind: 'manual' };
    }
  }
  const next = nextTagName(tag);
  const newest = problems[problems.length - 1];
  return {
    kind: 'tag',
    tag: next,
    sha: newest.sha,
    commands: ['git tag ' + next + ' ' + newest.sha, 'git push origin ' + next],
  };
}

// The last step: any output means files still differ from the tag.
export function resetCheck(tag) {
  return {
    name: 'reset check',
    cmd: 'git',
    args: ['--no-pager', 'diff', '--stat', tag, 'main', '--', ...PATHS],
  };
}

// The ordered run steps. "<n>" is a placeholder the runner replaces with the PR number.
export function steps(branch, tag) {
  return [
    { name: 'switch main', cmd: 'git', args: ['switch', 'main'] },
    { name: 'pull', cmd: 'git', args: ['pull', '--ff-only'] },
    { name: 'branch', cmd: 'git', args: ['switch', '-c', branch] },
    {
      name: 'restore',
      cmd: 'git',
      args: ['restore', `--source=${tag}`, '--staged', '--worktree', '--', ...PATHS],
    },
    {
      name: 'commit',
      cmd: 'git',
      args: ['commit', '-m', 'Reset site, specs and tests to ' + tag],
    },
    { name: 'push', cmd: 'git', args: ['push', '-u', 'origin', branch] },
    { name: 'pr create', cmd: 'gh', args: ['pr', 'create', '--base', 'main', '--fill'] },
    { name: 'watch checks', cmd: 'gh', args: ['pr', 'checks', '<n>', '--watch', '--fail-fast'] },
    { name: 'merge', cmd: 'gh', args: ['pr', 'merge', '<n>', '--merge', '--delete-branch'] },
    { name: 'return to main', cmd: 'git', args: ['switch', 'main'] },
    { name: 'pull again', cmd: 'git', args: ['pull', '--ff-only'] },
    { name: 'delete local branch', cmd: 'git', args: ['branch', '-d', branch] },
    resetCheck(tag),
  ];
}

// Pull the PR number out of text that holds a /pull/<digits> URL. Null if none.
export function prNumberFromUrl(text) {
  const match = /\/pull\/(\d+)/.exec(String(text));
  return match ? Number(match[1]) : null;
}

// True only for a GitHub noreply address with a non-empty local part.
export function isNoreply(email) {
  const suffix = '@users.noreply.github.com';
  const value = String(email).trim();
  return value.endsWith(suffix) && value.length > suffix.length;
}

// The next-demo lines, copied from the README Scenario A section.
export function nextDemoText() {
  return [
    'Next demo:',
    '  1. npm run live-view',
    '  2. npm run live -- specs/SPEC-014-due-date.md',
    '  3. QA URL: http://127.0.0.1:4174/v2/?mode=live&log=logs/live.jsonl&spec=specs/SPEC-014-due-date.md&layout=qa',
    '  4. On stage, step 1 copies demo/SPEC-014-due-date-v2.md to specs/SPEC-014-due-date.md.',
  ].join('\n');
}

// A step as one printable line. Args with a space are double-quoted so the line can be pasted.
export function formatCommand(step) {
  const args = step.args.map((a) => (/\s/.test(a) ? `"${a}"` : a));
  return step.cmd + ' ' + args.join(' ');
}
