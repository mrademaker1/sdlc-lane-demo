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
1. **Write the spec.** Copy `demo/SPEC-014-due-date.md` to `specs/SPEC-014-due-date.md`. It is pre-written. Show it.
2. **QA review.** Change `QA review: pending` to `QA review: approved`. You are playing QA.
3. **Spec check.** `node scripts/spec-check.mjs` (runs the spec check on every spec in `specs/`; fails with the reason if a part is missing).
4. **Builder agent.** In Claude Code: ask the `builder` agent to build SPEC-014 on branch `spec-014-due-date`.
5. **Test agent.** Ask the `test-writer` agent to write tests for SPEC-014.
6. **Code checks.** Run `npm test` (unit), `npm run lint` and `npm run test:browser` locally. Each needs the npm install from setup; the browser tests need local port binding. If one fails, re-run the builder with the failing output. Stated rule: after 3 tries a person is called.
7. **Reviewer agent.** Ask the `reviewer` agent to review before opening the PR. Needs `Approved`.
8. **Commit and push the branch.** Commit `specs/SPEC-014-due-date.md`, the code and the tests together. If `specs/` is missing from the commit, the checks pass having checked nothing. Then open the PR. The checks workflow runs: spec check, lint, unit tests, security scan, browser tests, criteria gate. Target: under ~4 minutes.
9. **Merge.** The deploy workflow publishes `site/` to Pages. Open the live site. The due date shows.

## Run locally
- `npm test`: unit tests.
- `npm run lint`: ESLint.
- `npm run serve`: static server on `http://127.0.0.1:4173` (this machine only).
- `npm run live-view`: pipeline view on `http://127.0.0.1:4174` (this machine only). See "Live view".
- `npm run test:browser`: Playwright, Chromium only. Run this in a terminal. A sandboxed agent session may be blocked from binding a local port, which the two test servers (board and live view) need.
- `npm run spec-check` and `npm run criteria-gate`: the QA-designed gates.

## Live view
A one-screen picture of the pipeline that lights up as steps run. Event format: `docs/live-view-format.md`.

- Start it: `npm run live-view` (serves `live-view/` on `127.0.0.1:4174`, this machine only).
- Replay (plays `live-view/logs/sample-run.jsonl` in real time): `http://127.0.0.1:4174/?mode=replay&log=logs/sample-run.jsonl`
- Live (polls the log every second): `http://127.0.0.1:4174/?mode=live&log=logs/live.jsonl`
- Replay needs no writer. Live needs something to append events to `live-view/logs/live.jsonl` (gitignored). There is no writer yet.
- "Network off" means no internet. The view still needs `127.0.0.1`, because browsers block `fetch` on `file://`.
- Not deployed: `deploy.yml` uploads `site/` only.

## Say these on stage (honest simplifications)
- QA approval is a line in the spec. The repo owner is the only person in the repo.
- CODEOWNERS marks QA-owned files but cannot force a second reviewer in a one-person repo.
- "The test agent doesn't read the code" is an instruction, not a lock.
- The criteria gate checks each criterion is named in a test title. It does not run the tests. CI runs it after the tests pass.
- Staging is the PR workflow serving the site, not a separate deployed site.
- The "3 tries" rule is stated, not coded.
- Nothing blocks a merge on red checks until a branch ruleset requires them. That is not part of 3a.
- The criteria gate also counts skipped or commented-out tests as "named". It proves the ID is referenced, not that the test ran.
- The agent session is denied `git push`, but that rule matches command text, not the program. It stops the ordinary form, not every spelling of it.

## Agent guardrails
`.claude/settings.json` is tracked, so anyone can read what the agent session may run.

- **Denied:** `git push`, `gh repo create`, `git filter-repo`. Publishing and history rewriting stay with a person.
- **Allowed without a prompt:** the test, lint and gate commands.

Deny rules match the command text the agent writes. They catch the usual form and
not every variant, so treat them as a seatbelt rather than a boundary. If you later
run a demo where agents push their own branches, delete the `git push` deny rule —
and say on stage that you did.

## Who owns what
- QA-owned: `quality/`, `scripts/`, `.github/`. Changes need QA review.
- Product code: `site/`. Changes do not.
- Not built yet (later slices): production signal, rollback, escape issue (3b); traceability page (3c); scenario B.
