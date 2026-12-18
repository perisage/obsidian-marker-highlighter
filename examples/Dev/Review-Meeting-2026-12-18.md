---
title: Review Meeting — 2026-12-18
tags:
  - meeting
  - review
  - release
---

# Review Meeting — 2026-12-18

Attendees: Platform, Data, QA, Security

## Agenda

NOTE: This meeting focuses on the release readiness checklist and the remaining blockers from the dry run.

REVIEW: The rollback plan has not been rehearsed end to end since the new export queue was introduced.

QUESTION: Who owns the final sign-off for the data retention policy?

## Action Items

- [ ] TODO: Platform team to publish the queue latency dashboard before Monday.
- [ ] TODO: QA to attach the regression report for the 50-item pagination boundary.
- [ ] TBD: Pick a date for the second dry run — Wednesday or Thursday.
- [ ] WIP: Security is still reviewing the folder-level sharing rules.
- [ ] REVIEW: The on-call rotation needs an update for the new export service.
- [ ] TEST: Run the rollback drill on staging with the compressed feature flag disabled.

## Blockers

BUG: The nightly reconciliation job fails when a note is renamed during an active scan window.

FIXME: Export links generated before the CDN switch still point at the legacy host.

WARN: The tile provider has no SLA during the holiday freeze, so large map exports may time out.

CAUTION: Do not cut the release branch until the retry counter fix is merged.

HACK: The dry-run script currently polls the job status every 500ms instead of subscribing to events.

## Q&A

Q&A: Can we ship without the new cache? Yes — the previous cache remains the default until the soak test finishes.

Q&A: What is the cutoff for documentation changes? Friday 18:00 UTC, anything later goes into 4.2.1.

## Closing Notes

PROGRESS: Four of the six release blockers are resolved; the remaining two are the retry counter bug and the rollback drill.

DEPRECATED: The legacy `/v1/export/status` endpoint will be removed after 4.2 ships.

INFO: The next review meeting is scheduled for Tuesday at 10:00 UTC.

TIP: Record decisions directly in this note under the relevant agenda item so the release ticket stays short.
