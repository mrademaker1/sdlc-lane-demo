---
name: run-lane
description: Runs the lane for one QA-approved spec, from the spec check to "ready to commit". Spec check, builder and test-writer in parallel, code checks, reviewer, and a fix loop capped at 3 tries. Stops before commit. Started only by a person.
argument-hint: specs/SPEC-NNN-name.md
disable-model-invocation: true
---

# Run the lane for $ARGUMENTS

You run a fixed script. Follow the steps in order. Do not skip, reorder or add steps.
A person approved the spec. A person commits, pushes and merges. You do neither.

## Rules for the whole run
- You never commit, push, open a PR, merge, stash, restore, reset or delete files. Git use is limited to `git status`, `git diff`, `git branch --show-current` and the one `git switch -c` in step 0.
- One command per Bash call. No pipes, no `&&`, no `VAR=value` prefixes. Run commands from the project folder in their plain form.
- You do not edit files yourself. Only the builder and the test-writer change files.
- Do not change `specs/`, `scripts/`, `quality/`, `.github/` or `.claude/`. A finding there stops the run (step 5).
- Every stop prints: `Lane stopped at <step>: <reason>`, then what is on disk now, then what the person can do next. A stop leaves the branch with its uncommitted work.
- Keep a try count. Try 1 is the first build. Each fix round adds one try. The cap is 3 tries.
- Build nothing beyond these steps. Extra ideas go in the end report under "Not requested, your call".

## Step 0: gate
1. The argument must match `specs/SPEC-NNN-name.md`: `specs/`, then `SPEC-` and three digits, then only letters, digits and dashes, then `.md`. No `..`, no other slashes. Otherwise stop: "Usage: /run-lane specs/SPEC-NNN-name.md".
2. Read the spec. The first non-blank line after the title must be exactly `QA review: approved`. Otherwise stop: "QA has not approved this spec. Change the line to `QA review: approved`, then run /run-lane again."
3. Run `git status --short`. The only allowed change is the spec file itself (new or modified). Anything else: stop and list it. Do not clean it up.
4. Branch name: the spec file name without `.md`, in lower case (for example `specs/SPEC-014-due-date.md` gives `spec-014-due-date`).
   - Run `git branch --show-current`.
   - On that branch already: continue.
   - On `main`: run `git switch -c <branch>`. If it fails, stop with its output.
   - On any other branch: stop.
5. Read the spec's `## Acceptance criteria`. Keep the list of `AC-n` lines. These are the IN list for steps 2 and 5.

## Step 1: spec check (lane step 3)
- Run `node scripts/spec-check.mjs <spec>`.
- Fail: stop with the full output.

## Step 2: build and tests (lane steps 4 and 5), try 1
- Launch the `builder` and the `test-writer` agents in ONE message, so they run in parallel. Use the briefs below.
- Wait until BOTH have reported. Do not start step 3 before that.
- If either agent reports that it stopped, refused, errored or had a tool refused: stop the lane with that report. Do not run the checks.
- Keep each report's "Changed but NOT asked for by the spec" and "Not requested, your call" lists for the end report.

Builder brief:
- **Need:** build `<SPEC-NNN>` from `<spec>` on branch `<branch>` (already checked out; do not switch branches).
- **IN:** the AC lines from step 0, copied exactly.
- **OUT:** everything else. No changes outside `site/`.
- Build only what IN lists. Build nothing else. List any extra idea under "Not requested, your call", with its cost. Do not build it.
- The report names everything built that was not in the spec, or "none".
- If the spec looks wrong or too small, stop and say so. Do not widen it.
- Create and edit files with Write and Edit only. One command per Bash call. No git write commands.
- Report the exact commands you ran and their pass and fail counts.

Test-writer brief:
- **Need:** write tests for `<SPEC-NNN>` from `<spec>`.
- **IN:** the AC lines from step 0, copied exactly. Every AC needs at least one test whose title carries `<SPEC-NNN> AC-n`.
- **OUT:** everything else. No changes outside `tests/unit/` and `tests/browser/`.
- The same scope and working rules as the builder brief.
- Browser tests cannot run here (the sandbox blocks local ports). They run on CI at lane step 8. Say which tests you could not run. Trace each browser test once against the spec before you report.

## Step 3: code checks (lane step 6)
- Run `npm run checks:local` (lint, unit tests, audit, criteria gate).
- Pass: go to step 4.
- Fail: go to step 5 with the failing output.
- Browser tests are not part of this step. They run on CI at lane step 8.

## Step 4: review (lane step 7)
- Launch the `reviewer` agent with this brief:
  - Review `<SPEC-NNN>` (`<spec>`) on branch `<branch>` against your checklist.
  - The work is uncommitted. New files are untracked, so `git diff` does not show them. Run `git status --short` and read every new or changed file under `site/` and `tests/`.
  - First line of your answer is exactly `Approved` or `Changes needed`.
- `Approved`: go to the end report.
- `Changes needed`: go to step 5 with the numbered findings.
- No verdict line: stop: "Reviewer gave no verdict line. A person decides."

## Step 5: fix round
1. If the try count is already 3: stop: "3 tries used. A person decides." Print the last failing output or findings.
2. Add one to the try count. Print `Fix round: try <n> of 3`.
3. Route each failure or finding:
   - a lint error or reviewer finding in a `site/` file: builder;
   - a lint error or reviewer finding in a `tests/` file: test-writer;
   - a unit test that fails its assertion (the test ran and the result was wrong): builder, with the failing output;
   - a unit test file that cannot load because `site/` lacks a name the spec gives (for example a missing export): builder;
   - a unit test file that cannot load for any other reason (syntax or import error in the test): test-writer;
   - a criteria gate failure naming an `AC-n` with no test: test-writer;
   - anything else (`specs/`, `scripts/`, `quality/`, `.github/`, `.claude/`, or unclear): stop: "Finding outside site/ and tests/. A person decides."
4. Launch the agents that have work, in ONE message if both do. Each brief: the try number, the exact failing output or findings for its files, and "Fix only these. Change nothing else. Report what you changed." Wait for every launched agent to report. If one stopped, refused or errored: stop the lane with its report.
5. Go back to step 3 (code checks), then step 4 (full review).

## End report: ready to commit
Print, short:
- `Lane done: Approved on try <n> of 3.`
- Files changed (from `git status --short`).
- Each agent's "Changed but NOT asked for by the spec" lines, or "none".
- Each agent's "Not requested, your call" lines, or "none". Build none of them.
- Not run here: browser tests. CI runs them at lane step 8.

Then print the human steps, each with its explanation. Fill in the branch and the files; leave `<n>` for the PR number.
Format: put each command alone in its own fenced code block, so the person gets a one-click Copy button. Put the explanation in plain text above the block. Never give a command only as inline code. The list below shows the content, not the layout:
1. `git add <spec> <each changed file under site/ and tests/, by name>`: stages only the named files.
2. `git commit -m "<spec title line without the leading #>"`: one commit with the spec, code and tests.
3. `npm run ship`: pushes the branch, opens the PR (or reuses the open one), watches the CI checks including the browser tests (lane step 8), and merges only when every check is green (this deploys, lane step 9). Then it returns to `main`, pulls and deletes the branch. It prints each git and gh command that changes anything before it runs it.
   - Optional preview, its own fenced block under step 3: `npm run ship -- --dry-run`: prints every command and runs nothing.

Then print a heading "If `npm run ship` refuses or stops", with this line under it: "Read its FAILED line and the next step it prints first. Use these by hand only if you still need them; they replace step 3." Then these commands, in the same format, lettered a to f so they are not confused with steps 1 to 3:
a. `git push -u origin <branch>`: sends the branch to GitHub; `-u` links it for later pulls and pushes.
b. `gh pr create --base main --fill`: opens the PR against `main`; `--fill` takes the title and body from the commit.
c. `gh pr checks <n> --watch --fail-fast`: watches the CI checks, including the browser tests (lane step 8); `--fail-fast` stops at the first failure. Merge only when every check is green.
d. `gh pr merge <n> --merge --delete-branch`: merges with a merge commit (this deploys, lane step 9) and deletes the branch.
e. `git switch main`: back to `main`.
f. `git pull --ff-only`: updates `main`; fails rather than creating a merge.

Then stop. Do not run any of them.
