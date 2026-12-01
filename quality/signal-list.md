# Signal list

What we watch in production. Each `##` heading is a signal name. A spec's `Signal:` line must match one exactly (case ignored).
Spec check reads the `##` headings, so add one heading per signal and no other `##` headings.

## card-open check
- Every 5 minutes, production opens 5 demo cards.
- Alert if any fail to open.
