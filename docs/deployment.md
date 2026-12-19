# Deployment runbook

OmniStore deploys as one Vercel project from the repo root: the Vite web app (`apps/web`, output `apps/web/dist`) plus the serverless functions under `api/` (vault, placement, lifecycle). The project is owned by Ahmed's Vercel account and auto-deploys from `main`. Secrets are entered in the Vercel dashboard only, never in Git or chat.

## Environment variables

| Variable | Where | Value / notes |
|---|---|---|
| `SUPABASE_URL` | Functions | Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Functions | Secret key. Never expose to the browser |
| `B2_KEY_ID`, `B2_APP_KEY`, `B2_BUCKET`, `B2_ENDPOINT` | Functions | Backblaze B2 |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_ENDPOINT` | Functions | Cloudflare R2 |
| `PLACEMENT_SERVICE_KEY` | Functions | Random value, identical for Vault and Placement |
| `PLACEMENT_SERVICE_URL` | Functions | `https://<production-domain>/api/placement/recommend`. Use the stable production domain, not a per-deployment URL |
| `LIFECYCLE_PROVIDERS` | Functions | Must be `b2,r2` |
| `LIFECYCLE_TIME_BUDGET_MS` | Functions | Optional, default 8000. Keep well under `maxDuration` |
| `LIFECYCLE_SERVICE_KEY`| Functions | Auth secret for `POST /api/lifecycle/run` |
| `CRON_SECRET` | Functions | Random secret Vercel sends as a Bearer token on cron `GET` calls. If unset, cron calls get 401. Only matters once a cron exists |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Build | Public values only |

Must NOT be set in production: `STORAGE_MODE` (forces MinIO), all `MINIO_*`.
Local test scripts use `SUPABASE_PUBLISHABLE_KEY`; it is not a deployed variable.

## First deploy

1. Ahmed creates or confirms the Vercel project (Root Directory = repo root) and enters the variables above.
2. Deploy from `main`. Without a correct `PLACEMENT_SERVICE_URL`, `init` returns 502 by design.
3. Set `PLACEMENT_SERVICE_URL` to the ~production domain and redeploy.
4. Set CORS on both buckets (below).

## Bucket CORS

On both B2 and R2 allow origin = the production web origin, methods `PUT` and `GET`, request headers `Content-Type` and `Content-Length`. Without it browser uploads and downloads fail.

## Verify

```powershell
$env:API_BASE = "https://<production-domain>/api/vault"
npm run test:vault
.\scripts\verify-r2-roundtrip.ps1 -ApiBase https://<production-domain>
.\scripts\verify-provider-roundtrip.ps1 -ApiBase https://<production-domain> -Providers b2
```

`test-vault.ps1` assumes the deployed server uses live storage. Expect Placement to route to B2. Then do one upload and download from the browser.

## Lifecycle cron

No cron is configured. Do not add one until stale-`deleting` recovery exists in the lifecycle service. Until then, `delete_failed` rows are not retried automatically.

## Rollback

In the Vercel dashboard open Deployments, choose the last known-good deployment, and promote it to production (or use Instant Rollback). Rehearse this before the update-with-rollback demo. Environment variable changes need a redeploy to take effect.

## Known limits

- Test runs leave `pending` rows behind (users cannot delete `pending` files).
- Cold starts will show in the 500-user peak test; record them in the experiment notes.