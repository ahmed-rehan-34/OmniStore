# API contract

Types live in `shared/src/index.ts`. This file is the source of truth for behaviour.

## Rules
- Vault endpoints need `Authorization: Bearer <Supabase access token>`; otherwise 401.
- A user can only access their own files; otherwise 404.
- Errors return `ApiError` with an appropriate status code.
- A file is `pending` until `confirm` succeeds; only `available` files can be downloaded.
- Placement is called by Vault only, using a shared secret header `x-service-key`.
- Changing a type here needs a PR reviewed by the affected owners.

## Flow
1. `PUT /api/vault/vault` once per user (salt + wrapped vault key).
2. `POST /api/vault/files/init` -> Vault calls Placement -> returns upload URL.
3. Browser uploads encrypted bytes to `uploadUrl`.
4. `POST /api/vault/files/confirm` -> status `available`.
5. `GET /api/vault/files/download?id=` -> download URL + wrapped key.
6. Lifecycle `POST /api/lifecycle/run` deletes expired objects and key records.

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

Upload URLs are still placeholders and confirm does not check object storage yet.
Passing these tests verifies metadata and service communication, not a working
encrypted upload/download flow.
