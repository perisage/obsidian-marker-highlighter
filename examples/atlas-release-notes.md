---
title: Project Atlas — Release 4.2 Working Notes
author: Release Team
tags:
  - project-atlas
  - release
  - engineering
review: "FIXME: frontmatter example (always skipped)"
---

# Project Atlas — Release 4.2 Working Notes

## Summary

PROGRESS: The atlas data pipeline is about 70% through its migration to the new streaming exporter, and all internal dashboards are already reading from the updated tables.

NOTE: All timestamps in this document use UTC, and the feature freeze for Release 4.2 begins on Friday at 18:00.

WIP: The offline cache rewrite is in progress and currently passes local tests, though it still needs a stability run under real user traffic.

DEBUG: The streaming exporter still logs every retried batch at debug level; this instrumentation should be removed before the release branch is cut.

## Release Checklist

- [ ] TODO: Freeze the public API schema and publish the final SDK package before the release branch is cut.
- [ ] TODO: Update the deployment runbook so on-call engineers can roll back the streaming exporter in under five minutes.
- [ ] REVIEW: Re-check the export permissions with the security team, especially the new folder-level sharing rules.
- [ ] TEST: Run the full regression suite against a snapshot of production data and attach the report to the release ticket.
- [ ] DEPRECATED: Schedule the removal of the legacy v1 exporter, which is no longer used by any active dashboard.

## Bugs and Fixes

BUG: Large CSV exports fail with a timeout when the selected date range covers more than six months; the current workaround is to export month by month.

FIXME: The retry counter in the upload worker is incremented before the upload starts, so failed uploads are retried one fewer time than configured.

WIP: A patch for the duplicate-row issue in the nightly join is being reviewed, and early results look promising.

FIXME: Chart tooltips still show the previous value after a filter change until the user hovers over the chart twice.

BUG: Safari displays the progress bar with a slight offset when the export panel is docked to the side.

HACK: The export panel patches its stale progress bar by forcing a manual re-render after each chunk; replace this workaround with a proper state subscription in the next iteration.

XXX: The retry queue and the rate limiter share the same mutable counter; this needs a closer look before anyone adds another caller.

## Design Decisions

NOTE: We are keeping the existing column names in the public export format to avoid breaking downstream reports, even though the internal schema has been renamed.

Q&A: Why not move the whole pipeline to the streaming exporter at once? Because two regional clusters still depend on the legacy batch scheduler, and a staged cutover gives us a clean rollback point for each region.

REVIEW: The proposed retention policy shortens raw log storage from 90 days to 45 days; please confirm whether the audit team still needs the full 90-day window.

DEPRECATED: The old `atlas-upload` command-line wrapper is deprecated in favor of `atlas push`, and it will be removed in the next major release.

REVIEW: The naming of the new `syncWindow` setting is under review because two developers found it easy to confuse with the existing `batchWindow` option.

Q&A: What happens if a region finishes syncing after the scheduled cutover time? The scheduler automatically marks that region as pending and retries during the next maintenance window.

## Risks and Dependencies

WARN: The third-party tile service currently has no published SLA for the holiday period, so map exports may be slower than expected during peak hours.

WARN: Do not enable the experimental compression flag in production until the memory leak reported in staging has been verified as fixed.

CAUTION: The rollback runbook still references the old `atlas-upload` wrapper; update it before the next staging drill.

PROGRESS: The dashboard team has finished migrating 18 of 22 saved reports, and the remaining four are blocked on the retention policy decision above.

## QA and Documentation

TEST: The new pagination logic has a dedicated test suite covering empty results, single-page results, and boundary pages with exactly 50 and 51 items.

TEST: Please add a slow-network test for the export panel to verify that progress indicators stay accurate when requests take longer than ten seconds.

NOTE: Screenshots for the updated export dialog should be retaken after the final icon set is merged, since the current ones still show the old toolbar.

## Next Steps

- [ ] TODO: Hold the go/no-go meeting on Thursday and publish the final release notes draft.
- [ ] WIP: Finish the staging soak test for the offline cache and record memory usage every six hours.
- [ ] TEST: Verify the rollback script in a staging environment before the feature freeze takes effect.

## Content Region Checks

Inline code `TODO: inline code example` stays plain by default, and so do comments: <!-- TODO: HTML comment example --> %% TODO: Obsidian comment example %% then the sentence continues with NOTE: a visible marker after the comments.

```md
TASK: TODO: inside a fenced code block (hidden by default)
FIXME: also inside the fenced code block (hidden by default)
```

Enable **Also match inside → Code blocks / Inline code** on a marker in settings to include that region consistently in the editor, Reading view and Marker Tree. Frontmatter (note Properties) and comments are always skipped.
