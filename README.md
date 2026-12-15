# OmniStore

A client-side encrypted cloud storage vault that chooses a storage provider based on estimated cost and automatically removes expired files.

SE-315 Cloud Computing | Track B: Solutions on Cloud

## Current status

Assignment 1 covered the problem and feasibility; Assignment 2 developed the architecture and economic model. Implementation is underway: backend and placement code have started, and the first frontend is an interactive UI mockup. Encryption and live cloud storage are not connected to the UI yet.

## Run the UI preview

From the repository root:

```powershell
npm install
npm run dev --workspace @omnistore/web
```

Open [localhost:5173](http://localhost:5173). Use the storage map to filter files by provider, or try search, list/grid views, file selection, upload settings, trash/restore and the lock-screen preview. Sample changes reset on refresh; selected file contents are never read or uploaded.

The mockup is on `frontend/vault-ui-mockup`. Refine it before adding encryption, authentication and API integration on their own feature branches.

The vault uses a storage map and a file index: each block represents a sample file, grouped by provider and sized by its byte count. Selecting a location filters the index below it. The interface uses solid green tones without gradients.

The UI polish is on `frontend/vault-ui-polish`: brighter storage colors, a sliding navigation selector, and short page transitions that respect reduced-motion preferences.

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

After refining the mockup, build one complete local encrypted upload/download flow, then integrate the public providers.

## Important boundaries

The vault passphrase and unwrapped encryption keys stay in the browser. Account sign-in and vault unlocking are separate. Losing the vault passphrase means losing access to existing files.

The platform can see file sizes, timing and retention settings, so describe OmniStore as client-side encrypted. Each file has one stored copy; a provider outage can temporarily make it unavailable. Key deletion must account for copies retained in backups or exports.

Use dated provider prices and label simulated savings clearly. Keep credentials and personal test files out of Git.
