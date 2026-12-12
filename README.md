# OmniStore

A client-side encrypted cloud storage vault that chooses a storage provider based on estimated cost and automatically removes expired files.

SE-315 Cloud Computing | Track B: Solutions on Cloud

## Current status

Assignment 1 covered the problem and feasibility; Assignment 2 developed the architecture and economic model. We are now starting implementation. This repository currently contains development documentation; the application and deployment are not built yet.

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

- [Task division](TASK_DIVISION.md): member responsibilities and collaboration.
- [Implementation plan](implementation.md): build order, service structure and final submission checklist.

Start with one complete local upload/download flow, then integrate the public providers. Setup commands will be added when runnable code exists.

## Important boundaries

The vault passphrase and unwrapped encryption keys stay in the browser. Account sign-in and vault unlocking are separate. Losing the vault passphrase means losing access to existing files.

The platform can see file sizes, timing and retention settings, so describe OmniStore as client-side encrypted. Each file has one stored copy; a provider outage can temporarily make it unavailable. Key deletion must account for copies retained in backups or exports.

Use dated provider prices and label simulated savings clearly. Keep credentials and personal test files out of Git.
