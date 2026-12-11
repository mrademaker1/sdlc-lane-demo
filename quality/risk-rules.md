# Risk rules

Four stakes questions. Answer them in the spec under "Risk answers".

1. Harm members? Could this change hurt a member?
2. Lose data or money? Could it lose or corrupt data, or cost money?
3. Impossible to undo? Could we fail to put things back after release?
4. Reaches customers? Does it reach customers?

## Rule
- Any "yes" means not this lane. Use the medium, high or critical path.
- All four "no" is the first gate only. Spec check enforces it.
- Later gates (clear signal, rollback we have used, overrides) are not checked by the demo scripts yet.

## v2 form
Checkbox answers, in `quality/spec-template-v2.md`. Spec check picks the form per spec.
- Questions: Harm members? Lose data or money? Impossible to undo? Touches login, permissions or personal data?
- Tick each box to confirm the answer is No: `- [x] Harm members? No`.
- Any unticked box means not this lane.
- Use one form per spec. Mixing checkboxes and plain answers fails.
- "Reaches customers?" was replaced. Members and customers are the same people.
- The "risk: low" roll-up is computed by spec check, never typed into the spec.

## Owner
- QA owns this file, with dev leadership. Changes need QA review.
