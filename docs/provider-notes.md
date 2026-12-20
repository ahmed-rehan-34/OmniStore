# Storage provider notes

API checks were recorded on 19 December 2026. The full production browser workflow on both providers was verified on 20 December using `npm run test:production`; see [current evidence](../evaluation/evidence/production-workflow.json).

## Setup

| Provider | Bucket | Notes |
|---|---|---|
| Backblaze B2 | `omnistore-b2-dev` | Private, Object Lock off, key scoped to this bucket (read and write) |
| Cloudflare R2 | Read from R2_BUCKET | Private, Standard class; do not rename a live bucket without migrating metadata and objects |

Env vars: `B2_KEY_ID`, `B2_APP_KEY`, `B2_BUCKET`, `B2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_ENDPOINT`. `STORAGE_MODE` must be unset for live runs (`local` forces MinIO).

## Results

| Check | B2 | R2 |
|---|---|---|
| init, exact-size PUT, confirm | 200 / 200 / 200 | 200 / 200 / 200 |
| Presigned GET bytes match upload | pass | pass |
| Wrong-size PUT (signed Content-Length) | 403 | 403 |
| Confirm after rejected upload | 409 | 409 |
| Delete, then old presigned GET | 200, then 404 | 200, then 404 |

Both providers enforce the signed `Content-Length`. The HEAD size check in `confirm` remains as a second layer. After delete the object is gone on both; on B2 `deleteObject` removes all versions.

## How the scripts steer Placement

Placement picks the provider from cost. Tiny, rarely read files go to B2. The R2 script uses 10 MB with 100,000 expected reads so B2's egress charge makes R2 cheaper, and it fails if Placement picks anything else.

## Browser access and cleanup

- Production-origin CORS, encrypted browser uploads/downloads, ZIP export and object deletion now pass on both providers.
- The older wrong-size scripts leave pending rows. Daily Lifecycle cleanup now expires uploads pending for 24 hours; the current production smoke test removes its own fixtures immediately.
- Cloud cleanup of expired files, stale deletions and abandoned uploads was exercised on both providers. B2 deletion removes versions of the exact object key. A large version-history console audit is outside these checks.

## Cost baseline

AWS S3 is never a storage target. It is a modelled comparison baseline at list prices (us-east-1 Standard, no free tier), dated in `api/placement/_lib/pricing.ts`.
