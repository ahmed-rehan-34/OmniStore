# Operational demonstrations

Both required scenarios were executed on 20 December 2026. Logs contain disposable identifiers and counts, without passwords, tokens, object keys or wrapped keys.

## 1. Software update, rollback and recovery

The updated cleanup build was deployed to Vercel, checked, rolled back to the immediately previous working production deployment, and then restored. Health endpoints returned 200 and protected routes returned 401 at every stage.

| Stage | Deployment | Daily schedule |
| --- | --- | --- |
| Updated cleanup build | dpl_DeMKfDNne4hnLHf1dAvg5BAJT1xK | Present |
| Rollback baseline | dpl_4bqLXreGcQRfbicmojHK8mVspJLp | Absent, matching that version |
| Updated version restored | dpl_DeMKfDNne4hnLHf1dAvg5BAJT1xK | Present again |

[Timestamped deployment checks](../evaluation/evidence/deployment-operations.json) record the actual IDs, routes and status codes. [Scheduler evidence](../evaluation/evidence/scheduler.json) confirms enabled definitions after restoration. The final documentation/test-tool deployment may have a newer ID.

Availability: probes passed after each transition; this is not a continuous zero-downtime measurement. Reliability: a known working version can be restored, then the corrected version promoted. Security: protected routes remained authenticated. Cost: existing Hobby resources were used; no paid compute was provisioned. Rollback temporarily removed the new cron, so verifying the schedule is part of recovery.

## 2. Real local storage failure and recovery

Run Docker Desktop, configure Supabase in the ignored root .env, then run:

~~~powershell
npm run test:operations
~~~

The script creates its own container on localhost:19000 and a disposable Supabase user. Every Lifecycle database request is additionally filtered to that owner. It refuses to reuse or stop an existing container.

Five synthetic objects represent an expired file, a stale deletion, an abandoned upload, a recent upload and an active deletion.

| Observation | Storage stopped | Storage restarted |
| --- | --- | --- |
| Candidates processed | 3 | 3 |
| Objects deleted | 0 | 3 |
| Failed cleanup operations | 3 | 0 |
| Wrapped-key records retained | 5 | 2 |
| Recent upload and active deletion | Preserved | Preserved |

The container is actually stopped and restarted; the outage is not a mocked storage response. The first pass records delete_failed and preserves metadata. The retry removes eligible objects and their key rows. The two active records survive. Finally, the script removes its disposable container and account.

[Machine-readable results and structured logs](../evaluation/evidence/lifecycle-operations.json) include the tested commit and timestamps.

Availability: vault files on an unavailable provider cannot be retrieved, because each has one copy. Reliability: failed cleanup keeps metadata and retries safely. Security: keys are not removed before storage cleanup succeeds. Cost: overdue objects can remain billable during an outage; successful retry removes them. Daily retry is the deployed policy, so recovery is not immediate.

## Cloud cleanup verification

A few 32-byte disposable objects on B2/R2 exercised expired, interrupted-deletion and abandoned-upload cleanup through the deployed GET endpoint. Missing authentication returned 401; the authenticated run returned 200 with three deletions and no failures. All three objects, file rows and key rows were confirmed removed.

See [production cleanup evidence](../evaluation/evidence/production-cleanup.json). The daily timer itself has not yet fired in this evidence set. The worker is bounded, so a large backlog can require more scheduled passes.

## Rehearsal

Use the local outage script for a repeatable demonstration without disturbing production storage. Explain the update/rollback records and [deployment commands](deployment.md), then show monitoring with a privately configured service key. Do not project credentials or run a global cleanup command against a shared database with mismatched storage settings.
