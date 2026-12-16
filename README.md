# OmniStore

A client-side encrypted cloud storage vault that chooses a storage provider based on estimated cost and automatically removes expired files.

SE-315 Cloud Computing | Track B: Solutions on Cloud

## Current status

The approved vault design is implemented as a React frontend with Supabase sign-in, vault setup/unlock, browser encryption, and API clients for file upload, download and deletion. The green storage map, file index, filters, list/grid views and smooth navigation are retained. The application starts with real account access; it does not insert sample files.

**Backend integration is still in progress.** Main currently has vault records and upload metadata endpoints, but upload URLs are placeholders, confirm does not verify stored objects, and file list/download/delete endpoints are not implemented yet. The frontend reports these gaps as errors. Its complete workflow is verified against intercepted HTTP responses, not live cloud storage.

## Run locally

Use Node.js 22.12+ (or 24+) and install from the repository root:

```powershell
npm ci
```

Create `apps/web/.env.local` with your Supabase **public** configuration:

```dotenv
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-public-anon-or-publishable-key
```

Keep service-role keys, storage credentials and Placement secrets in the backend environment only. Every `VITE_` value is public in the built application. Restart Vite after changing frontend variables.

Configure the backend in a root `.env` using [.env.example](.env.example), apply [the database schema](api/vault/schema.sql), and start the two processes in separate terminals. The local Vercel API reads this root `.env`; keep the frontend's public settings in `apps/web/.env.local`:

```powershell
npm run dev:api
```

```powershell
npm run dev --workspace @omnistore/web
```

Open [localhost:5173](http://localhost:5173). Vite forwards `/api` requests to `127.0.0.1:3000`. In a deployed build, API requests use the application's origin. On Vercel, keep the repository root as the project root, build with `npm run build --workspace @omnistore/web`, and use `apps/web/dist` as the output directory so root `api/` functions deploy alongside the frontend. Set both public frontend variables before building.

Create an account or use an existing Supabase email/password account. If email confirmation is enabled, confirm the email before signing in. Then create a **separate vault passphrase** of at least 12 characters and save it somewhere safe. Refreshing requires signing in and unlocking again; sessions and vault keys are held in memory. Locking or 15 minutes without keyboard/pointer activity closes the workspace and cancels in-flight frontend operations.

The former Trash view is now **Cleanup**: the agreed API schedules permanent deletion and has no restore operation. Pending uploads cannot be downloaded. Expected downloads means the total over the selected retention period. Stored sizes include the encryption tag; the maximum plaintext size is 104,857,584 bytes (100 MiB minus 16 bytes).

## Verify the frontend

```powershell
npm test
npm run typecheck
npm run test --workspace @omnistore/web
npm run build --workspace @omnistore/web
npx playwright install chromium
npm run test:e2e --workspace @omnistore/web
```

For an installed Chrome instead of Playwright Chromium, set `$env:PLAYWRIGHT_CHANNEL = 'chrome'` before the browser test command. Browser tests launch an isolated Vite server on port 5174 with disposable public configuration and intercept Auth, Vault and storage HTTP requests. No real accounts or provider credentials are used. They test creation/unlock, encrypted transfers, original-byte download, deletion confirmation, failed transfers, API failures, mobile layout and cancellation during auto-lock. Screenshots and failure traces are ignored under `apps/web/test-results/`.

The backend owner still needs to implement these existing [contract](docs/api-contract.md) routes and provide working presigned URLs with browser CORS support:

| Capability | Required backend work |
| --- | --- |
| File browser | `GET /api/vault/files` returning `ListFilesResponse` |
| Upload | Real signed PUT URL from `init`; verify the stored object in `confirm` |
| Download | `GET /api/vault/files/download?id=` returning `DownloadResponse` |
| Deletion | `DELETE /api/vault/files?id=` returning `deleting`; Lifecycle performs cleanup |

### Encryption format v1

The existing contract fields contain opaque strings; the backend must store and return them unchanged. The browser uses AES-256-GCM with random 12-byte nonces and 128-bit tags. A random 16-byte salt and PBKDF2-HMAC-SHA-256 (600,000 iterations) derive a passphrase key that wraps the random vault key. Each file has a separate random key wrapped by the vault key; filenames are encrypted with the vault key so the file list can be decrypted without downloading file keys.

`encryptedName` and `wrappedKey` are JSON strings `{v:1,iv,data}`, with standard base64 for the nonce and authenticated ciphertext. `wrappedVaultKey` uses the same envelope plus `iterations:600000`; `kdfSalt` and the file's separate `iv` are standard base64. Additional authenticated data is UTF-8 `omnistore:<purpose>:v1`, where purpose is `vault`, `key`, `name` or `file`. Uploaded bytes are raw AES-GCM ciphertext with the tag appended. Unknown versions or failed authentication are rejected. Existing dummy vault records from backend smoke tests are not compatible; use a fresh disposable account for integration.

## What we will build

- User sign-in and a private vault.
- Browser encryption before upload and decryption after download.
- Cost-based placement using file size, retention and expected reads.
- Direct encrypted uploads/downloads with two public storage providers.
- Automatic expiry and deletion.
- A dashboard comparing costs against all-S3 and the cheapest single provider.
- File export and a small provider-migration demonstration.

The prototype will support files up to about 100 MB. Sharing, vault password recovery, production billing and cross-provider replication are outside the initial scope.

## Planned technologies

| Area | Technology |
| --- | --- |
| Frontend and encryption | React, TypeScript, Web Crypto API |
| Backend and hosting | Node.js serverless functions on Vercel |
| Authentication and metadata | Supabase Auth and PostgreSQL |
| Cloud storage | Backblaze B2 and Cloudflare R2 initially; AWS S3 for comparison |
| Local storage testing | MinIO with Docker |

These are the implementation baseline; confirm account access before provisioning cloud resources.

## Development documents

- [Task division](docs/TASK_DIVISION.md): member responsibilities and collaboration.
- [Implementation plan](docs/implementation.md): build order, service structure and final submission checklist.

Next, connect the remaining backend storage routes and verify one complete encrypted upload/download against MinIO before integrating the public providers.

## Important boundaries

The vault passphrase and unwrapped encryption keys stay in the browser. Account sign-in and vault unlocking are separate. Losing the vault passphrase means losing access to existing files.

The platform can see file sizes, timing and retention settings, so describe OmniStore as client-side encrypted. Each file has one stored copy; a provider outage can temporarily make it unavailable. Key deletion must account for copies retained in backups or exports.

Use dated provider prices and label simulated savings clearly. Keep credentials and personal test files out of Git.
