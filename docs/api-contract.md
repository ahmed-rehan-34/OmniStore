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