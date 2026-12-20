# API contract

Types live in `shared/src/index.ts`. This file is the source of truth for behaviour.

## Rules
- Vault endpoints need `Authorization: Bearer <Supabase access token>`; otherwise 401.
- A user can only access their own files; otherwise 404.
- Errors return `ApiError` with an appropriate status code.
- A file is `pending` until `confirm` succeeds; only `available` files can be downloaded.
- Downloads are refused once `expires_at` passes, even before physical cleanup.
- Placement is called by Vault only, using a shared secret header `x-service-key`.
- Changing a type here needs a PR reviewed by the affected owners.

## Flow
1. `PUT /api/vault/vault` once per user (salt + wrapped vault key).
2. `POST /api/vault/files/init` -> Vault calls Placement -> returns upload URL.
3. Browser uploads encrypted bytes to `uploadUrl`.
4. `POST /api/vault/files/confirm` -> status `available`.
5. `GET /api/vault/files/download?id=` -> download URL + wrapped key.
6. `DELETE /api/vault/files?id=` removes the object and key metadata, returning `{fileId,status:"deleted"}`. Storage failures preserve the row as `delete_failed`.
7. Lifecycle `POST /api/lifecycle/run` requires `x-service-key`; scheduled `GET` requires `Authorization: Bearer <CRON_SECRET>`. Both perform bounded cleanup.

## Status codes
200 OK, 400 invalid input (e.g. size > 100 MB), 401 unauthorized, 404 not found, 409 wrong status, 502 provider/placement failure.

## Checking the implementation

Run `npm ci`, then `npm test` and `npm run typecheck`. The automated tests use
mocked HTTP responses and require no Supabase accounts or cloud credentials.

For the live Vault smoke test, configure Supabase and Placement for the API,
start it with `npm run dev:api`, and run `npm run test:vault` in a second terminal.
Set two disposable Supabase users through environment variables or an ignored
`.env.test`; the required names are listed in `scripts/test-vault.ps1`.
Set `API_BASE` to target a deployed API instead of localhost.

Upload URLs are real presigned URLs. Confirmation checks stored size with HEAD
before changing pending to available. The live browser workflow on B2/R2,
including ZIP export and deletion, is checked by `npm run test:production`.
That command uses disposable accounts and removes its files; it is not a load test.

Daily cleanup also recovers deletions unchanged for 15 minutes and pending
uploads created at least 24 hours ago. Failed deletion retains key metadata
for retry. See [cleanup policy](implementation.md) for timing and batch limits.
