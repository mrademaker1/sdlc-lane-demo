# Handoff: sdlc-lane-demo (starter, copy into the repo root as handoff.md)

Started 2026-11-24. Nothing built yet.

## Where we are
- Repo folder: `~/CODE/sdlc-lane-demo` (name decided by Matt 2026-11-24). `git init` done. Claude Code runs here from the VS Code extension.
- Plan: `docs/tier3a-plan.md` (draft v1, needs Matt's yes before any code). Background: `docs/tier1-picture.md`, `docs/tier2-script.md`.
- Rules for this session: `CLAUDE.local.md` in this folder (gitignored, personal, not in the repo). Moved from `CLAUDE.md` on 2026-11-30, before the first push.

## Decisions
- 2026-11-24: build here, not inside the assistant folder. The assistant's session can't write outside its own folder.
- 2026-11-24: repo name `sdlc-lane-demo`.
- 2026-11-24: SPEC-014 is pre-written and shown on stage, not typed live (Matt).
- 2026-11-24: slice 3a brief approved by Matt (below). Build plan saved at `~/.claude/plans/migrated-docs-here-for-cozy-hopcroft.md`.

## Approved brief: slice 3a
- **Need:** a real repo where an approved spec goes through agents and checks to a live Pages site.
- **IN:** repo skeleton, static task board app, QA-owned files, spec template and spec check, 3 agent definitions, PR checks workflow, deploy workflow.
- **OUT:** production signal, rollback, escape issue (3b); traceability page (3c); scenario B's planted bug.
- **Who benefits:** Matt first, then the demo audience.
- **Done when:** Matt runs scenario A live: SPEC-014, 3 agents, PR, checks green in under ~4 min, merge, due date on the live site.

## Pinned for later (Matt, 2026-11-24)
- **Public repo hygiene.** The repo will be public, so this file becomes visible. Done 2026-11-30: personal rules moved to a gitignored `CLAUDE.local.md`, and the root commit amended so `CLAUDE.md` is not in git history. Still to do before the first push: re-read this file and `docs/` for anything personal.

## Next steps
1. Done: brief approved, SPEC-014 decision made.
2. Build per plan steps 2 to 9. Sonnet builds, Opus reviews. Raise effort to High for the build review before push.
3. Status 2026-11-25: steps 1 to 6 written. Steps 3, 4, 5 built by three parallel Sonnet agents. NOTHING in steps 3 to 6 has run end to end yet.
   - **Blocked on Matt (sandbox/OS):** (a) npm cache has root-owned files, so `npm install` fails: `sudo chown -R 502:20 ~/.npm`. (b) Local port binding is off, so `serve.mjs` and Playwright are unverified: set `sandbox.network.allowLocalBinding: true` or run in a terminal.
   - **Matt to do:** replace `@OWNER-PLACEHOLDER` in `.github/CODEOWNERS`. Create repo, enable Pages, push.
   - **Next:** unblock (a) and (b), run lint, browser tests, make lockfile. Then step 7: Opus review at High effort (also re-run `git ls-remote` for the 4 pinned SHAs). Then step 9 dry run.
   - **Opus review done (2026-11-25, High effort): "Ready after fixes".** Security rules all held. 4 SHAs re-verified with `git ls-remote` and match. serve.mjs traversal logic probed with 19 URLs, all stayed inside `site/`.
   - **Fixed since review:** unused `join` import in `serve.mjs` (lint blocker); criteria gate now ignores comments and skip/fixme/todo/describe (+3 tests, 35 unit tests pass); SPEC-014 ACs now name the contract (`type="date"`, label "Due date", `dueDate` YYYY-MM-DD, "Due 3 Dec", `updateCard` accepts `dueDate`); README (Pages before first push, lint + browser tests in step 6, commit `specs/` step, honesty notes); check-rules order and "production" wording; reviewer.md wording; dark-mode error red.
   - **Still open from review:** (1) lockfile missing, needs `npm install` (blocker, waits on npm cache fix). (2) `temporary` stray file at repo root: Matt deletes it. (3) `npm audit` kept strict, rehearse same morning. (4) Consider `.claude/` in CODEOWNERS (not requested). (5) Agents have no `model:` field, so they run on the session model (Sonnet builds, Opus reviews is not enforced). (6) deploy-pages same-job artifact issue #451 is a possible intermittent deploy failure: watch dry runs. (7) AC-2 date format: Playwright default locale is en-US. SPEC-014 now names the format, rehearse once.
   - **2026-11-30 local verification:** `npm install --cache "$TMPDIR/npm-cache"` worked (83 packages, 0 vulnerabilities, `package-lock.json` written). The npm cache was a sandbox write limit, not root-owned files, so no `sudo` was needed. `npm run lint` passes. `npm test` passed 35/35 on 2026-11-25 after the last edits. NOT run: `npx playwright install chromium` (sandbox blocks `~/Library/Caches/ms-playwright`) and `npm run test:browser` (sandbox blocks local port binding). Matt runs those in a terminal.
   - **2026-11-30 Matt ran them: Chromium installed, `npm run test:browser` 4/4 pass (2.2s).** That confirms `serve.mjs` binds and serves `/` correctly on 127.0.0.1, and the blank-title test works. Local verification now complete: lint, 35 unit, 4 browser. Not yet run: the CI workflows, the deploy, the ~4 min target (need the GitHub repo).
   - **2026-11-30 first commit on local `main` (32 files, nothing pushed; amended once to drop `CLAUDE.md`).** Staged by name: `temporary` and `.claude/settings.local.json` excluded. CODEOWNERS now uses `@mrademaker1` (assumed from git user; Matt to confirm it is the GitHub handle before push).
   - **Next (Matt):** delete `temporary`; re-read `handoff.md` and `docs/` for public-repo hygiene; create empty public repo; Pages source "GitHub Actions" BEFORE first push; `git remote add origin <url>`; `git push -u origin main`. Then dry run.
   - **2026-11-30 PUSHED by Matt.** `origin/main` = `5338d81` (2 commits). Deploy workflow ran on the push: success. Live site `https://mrademaker1.github.io/sdlc-lane-demo/` returns 200, and `data/cards.json` returns 200. Verified by Claude via `git ls-remote` and the public GitHub API. Auth: fine-grained token via keychain; VS Code `git.terminalAuthentication` was the cause of the sign-in dialog. NOT yet run on GitHub: `checks.yml` (PR only). Matt checked the live page by hand on 2026-11-30 (board renders, edit window opens, blank-title error, light and dark): all pass, per Matt. Claude did not see it.
   - **Next:** dry run (trivial spec, branch, PR, time each step, watch `checks.yml` and `npm audit`), then scenario A rehearsal.
   - **Dry run in progress 2026-11-30:** branch `spec-001-heading`, commit `1be3763`, SPEC-001 (h1 "Team task board"). Agents: builder ~15s, test-writer ~15s (did not bounce), reviewer ~12s (Approved). Local: lint, 35 unit, 6 browser (Matt ran, headless) all pass. Branch pushed, PR #1 opened by Matt 2026-12-01 02:38:49 UTC. **`checks.yml` first run: success, 38s total (run 02:38:54 to 02:39:32 UTC, about 43s from PR open to green, 5s queue).** All 11 steps ran and passed (verified via GitHub API, not skipped): install 2s, spec check <1s, lint 1s, unit 1s, audit 1s, Install Chromium 19s, browser tests 3s, criteria gate <1s. Target was under ~4 min, met by a wide margin. **DRY RUN COMPLETE 2026-12-01.** Matt merged PR #1 (merge commit `fe66ef6`). `deploy` ran on the merge: success, 18s (02:46:27 to 02:46:45 UTC). Live page serves `<h1>Team task board</h1>` (checked by Claude via curl). `<title>` still "Task board (demo)", not changed (not in AC-1). Full path proven: spec, QA approval, 3 agents, PR checks (38s), merge, deploy. Not yet done: scenario A rehearsal with SPEC-014; queued `model:` pins below.
   - **DONE on branch `agent-model-pins` (2026-12-01), awaiting Matt's push and PR:** (was queued, Matt said yes 2026-11-30) add `model:` to `.claude/agents/`: builder `sonnet`, test-writer `sonnet`, reviewer `opus`. Reason: agents had no `model:` line and ran on the default (probably Sonnet), so "Sonnet builds, Opus reviews" did not hold for the dry-run reviewer. Frontmatter `effort:` is unconfirmed in docs, leave effort per call and test it first. Trade-off noted: Opus reviewer is slower on stage (~1 min budgeted vs 12s).
   - **Other proposals from the dry run, not decided:** update `<title>` to match the new heading (builder + reviewer both suggested); drop redundant test 2 in `spec-001-heading.spec.js`; list all 8 spec-check checks in `quality/check-rules.md`.
   - **Decisions 2026-11-25 (Matt):** name contract in ACs; tighten gate; keep npm audit strict; Matt deletes `temporary`.
   - SPEC-014 lives at `demo/SPEC-014-due-date.md` (not in `specs/`), so the criteria gate does not fail on main. Copy it into `specs/` live. Decided by Claude 2026-11-25, Matt to confirm.
   - Step 2 built: `site/` (index.html, app.js, cards.js, data/cards.json, 5 cards), `tests/unit/cards.test.js` (9 pass), `package.json`.
   - Not yet checked: the page in a real browser. Playwright (step 5) is the first browser check. Visual light/dark check still owed.

## Built but not in the brief
- Step 2: `package.json` (needed to run tests; `"type": "module"`, one `test` script). Not in the plan's layout list.
- Step 2: edit window edits title and description, with a blank-title error. The plan says "edit window" but not its fields. Needed so SPEC-014 has something to add the Due date field to.
- Step 3 (Part A): `spec-check` has 3 extra checks (title/number matches file name, Summary non-empty, no extra or out-of-order `##` sections). `SPEC_ROOT` env var in both scripts. `serve.mjs` also serves svg/ico/mjs, answers HEAD, 405 on other methods, `no-store`. `tests/unit/scripts.test.js` (23 tests) and `tests/fixtures/specs/SPEC-901-good.md`.
- Step 5 (Part C): `persist-credentials: false`, `forbidOnly`, `retries: 0`, trace and HTML report (local only), deploy job timeout, `@eslint/js` and `globals` devDependencies, `tests/browser/board.spec.js` (baseline, existing behaviour), `.gitignore`.
- Step 6: `README.md`, `demo/SPEC-014-due-date.md` (QA review left as `pending` so Matt flips it live).
- Pinned Actions (agent-reported, not yet re-checked by Claude): checkout v7.0.1, setup-node v7.1.0, upload-pages-artifact v5.0.0, deploy-pages v5.0.1. Plan guesses were wrong for three of four.
- Step 2: card data uses `id`, `title`, `description`, `column`. No `dueDate`, so every card is "old-style" until SPEC-014.

## Learning loop (answers go here; Matt's assistant session moves them into its log)
- (none yet)
