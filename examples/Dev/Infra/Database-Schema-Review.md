---
title: Database Schema Review
tags:
  - infra
  - database
  - review
---

# Database Schema Review

## Snapshot Tables

NOTE: Snapshot tables are partitioned by month and retained for 13 months.

REVIEW: The `orders` table currently has 22 indexes, three of which overlap on the same leading columns.

WIP: A migration to drop the overlapping indexes is being tested against a production-sized copy.

- [ ] TODO: Drop the redundant `idx_orders_status_created` index after the new composite index is confirmed.
- [ ] TODO: Add a not-null constraint on `orders.region_id` after backfilling the remaining rows.
- [ ] TBD: Decide whether to keep the legacy `payload_text` column for one more release.
- [ ] TEST: Compare query plans before and after the index migration.
- [ ] FIXME: The backfill script skips rows where `region_id` is an empty string.
- [ ] WARN: Never run the migration script directly in production; use the migration runner.
- [ ] BUG: Deleting an order leaves an orphaned row in `order_items` when the cascade trigger is disabled.

## Naming and Types

Q&A: Why use `timestamptz` instead of `timestamp`? Regional services write timestamps from different time zones.

HACK: The reporting view joins on a text-cast ID because the reporting service has not been updated to the numeric key.

CAUTION: Changing the column type requires a table rewrite and a maintenance window.

DEPRECATED: The `legacy_status_code` column is no longer read by any service.

INFO: All new tables must include `created_at` and `updated_at` columns.

TIP: Use the schema diff tool before and after applying migrations locally.
