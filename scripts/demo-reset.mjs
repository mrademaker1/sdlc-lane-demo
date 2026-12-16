// demo-reset.mjs: npm run demo:reset. Takes main and production back to the newest baseline tag
// with one PR (restore site, specs, tests; watch the checks; merge only when they are green).
// A real-work guard refuses first if a non-demo change to those folders merged since the tag.
// `--dry-run` prints every command and runs nothing. No shell, no force, no history rewrite.
// Node built-ins only.

import { spawnSync } from 'node:child_process';
import {
  PATHS,
  parseArgs,
  branchName,
  pickBaselineTag,
  preflight,
  aheadCheck,
  fetchTags,
  branchExists,
  shouldMerge,
  skipCheck,
  guardLog,
  parseGuardLog,
  parseMergeSubject,
  isDemoMerge,
  guardTouches,
  guardProblems,
  guardAdvice,
  resetCheck,
  steps,
  prNumberFromUrl,
  isNoreply,
  nextDemoText,
  formatCommand,
} from './demo-reset-plan.mjs';

// Parse the arguments. A bad one prints the usage line and exits 1.
let opts;
try {
  opts = parseArgs(process.argv.slice(2));
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const branch = branchName(Date.now());
const byName = (plan, name) => plan.find((s) => s.name === name);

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

// Advice once a PR exists: never re-run demo:reset (it would open a second PR).
function prOpenAdvice(n, lead) {
  return `${lead} Nothing is armed. Then: (1) gh pr checks ${n} --watch --fail-fast (after a re-run or fix), (2) gh pr merge ${n} --merge --delete-branch, (3) git switch main, (4) git pull --ff-only. Do not re-run npm run demo:reset: it would open a second PR.`;
}

// List the baseline tags and pick the newest. Returns { tag, status, error }.
function listTag() {
  const step = preflight()[3];
  const res = runCapture(step);
  const names = res.stdout.split('\n').map((t) => t.trim()).filter(Boolean);
  return { step, status: res.status, error: res.error, tag: pickBaselineTag(names) };
}

if (opts.dryRun) {
  // Print the whole plan and run nothing. The tag is a placeholder: finding it needs git.
  const plan = steps(branch, '<tag>');
  console.log('DRY RUN: nothing is executed.\n');
  console.log('Pre-flight (stop on failure):');
  for (const p of preflight()) console.log(`  [${p.name}] ${formatCommand(p)}`);
  console.log('  (clean tree: output must be empty; email: must be a noreply address;');
  console.log('   gh login: must exit 0; tags: newest demo-baseline / demo-baseline-N is used, none stops)');
  console.log('\nSteps:');
  for (const step of plan) {
    if (step.name === 'watch checks') console.log('  (wait 10 s: checks may not be registered yet)');
    console.log(`  [${step.name}] ${formatCommand(step)}`);
    if (step.name === 'pull') {
      const ahead = aheadCheck();
      console.log(`  [${ahead.name}] ${formatCommand(ahead)}   (must print 0, else stop)`);
      const fetch = fetchTags();
      console.log(`  [${fetch.name}] ${formatCommand(fetch)}   (then the newest tag is picked again)`);
      const skip = skipCheck('<tag>');
      console.log(`  [${skip.name}] ${formatCommand(skip)}   (exit 0: print "Nothing to reset" and stop)`);
      const guard = guardLog('<tag>');
      console.log(`  [${guard.name}] ${formatCommand(guard)}   (a merge since the tag from a branch other than spec-* or reset-demo-* that changed site, specs or tests stops the run; nothing is changed)`);
    }
    if (step.name === 'pr create') console.log('  (the PR number is read from the output)');
    if (step.name === 'watch checks') console.log('  (merge runs only if the watch exits 0)');
  }
  console.log(`\n${nextDemoText()}`);
  process.exit(0);
}

// Pre-flight: clean tree, noreply email, gh login, baseline tag.
const [pfTree, pfEmail, pfGh, pfTags] = preflight();

const tree = runCapture(pfTree);
if (tree.status !== 0 || tree.stdout.trim() !== '') {
  fail('clean tree', formatCommand(pfTree),
    'commit or discard your changes yourself, then run again.', tree.error);
}

const email = runCapture(pfEmail);
if (email.status !== 0 || !isNoreply(email.stdout)) {
  fail('email', formatCommand(pfEmail),
    'set a noreply address: git config user.email "<id>+<user>@users.noreply.github.com".', email.error);
}

const ghLogin = runCapture(pfGh);
if (ghLogin.status !== 0) {
  fail('gh login', formatCommand(pfGh), 'log in first: gh auth login.', ghLogin.error);
}

// A baseline tag must exist locally now. It is picked again after the pull.
const firstTag = listTag();
if (firstTag.status !== 0) {
  fail('tags', formatCommand(pfTags), 'fix the git error, then run again.', firstTag.error);
}
if (firstTag.tag === null) {
  fail('tags', formatCommand(pfTags),
    'No demo-baseline tag. Fetch them (git fetch origin --tags) or create one (README, "Baseline tags").');
}

const firstPlan = steps(branch, firstTag.tag);
must(firstPlan, 'switch main', 'fix the git error shown above, then run again.');
must(firstPlan, 'pull', 'main could not fast-forward. Fix main by hand, then run again.');

// Local main must not be ahead of origin/main.
const aheadStep = aheadCheck();
const ahead = runCapture(aheadStep);
if (ahead.status !== 0 || ahead.stdout.trim() !== '0') {
  fail('ahead check', formatCommand(aheadStep),
    'local main has unpushed commits. Push or remove them yourself, then run again.', ahead.error);
}

// Fetch tags, then pick the newest again. Use this tag for every later step.
const fetchStep = fetchTags();
const fetched = runInherit(fetchStep);
if (fetched.status !== 0) {
  fail('fetch tags', formatCommand(fetchStep), 'nothing was changed. Fix the git error, then run again.', fetched.error);
}
const secondTag = listTag();
if (secondTag.status !== 0 || secondTag.tag === null) {
  fail('tags', formatCommand(secondTag.step),
    'nothing was changed. No demo-baseline tag found after the fetch. Fix it, then run again.', secondTag.error);
}
const tag = secondTag.tag;
console.log(`Baseline: ${tag}`);
const plan = steps(branch, tag);

// Nothing to reset when the three folders already match the tag.
const skipStep = skipCheck(tag);
const skip = runInherit(skipStep);
if (skip.status === 0) {
  console.log(`Nothing to reset: ${PATHS.join(', ')} already match ${tag}.`);
  process.exit(0);
}
if (skip.status !== 1) {
  fail('skip check', formatCommand(skipStep), 'fix the git error shown above, then run again.', skip.error);
}

// Real-work guard: refuse if a non-demo change to the three folders merged since the tag.
// Nothing has been created yet, so every failure here changed nothing.
const guardStep = guardLog(tag);
const guardGitNext = 'nothing was changed. Fix the git error, then run again.';
const logRes = runCapture(guardStep);
if (logRes.status !== 0) {
  fail('guard', formatCommand(guardStep), guardGitNext, logRes.error);
}
// Demo merges (spec-*, reset-demo-*) need no diff. Every other entry is checked for the folders.
const guardEntries = parseGuardLog(logRes.stdout).map((entry) => {
  if (isDemoMerge(entry)) return { ...entry, touched: false };
  const touchStep = guardTouches(entry.sha);
  const touchRes = runCapture(touchStep);
  if (touchRes.status !== 0 && touchRes.status !== 1) {
    fail('guard', formatCommand(touchStep), guardGitNext, touchRes.error);
  }
  return { ...entry, touched: touchRes.status === 1 };
});
const guardBad = guardProblems(guardEntries);
if (guardBad.length === 0) {
  console.log(`Guard: every change to site, specs or tests since ${tag} is demo work.`);
} else {
  console.log(`Real (non-demo) changes to site, specs or tests since ${tag}:`);
  for (const bad of guardBad) {
    const short = bad.sha.slice(0, 7);
    const parsed = parseMergeSubject(bad.subject);
    console.log(parsed
      ? `  PR #${parsed.pr} from ${parsed.branch} (${short}): ${bad.subject}`
      : `  ${short} (not a PR merge): ${bad.subject}`);
  }
  // Tag advice: one change, or several (the newest merge holds them all).
  const advice = guardAdvice(guardEntries, guardBad, tag);
  const which = guardBad.length === 1
    ? 'That change merged while the board was at the baseline, so make it the new baseline.'
    : 'Those changes merged while the board was at the baseline, so make the newest one the new baseline.';
  const guardNext = advice.kind === 'tag'
    ? `nothing was changed. ${which} Run these two commands, then run npm run demo:reset again:`
      + advice.commands.map((c) => '\n    ' + c).join('')
    : `nothing was changed. Demo work and real work are mixed on main since ${tag}. Revert only the spec PR by hand (README, "Manual reset (fallback)"), then tag that reset merge as the next baseline (README, "Baseline tags").`;
  fail('guard', formatCommand(guardStep), guardNext);
}

const branchNext = `you may be on "${branch}" or main. Check "git status -sb", fix the error, then run again (delete a leftover branch yourself).`;
must(plan, 'branch', branchNext);
must(plan, 'restore', branchNext);
must(plan, 'commit', branchNext);
must(plan, 'push', `the commit is on local branch ${branch}. Fix the push error and run: git push -u origin ${branch}, then gh pr create --base main --fill, and finish by hand (README, "Manual reset (fallback)", steps 6-8).`);

// Open the PR; capture stdout to read the number, and echo it.
const prStep = byName(plan, 'pr create');
console.log(`\n$ ${formatCommand(prStep)}`);
const pr = spawnSync(prStep.cmd, prStep.args, { stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf8', shell: false });
process.stdout.write(pr.stdout || '');
if (pr.status !== 0) {
  fail('pr create', formatCommand(prStep),
    `branch ${branch} is pushed. Open the PR by hand (gh pr create --base main --fill), then finish by hand.`, pr.error);
}
const n = prNumberFromUrl(pr.stdout);
if (n === null) {
  fail('pr create', formatCommand(prStep),
    `the PR was probably created, but no number was read from the output. Find it for branch ${branch} with: gh pr list --head ${branch}. Then finish by hand: gh pr checks <n> --watch --fail-fast, then gh pr merge <n> --merge --delete-branch, then git switch main, then git pull --ff-only. Do not re-run npm run demo:reset; it would open a second PR.`);
}

// Wait for the checks to register, then watch. Merge only if the watch exits 0.
console.log('\nWaiting 10 s for the checks to register...');
sleep(10000);
const watch = withNumber(byName(plan, 'watch checks'), n);
const watched = runInherit(watch);
if (!shouldMerge(watched.status)) {
  fail('watch checks', formatCommand(watch), prOpenAdvice(n, `PR #${n} is open and NOT merged.`), watched.error);
}

const merge = withNumber(byName(plan, 'merge'), n);
const merged = runInherit(merge);
if (merged.status !== 0) {
  fail('merge', formatCommand(merge), prOpenAdvice(n, `PR #${n} may not be merged; check with gh pr view ${n}.`), merged.error);
}

const mergedNext = `PR #${n} is merged. Run by hand: git switch main, then git pull --ff-only.`;
must(plan, 'return to main', mergedNext);
must(plan, 'pull again', mergedNext);

// Delete the local branch only if it still exists (gh usually removed it). A failed delete is a warning.
if (runCapture(branchExists(branch)).status === 0) {
  const del = runInherit(byName(plan, 'delete local branch'));
  if (del.status !== 0) {
    console.warn(`Warning: could not delete local branch ${branch}. Delete it yourself if it is still there.`);
  }
}

// Reset check: any output means files still differ.
const check = resetCheck(tag);
const diff = runCapture(check);
if (diff.status !== 0) {
  fail('reset check', formatCommand(check), 'fix the git error shown, then run the command by hand.', diff.error);
}
if (diff.stdout.trim() !== '') {
  process.stdout.write(diff.stdout);
  fail('reset check', formatCommand(check),
    'the files above still differ from the baseline. Inspect them.');
}
console.log('Reset check: clean.');
console.log('Production deploys from main now; the live site shows the baseline in about a minute.');
console.log(`\n${nextDemoText()}`);
