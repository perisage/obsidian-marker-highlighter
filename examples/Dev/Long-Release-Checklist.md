---
title: Long Release Checklist
tags:
  - release
  - checklist
  - long-note
---

# Long Release Checklist — 4.2

This note intentionally contains many markers across a long document to exercise long-note scanning, pagination, grouping by headings, and marker ordering.

## Section 1 — Freeze and Scope

- [ ] TODO: Freeze the public API schema for the 4.2 branch.
- [ ] TODO: Confirm that no new feature PRs are merged after the freeze date.
- [ ] TBD: Decide whether the experimental compression flag remains disabled by default.
- [ ] REVIEW: Confirm the final list of deprecated endpoints with support.
- [ ] NOTE: Scope changes after the freeze require approval from the release lead.
- [ ] TEST: Verify that the release branch build passes on a clean checkout.

## Section 2 — Data Pipeline

- [ ] TODO: Backfill the missing partition metadata for the November archive.
- [ ] WIP: The streaming exporter retry logic is being tuned for burst traffic.
- [ ] BUG: The deduplication step drops rows when two batches arrive out of order.
- [ ] FIXME: The nightly join occasionally uses the stale schema cache after a migration.
- [ ] HACK: The export worker forces a full metadata refresh when the queue is idle.
- [ ] WARN: The staging dataset is two weeks behind production and may miss new event types.
- [ ] NOTE: Pipeline dashboards have been updated to show ingestion lag per region.
- [ ] TEST: Replay one day of production events and compare row counts with the source.

## Section 3 — Storage and Cache

- [ ] TODO: Rotate the object storage credentials before the release window.
- [ ] TODO: Raise the cache eviction threshold for the new export queue.
- [ ] PROGRESS: The offline cache rewrite passes 80% of the long-running stability test.
- [ ] DEBUG: Remove the verbose batch retry logging before cutting the branch.
- [ ] REVIEW: Check the retention policy against the latest audit requirements.
- [ ] DEPRECATED: The legacy cache directory layout is no longer written by any service.
- [ ] CAUTION: Do not clear the shared cache while staging exports are running.
- [ ] INFO: Cache size telemetry is retained for 30 days.

## Section 4 — API and SDK

- [ ] TODO: Publish the updated SDK package with the new pagination parameters.
- [ ] TODO: Add deprecation headers to the old status endpoint.
- [ ] TBD: Confirm whether the SDK should support both cursor and offset pagination.
- [ ] QUESTION: Should the API return partial results when one region times out?
- [ ] Q&A: Why keep the legacy response field? Downstream reports still read it directly.
- [ ] BUG: The SDK retries non-idempotent uploads when the connection resets.
- [ ] FIXME: Error messages for invalid date ranges do not mention the maximum span.
- [ ] TEST: Add contract tests for cursor pagination at page boundaries.
- [ ] NOTE: The OpenAPI schema is generated from the route definitions during build.
- [ ] TIP: Use the sandbox key to test rate limiting without affecting production quotas.

## Section 5 — Frontend

- [ ] TODO: Retake the export dialog screenshots after the icon update.
- [ ] TODO: Update the download progress label for slow connections.
- [ ] WIP: Dark-mode token values are being reviewed against contrast targets.
- [ ] BUG: The chart tooltip still shows the previous value after a filter change.
- [ ] XXX: The settings sheet and the export panel share a mutable progress counter.
- [ ] REVIEW: Check keyboard navigation in the new date picker.
- [ ] TEST: Verify the empty state on a vault with no markers.
- [ ] NOTE: The sidebar keeps scroll position while editing unrelated text.
- [ ] WARN: Old browsers may not render the new focus ring correctly.
- [ ] CAUTION: The feature flag must stay off until the staging soak test finishes.

## Section 6 — Operations

- [ ] TODO: Update the rollback runbook with the new queue name.
- [ ] TODO: Add an alert for sustained export queue latency.
- [ ] PROGRESS: The staging environment is being rebuilt from the release branch.
- [ ] HACK: The rotation script temporarily pauses workers instead of draining them.
- [ ] FIXME: The health check returns OK before the cache warmup completes.
- [ ] DEPRECATED: The old deployment pipeline will be archived after this release.
- [ ] INFO: On-call engineers can reach the release channel in the incident room.
- [ ] TIP: Run the dry-run script before triggering the real rollout.
- [ ] WARN: The third-party tile provider has no SLA during the holiday period.
- [ ] TEST: Rehearse the rollback on staging with a seeded export job.

## Section 7 — QA Sign-off

- [ ] TODO: Attach the regression report to the release ticket.
- [ ] TODO: Confirm the mobile layout on the smallest supported screen width.
- [ ] TBD: Decide whether the slow-network test belongs in the nightly suite.
- [ ] BUG: The export progress bar shifts when the side panel is docked.
- [ ] REVIEW: Confirm the pagination boundary tests cover 50 and 51 items.
- [ ] QUESTION: Do we need a separate test for renamed notes during an active scan?
- [ ] Q&A: Why test both Live Preview and Source mode? Marker positions differ in how the editor exposes lines.
- [ ] TEST: Run the full regression suite against the production snapshot.
- [ ] NOTE: All screenshots in the release notes must come from the release candidate.
- [ ] CAUTION: Do not merge test-only changes after QA sign-off.

## Section 8 — Documentation

- [ ] TODO: Publish the final release notes draft.
- [ ] TODO: Update the migration guide with the new configuration keys.
- [ ] WIP: The changelog is being trimmed to focus on user-visible changes.
- [ ] REVIEW: Proofread the Chinese translation of the settings documentation.
- [ ] DEPRECATED: Remove references to the old command-line wrapper.
- [ ] NOTE: Every command in the runbook must be tested in a clean environment.
- [ ] TIP: Link to the configuration reference instead of copying option tables.
- [ ] INFO: The release notes use future tense for planned changes and past tense for shipped changes.

## Section 9 — Launch Day

- [ ] TODO: Hold the go/no-go meeting and record the decision.
- [ ] TODO: Tag the release and publish the draft GitHub release.
- [ ] PROGRESS: Draft release assets are generated automatically by the release workflow.
- [ ] WARN: Do not enable the experimental flag in production until memory usage is verified.
- [ ] CAUTION: Roll out region by region and watch dashboard latency for 15 minutes.
- [ ] TEST: Verify the download links in the published release notes.
- [ ] NOTE: The release is not complete until post-release monitoring reports healthy metrics.
- [ ] QUESTION: Who monitors the first regional cutover? The on-call rotation owns it.
- [ ] Q&A: When can the legacy exporter be removed? After one full release cycle with no rollback.
- [ ] TEST: Confirm the rollback path one more time after release assets are published.

## Section 10 — Post-release Follow-ups

- [ ] TODO: Schedule removal of the legacy v1 exporter in the next milestone.
- [ ] TODO: Clean up the temporary feature flags.
- [ ] TBD: Revisit the retention window after the audit team confirms its needs.
- [ ] FIXME: The runbook still mentions the old queue in one troubleshooting step.
- [ ] HACK: The cleanup script ignores errors for missing temporary directories; remove it once no old nodes remain.
- [ ] REVIEW: Compare the final marker count in this checklist with the release ticket.
- [ ] NOTE: This section closes the checklist; new items should go into the next release note.
