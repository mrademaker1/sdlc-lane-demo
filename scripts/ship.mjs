// ship.mjs: npm run ship. Ships a committed feature branch: push, open or reuse the PR, check that
// the PR head is the local commit, watch the checks, merge only when they are green (and only that
// commit), return to main, pull, delete the local branch.
// `--dry-run` prints every command and runs nothing. No shell, no force, no rebase.
// Node built-ins only.

import { spawnSync } from 'node:child_process';
import {
  parseArgs,
  preflightLocal,
  branchProblem,
  headSha,
  fetchMain,
  aheadCount,
  commitIdentities,
  badIdentities,
  ghLogin,
  findOpenPr,
  prFromList,
  prHead,
  headMatches,
  steps,
  prNumberFromUrl,
  shouldMerge,
  branchExists,
  isNoreply,
  formatCommand,
} from './ship-plan.mjs';

// Parse the arguments. A bad one prints the usage line and exits 1.
let opts;
try {
  opts = parseArgs(process.argv.slice(2));
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const byName = (plan, name) => plan.find((s) => s.name === name);

// How long to wait for GitHub to show the pushed commit as the PR head, and for checks to register.
const HEAD_TRIES = 15;
const HEAD_PAUSE_MS = 2000;
const CHECKS_WAIT_MS = 10000;

// Print a failure: step name, exact command, spawn error if any, what to do next. Then exit 1.
function fail(name, command, next, error) {
  console.error(`\nFAILED at step "${name}"`);
  console.error(`  Command: ${command}`);
  if (error) console.error(`  Error: ${error.message}`);
  console.error(`  Next: ${next}`);
  process.exit(1);
}

// Replace the "<n>" placeholder in a step's args with the PR number.
function withNumber(step, n) {
  return { ...step, args: step.args.map((a) => (a === '<n>' ? String(n) : a)) };
}

// Run a step with its output on this terminal. Returns { status, error }.
function runInherit(step) {
  console.log(`\n$ ${formatCommand(step)}`);
  const res = spawnSync(step.cmd, step.args, { stdio: 'inherit', shell: false });
  return { status: res.status, error: res.error };
}

// Run a step and capture its stdout. Returns { status, stdout, error }.
function runCapture(step) {
  const res = spawnSync(step.cmd, step.args, { encoding: 'utf8', shell: false });
  return { status: res.status, stdout: res.stdout || '', error: res.error };
}

// Block for ms without spinning.
function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// Run a plain step; stop with the given advice if it exits non-zero.
function must(plan, name, next) {
  const step = byName(plan, name);
  const res = runInherit(step);
  if (res.status !== 0) fail(name, formatCommand(step), next, res.error);
}

if (opts.dryRun) {
  // Print the whole plan and run nothing, not even git reads. Branch, commit and PR number are placeholders.
  const [pfTree, pfBranch, pfEmail] = preflightLocal();
  const plan = steps('<branch>', '<sha>');
  console.log('DRY RUN: nothing is executed.\n');
  console.log('Pre-flight (stop on failure):');
  console.log(`  [${pfTree.name}] ${formatCommand(pfTree)}   (output must be empty)`);
  console.log(`  [${pfBranch.name}] ${formatCommand(pfBranch)}   (must not be empty or main; letters, digits, . _ / - only)`);
  console.log(`  [${pfEmail.name}] ${formatCommand(pfEmail)}   (must be a noreply address)`);
  const sha = headSha();
  console.log(`  [${sha.name}] ${formatCommand(sha)}   (the commit <sha> that is checked and merged)`);
  for (const p of [fetchMain(), aheadCount(), commitIdentities(), ghLogin()]) {
    let note = '';
    if (p.name === 'ahead check') note = '   (must print 1 or more, else stop)';
    if (p.name === 'commit identities') note = '   (every author and committer must be noreply)';
    if (p.name === 'gh login') note = '   (must exit 0)';
    console.log(`  [${p.name}] ${formatCommand(p)}${note}`);
  }
  console.log('\nSteps:');
  for (const step of plan) {
    if (step.name === 'pr create') {
      const find = findOpenPr('<branch>');
      console.log(`  [${find.name}] ${formatCommand(find)}   (an open same-repo PR into main is reused: pr create is skipped)`);
    }
    console.log(`  [${step.name}] ${formatCommand(step)}`);
    if (step.name === 'pr create') {
      console.log('  (the PR number is read from the output)');
      const head = prHead();
      console.log(`  [${head.name}] ${formatCommand(head)}   (repeated for up to ${(HEAD_TRIES * HEAD_PAUSE_MS) / 1000} s until the head is <sha>, open, into main, not a fork; else stop)`);
      console.log(`  (wait ${CHECKS_WAIT_MS / 1000} s: checks may not be registered yet)`);
    }
    if (step.name === 'watch checks') console.log('  (merge runs only if the watch exits 0)');
    if (step.name === 'merge') console.log('  (GitHub refuses the merge if the PR head is no longer <sha>)');
    if (step.name === 'delete local branch') console.log('  (runs only if the local branch still exists; a failed delete is a warning)');
  }
  console.log('\nThen: "Shipped PR #<n>. Production deploys from main." No deploy checks.');
  process.exit(0);
}

// Local pre-flight: clean tree, a usable branch, a noreply email, the local commit. No network yet.
const [pfTree, pfBranch, pfEmail] = preflightLocal();

const tree = runCapture(pfTree);
if (tree.status !== 0 || tree.stdout.trim() !== '') {
  // Show what is dirty so the operator sees it without running git status.
  if (tree.status === 0) {
    console.error('\nUncommitted changes (git status --porcelain):');
    for (const line of tree.stdout.split('\n')) if (line.trim() !== '') console.error(`  ${line}`);
  }
  fail('clean tree', formatCommand(pfTree),
    'nothing was changed. Commit or discard your changes yourself, then run again.', tree.error);
}

const branchRes = runCapture(pfBranch);
const problem = branchRes.status === 0 ? branchProblem(branchRes.stdout) : 'git could not read the current branch';
if (problem !== null) {
  fail('branch', formatCommand(pfBranch),
    `nothing was changed (${problem}). Switch to your feature branch (git switch <branch>), or rename a branch with an unsafe name (git branch -m <new-name>), then run again.`, branchRes.error);
}
const branch = branchRes.stdout.trim();

const email = runCapture(pfEmail);
if (email.status !== 0 || !isNoreply(email.stdout)) {
  fail('email', formatCommand(pfEmail),
    'nothing was changed. Set a noreply address: git config user.email "<id>+<user>@users.noreply.github.com".', email.error);
}

const shaStep = headSha();
const shaRes = runCapture(shaStep);
const sha = shaRes.stdout.trim();
if (shaRes.status !== 0 || !/^[0-9a-f]{40}$/.test(sha)) {
  fail('head sha', formatCommand(shaStep), 'nothing was changed. Fix the git error, then run again.', shaRes.error);
}

// Network pre-flight: fetch, ahead check, commit identities, gh login.
const fetchStep = fetchMain();
const fetched = runInherit(fetchStep);
if (fetched.status !== 0) {
  fail('fetch', formatCommand(fetchStep), 'nothing was changed. Fix the git or network error, then run again.', fetched.error);
}

const aheadStep = aheadCount();
const ahead = runCapture(aheadStep);
const aheadNum = Number(ahead.stdout.trim());
if (ahead.status !== 0 || ahead.stdout.trim() === '' || !Number.isInteger(aheadNum)) {
  fail('ahead check', formatCommand(aheadStep), 'nothing was changed. Fix the git error, then run again.', ahead.error);
}
if (aheadNum < 1) {
  fail('ahead check', formatCommand(aheadStep),
    `nothing was changed. Nothing to ship: no commits ahead of origin/main. If the PR is already merged, finish by hand: git switch main, then git pull --ff-only, then git branch -d ${branch}.`);
}

const idStep = commitIdentities();
const ids = runCapture(idStep);
if (ids.status !== 0) {
  fail('commit identities', formatCommand(idStep), 'nothing was changed. Fix the git error, then run again.', ids.error);
}
const bad = badIdentities(ids.stdout);
if (bad.length > 0) {
  console.error('\nCommits with a non-noreply author or committer (hash, author, committer):');
  for (const line of bad) console.error(`  ${line.split('\t').join('  ')}`);
  fail('commit identities', formatCommand(idStep),
    'nothing was changed. Fix the commits above by hand. Rewriting history needs the repo owner\'s explicit yes. Never force-push.');
}

const loginStep = ghLogin();
const login = runCapture(loginStep);
if (login.status !== 0) {
  fail('gh login', formatCommand(loginStep), 'nothing was changed. Log in first: gh auth login.', login.error);
}

const plan = steps(branch, sha);

// Push the branch. A rejected push means the remote branch has commits you don't have: fix by hand, never force.
must(plan, 'push',
  'nothing was pushed. Fix the push error by hand (never force-push). If the remote branch has commits you do not have, look at them before you pull them. Then run again.');

// Reuse an open same-repo PR from this branch into main; otherwise create one.
const findStep = findOpenPr(branch);
const found = runCapture(findStep);
if (found.status !== 0) {
  fail('find PR', formatCommand(findStep),
    `branch ${branch} is pushed. Fix the gh error shown, then re-run npm run ship.`, found.error);
}
let n = prFromList(found.stdout);
if (n !== null) {
  console.log(`\nReusing open PR #${n}`);
} else {
  // Open the PR; capture stdout to read the number, and echo it.
  const prStep = byName(plan, 'pr create');
  console.log(`\n$ ${formatCommand(prStep)}`);
  const pr = spawnSync(prStep.cmd, prStep.args, { stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf8', shell: false });
  process.stdout.write(pr.stdout || '');
  const prNext = `branch ${branch} is pushed and the PR may exist. Check with: gh pr list --head ${branch}. Then re-run npm run ship (it reuses the open PR).`;
  if (pr.status !== 0) fail('pr create', formatCommand(prStep), prNext, pr.error);
  n = prNumberFromUrl(pr.stdout);
  if (n === null) fail('pr create', formatCommand(prStep), `no PR number was read from the output. ${prNext}`);
}

// The PR head on GitHub must be the local commit before its checks mean anything. GitHub can take a
// moment to move the head after a push, so ask again for a short while.
const headStep = withNumber(prHead(), n);
console.log(`\n$ ${formatCommand(headStep)}   (until the head is ${sha.slice(0, 7)})`);
let head = null;
let headOk = false;
for (let i = 0; i < HEAD_TRIES && !headOk; i += 1) {
  if (i > 0) sleep(HEAD_PAUSE_MS);
  head = runCapture(headStep);
  headOk = head.status === 0 && headMatches(head.stdout, sha);
}
if (!headOk) {
  fail('PR head', formatCommand(headStep),
    `PR #${n} was NOT merged by this run. On GitHub its head is not your commit ${sha.slice(0, 7)}, or it is not an open PR from this repo into main. Check with: gh pr view ${n}. If GitHub was only slow, re-run npm run ship.`,
    head.error);
}

// Wait for the checks to register, then watch. Merge only if the watch exits 0.
console.log(`\nWaiting ${CHECKS_WAIT_MS / 1000} s for the checks to register...`);
sleep(CHECKS_WAIT_MS);
const watch = withNumber(byName(plan, 'watch checks'), n);
const watched = runInherit(watch);
if (!shouldMerge(watched.status)) {
  fail('watch checks', formatCommand(watch),
    `PR #${n} is open and NOT merged. If a check failed on your code: fix it, commit, then re-run npm run ship (it reuses PR #${n}). If the watch itself stopped (no checks registered yet, network, Ctrl-C): re-run npm run ship. If a check is flaky: re-run the failed jobs from the PR's Checks tab, then re-run npm run ship.`,
    watched.error);
}

// Merge exactly the commit that was checked.
const merge = withNumber(byName(plan, 'merge'), n);
const merged = runInherit(merge);
if (merged.status !== 0) {
  fail('merge', formatCommand(merge),
    `PR #${n} may or may not be merged. Check with: gh pr view ${n}. If it says MERGED: git switch main, then git pull --ff-only, then git branch -d ${branch}. If it says OPEN: fix what gh reported (a conflict, a required check, or a new commit on the PR), then re-run npm run ship.`,
    merged.error);
}

must(plan, 'return to main', `PR #${n} is merged. Finish by hand: git switch main, then git pull --ff-only, then git branch -d ${branch}.`);
must(plan, 'pull', `PR #${n} is merged and you are on main, but main did not fast-forward. Fix local main by hand (it may have commits that are not on origin/main), then git branch -d ${branch}.`);

// Delete the local branch only if it still exists (gh usually removed it). A failed delete is a warning.
if (runCapture(branchExists(branch)).status === 0) {
  const del = runInherit(byName(plan, 'delete local branch'));
  if (del.status !== 0) {
    console.warn(`Warning: could not delete local branch ${branch}. Delete it yourself if it is still there.`);
  }
}

console.log(`\nShipped PR #${n}. Production deploys from main.`);
