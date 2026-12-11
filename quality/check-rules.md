# Check rules

Which checks run, in what order. Fail early. Any failed check stops the change.

| Step | Check | Where | What it proves |
|---|---|---|---|
| 1 | Spec check | `node scripts/spec-check.mjs` | Spec has all six parts, AC IDs in order, signal on the list, rollback filled (v2 specs call this section "Recovery"), risk answers all "no" (plain v1 answers or ticked v2 checkboxes, both accepted), QA review approved |
| 2 | Lint | PR workflow (ESLint, minimal config) | Code follows basic rules |
| 3 | Unit tests | PR workflow (`node --test`) | Card logic works |
| 4 | Security scan | PR workflow (`npm audit --audit-level=high`) | No known high or critical package flaws |
| 5 | Browser tests | PR workflow (Playwright, Chromium only, against `scripts/serve.mjs`) | The page works in a real browser |
| 6 | Criteria gate | `node scripts/criteria-gate.mjs`, after both test runs | Every AC is named in a test title (it does not prove the test ran) |
| 7 | Production | Merge, then deploy workflow | Runs on merge. Blocking a merge on red checks needs a branch ruleset, which is not part of 3a |

## Notes
- Test titles carry the spec number and AC ID, like `SPEC-014 AC-3`.
- Criteria gate checks that each AC is referenced by a test. It does not run the tests. It runs after the test jobs pass, so "passing" means referenced and the earlier test step succeeded.
- Reviewer agent runs before the PR is opened. It is not a CI check.
- Failed check: re-run the builder with the failing output. Stated rule: after 3 tries, a person is called. Not enforced in code.
- QA owns this file. Changes need QA review.
