# Brief: live pipeline view (proposed slice 3d)

Draft v1, 2026-12-09. Needs the product owner's yes before any build.
For the Claude session in the `sdlc-lane-demo` repo. Build there, not in the assistant folder.
This file may be copied into a public repo: keep names, personal paths and account details out of anything built from it.

## How to start
- Start in Plan mode. Read the repo's `handoff.md`, `docs/tier1-picture.md` and this brief.
- Restate the five lines below and wait for a yes. Then propose the file layout and the event format before writing code.
- Follow the repo's existing rules (`CLAUDE.local.md`, agent files, scope contract). No `git push`.

## The brief (five lines)
- **Need:** when the presenter shares their screen during scenario A, one view shows the tier 1 pipeline and lights up the steps that are running right now, so the audience watches the work happen instead of being told about it.
- **IN:**
  1. One static page shaped like the tier 1 flow (steps 1 to 9 plus the retry loop). Hand-built HTML and SVG or CSS, not Mermaid, so each step can change state while running.
  2. An event log format: one JSON object per line, with a timestamp, step id, actor type (human, agent, automation), state change (started, passed, failed, bounced, needs a person), model for agent steps, and an optional short note. One change at a time. Steps may overlap (for example builder and test agent running together).
  3. Per step the page shows: state, the model badge for agent steps, elapsed time while running and total time when done.
  4. The retry loop is visible: a failed check shows the work going back to the builder.
  5. Replay mode: the page plays a recorded event log at its recorded pace, with no network and no running pipeline.
  6. Live mode: writers that append to the same event log. Agent steps from Claude Code hooks (check current docs for which events exist before relying on any). Automation steps from the GitHub Actions run and job status. Human steps from the spec's QA-review status and PR events.
  7. A recorded clean run of SPEC-014, saved as the fallback for the stage.
  8. A small local server for the page and log, bound to `127.0.0.1` only.
- **OUT:**
  - Several changes in flight at once.
  - Live behaviour for steps 10 to 12 (signal, rollback, escape trace). They belong to slice 3b. See decision 1.
  - The traceability page (slice 3c). It may reuse the event log later. Design the format so that is possible, but do not build 3c.
  - Controlling the pipeline from the page. The view is read-only.
  - Hosting it online, remote access, tunnels, login, mobile layouts, cost or token displays.
- **Who benefits:** the presenter first (rehearsal timing and a safe fallback), then the demo audience.
- **Done when:**
  - In a real SPEC-014 rehearsal on a shared screen, each step lights up in the right order, within about 2 seconds of the real event.
  - Overlapping steps show as running together.
  - A failed check shows the loop back to the builder.
  - The recorded run replays the same way from the file with the network off.
  - The page reads clearly at screen-share size in both light and dark mode. Use mid-tone lines and labels (for example `#64748b`). "Running" needs a cue other than colour, such as a pulsing border and the word "running", because colour already shows the actor type.
  - Lint, unit tests and the existing checks pass for the new code.

## Rules for this build
- **Security:** bind to `127.0.0.1` only, never `0.0.0.0`. No tunnels. No tokens or secrets in the repo; if a GitHub token is needed, it comes from the keychain or an environment variable. Check the GitHub API rate limits before choosing how often to poll.
- **Public repo hygiene:** event logs must not contain personal paths, account names or machine names. Scrub them before saving the recorded run into the repo.
- **Docs first:** check the current Claude Code docs before using any hook event or setting. Say which source and date.
- **Models:** the builder and test agents follow their pinned models. Use a High effort Opus review before anything is pushed.
- **Report:** list files changed, commands run, and a section headed "Built but not in the brief".

## Decisions (made by the product owner, 2026-12-09)
1. **Steps 10 to 12:** drawn greyed out and labelled "not in this demo yet", so the picture matches tier 1. They become live in slice 3b.
2. **Rehearsal use:** the view is used in the scenario A rehearsal, so it must exist and be tested on real runs before the rehearsal.
3. **Extras:** all four proposed extras are dismissed for now. Do not build them: presenter controls (pause, speed, jump), a tier 1 update drawing builder and test agent in parallel, badge text read from the agent files, a last-run summary strip. If one seems needed during the build, raise it as a proposal with its cost.

## Open questions
- Does the hook route give the start and stop of each subagent reliably? If not, the fallback is for the agents to write their own start and stop lines to the log.
- Should the recorded fallback run be committed in the repo, or kept outside it?

## v2 (step 1b), 2026-12-09
Decisions from the approved v2 brief. Built before rehearsal 1. Order: v2 build, rehearsal 1, step 2 live writers, rehearsal 2.
- **Alongside, not instead:** the step 1 page, its URL and its tests stay as they are. The v2 page lives at `/v2/`. The current spec template and specs stay valid.
- **Need:** one screen where the human work (writing and reviewing the spec) sits beside the pipeline, plus a QA view with the spec beside the app under test.
- **IN:** two layouts (an L layout and a QA side-by-side layout) with a header button and a key to switch; a read-only spec pane that refreshes; a detail pane with facts, history and links per step; v2 spec files with checkbox risk answers that roll up to "Low risk"; the serving needed to show specs and frame the board; tests and docs.
- **OUT:** editing the spec in the page; approve and send-back buttons; live writers and hooks (step 2); presenter "moment" and "app" toggles; embedding GitHub or full Playwright reports; the QA-tool idea; anything in `site/`; the event-log timeline strip (3c).
- **Approved extras:** click a step to pin its detail (Esc or a second click unpins); a QA-view status line.
- **Event format:** optional `facts` and `links`, still `v: 1`. See `docs/live-view-format.md`.
- **Risk question:** "Reaches customers?" is replaced in the v2 form, because members and customers are the same people. The roll-up is computed, never typed into the spec.
- **Done when:** v2 reads clearly at 16:9 in light and dark; the spec pane shows a computed risk roll-up and refreshes within about 1 s of a save; the detail pane shows the failure facts of the v2 sample run; all step 1 tests pass unchanged.
