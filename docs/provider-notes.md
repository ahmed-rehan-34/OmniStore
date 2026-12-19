# Storage provider notes

Verified against live providers on 19 December 2026 using the scripts in `scripts/`.

## Setup

| Provider | Bucket | Notes |
|---|---|---|
| Backblaze B2 | `omnistore-b2-dev` | Private, Object Lock off, key scoped to this bucket (read and write) |
| Cloudflare R2 | `omnistore-b2-dev` (rename to `omnistore-r2-dev`) | Private, Standard class, automatic location |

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

## Known leftovers

- Each run leaves one `pending` row (the wrong-size upload) because users cannot delete `pending` files. Lifecycle should clean abandoned `pending` rows.
- Not tested: bucket CORS from the web origin, B2 versions listing in the console after many runs.

## Cost baseline

AWS S3 is never a storage target. It is a modelled comparison baseline at list prices (us-east-1 Standard, no free tier), dated in `api/placement/_lib/pricing.ts`.