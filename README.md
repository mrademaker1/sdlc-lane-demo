# sdlc-lane-demo

A working demo of a low-risk SDLC lane. An approved spec goes through three agents and automated checks to a live GitHub Pages site.

- Demo app: a static task board. Dummy data only. No build step.
- Rule: demo-friendly over bulletproof. Fast, consistent, few checks.
- Background: `docs/tier1-picture.md` (the picture), `docs/tier2-script.md` (the story), `docs/tier3a-plan.md` (this build).

## One-time setup (repo owner)
1. `npm install` (installs ESLint and Playwright from `package.json`, writes `package-lock.json`). If a sandbox blocks the default npm cache, use `npm install --cache "$TMPDIR/npm-cache"` instead: `--cache` points npm at a writable directory for that run only and leaves your global npm config alone.
2. `npx playwright install chromium` (downloads the Chromium browser Playwright drives).
3. Create the public GitHub repo (empty).
4. In the repo settings: Pages, source "GitHub Actions". Do this BEFORE the first push, or the first deploy fails (re-run it from the Actions tab).
5. Push `main`.
6. Run the pipeline once with a trivial spec (dry run). Time each step.

## Scenario A: add a due date (live)
Before step 1, for the live view: a separate terminal runs `npm run live -- specs/SPEC-014-due-date.md`, next to `npm run live-view`.

CI warm-up, about 10 minutes before a stage run: on GitHub, open Actions, then the `checks` workflow, then its newest run, and choose "Re-run all jobs". If it takes over ~4 minutes (usually "Install Chromium", which downloads the browser each run), CI is slow that day: allow extra time at step 8, or say so on stage.

Note: `npm run serve` is no longer needed for the QA view (the QA layout shows the production board). See "Live writers".

You do steps 1 and 2, then type one command in Claude Code: `/run-lane specs/SPEC-014-due-date.md`. It runs steps 3 to 7 and the fix loop, then stops before the commit. You do steps 8 and 9. Steps 1-3 light from the spec watcher, 4-7 from the agents and `npm run checks:local`, 8 and 9 from the GitHub workflows.

1. **Write the spec.** Copy `demo/SPEC-014-due-date-v2.md` to `specs/SPEC-014-due-date.md`. It is pre-written, in the v2 form (checkbox risk answers, Recovery). Show it.
2. **QA review.** Change `QA review: pending` to `QA review: approved`. You are playing QA.
3. **Start the lane.** Switch Claude Code to accept-edits mode first, so the agents' file edits don't stop for approval. Then type `/run-lane specs/SPEC-014-due-date.md`. It refuses if the spec is not `QA review: approved`, or if anything other than the spec file has changed. It creates the branch `spec-014-due-date` from `main`, then runs the spec check and steps 4 to 7 without you. Its `git status`, `git branch` and `git switch -c` calls run without a prompt only if your own `.claude/settings.local.json` allows them; otherwise approve them when asked. The live writer's terminal also runs the spec check when step 2 passes, which lights step 3. To run the check by hand: `node scripts/spec-check.mjs` (every spec in `specs/`; fails with the reason if a part is missing).
4. **Builder agent.** Builds the spec in `site/`.
5. **Test agent, at the same time as step 4.** The lane starts both agents together. The test agent works from the spec only, so it doesn't wait for the code.
6. **Code checks.** The lane runs `npm run checks:local` (lint, unit tests, audit, criteria gate). Browser tests are not part of step 6. They run on CI at step 8.
7. **Reviewer agent.** Needs `Approved`.
   - **Fix loop:** a failed step 6 or a `Changes needed` sends the failure to the agent that owns the file (`site/` goes to the builder, `tests/` to the test agent), then re-runs steps 6 and 7. Try 1 is the first build. After 3 tries, or a finding outside `site/` and `tests/`, the lane stops and a person decides.
   - The lane ends with a short report (files changed, anything built that the spec did not ask for) and the commands for steps 8 and 9. It never commits, pushes or merges.
8. **Commit and push the branch.** Commit `specs/SPEC-014-due-date.md`, the code and the tests together. If `specs/` is missing from the commit, the checks pass having checked nothing. Then run `npm run ship` in your terminal: it pushes the branch, opens the PR (or reuses the open one), watches the checks and merges only on green (see "Ship a branch"). The manual commands are the fallback: `git push -u origin <branch>`, then `gh pr create --base main --fill`, then `gh pr checks <n> --watch --fail-fast`. The `/run-lane` end report prints `npm run ship` and, as the fallback, the manual commands. The checks workflow runs: spec check, lint, unit tests, security scan, browser tests, criteria gate. This is the first browser test run (the "Staging" step). If it fails, give the builder the failing output and repeat steps 6 and 7 by hand. That counts as another try, so the live view can show more than 3. Target: under ~4 minutes.
9. **Merge.** `npm run ship` merges only when `gh pr checks` ends with every check green, then returns to `main`, pulls and deletes the local branch. By hand: merge only when `gh pr checks` ends with every check green, with `gh pr merge <n> --merge --delete-branch`, then `git switch main` and `git pull --ff-only`. For environment-dependent tests (fonts, OS, timing), CI is the check, not your local run. The deploy workflow publishes `site/` to Pages. Open the live site. The due date shows, and the version label in the upper right reads "v1.1" (it read "v1.0" before).

## Reset after a demo
The newest baseline tag (`demo-baseline` or `demo-baseline-N`, see "Baseline tags") marks the pre-demo state: SPEC-014 unbuilt, no due date on the board, and the version label reads "v1.0" (the demo feature bumps it to "v1.1", so "v1.0" is the visible sign of a reset). After a run, go back to it with one PR. No history rewrite, no force-push. About 2-3 minutes (checks ~45 s, deploy ~20 s).

- Run: `npm run demo:reset`
- Preview: `npm run demo:reset -- --dry-run` (the `--` passes the flag through npm). Prints every command and runs nothing.
- What it does:
  - Pre-flight: clean working tree, a GitHub noreply commit email, `gh auth status` passes, and a baseline tag exists (it uses the newest).
  - Updates `main`. Guard: local `main` must have no unpushed commits (`git rev-list --count origin/main..main` must print 0). Then it runs `git fetch origin --tags` and picks the newest baseline tag again.
  - Real-work guard: before it changes anything, it lists the merges on `main` since the tag. Merges from `spec-*` (demo runs) and `reset-demo-*` (resets) branches are allowed. Any other merge or commit that changed `site`, `specs` or `tests` stops it with FAILED at step "guard", and nothing is changed. It prints the next step: the two tag commands if the board was at the baseline when that change merged, or the manual reset if demo and real work are mixed. There is no override. Limit: it cannot tell a real feature built through `/run-lane` (also a `spec-*` branch) from a demo run, so tag right after such a merge.
  - Restores `site`, `specs` and `tests` from the tag on a new `reset-demo-<YYYYMMDD>-<HHMM>` branch (the time stamp is UTC), commits, pushes and opens a PR.
  - Waits 10 seconds, then watches the checks. It merges only if every check is green. No auto-merge, so no repo setting is needed.
  - Returns to `main`, pulls and deletes the local branch. A missing local branch at the end is normal (`gh` already removed it) and is skipped.
  - Ends with the reset check, a note that production deploys from `main` (the live site shows the baseline in about a minute), and the commands for the next demo.
- Stops at the first failure, except a failed local branch delete, which is a warning. It prints the step, the exact command and what to do next.
- On red checks, the PR stays open and NOT merged, and nothing is armed. On a failed merge, it may or may not have merged: check with `gh pr view <n>`. Do not re-run `npm run demo:reset` (it would open a second PR). Finish by hand: `gh pr checks <n> --watch --fail-fast` (after a re-run or fix), then `gh pr merge <n> --merge --delete-branch`, then `git switch main` and `git pull --ff-only`.
- If `site`, `specs` and `tests` already match the tag, it says "Nothing to reset" and stops.
- It does not copy the demo spec. Copying it would light live step 1 early. On stage, step 1 does the copy.

### Manual reset (fallback)
The older revert-PR route, if the command fails.

1. Update `main`: `git switch main`, then `git pull --ff-only` (fast-forward only, fails rather than merging). Without this, the demo's merge may be missing locally.
2. Find the merge commit of the demo PR: `git log --merges -n 5 --oneline` (last 5 merges, one line each). Pick the line ending `…/spec-014-due-date`.
3. Branch from `main`: `git switch -c reset-demo-manual main` (`main` as the last argument is the start point).
4. Undo the merge: `git revert -m 1 --no-edit <merge-sha>` (`-m 1` keeps the `main` side, so the whole PR is undone as one commit; `--no-edit` keeps git's default message instead of opening an editor).
5. Push and open the PR: `git push -u origin reset-demo-manual` (the guard counts `reset-demo-*` branches as resets), then `gh pr create --base main --fill`.
6. Watch the checks: `gh pr checks <n> --watch --fail-fast` (stops at the first failure).
7. Merge only when step 6 ended with every check green: `gh pr merge <n> --merge --delete-branch`. The merge deploys the baseline.
8. Return to `main`: `git switch main`, then `git pull --ff-only`.
9. Start a fresh live run (see "Live writers"). The writer moves the old `live.jsonl` aside by itself.

### Reset check and tag
**Reset check.** `git diff --stat <tag> main -- site specs tests` (`<tag>` is the newest baseline tag) prints nothing when the reset is complete. The command compares the tagged baseline with `main`, limited to the three folders the demo changes. Any output lists files that still differ. It exits 0 either way, so read the output.

**Baseline tags.** The script uses the newest `demo-baseline` / `demo-baseline-N` tag (plain `demo-baseline` counts as 1). After any real (non-demo) change to `site/`, `specs/` or `tests/` merges, create the next tag at that merge commit: `git tag demo-baseline-<N> <merge-sha>` (a lightweight tag), then `git push origin demo-baseline-<N>`. Never move a pushed tag. `npm run demo:reset` refuses until that tag exists (see the real-work guard above), except for a real `spec-*` merge, which it cannot tell from a demo run: forgetting that tag means the next reset undoes it. With no baseline tag, the script stops with "No demo-baseline tag".

## Ship a branch
After you commit on a feature branch, one command ships it. Run it in your own terminal, never in an agent session.

- Run: `npm run ship`
- Preview: `npm run ship -- --dry-run` (the `--` passes the flag through npm). Prints every command and runs nothing, not even git reads.
- Pre-flight, in this order. The first four are local: a refusal on `main` or on a dirty tree happens before any network command.
  - Clean working tree (on refusal, lists the changed files).
  - On a feature branch: not `main`, HEAD not detached, and the name uses only letters, digits, `.`, `_`, `/` and `-`, starting with a letter or digit.
  - `git config user.email` is a GitHub noreply address.
  - Reads the local commit (`git rev-parse HEAD`). This is the exact commit that is checked and merged.
  - `git fetch origin main`, then at least 1 commit ahead of `origin/main` (`git rev-list --count origin/main..HEAD`).
  - Every commit in `origin/main..HEAD` has a noreply author and committer.
  - `gh auth status` passes.
- Steps:
  - `git push -u origin <branch>`.
  - Reuses the open PR from this branch into `main` if there is one (PRs from forks with the same branch name are skipped); otherwise `gh pr create --base main --fill`.
  - Checks that the PR's head on GitHub is your local commit, and that it is an open PR from this repo into `main`. It asks again for up to 30 seconds, because GitHub can take a moment after a push. Otherwise it stops.
  - Waits 10 seconds, then `gh pr checks <n> --watch --fail-fast`.
  - Merges (`gh pr merge <n> --merge --delete-branch --match-head-commit <sha>`) only if the watch exits 0. GitHub refuses the merge if a new commit reached the PR after the check. No auto-merge.
  - `git switch main`, `git pull --ff-only`, then deletes the local branch if it still exists. A failed delete is a warning.
  - Ends with `Shipped PR #<n>. Production deploys from main.` It does not check the deploy or the live site.
- Re-running is safe. It reuses the open PR and never opens a second open PR. After a merge, the ahead check finds 0 commits and stops. Not detected: a PR that was closed without merging, or squash-merged in the browser. A re-run then opens a new PR. Ship only with this script, or only by hand, not both.
- Stops at the first failure. It prints the step, the exact command and what to do next. Nothing is forced, rebased or reset.
  - PR head not your commit, or the PR is no longer open: this run does NOT merge it. Check with `gh pr view <n>`. If GitHub was only slow, run `npm run ship` again.
  - Red checks: the PR stays open and NOT merged. A check failed on your code: fix, commit, run `npm run ship` again. The watch itself stopped (no checks yet, network, Ctrl-C): run it again. A flaky check: re-run the failed jobs from the PR's Checks tab, then run it again.
  - Failed merge: it may or may not have merged. Check with `gh pr view <n>`. MERGED: `git switch main`, `git pull --ff-only`, `git branch -d <branch>`. OPEN: fix what `gh` reported, then run `npm run ship` again.
  - Failed switch after the merge: run `git switch main`, `git pull --ff-only`, `git branch -d <branch>` by hand. Failed pull: often, local `main` has commits that are not on `origin/main`; fix it by hand.
  - Failed push: often, the remote branch has commits you don't have (it can also be network or login). Look at them, fix by hand, never force-push.
  - Bad commit identity: fix it by hand. A history rewrite needs the repo owner's yes. Never force-push.
- Fallback (by hand): `git push -u origin <branch>`, `gh pr create --base main --fill`, `gh pr checks <n> --watch --fail-fast`, then only on green `gh pr merge <n> --merge --delete-branch`, `git switch main`, `git pull --ff-only`.
- It does not stage or commit. You commit first.

## Run locally
- `npm test`: unit tests.
- `npm run lint`: ESLint.
- `npm run serve`: static server on `http://127.0.0.1:4173` (this machine only). It serves the local board: use it to look at the builder's local work. The browser tests use it too. The QA layout no longer frames it.
- `npm run live-view`: pipeline view on `http://127.0.0.1:4174` (this machine only). See "Live view".
- `npm run test:browser`: Playwright, Chromium only. Run this in a terminal. A sandboxed agent session may be blocked from binding a local port, which the two test servers (board and live view) need.
  - Stop any running `npm run serve` or `npm run live-view` first. Locally, Playwright reuses a server already on 4173 or 4174, so an old one can hide a server change.
- `npm run spec-check` and `npm run criteria-gate`: the QA-designed gates.

## Live view
A one-screen picture of the pipeline that lights up as steps run. Event format: `docs/live-view-format.md`.

- Start it: `npm run live-view` (serves `live-view/` on `127.0.0.1:4174`, this machine only).
- Replay (plays `live-view/logs/sample-run.jsonl` in real time): `http://127.0.0.1:4174/?mode=replay&log=logs/sample-run.jsonl`
- Live (polls the log every second): `http://127.0.0.1:4174/?mode=live&log=logs/live.jsonl`
- Replay needs no writer. Live needs something to append events to `live-view/logs/live.jsonl` (gitignored). See "Live writers".
- "Network off" means no internet. The view still needs `127.0.0.1`, because browsers block `fetch` on `file://`.
- Not deployed: `deploy.yml` uploads `site/` only.

### Live view v2
The pipeline beside the human work: a read-only spec pane, a detail pane for each step, and a QA layout with the spec next to the **production** board (the Pages site). The step 1 page above is unchanged.

- Run `npm run live-view`: the pages on `127.0.0.1:4174` (this machine only). `npm run serve` is optional: it serves the local board on `127.0.0.1:4173`, which the QA layout does not frame.
- QA layout board: the frame loads the production Pages board, so QA sees the app as it is live ("before"). The caption names the source and when it last loaded.
  - Live mode: when step 9 passes, the frame reloads once with a cache-buster and shows the shipped change ("after").
  - Replay never reloads the frame.
  - Between step 4 and step 9, QA sees production, not the builder's local work.
  - If the venue network fails, the frame shows the browser's own error page, and the caption time is when the load was asked for, not when it finished. The rest of the page still works.
  - **Browser cache:** the cache-buster only refreshes the board's page. Its scripts and data (`app.js`, `cards.js`, `data/cards.json`) come from GitHub Pages with `cache-control: max-age=600`, so the browser may reuse copies up to 10 minutes old. After step 9 the label can read the new version while the card change is missing. For a rehearsal or demo, open DevTools on the QA tab and tick Network, "Disable cache" (it applies while DevTools is open), or open the QA view more than 10 minutes before the merge. Not yet measured: check it in rehearsal 2.
- Replay: `http://127.0.0.1:4174/v2/?mode=replay&log=logs/sample-run-v2.jsonl&spec=demo/SPEC-014-due-date-v2.md`
- Live: `http://127.0.0.1:4174/v2/?mode=live&log=logs/live.jsonl&spec=specs/<file>` (for example `specs/SPEC-014-due-date.md`, which exists only after step 1 copies the spec there; until then the pane says "Spec not written yet"). The writers below fill the log.
- The header label says `Replay: recorded sample, nothing is running` in replay and `Live` in live mode.
- `log=` and `spec=` are paths from the site root (`live-view/`), on the same origin only. `spec=` has no default. Without it the pane says no spec is chosen.
- Layouts: the pipeline (L) is the default. `layout=qa` opens the QA layout (spec left, board right). Press `v` or click the header button to switch.
- Detail pane (L layout): follows the latest step. Click a step to pin it. Click it again, or press `Esc`, to follow the run again.
- After clicking inside the board frame, keys go to the board. Click the page header (or use the button) before pressing `v` or `Esc`.
- Edit the spec in VS Code. The page re-reads it every second, so a save shows within about a second. The page never writes to it.
- In replay, the spec pane shows the spec file as it is now, not as it was at each step of the recorded run. Live mode matches, because the file is edited at step 2.
- Optional `facts` and `links` on events show in the detail pane. See `docs/live-view-format.md`.

### Live writers
Real events for the v2 live view. One manual start, one spec at a time: `npm run live -- specs/SPEC-NNN-name.md` (its own terminal, this machine only). Ctrl-C stops it.

- It moves any old `live.jsonl` aside as `live-prev-<ms>.jsonl`, starts a run (state file `live-view/logs/live-state.json`, gitignored, expires after 3 hours) and prints the live URL.
- The hooks and the checks wrapper write only while that state file exists.
- GitHub is read through your `gh` login (`gh repo view`, `gh api`), every 5 seconds. No token is stored. If `gh` fails, one line is printed. After a 403 or 429 it waits 60 seconds.
- Writers copy only format fields. Notes, facts and links with personal-looking text (home paths, email addresses) are dropped.

| Step | Source | Lights when |
|---|---|---|
| 1 Spec | spec watcher | the spec file appears: passed |
| 2 QA | spec watcher | started when step 1 passes; passed on `QA review: approved` |
| 3 Spec check | watcher runs `scripts/spec-check.mjs` | passed on exit 0, otherwise sent back with the failed check names. Re-runs on an edit after a bounce |
| 4 Builder, 5 Test agent, 7 Reviewer | Claude Code hooks (`scripts/live-hook.mjs`) | started and finished. The reviewer's first line decides: `Approved` passes, `Changes needed` sends back, else needs a person |
| 6 Code checks | `npm run checks:local` | passed if lint, unit, audit and criteria gate all pass, otherwise failed |
| 8 Staging | `gh api` poller, `checks.yml` runs on pull requests since the start | started with the run, passed on success, otherwise failed |
| 9 Production | `gh api` poller, `deploy.yml` runs since the start | same |

- The model badge shows only when the hook payload carries it (background agent launches). Foreground launches have none.
- Hook block: paste this into the tracked `.claude/settings.json` (a person places it; no script edits that folder). Check it in `/hooks`.

```json
"hooks": {
  "SubagentStart": [{ "matcher": "builder|test-writer|reviewer", "hooks": [{ "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/scripts/live-hook.mjs\"", "timeout": 10 }] }],
  "SubagentStop":  [{ "matcher": "builder|test-writer|reviewer", "hooks": [{ "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/scripts/live-hook.mjs\"", "timeout": 10 }] }],
  "PostToolUse":   [{ "matcher": "Agent|Task", "hooks": [{ "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/scripts/live-hook.mjs\"", "timeout": 10 }] }]
}
```

- The hook prints nothing and always exits 0, so it never blocks an agent.
- Live URL: `http://127.0.0.1:4174/v2/?mode=live&log=logs/live.jsonl&spec=specs/<file>`

## Say these on stage (honest simplifications)
- QA approval is a line in the spec. The repo owner is the only person in the repo.
- CODEOWNERS marks QA-owned files but cannot force a second reviewer in a one-person repo.
- "The test agent doesn't read the code" is an instruction, not a lock.
- The criteria gate checks each criterion is named in a test title. It does not run the tests. CI runs it after the tests pass.
- Staging is the PR workflow serving the site on a throwaway CI machine, not a separate deployed site.
- The QA board is the live production site, not a local copy. Before step 9, QA sees the app as it is today. When step 9 passes, the frame reloads once and shows the shipped change. Between step 4 and step 9, QA does not see the builder's work; the reviewer agent and the checks cover that stretch.
- The version label in the board's upper right is the visible sign of where production is: "v1.0" at baseline, "v1.1" once the due date ships. After a reset it reads "v1.0" again.
- In the step history (the detail pane), newest is on top.
- The lane command is written instructions that the model follows, not code. That includes the 3-try cap and which agent gets a fix. A person starts it and a person commits. The live view counts tries from builder restarts only, so a fix that goes only to the test agent does not move its "try N of 3".
- A branch ruleset requires the `checks` run before a merge to `main`. It has not yet been seen blocking a red run.
- The criteria gate also counts skipped or commented-out tests as "named". It proves the ID is referenced, not that the test ran.
- The agent session is denied `git push`, but that rule matches command text, not the program. It stops the ordinary form, not every spelling of it.
- Every test passed, but the due date still reads as part of the title. Tests prove the spec, not that people like it. The fix is a new spec, through the same lane.

## Agent guardrails
`.claude/settings.json` is tracked, so anyone can read what the agent session may run.

- **Denied:** `git push`, `gh repo create`, `git filter-repo`. Publishing and history rewriting stay with a person.
- **`npm run ship`:** for the operator's terminal only. The agent session never runs it (it pushes and merges). The `git push` deny matches command text, not the program, so it would not stop this script: the rule is a promise, not a lock.
- **`npm run gh:read <path> [key=value ...]`:** read-only GitHub API calls for this repo only. GET, no token, host and repo fixed (repo from `origin`), redirects refused, only these paths: `pulls`, `pulls/<n>`, `commits/<sha>/check-runs`, `actions/runs`, `actions/runs/<id>`, `actions/runs/<id>/jobs`; query keys: `state`, `head`, `base`, `branch`, `event`, `status`, `head_sha`, `filter`, `per_page`. Example: `npm run gh:read actions/runs branch=main per_page=1`. An agent session may be allowed the direct form `node --use-env-proxy scripts/gh-read.mjs *` in a personal `.claude/settings.local.json`; not the `npm run` form, because npm reads flags such as `--node-options` itself. `--use-env-proxy` makes Node's `fetch` use `HTTPS_PROXY` when it is set. Unauthenticated limit: 60 requests per hour.
- **Allowed without a prompt:** the test, lint and gate commands, and `npm run checks:local` (so the lane command runs step 6 without stopping).
- **Lane command:** `.claude/skills/run-lane/SKILL.md`. Only a person can start it (`disable-model-invocation: true`). It runs no git write command except creating the spec branch.

Deny rules match the command text the agent writes. They catch the usual form and
not every variant, so treat them as a seatbelt rather than a boundary. If you later
run a demo where agents push their own branches, delete the `git push` deny rule —
and say on stage that you did.

## Who owns what
- QA-owned: `quality/`, `scripts/`, `.github/`. Changes need QA review.
- Product code: `site/`. Changes do not.
- Not built yet (later slices): production signal, rollback, escape issue (3b); traceability page (3c); scenario B.
