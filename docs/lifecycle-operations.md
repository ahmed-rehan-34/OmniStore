# Lifecycle Operations Runbook & Evidence Template

Operational runbook for OmniStore's Lifecycle service (`api/lifecycle/`). All HTTP checks below assume PowerShell on Windows (`curl.exe` is used explicitly so PowerShell's `curl` alias for `Invoke-WebRequest` is avoided).

Before running either scenario:
- Ensure `LIFECYCLE_SERVICE_KEY` is configured in the target environment (`.env` locally, or project env vars in deployment).
- Set `$BASE_URL` (for example `http://localhost:3000` when running `npm run dev:api`) and `$KEY = $env:LIFECYCLE_SERVICE_KEY` in your PowerShell session.

---

## Scenario A: Software Update with Rollback

### 1. Deploy Steps
1. Verify types and lifecycle unit tests locally before merging:
   ```powershell
   npm run typecheck
   npx tsx --test api/lifecycle/_tests/*.test.ts
   ```
2. **TO CONFIRM WITH TEAM:** Confirm the production deployment target, the reviewed-branch integration procedure, and how `api/lifecycle/*.ts` is deployed.
3. **TO CONFIRM WITH TEAM:** Confirm whether a Vercel Cron job or external scheduler invokes `POST /api/lifecycle/run`. Do not assume it is scheduled until verified.

### 2. Post-Deploy Verification
1. Check liveness (`GET /api/lifecycle/health`):
   ```powershell
   curl.exe -sS "$BASE_URL/api/lifecycle/health"
   ```
   **Success output:** HTTP 200 JSON `{"service":"lifecycle","ok":true}`.

2. Check protected monitoring state (`GET /api/lifecycle/status`):
   ```powershell
   curl.exe -sS -H "x-service-key: $KEY" "$BASE_URL/api/lifecycle/status"
   ```
   **Success output:** HTTP 200 JSON containing `generatedAt`, `counts` (`pending`, `available`, `expired`, `deleting`, `delete_failed`), `overdueCount`, `oldestOverdueAgeSeconds`, and `deletingCount` — with no file IDs, object keys, file names, or wrapped keys.

3. Trigger a bounded lifecycle pass (`POST /api/lifecycle/run`):
   ```powershell
   curl.exe -sS -X POST -H "x-service-key: $KEY" "$BASE_URL/api/lifecycle/run"
   ```
   **Success output:** HTTP 200 JSON `{"scanned":<n>,"deleted":<n>,"failed":0}`.

4. Inspect stdout/function logs for structured JSON entries:
   - `lifecycle_run_start` containing `batchLimit` and `timeBudgetMs`
   - `lifecycle_run_complete` containing `scanned`, `deleted`, `failed`, `duration`, and `budgetStopped`

### 3. Rollback Procedure
1. **TO CONFIRM WITH TEAM:** Confirm the supported rollback procedure for the production deployment target, including whether to revert a commit and redeploy or use a deployment rollback feature.
2. After the team-confirmed rollback is complete, re-run the three post-deploy checks (`health`, `status`, and `POST /api/lifecycle/run`) and review `lifecycle_run_start` / `lifecycle_run_complete` logs for unexpected failures.

### 4. Impact Analysis (Scenario A)
- **Availability:** A bad lifecycle deployment could return HTTP 500 or 401 if `LIFECYCLE_SERVICE_KEY` is missing or misconfigured, pausing expiry cleanup. **TO CONFIRM WITH TEAM:** Confirm whether the deployment and rollback process isolates Lifecycle from Vault upload/download endpoints.
- **Reliability:** Atomic row claiming (`status = 'deleting' WHERE status IN ('expired', 'delete_failed')`) and bounded execution (`DEFAULT_BATCH_LIMIT = 50`, `LIFECYCLE_TIME_BUDGET_MS` default `8000`) prevent overlapping runs from double-processing files and bound the work per run. After a team-confirmed recovery, unreached `expired` or `delete_failed` rows can be picked up by later runs.
- **Security:** Both `run.ts` and `status.ts` validate `x-service-key` with `crypto.timingSafeEqual` and emit structured logs containing only `event`, `fileId`, `step`, and `error` name, never object keys, wrapped keys, or credentials. If a bad update accidentally removed objects before DB cleanup or mis-handled `deleteObject`, client-side encryption ensures storage bytes without `file_keys` remain unreadable, while keeping DB rows on storage error prevents premature key loss.
- **Cost:** Lifecycle runs sequentially process up to 50 files within the configured time budget, bounding work per trigger. Resolving a broken update avoids repeated failed storage/DB retries and prevents expired encrypted objects from remaining stored and billed across providers (especially hidden versions on B2).

### 5. Evidence Table (Scenario A)

| Date | Commit Hash | Environment | Command | Observed Result | Screenshot / Log Path |
| --- | --- | --- | --- | --- | --- |
| | | | | | |
| | | | | | |
| | | | | | |

---

## Scenario B: Provider Failure and Recovery (Local MinIO)

Precondition: `omnistore-minio` is running (`docker compose up -d`) and at least one synthetic file row in Supabase has `provider = 'minio'`, `status = 'available'`, and `expires_at <= now()` (or `status = 'expired'`).

**Warning:** Never run lifecycle against a shared Supabase project while using a local MinIO. A missing object counts as success, so another developer's rows would be deleted.

### 1. Simulate Provider Outage
1. Confirm `omnistore-minio` is initially healthy:
   ```powershell
   docker compose ps
   ```
2. Stop the local MinIO container:
   ```powershell
   docker stop omnistore-minio
   ```

### 2. Run Lifecycle During Outage and Verify Monitoring
1. Trigger `POST /api/lifecycle/run`:
   ```powershell
   curl.exe -sS -X POST -H "x-service-key: $KEY" "$BASE_URL/api/lifecycle/run"
   ```
   **Success output (safe failure handling):**
   - Endpoint returns HTTP 200 (not 500) with `failed > 0` (for example `{"scanned":1,"deleted":0,"failed":1}`).
   - One failure does not halt remaining files on healthy providers in the same batch.
   - Logs contain a `lifecycle_delete_failed` JSON line with `fileId`, `step: "storage_delete"`, and error name (no object key or secret), followed by `lifecycle_run_complete`.
   - The `files` and `file_keys` rows are preserved in Supabase with `status = 'delete_failed'`.

2. Query `GET /api/lifecycle/status`:
   ```powershell
   curl.exe -sS -H "x-service-key: $KEY" "$BASE_URL/api/lifecycle/status"
   ```
   **Success output:** HTTP 200 JSON shows `counts.delete_failed > 0`, while no file IDs, object keys, or wrapped keys appear in the response body.

### 3. Restore Provider and Verify Recovery
1. Start the MinIO container and verify it returns to `(healthy)`:
   ```powershell
   docker start omnistore-minio
   docker compose ps
   ```
2. Re-run `POST /api/lifecycle/run`:
   ```powershell
   curl.exe -sS -X POST -H "x-service-key: $KEY" "$BASE_URL/api/lifecycle/run"
   ```
   **Success output:** HTTP 200 JSON shows `deleted > 0` and `failed: 0`. The `delete_failed` row is retried (using the reserved retry slots in `fetchBatch`), the MinIO object (and any versions) is deleted, and only then is the `files` row (with cascaded `file_keys` row) deleted from Supabase.

3. Re-check `GET /api/lifecycle/status`:
   ```powershell
   curl.exe -sS -H "x-service-key: $KEY" "$BASE_URL/api/lifecycle/status"
   ```
   **Success output:** `counts.delete_failed` returns to `0` and `overdueCount` decreases accordingly.

### 4. Impact Analysis (Scenario B)
- **Availability:** Stopping `omnistore-minio` makes existing MinIO objects unavailable for reads and deletes until MinIO restarts. **TO CONFIRM WITH TEAM:** Confirm whether new uploads can use healthy providers while MinIO is stopped, and whether the API/status endpoint remains available during the outage.
- **Reliability:** When MinIO is unreachable, `run.ts` catches the storage failure, marks the row `delete_failed`, preserves both `files` and `file_keys`, and continues processing other files in the batch. Once MinIO recovers, `fetchBatch` reserves up to 10 retry slots per run for `delete_failed` rows while leaving remaining capacity for newly `expired` files so neither queue starves the other.
- **Security:** Because OmniStore uses client-side encryption, leaving the ciphertext in MinIO during an outage does not expose plaintext, and keeping the DB row until confirmed deletion guarantees auditability and prevents silent orphaned objects. Failure logs record only `fileId`, `step`, and error name so neither `object_key` nor `wrapped_key` leaks during an outage.
- **Cost:** While MinIO (or a cloud provider like B2/R2) is down, expired objects remain stored until the next successful recovery run, temporarily extending storage footprint on that provider. Once recovered, `deleteObject` removes all versions on `b2` and `minio` so hidden object versions do not continue accruing storage charges.

### 5. Evidence Table (Scenario B)

| Date | Commit Hash | Environment | Command | Observed Result | Screenshot / Log Path |
| --- | --- | --- | --- | --- | --- |
| | | | | | |
| | | | | | |
| | | | | | |

---

## Known Limitations

1. **Files stuck in `deleting`:** `public.files` in `api/vault/schema.sql` has no `updated_at` or `deleting_started_at` column. If a run crashes or times out mid-deletion after claiming a row into `deleting`, subsequent runs (which only pick up `expired` and `delete_failed`) will not retry it automatically, and `GET /api/lifecycle/status` reports the plain `deletingCount` rather than a `stuckDeletingCount`.
2. **User-deleted files left in `deleting`:** Vault's `DELETE /api/vault/files?id=` sets a file's status to `deleting` (`DeleteFileResponse`), which `fetchBatch` in `api/lifecycle/run.ts` does not currently pick up.
3. **B2 and R2 live versioned deletion unverified:** Versioned deletion has not been verified against live Backblaze B2 or Cloudflare R2 buckets; current automated checks use mocked S3 clients.
4. **Cloudflare R2 versioning behaviour unverified:** `api/lifecycle/_lib/storage.ts` keeps a plain `DeleteObjectCommand` for `r2` without listing object versions (`// R2 versioning behaviour unverified`).
5. **Migration demo does not update Supabase:** `public.files` records `provider` (`minio`, `b2`, `r2`) and has no `bucket` column, so `api/lifecycle/scripts/migrate-demo.ts` simulates the metadata update via a log-only `updateRecord` callback and leaves Supabase untouched.
6. **Abandoned pending uploads:** Lifecycle does not clean up files left in `pending`.
7. **Required service key:** `LIFECYCLE_SERVICE_KEY` must be configured for the protected run and status endpoints. **TO CONFIRM WITH TEAM:** Add it to the shared environment-variable documentation and configure it in the target environment.
8. **Other environment variables:** `LIFECYCLE_TIME_BUDGET_MS` and `MINIO_MIGRATION_TARGET_BUCKET` are not listed in shared `.env.example`. **TO CONFIRM WITH TEAM:** Confirm whether they should be documented there and configure the migration target bucket for the demo if needed.
