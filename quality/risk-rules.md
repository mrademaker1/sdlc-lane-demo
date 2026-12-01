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

## Owner
- QA owns this file, with dev leadership. Changes need QA review.
