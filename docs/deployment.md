# Deployment runbook

**Production:** https://omni-store-olive.vercel.app

Deploy the repository root to the existing omni-store Vercel project. Ahmed owns deployment. Root vercel.json builds the web workspace into apps/web/dist and deploys root api/ functions. The project uses the Hobby plan; no paid plan or cloud peak testing is needed.

## Configuration

| Environment variable | Purpose |
| --- | --- |
| SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY | Server-only database/auth access |
| VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY | Public frontend configuration |
| B2_KEY_ID, B2_APP_KEY, B2_BUCKET, B2_ENDPOINT | B2 storage |
| R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_ENDPOINT | R2 storage |
| PLACEMENT_SERVICE_KEY | Vault → Placement service authentication |
| PLACEMENT_SERVICE_URL | https://omni-store-olive.vercel.app/api/placement/recommend |
| LIFECYCLE_PROVIDERS | b2,r2 in production |
| LIFECYCLE_SERVICE_KEY | Protected manual cleanup and monitoring |
| CRON_SECRET | Bearer authentication for scheduled GET cleanup |
| LIFECYCLE_TIME_BUDGET_MS | Optional; default 8000 |

Keep STORAGE_MODE and MINIO_* unset in production. Configure Supabase Auth's site URL and confirmation redirects for the production origin. Never publish a service-role key through VITE_ variables.

The updated production variables have been configured in Vercel. Change them through the dashboard or authenticated CLI and redeploy; local .env edits alone do not update Vercel. .vercelignore excludes local credentials, service state, evaluation evidence and the local migration script.

## Bucket CORS

Both buckets must allow the production origin. Merge this rule with any existing rules:

~~~json
[
  {
    "AllowedOrigins": ["https://omni-store-olive.vercel.app"],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedHeaders": ["Content-Type", "Content-Length"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
~~~

R2 object credentials can transfer files without being allowed to edit CORS. Use the bucket Settings page for that configuration. Browser transfers on both providers have been verified.

## Deploy and verify

From the repository root, with Vercel CLI authenticated and linked:

~~~powershell
npx vercel@69.1.0 deploy --prod --yes
~~~

Check the live application, all three /api/<service>/health endpoints, and a small encrypted upload/download. Protected Vault and Lifecycle routes should return 401 without credentials. To repeat the disposable end-to-end check, configure the ignored root .env and run:

~~~powershell
npm run test:production
~~~

This creates two temporary accounts and small files, tests B2/R2 and ZIP export, and cleans up. It is a functional check with real cloud requests, not a workload test.

## Daily cleanup

Root vercel.json registers GET /api/lifecycle/run with schedule 0 3 * * *. [Hobby permits one daily execution within the scheduled UTC hour](https://vercel.com/docs/cron-jobs/usage-and-pricing). The deployment's CRON_SECRET authenticates the request.

The schedule is enabled and recorded in [scheduler evidence](../evaluation/evidence/scheduler.json). The endpoint has passed a manually authenticated GET check; the first timer-fired run is not yet recorded. Check Vercel's scheduled-function logs after the next 03:00–03:59 UTC window.

Cleanup handles expiry, deletions interrupted for 15 minutes and uploads abandoned for 24 hours. It processes at most 50 candidates per pass; a queue can take additional days. Downloads are blocked at expiry independently of physical cleanup.

## Rollback

Record the current and immediately previous production deployment IDs before an update.

~~~powershell
npx vercel@69.1.0 rollback <previous-production-id> --yes
npx vercel@69.1.0 promote <updated-production-id> --yes
~~~

Verify health, authorization and the registered cron after each transition. [Hobby rollback targets the immediately previous production deployment](https://vercel.com/docs/cli/rollback). Rollback also restores that deployment's cron definitions and environment snapshot; restoring the updated version restores its daily schedule. A real round trip is recorded in [deployment evidence](../evaluation/evidence/deployment-operations.json).
