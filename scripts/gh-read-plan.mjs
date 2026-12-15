// gh-read-plan.mjs: pure helpers for scripts/gh-read.mjs. No I/O, no spawn.
// Validates the arguments and builds one read-only GitHub API URL. Node built-ins only.

import { parseOwnerRepo } from './live-map.mjs';
import { SAFE_BRANCH } from './ship-plan.mjs';

// The usage line: shown for every refused argument.
export const USAGE = 'Usage: npm run gh:read <path> [key=value ...] '
  + '(paths: pulls, pulls/<n>, commits/<sha>/check-runs, actions/runs, actions/runs/<id>, actions/runs/<id>/jobs; '
  + 'keys: state, head, base, branch, event, status, head_sha, filter, per_page)';

// The owner/repo from a git remote URL, or null. Only https://github.com/<o>/<r>[.git]
// and git@github.com:<o>/<r>[.git] pass. Any other host, scheme, port, credentials or extra path is null.
export function ownerRepoFromRemote(url) {
  if (typeof url !== 'string') return null;
  const text = url.trim().replace(/\.git$/, '');
  const match = /^https:\/\/github\.com\/([^/]+)\/([^/]+)$/.exec(text)
    || /^git@github\.com:([^/]+)\/([^/]+)$/.exec(text);
  if (!match) return null;
  return parseOwnerRepo(`${match[1]}/${match[2]}`);
}

// Every argument: only these characters, and never a leading "-" (so node and npm cannot read it as a flag).
const ARG_CHARS = /^[A-Za-z0-9_=:./-]+$/;

// The six allowed paths. Anything else is refused.
const PATHS = [
  /^pulls$/,
  /^pulls\/[1-9][0-9]{0,6}$/,
  /^commits\/[0-9a-f]{7,40}\/check-runs$/,
  /^actions\/runs$/,
  /^actions\/runs\/[1-9][0-9]{0,15}$/,
  /^actions\/runs\/[1-9][0-9]{0,15}\/jobs$/,
];

// True for a branch name that is safe and at most 100 characters.
function branchOk(value) {
  return value.length <= 100 && SAFE_BRANCH.test(value);
}

// One checker per allowed query key. owner is this repo's owner, or null when it is not known yet.
const QUERY_CHECKS = {
  state: (v) => ['open', 'closed', 'all'].includes(v),
  head: (v, owner) => {
    const at = v.indexOf(':');
    if (at < 1) return false;
    const headOwner = v.slice(0, at);
    return (owner === null || headOwner === owner) && branchOk(v.slice(at + 1));
  },
  base: (v) => branchOk(v),
  branch: (v) => branchOk(v),
  event: (v) => ['push', 'pull_request', 'workflow_dispatch'].includes(v),
  status: (v) => ['completed', 'in_progress', 'queued', 'success', 'failure'].includes(v),
  head_sha: (v) => /^[0-9a-f]{40}$/.test(v),
  filter: (v) => ['latest', 'all'].includes(v),
  per_page: (v) => /^([1-9][0-9]?|100)$/.test(v),
};

// Check the arguments and return { path, query } (query is [key, value] pairs in argument order).
// Throws Error(USAGE) on anything refused. With owner null (the runner's first, shape-only pass)
// the head owner is not compared yet; the runner parses again with the real owner before any request.
export function parseTarget(args, owner = null) {
  if (!Array.isArray(args) || args.length === 0) throw new Error(USAGE);
  for (const arg of args) {
    if (typeof arg !== 'string' || !ARG_CHARS.test(arg) || arg.startsWith('-')) throw new Error(USAGE);
  }
  const [path, ...pairs] = args;
  if (!PATHS.some((re) => re.test(path))) throw new Error(USAGE);
  const query = [];
  const seen = new Set();
  for (const pair of pairs) {
    const parts = pair.split('=');
    if (parts.length !== 2) throw new Error(USAGE);
    const [key, value] = parts;
    if (value === '' || seen.has(key) || !Object.hasOwn(QUERY_CHECKS, key)) throw new Error(USAGE);
    if (!QUERY_CHECKS[key](value, owner)) throw new Error(USAGE);
    seen.add(key);
    query.push([key, value]);
  }
  return { path, query };
}

// The full API URL for owner/repo and a parsed target. Re-parsed as a last guard: https, api.github.com,
// no port, no credentials, and a path inside this repo. Throws if any of that is off.
export function buildUrl(ownerRepo, target) {
  const clean = parseOwnerRepo(ownerRepo);
  if (clean === null) throw new Error('bad owner/repo');
  const qs = target.query.length > 0
    ? `?${target.query.map(([k, v]) => `${k}=${v}`).join('&')}`
    : '';
  const text = `https://api.github.com/repos/${clean}/${target.path}${qs}`;
  const url = new URL(text);
  const ok = url.protocol === 'https:'
    && url.hostname === 'api.github.com'
    && url.port === ''
    && url.username === ''
    && url.password === ''
    && url.pathname.startsWith(`/repos/${clean}/`);
  if (!ok) throw new Error('URL failed the safety check');
  return text;
}

// The fetch options: GET only, no credentials, redirects refused so the host cannot change.
export function requestOptions() {
  return {
    method: 'GET',
    redirect: 'error',
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'sdlc-lane-demo-gh-read',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  };
}
