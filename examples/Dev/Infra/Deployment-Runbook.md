---
title: Deployment Runbook
tags:
  - infra
  - deployment
  - runbook
---

# Deployment Runbook

## Pre-deployment

NOTE: All commands in this runbook are run from the deployment workstation, not from a production node.

- [ ] TODO: Confirm the release tag exists and CI has passed on it.
- [ ] TODO: Snapshot the primary database and verify the snapshot timestamp.
- [ ] WIP: The canary environment is being synced with the latest configuration.
- [ ] TEST: Verify that the health check endpoint responds on the canary node.
- [ ] REVIEW: Check the maintenance window against the on-call calendar.

## Deployment Steps

WARN: Never deploy during an active database backup or migration.

CAUTION: Confirm the previous node is healthy before moving to the next region.

PROGRESS: Deployment of the first region completed and health checks are green.

HACK: The old load balancer configuration is patched in place until the infrastructure migration finishes.

BUG: The deploy script reports success even when the post-deploy health check times out.

FIXME: The cache warmup step runs before DNS switches, so some requests still hit a cold cache.

## Rollback

Q&A: How do we roll back? Re-run the pipeline with the previous release tag and wait for the health check.

QUESTION: Is reverting the schema migration safe after new rows have been written?

DEPRECATED: The v1 rollback script no longer works with the new queue layout.

## Post-deployment

- [ ] TODO: Watch latency and error rate dashboards for 30 minutes.
- [ ] TODO: Record the deployment start and end times in the release ticket.
- [ ] NOTE: The auto-scaling group takes about five minutes to stabilize after a rollout.
- [ ] INFO: Alerts automatically resolve once error rates return to baseline.
- [ ] TIP: Use the regional dashboard filter when investigating a single cluster.
