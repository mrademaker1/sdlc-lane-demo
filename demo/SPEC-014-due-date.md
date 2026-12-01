# SPEC-014: Add a due date to a card
QA review: pending

## Summary
A card can have an optional due date, set in the edit window and shown on the card.

## Acceptance criteria
- AC-1: The edit window has a date input (`type="date"`) labelled "Due date", empty by default.
- AC-2: After saving a date such as 2026-12-03, the card button text reads "<title> Due 3 Dec" (day, then short English month, no time-zone shift), the card data stores it as `dueDate` in YYYY-MM-DD, and `updateCard` in `site/cards.js` accepts `dueDate`.
- AC-3: Clearing the field and saving removes `dueDate` from the card data and the "Due" text from the card.

## Signal
Signal: card-open check

## Rollback
Redeploy previous version. Last used: drill, 30 Oct.

## Risk answers
- Harm members? no
- Lose data or money? no
- Impossible to undo? no
- Reaches customers? no
