# Lifecycle & Operations Progress (historical)

These are development notes from before final integration. Use [the current cleanup policy](../../docs/implementation.md) and [verified operational results](../../docs/lifecycle-operations.md) for submission. The schema now includes updated_at, interrupted deletions and abandoned uploads recover safely, B2/R2 cleanup is verified, and a daily schedule is configured. The migration demo remains a local log-only metadata demonstration.

## Task status

- Task 0: Orient and set up — DONE (`96aa512`; setup/progress initialized).
- Task 1: Local MinIO with Docker Compose — DONE (`77b46b9`, `f468c36`; Murshad verified the local stack).
- Task 2: Lifecycle skeleton and storage-deletion helper — DONE (`7103d06`; SDK dependency added in `ae57599`).
- Task 3: `POST /api/lifecycle/run` — DONE (`0d75060`, with follow-up hardening in `cf47063`).
- Task 4: Automated lifecycle tests — DONE (`2d68677`).
- Task 5: Stored versions and cleanup edge cases — DONE (`200711d`; mocked version-deletion tests).
- Task 6: Monitoring — DONE (`5930b1e`; protected status endpoint and structured run logs).
- Task 7: Provider-migration demo — DONE (`17c42fb`; live demo evidence remains unverified).
- Task 8: Operations runbook and evidence template — DONE (`6a28b9a`; evidence tables remain blank).
- Task 9: Final check and handover — DONE after this pass (`npm run typecheck` passed; lifecycle tests: 33 passed, 0 failed; read-only audits completed).

## UNVERIFIED / still to do by Murshad

- Run the provider-migration demo with MinIO and record real evidence.
- Run both operations-runbook scenarios for real and fill the evidence tables.
- Verify versioned deletion against a live B2 bucket.
- Confirm and test R2 versioning behaviour.
- Run the lifecycle service against a real Supabase project in an isolated, approved environment.

## PENDING SHARED-FILE CHANGES

These are proposals for team review; no shared files were changed in the final handover commit.

### `package.json`

The dependency is already committed on this branch; team integration/review is pending:

```json
"@aws-sdk/client-s3": "3.1190.0",
```

Add lifecycle tests to the existing test script:

```json
"test": "tsx --test api/placement/_tests/*.test.ts api/vault/_tests/*.test.ts api/lifecycle/_tests/*.test.ts",
```

### `.env.example`

Add variable names and safe local defaults; actual secret values must be generated locally/deployed and never committed:

```dotenv
LIFECYCLE_SERVICE_KEY=
LIFECYCLE_TIME_BUDGET_MS=8000
# Local: keep unset to allow all providers.
# LIFECYCLE_PROVIDERS=
# Deployed instance example:
# LIFECYCLE_PROVIDERS=b2,r2
CRON_SECRET=
MINIO_MIGRATION_TARGET_BUCKET=omnistore-migration-target
```

Do not set `LIFECYCLE_PROVIDERS` to an empty value in the local environment: the current code rejects an explicitly empty setting. Leave it unset locally.

### `vercel.json`

Proposed hourly example; confirm the schedule with the team against Vercel plan limits before adding:

```json
{
  "crons": [
    { "path": "/api/lifecycle/run", "schedule": "0 * * * *" }
  ]
}
```

### `shared/src/index.ts` (optional)

Consider exporting the status response type so callers can share the endpoint contract:

```ts
export interface LifecycleStatusResponse {
  generatedAt: string;
  counts: Record<FileStatus, number>;
  overdueCount: number;
  oldestOverdueAgeSeconds: number | null;
  deletingCount: number;
}
```

## SCHEMA / TEAM DECISIONS

Coordinate with Armaghan:

- Add an `updated_at` column to `files` and update it on every status change, if approved.
- Decide how Vault's user-delete path, which sets status to `deleting`, gets completed by a service.
- Assign an owner and policy for abandoned `pending` uploads.

## KNOWN LIMITATIONS

- Rows stuck in `deleting` cannot be detected by age or automatically retried because the schema has no `updated_at` column. Status only exposes `deletingCount`.
- Retries are ordered by oldest expiry; there is no attempt count or retry backoff.
- B2 and R2 deletion have only been tested with mocked clients; live provider deletion is unverified.
- R2 versioning behaviour is unverified; R2 deletion currently uses a plain delete.
- The migration demo does not update the database. The schema has no bucket column, and the demo uses a log-only metadata-update callback.
- Never run lifecycle against a shared Supabase project while using a local MinIO: a missing object counts as success, so another developer's database rows could be deleted.
- `/api/lifecycle/status` reports the oldest overdue `available`/`expired` file, not the oldest `delete_failed` file.

## DEMO TALKING POINTS

1. Lifecycle marks `available` files expired when their `expires_at` is at or before the run time.
2. The run selects eligible `expired` and `delete_failed` records, subject to the configured provider allowlist.
3. The run endpoint accepts a service-key POST and a Cron-secret bearer GET.
4. A candidate is claimed as `deleting` before storage cleanup starts.
5. Storage deletion happens before the database file row is removed; the key row is removed by the database cascade.
6. A storage failure is logged with structured context and the row is marked `delete_failed`.
7. `/api/lifecycle/status` reports status counts and overdue age without exposing file IDs or keys.
8. Structured logs report run start, completion counts, duration, and individual deletion failures.
9. A later run retries `delete_failed` rows; after confirmed object deletion, it removes the database row.
