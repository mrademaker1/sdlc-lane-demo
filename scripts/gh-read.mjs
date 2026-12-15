// gh-read.mjs: npm run gh:read <path> [key=value ...]. One read-only GET to the GitHub API for this
// repo (taken from the origin remote). No token, fixed host, redirects refused. Prints the JSON as received.
// Unauthenticated limit: 60 requests per hour per IP.
// Claude calls the direct form: node --use-env-proxy scripts/gh-read.mjs ...
// (--use-env-proxy makes Node's fetch use HTTPS_PROXY when it is set, as in the agent sandbox.)
// Node built-ins only.

import { spawnSync } from 'node:child_process';
import {
  USAGE,
  ownerRepoFromRemote,
  parseTarget,
  buildUrl,
  requestOptions,
} from './gh-read-plan.mjs';

// Print one line to stderr and exit 1. Never a stack trace.
function die(message) {
  console.error(message);
  process.exit(1);
}

const args = process.argv.slice(2);

// 1. Check the shape of the arguments first. No git, no network.
try {
  parseTarget(args);
} catch {
  die(USAGE);
}

// 2. Read the repo from the origin remote. Only a github.com remote is accepted.
const remote = spawnSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8', shell: false });
const ownerRepo = remote.status === 0 ? ownerRepoFromRemote(remote.stdout) : null;
if (ownerRepo === null) die('origin is not a github.com repo. Likely causes: not run inside this repo, no origin remote, git not found, or origin points to another host.');

// Parse again with the real owner: head=<owner>:<branch> must name this repo's owner. Then build the URL.
let url;
try {
  const target = parseTarget(args, ownerRepo.split('/')[0]);
  url = buildUrl(ownerRepo, target);
} catch (err) {
  die(err.message === USAGE ? USAGE : 'could not build a safe request URL');
}

// 3. Send the GET. 15 s limit.
let res;
let body;
try {
  res = await fetch(url, { ...requestOptions(), signal: AbortSignal.timeout(15000) });
  body = await res.text();
} catch (err) {
  const code = err && err.cause && err.cause.code ? ` (${err.cause.code})` : '';
  die(`request failed: ${err && err.name ? err.name : 'Error'}${code}. Likely causes: no network, the sandbox proxy was not used (run with node --use-env-proxy), a timeout, or a redirect (refused).`);
}

// 4. 200: print the body exactly as received. Anything else: status and body to stderr, exit 1.
// exitCode, not process.exit(): writes to a pipe can be asynchronous, and exit() could cut a large body short.
if (res.status === 200) {
  process.stdout.write(body);
  process.exitCode = 0;
} else {
  console.error(`HTTP ${res.status}`);
  console.error(body);
  if (res.status === 403 || res.status === 429) {
    const reset = Number(res.headers.get('x-ratelimit-reset'));
    if (Number.isFinite(reset) && reset > 0) {
      console.error(`Rate limit resets at ${new Date(reset * 1000).toISOString()}. A 403 can also mean no access to the repo.`);
    } else {
      console.error('A 403 or 429 means the rate limit (60 per hour) is used up, or there is no access to the repo.');
    }
  }
  process.exitCode = 1;
}
