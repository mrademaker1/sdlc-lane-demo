# Tier 3a build plan: repo, app, pipeline to deploy

Draft v1, 2026-11-24.
Guiding rule: demo-friendly over bulletproof. Fast, consistent, few checks.

## Slice 3a brief
- **Need:** a real repo where an approved spec goes through agents and checks to a live Pages site.
- **IN:** repo skeleton, static task board app, QA-owned files, spec template and spec check, the 3 agent definitions, PR checks workflow, deploy workflow.
- **OUT (later slices):** production signal, rollback, escape issue (3b); traceability page (3c); scenario B's planted bug.
- **Who benefits:** the repo owner first (proves the base works), then the demo audience.
- **Done when:** the presenter runs scenario A live: writes SPEC-014, runs the 3 agents, opens a PR, checks go green in under ~4 minutes, merges, sees the due date on the live site.

## Where it lives
- Local: a folder named `sdlc-lane-demo`, with its own Claude Code session rooted in it. That session is also where the presenter runs the agents live.
- GitHub: a new public repo. The repo owner creates it and pushes. Nothing is pushed without the repo owner's yes.

## Repo layout
```
sdlc-lane-demo/
  site/                     # the app, deployed as-is (no build step)
    index.html              # task board page
    app.js                  # renders cards, edit window
    cards.js                # pure card logic (unit-tested)
    data/cards.json         # demo data (includes old-style cards, no dueDate field)
  specs/
    SPEC-014-due-date.md    # written live in the demo
  quality/                  # QA-OWNED (CODEOWNERS)
    spec-template.md
    risk-rules.md           # the 4 stakes questions, from tier 1 section 2
    signal-list.md          # card-open check
    check-rules.md          # which checks, in what order (plain words)
  tests/
    unit/                   # node:test, tests named with AC IDs
    browser/                # Playwright, tests named with AC IDs
  scripts/
    spec-check.mjs          # touchpoint 1
    criteria-gate.mjs       # every AC in every spec has a passing test
    serve.mjs               # tiny static server on 127.0.0.1 for browser tests
  .claude/agents/
    builder.md              # writes code from the spec
    test-writer.md          # writes tests from the spec; told not to read site/
    reviewer.md             # checks code against spec and checklist
  .github/
    CODEOWNERS              # quality/, .github/, scripts/ → QA
    workflows/checks.yml    # on pull request
    workflows/deploy.yml    # on merge to main
  README.md                 # how to run the demo, step by step
```

## The pipeline (tier 1 steps → real thing)
| Tier 1 step | 3a implementation | Time on stage |
|---|---|---|
| 1 Write spec | The presenter copies `quality/spec-template.md` to `specs/SPEC-014-...md` | live, ~2 min (or pre-written) |
| 2 QA reviews | Spec line `QA review: approved` (the presenter, as QA) | seconds |
| 3 Spec check | `spec-check.mjs`: sections present, AC IDs, signal is in `signal-list.md`, rollback filled, risk answers all "no", QA approved | <5 s |
| 4 Builder agent | `builder` subagent in Claude Code | ~1–2 min |
| 5 Test agent | `test-writer` subagent | ~1–2 min |
| 6 Code checks | PR workflow: lint (ESLint, minimal config), unit (`node --test`), `npm audit --audit-level=high`, criteria gate | ~1 min |
| 7 Reviewer agent | `reviewer` subagent, run before opening the PR | ~1 min |
| 8 Staging | same PR workflow: Playwright, Chromium only, against `serve.mjs` | ~1–2 min |
| 9 Production | merge → `deploy.yml` → Pages | ~1 min |

Fail loop (A6 in tier 2): demo-friendly version is the presenter re-running the builder with the failing output. The "3 tries" rule stays a stated rule, not code.

## Honest simplifications (say them on stage)
- QA approval is a line in the spec, not a separate reviewer account. The repo owner is the only person in the repo.
- CODEOWNERS marks QA-owned files but can't force a second reviewer in a one-person repo.
- "Test agent doesn't read the code" is an instruction in its brief, not a hard lock.
- Staging is the PR workflow serving the built site, not a separate deployed site.

## Safety (already decided, not extras)
- Workflow permissions: `checks.yml` read-only; `deploy.yml` only `pages: write`, `id-token: write`, `contents: read`.
- Every action pinned to a full commit SHA. Versions differ across sources (checkout v6?, setup-node v6 or v7?, upload-pages-artifact v5, deploy-pages v4?), so the builder looks each one up against the official repo with `git ls-remote` at build time and records tag + SHA.
- Node 24. Playwright: current release at build time (1.65 as of 2026-11-05).
- Local server binds `127.0.0.1` only. No secrets anywhere. Dummy data only.

## Build steps (in the demo repo's session; Sonnet builds, Opus reviews)
1. The repo owner creates the `sdlc-lane-demo` folder, runs `git init`, opens Claude Code there.
2. Copy this plan and the 3a brief into the repo's `CLAUDE.md` (scope + rules).
3. Build the app + demo data + unit tests for existing behaviour. Check locally.
4. Quality files, spec template, spec check, criteria gate. Check locally.
5. Agent definitions.
6. Workflows. The repo owner creates the GitHub repo, enables Pages (source: GitHub Actions), pushes.
7. Dry run: a trivial spec through the whole path. Time each step.
8. The repo owner reviews. Then scenario A rehearsal.

## Decisions for the repo owner
1. Repo name: `sdlc-lane-demo` (Recommended, plain and generic) or your pick.
2. SPEC-014 on stage: pre-written and shown (Recommended, saves ~2 min and typos) or typed live.
