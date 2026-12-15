// ship-plan.mjs: pure helpers for scripts/ship.mjs. No I/O, no spawn.
// Holds the single list of commands that both the run and --dry-run use. Node built-ins only.

import {
  isNoreply,
  prNumberFromUrl,
  shouldMerge,
  branchExists,
  formatCommand,
} from './demo-reset-plan.mjs';

// Re-export the shared helpers so the runner and the tests import everything from here.
export { isNoreply, prNumberFromUrl, shouldMerge, branchExists, formatCommand };

// Parse argv (without node and script). Only --dry-run is allowed.
export function parseArgs(argv) {
  let dryRun = false;
  for (const arg of argv) {
    if (arg === '--dry-run') dryRun = true;
    else throw new Error(`Usage: npm run ship [-- --dry-run] (unknown argument: ${arg})`);
  }
  return { dryRun };
}

// Local pre-flight steps, in order. No network. The runner checks the output of each.
export function preflightLocal() {
  return [
    { name: 'clean tree', cmd: 'git', args: ['status', '--porcelain'] },
    { name: 'branch', cmd: 'git', args: ['branch', '--show-current'] },
    { name: 'email', cmd: 'git', args: ['config', 'user.email'] },
  ];
}

// Branch names this script accepts: letters, digits, . _ / -, starting with a letter or digit.
// This blocks a leading "+" (a force-push refspec) and characters that are unsafe to paste.
export const SAFE_BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

// Null if the trimmed name is a usable branch; a reason string for a detached HEAD, main or an unsafe name.
export function branchProblem(name) {
  const value = String(name).trim();
  if (value === '') return 'HEAD is detached (no current branch)';
  if (value === 'main') return 'you are on main';
  if (!SAFE_BRANCH.test(value)) return 'the branch name must use only letters, digits, . _ / - and start with a letter or digit';
  return null;
}

// The full commit hash of HEAD: the exact commit that must be checked and merged.
export function headSha() {
  return { name: 'head sha', cmd: 'git', args: ['rev-parse', 'HEAD'] };
}

// Fetch main from origin so the ahead check and the identity check use the real remote state.
export function fetchMain() {
  return { name: 'fetch', cmd: 'git', args: ['fetch', 'origin', 'main'] };
}

// Count the commits on HEAD that origin/main does not have. Must be at least 1.
export function aheadCount() {
  return { name: 'ahead check', cmd: 'git', args: ['rev-list', '--count', 'origin/main..HEAD'] };
}

// List short hash, author email and committer email (tab-separated) of each commit to ship.
export function commitIdentities() {
  return {
    name: 'commit identities',
    cmd: 'git',
    args: ['log', '--format=%h%x09%ae%x09%ce', 'origin/main..HEAD'],
  };
}

// The non-empty lines whose author or committer email is not noreply. A short line is bad.
export function badIdentities(text) {
  const bad = [];
  for (const line of String(text).split('\n')) {
    if (line.trim() === '') continue;
    const fields = line.split('\t');
    if (fields.length < 3 || !isNoreply(fields[1]) || !isNoreply(fields[2])) bad.push(line);
  }
  return bad;
}

// gh must be logged in. Exit 0 means yes.
export function ghLogin() {
  return { name: 'gh login', cmd: 'gh', args: ['auth', 'status'] };
}

// List the open PRs from this branch into main. --head also matches forks, so the
// isCrossRepository field is read to skip them.
export function findOpenPr(branch) {
  return {
    name: 'find PR',
    cmd: 'gh',
    args: [
      'pr', 'list', '--head', branch, '--base', 'main', '--state', 'open',
      '--json', 'number,headRefOid,isCrossRepository',
    ],
  };
}

// Parse JSON text; null when it is not valid JSON.
function parseJson(text) {
  try {
    return JSON.parse(String(text));
  } catch {
    return null;
  }
}

// The number of the first same-repo PR in the JSON list (isCrossRepository exactly false),
// or null for [], bad JSON, a non-array, only fork PRs, or no integer number.
export function prFromList(stdout) {
  const data = parseJson(stdout);
  if (!Array.isArray(data)) return null;
  for (const item of data) {
    if (item && item.isCrossRepository === false && Number.isInteger(item.number)) return item.number;
  }
  return null;
}

// Read the PR's head commit, base, origin and state. "<n>" is replaced with the PR number.
export function prHead() {
  return {
    name: 'PR head',
    cmd: 'gh',
    args: ['pr', 'view', '<n>', '--json', 'headRefOid,baseRefName,isCrossRepository,state'],
  };
}

// True only for an open, same-repo PR into main whose head is exactly the given commit.
export function headMatches(stdout, sha) {
  const pr = parseJson(stdout);
  if (!pr || typeof pr !== 'object' || Array.isArray(pr)) return false;
  return typeof sha === 'string' && sha !== ''
    && pr.headRefOid === sha
    && pr.baseRefName === 'main'
    && pr.isCrossRepository === false
    && pr.state === 'OPEN';
}

// The ordered run steps. "<n>" is a placeholder the runner replaces with the PR number.
// The merge only goes ahead if the PR head on GitHub is still the commit that was checked (sha).
export function steps(branch, sha) {
  return [
    { name: 'push', cmd: 'git', args: ['push', '-u', 'origin', branch] },
    { name: 'pr create', cmd: 'gh', args: ['pr', 'create', '--base', 'main', '--fill'] },
    { name: 'watch checks', cmd: 'gh', args: ['pr', 'checks', '<n>', '--watch', '--fail-fast'] },
    {
      name: 'merge',
      cmd: 'gh',
      args: ['pr', 'merge', '<n>', '--merge', '--delete-branch', '--match-head-commit', sha],
    },
    { name: 'return to main', cmd: 'git', args: ['switch', 'main'] },
    { name: 'pull', cmd: 'git', args: ['pull', '--ff-only'] },
    { name: 'delete local branch', cmd: 'git', args: ['branch', '-d', branch] },
  ];
}
