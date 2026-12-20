# OmniStore

A cloud storage vault that encrypts files in the browser and chooses between Backblaze B2 and Cloudflare R2 using estimated storage and download costs.

**SE-315 Cloud Computing · Track B · [Live application](https://omni-store-olive.vercel.app)**

## What works

- Supabase email/password sign-in and a separate vault passphrase.
- Encrypted file contents and filenames; keys remain in browser memory.
- Cost-based placement, direct uploads, verified confirmation and original-file downloads.
- File search, filters, storage locations and a cost comparison against single-provider storage and AWS S3.
- ZIP export of decrypted originals, with an explicit unencrypted-export notice.
- Permanent deletion, expiry cleanup, failure monitoring and retry.

Both B2 and R2 have passed the live browser workflow. Files have one stored copy. The encrypted upload limit is 100 MiB; plaintext must leave 16 bytes for the authentication tag.

## Run locally

Use Node.js 22.12+ or 24+, npm, and Docker Desktop for local object storage.

~~~powershell
npm ci
Copy-Item .env.example .env
~~~

Fill the ignored root .env with your Supabase and local storage settings. Apply [the schema](api/vault/schema.sql) in the Supabase SQL editor. For local storage, set STORAGE_MODE=local, LIFECYCLE_PROVIDERS=minio, and PLACEMENT_SERVICE_URL=http://localhost:3000/api/placement/recommend. Set matching Placement and Lifecycle service secrets.

Create apps/web/.env.local with **public** Supabase values:

~~~dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-public-anon-or-publishable-key
~~~

Start local storage, then run the API and frontend in separate terminals:

~~~powershell
docker compose up -d
npm run dev:api
~~~

~~~powershell
npm run dev --workspace @omnistore/web
~~~

Open http://localhost:5173. Confirm your account email if Supabase requires it, sign in, then create a vault passphrase of at least 12 characters. Refreshing requires signing in and unlocking again. The vault locks after 15 minutes without keyboard or pointer activity.

Never put service-role or storage secrets in VITE_ variables. They are public in the browser build.

## Verification

~~~powershell
npm test
npm run typecheck
npm run test --workspace @omnistore/web
npm run build --workspace @omnistore/web
$env:PLAYWRIGHT_CHANNEL = "chrome"
npm run test:e2e --workspace @omnistore/web
~~~

These checks run locally with mocked external services. Use an installed Chrome or install Playwright Chromium and omit PLAYWRIGHT_CHANNEL.

The [evaluation guide](docs/placement-report.md) gives the local workload and scaling commands. [Operational checks](docs/lifecycle-operations.md) use disposable data. The optional production smoke check is `npm run test:production`; it makes a few real cloud requests, creates disposable accounts, verifies both providers and removes its fixtures. It is not a load test.

## Deployment and cleanup

Vercel deploys from the repository root: frontend output in apps/web/dist and serverless APIs in api/. See the [deployment runbook](docs/deployment.md) for environment variables and CORS.

Cleanup is scheduled daily at 03:00 UTC, within Vercel Hobby's scheduling precision. The API refuses new download URLs at expiry; physical deletion can follow on a later cleanup run. Previously issued links can remain valid for up to five minutes unless the object is deleted first. The worker also recovers deletions interrupted for 15 minutes and uploads left pending for 24 hours. Each pass processes at most 50 candidates within a time budget.

## Project documents

- [Implementation and demonstration](docs/implementation.md)
- [Member responsibilities](docs/TASK_DIVISION.md)
- [Workload results and limitations](docs/placement-report.md)
- [Economic model](evaluation/economics.md)
- [Operational demonstrations and evidence](docs/lifecycle-operations.md)
- [API contract](docs/api-contract.md)

The passphrase cannot be recovered. Sharing, billing, replication and production availability guarantees are outside this prototype. A provider outage can make its stored files temporarily unavailable. ZIP exports contain plaintext; deleting a vault file cannot remove copies that users have exported.
