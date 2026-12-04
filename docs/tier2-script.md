# Tier 2 step script: clickable story (source for the HTML)

Draft v1, 2026-11-24. Reviewed by the repo owner before anything is built.
Each screen = one click. Owner colour follows tier 1: Human blue, Agent orange, Automation green.
"Map" = which tier 1 step (1–12) is highlighted in the mini flow map.
All data is invented. Demo app: a simple task board web page.

---

## Intro

### Screen 0 · How this works
- **Owner:** none. **Map:** none.
- **On screen:** "Two changes go through the low-risk lane. One ships cleanly. One escapes to production and gets caught by the system, not by a person." Legend: blue human, orange agent, green automation.
- **Presenter note:** Set the frame: this shows where we could get to, not where we are today. Only humans: write the spec, review the spec.

---

## Scenario A · Add a due date to a card (happy path)

### A1 · Write the spec
- **Owner:** Human. **Map:** 1.
- **Artifact:** spec card `SPEC-014: Add a due date to a card`
  - AC-1: The edit window has a "Due date" field, empty by default.
  - AC-2: After saving a date, the card shows "Due 3 Dec".
  - AC-3: Clearing the field and saving removes the date from the card.
  - Signal: `card-open check`: every 5 min, production opens 5 demo cards. Alert if any fail to open.
  - Rollback: redeploy previous version. Last used: drill, 30 Oct.
  - Risk answers: harm members? no · lose data? no · can't undo? no · reaches customers? no.
- **Presenter note:** The spec is the contract. Criteria have IDs because everything downstream traces back to them.

### A2 · QA reviews the spec
- **Owner:** Human. **Map:** 2.
- **Artifact:** review comments on the spec
  - AC-2: "Shows the date": which format? → author added "Due 3 Dec".
  - Signal: exists in the signal list ✓
  - Rollback: used in the last 90 days ✓
  - Status: **Approved**.
- **Presenter note:** This is QA's main hands-on step in this lane. It's a new skill: testability, signal, rollback.

### A3 · Spec check
- **Owner:** Automation. **Map:** 3.
- **Artifact:** check result
  - Template sections complete: 6/6 ✓
  - Every criterion has an ID ✓
  - Signal named and in signal list ✓
  - Rollback used within 90 days ✓
  - Risk answers all "no" → **low-risk lane** ✓
  - Side panel, *QA-owned files* (touchpoint 2): `spec-template.md`, `risk-rules.md`, `signal-list.md`, `pipeline.yml`. "Changes to these need QA review."
- **Presenter note:** The check runs against files QA owns. QA improves the system by editing these, not by testing each change.

### A4 · Builder agent
- **Owner:** Agent. **Map:** 4.
- **Artifact:** agent summary: "Branch `spec-014-due-date`. 3 files changed: card view, edit window, card data. Due date stored as optional field." Plus static mock-up of a card showing "Due 3 Dec".
- **Presenter note:** An approved spec starts the agents. Nobody hands it over.

### A5 · Test agent
- **Owner:** Agent. **Map:** 5.
- **Artifact:** test plan from the spec
  - AC-1 → browser test: field present, empty
  - AC-2 → unit test (format) + browser test (shows on card)
  - AC-3 → unit test (clear removes date)
  - "Written from the spec. The agent did not read the code."
- **Presenter note:** A different agent, working from the spec. Tests written from the code tend to repeat the code's mistakes.

### A6 · Code checks: first run fails
- **Owner:** Automation. **Map:** 6.
- **Artifact:** results
  - Lint ✓ · Security scan ✓ · Unit tests 13/14 ✗
  - AC-3 failing: clearing saves an empty value; card shows "Due " with no date.
  - → Sent back to builder agent. Try 1 of 3.
- **Presenter note:** The loop works without people. After 3 failed tries a person is called.

### A7 · Code checks: rerun passes
- **Owner:** Automation. **Map:** 6 (via 4).
- **Artifact:** results
  - Lint ✓ · Security scan ✓ · Unit tests 14/14 ✓
  - Every criterion has a passing test: AC-1 ✓ AC-2 ✓ AC-3 ✓
- **Presenter note:** "Every criterion has a passing test" is a QA-designed gate.

### A8 · Reviewer agent
- **Owner:** Agent. **Map:** 7.
- **Artifact:** review checklist: matches spec ✓ · no unrelated changes ✓ · no secrets ✓ · tests cover all criteria ✓. Verdict: **Approved**.
- **Presenter note:** Third agent. No agent approves its own work.

### A9 · Staging
- **Owner:** Automation. **Map:** 8.
- **Artifact:** "Deployed to staging. Browser tests 6/6 ✓." Static mock-up of the edit window with the Due date field.
- **Presenter note:** Real browser, real build, before production.

### A10 · Production
- **Owner:** Automation. **Map:** 9.
- **Artifact:** "Merged. Deployed version 1.14 to production at 09:12."
- **Presenter note:** No release meeting, no manual sign-off. That's the low-risk lane.

### A11 · Signal through bake time → Done
- **Owner:** Automation. **Map:** 10.
- **Artifact:** chart: `card-open check`, success rate, 2 hours. Flat at 100%, threshold line at 95%. Label: **Healthy → Done**.
- **Presenter note:** Done means "watched in production and stayed healthy", not "merged".

### A12 · Traceability page (touchpoint 3)
- **Owner:** none (QA-owned page). **Map:** none.
- **Artifact:** table

  | Criterion | Tests | Signal | Status |
  |---|---|---|---|
  | AC-1 | 1 browser | card-open check | ✓ |
  | AC-2 | 1 unit, 1 browser | card-open check | ✓ |
  | AC-3 | 1 unit | card-open check | ✓ |

- **Presenter note:** QA's view of the system: every criterion traced to tests and a signal. Gaps show up red. Next scenario shows one.

---

## Scenario B · "Clear due date" button (planted bug)

### B1 · Spec, review, build, test, checks, staging
- **Owner:** mixed. **Map:** 1–8 lit in sequence (one screen).
- **Artifact:** spec card `SPEC-015: Clear due date button`
  - AC-1: The edit window shows "Clear due date" when the card has a due date.
  - AC-2: Clicking it removes the date from the card.
  - AC-3: The button is hidden when the card has no due date.
  - Signal: `card-open check`. Rollback: redeploy previous version.
  - Below it, a compact strip: QA review ✓ · Spec check ✓ · Build ✓ · Tests 17/17 ✓ · Reviewer ✓ · Staging 8/8 ✓
- **Presenter note:** Same path as before, all green. Everything did its job. Hold that thought.

### B2 · Production
- **Owner:** Automation. **Map:** 9.
- **Artifact:** "Merged. Deployed version 1.15 at 10:00."

### B3 · Signal fires
- **Owner:** Automation. **Map:** 10.
- **Artifact:** chart: success rate 100% until 10:05, drops to 60%, below the 95% threshold. Red label: **Signal fired: 2 of 5 cards won't open.**
- **Presenter note:** Older cards, created before due dates existed, have no date field at all. The new button code crashes on them. All test data was new-style cards.

### B4 · Automatic rollback
- **Owner:** Automation. **Map:** 11.
- **Artifact:** chart continues: back to 100% at 10:07. Notification card:
  > Rolled back to 1.14 at 10:07. Users safe. Cause: card-open check failed after 1.15. Escape opened for QA.
- To: Dev, PDM, QA.
- **Presenter note:** Two minutes, no human in the loop. People are told, not asked.

### B5 · Escape trace: which criterion? (touchpoint 4)
- **Owner:** Human (QA). **Map:** 12.
- **Artifact:** trace step 1
  - Which criterion? None. No criterion covered cards without a due-date field.
  - Did it exist? No → gap in the spec, and in the spec review.
- **Presenter note:** First question is always "what did the spec say?" Here it said nothing, so the template and QA's review missed it too.

### B6 · Escape trace: which layer?
- **Owner:** Human (QA). **Map:** 12.
- **Artifact:** trace step 2
  - Should have been caught at: **unit** (card with old-style data).
  - Not browser: too slow and costly for a data-shape check.
  - New test: opens an old-style card with the button code.
    - On 1.15: ✗ fails · On the fix: ✓ passes
- **Presenter note:** The new test must fail on the bad version. Otherwise it proves nothing.

### B7 · Escape trace: system change
- **Owner:** Human (QA). **Map:** 12.
- **Artifact:** changes to QA-owned files (shown as small diffs)
  - `test-data`: add old-style cards to the shared test data set.
  - `spec-template.md`: new question: "What existing data does this change touch?"
  - Escape log entry: ESC-003, card-open, unit gap, fixed.
  - Banner: "Card system leaves the low-risk lane until the next cycle review."
- **Presenter note:** One escape, three permanent fixes. Every future change gets the better test data and the better template question.

### B8 · Traceability page after the escape
- **Owner:** none (QA-owned page). **Map:** none.
- **Artifact:** table

  | Criterion | Tests | Signal | Status |
  |---|---|---|---|
  | AC-1 | 1 unit, 1 browser | card-open check | ✓ |
  | AC-2 | 1 unit, 1 browser | card-open check | ✓ |
  | AC-3 | 1 browser | card-open check | ✓ |
  | *(none)* old-style cards | **none** → 1 unit (added) | card-open check | **red gap → ✓** |

  Rollback history: 1.15 → 1.14, 10:07, ESC-003.
- **Presenter note:** The red row is what QA hunts for. Here it was found by production. The goal is to find these before production.

---

## Outro

### Screen 99 · What QA did in this story
- **Owner:** none. **Map:** none.
- **Artifact:** tier 1 section 5 table, naming the screen where each happened (plain text, not links):
  - Reviewed every spec (A2)
  - Owns the template, risk rules, signal list, pipeline (A3)
  - Traceability and gaps (A12, B8)
  - Led the escape trace and changed the system (B5–B7)
- **Presenter note:** QA tested nothing by hand. QA built and improved the system that did. That's the role shift.

---

## Notes for the builder (Sonnet)
- 23 screens. Next/Back buttons plus arrow keys. Step counter "A6 of …".
- Mini map: 12 small boxes in tier 1 colours, current step outlined. "Map: none" = no highlight.
- Presenter notes: hidden by default; toggle button (and `N` key) shows them below the artifact.
- Charts: inline SVG, hand-drawn lines. No libraries.
- Card mock-ups: static HTML/CSS, not interactive.
- Light and dark mode both readable: `prefers-color-scheme`, mid-tone lines (`#64748b`).
