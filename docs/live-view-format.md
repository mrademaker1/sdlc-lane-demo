# Live view event format (v1)

One JSON object per line (JSONL). Read by `live-view/events.js`. Dummy data only.

```
{"v":1,"t":"2026-12-09T14:03:12.481Z","run":"sample-1","spec":"SPEC-014","step":4,"actor":"agent","state":"started","model":"claude-sonnet-5-5","note":"builder"}
```

| Field | Req | Values |
|---|---|---|
| `v` | yes | `1` (format version) |
| `t` | yes | ISO 8601 UTC, ends in `Z`. ms optional, because GitHub API timestamps have none |
| `run` | yes | short id. The page shows only the **latest** run in the file |
| `spec` | yes | `SPEC-NNN`. Lets the traceability page join events to specs later |
| `step` | yes | integer 1 to 12 (the numbers in `docs/tier1-picture.md`) |
| `actor` | yes | `human`, `agent`, `automation` |
| `state` | yes | `started`, `passed`, `failed`, `bounced`, `needs-person` |
| `model` | no | model ID, shown as a badge on agent steps |
| `note` | no | 80 characters or fewer. A longer note is cut to 80 when read; the event is kept. The page shows up to 24 characters under the step, ending in "…" if cut. Keep notes short |
| `ref` | no | commit SHA, PR number or workflow run id. Shown nowhere yet |

## Rules
- Events are sorted by `t` before use. Writers may append slightly out of order.
- Bad lines (not JSON, or invalid) are skipped and counted, never fatal. The page shows "N lines skipped" only if N > 0.
- "Latest run" is the `run` of the event with the greatest `t`.
- `passed` with no `started` shows no duration. Human steps can be instant.
- A missing or unreadable log means every step is "waiting".
- A note shows only while its event is the step's latest. The next event for that step clears it. The model badge persists.
- Writers add a `note` only when it says something the box doesn't: why a check failed, what the builder is fixing, a PR number. Never repeat the state ("passed", "approved").

## Optional fields (read by the v2 page)
Still format `v: 1`. The v1 page ignores them. Each belongs to its own event: it shows on that event's row in the step's history and is never carried to a later event.

| Field | Rule |
|---|---|
| `facts` | Array of strings. Non-strings are dropped. Each is cut to 80 characters. At most 6 are kept. |
| `links` | Array of `{ "label": "...", "url": "https://..." }`. `label` must be a non-empty string, cut to 40 characters. `url` must start with `https://` and parse as a URL. At most 3 are kept. Bad entries are dropped. |

- A malformed `facts` or `links` field is dropped. The event is kept and its state change counts.
- An empty result (after cleaning) removes the field from the event.
- Facts are for what the box can't say: why a check failed, how many tests passed. Dummy data only.
- History: the v2 detail pane lists one row per event of the step, for the latest run only, newest first. Each row shows the clock time, the state, the note, the facts and the links.
- Focus: with nothing pinned, the detail pane shows the step of the last event of the latest run (events sorted by `t`).

## Derived loop (no FIX event exists)
Writers never send a FIX event. The page works it out:
- `failed` or `bounced` on step 6, 7 or 8 lights that step's edge to the FIX node, and the FIX node. They stay lit for the run.
- The next `started` on step 4 after such a failure lights FIX to step 4.
- Builder tries: step 4's first start is try 1. Each step 4 start that follows a 6/7/8 failure adds one try. A repeated start with no failure in between does not (hooks may send duplicates). Step 4 shows "try N of 3" from try 2.
- `bounced` on step 3 lights the "missing piece" edge from 3 back to 1.
