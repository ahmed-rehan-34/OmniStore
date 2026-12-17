# Lifecycle & Operations Progress

- Task 0: Orient and set up — DONE (`lifecycle/setup` branch created, contract reviewed, `PROGRESS.md` initialized)
- Task 1: Local MinIO with Docker Compose — DONE (`pgsty/silo` + `amazon/aws-cli` init verified locally)
- Task 2: Lifecycle skeleton and storage-deletion helper — DONE (`health.ts`, `_lib/supabase.ts`, `_lib/storage.ts`; `npm run typecheck` passed)
- Task 3: `POST /api/lifecycle/run` — DONE (`api/lifecycle/run.ts`; `npm run typecheck` passed)
- Task 4: Automated tests for lifecycle — DONE (`api/lifecycle/_tests/lifecycle.test.ts` + time budget in `run.ts`)
- Task 5: Stored versions and cleanup edge cases — DONE (versioned delete for `b2`/`minio`, tests in `storage.test.ts`, edge cases reported)
- Task 6: Monitoring — DONE (`_lib/auth.ts`, `status.ts`, start/failure logging in `run.ts`, `status.test.ts`)
- Task 7: Small provider-migration demo — DONE (`_lib/migrate.ts`, `scripts/migrate-demo.ts`, `migrate.test.ts`; live MinIO run UNVERIFIED)
- Task 8: Operations runbook and evidence template — DONE (`docs/lifecycle-operations.md`)
- Task 9: Final check and handover — TODO
