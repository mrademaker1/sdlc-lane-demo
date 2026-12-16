# SPEC-014: Add a due date to a card
QA review: approved

## Summary
A card can have an optional due date, set in the edit window and shown on the card.

## Acceptance criteria
- AC-1: The edit window has a date input (`type="date"`) labelled "Due date", empty by default.
- AC-2: After saving 2026-12-03, the card button text reads "<title> Due 3 Dec" (no time-zone shift). `dueDate` is stored as YYYY-MM-DD, and `updateCard` in `site/cards.js` accepts it.
- AC-3: Clearing the field and saving removes `dueDate` and the card's "Due" text.
- AC-4: The version label (`#version`) reads "v1.1" (baseline: "v1.0").

## Signal
Signal: card-open check

## Recovery
Redeploy previous version. Last used: drill, 30 Oct.

## Risk answers
- [x] Harm members? No
- [x] Lose data or money? No
- [x] Impossible to undo? No
- [x] Touches login, permissions or personal data? No
