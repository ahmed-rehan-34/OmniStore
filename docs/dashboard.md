# Cost comparison dashboard

Placement owns the calculation (`api/placement/_lib/summary.ts`, `summarizeCosts`) and the panel
(`apps/web/src/components/CostComparison.tsx`). The type is `CostSummary` in `shared/src/index.ts`,
returned as an optional `costSummary` field of `GET /api/vault/files`.

Figures are modelled from list prices over each file's retention period, not invoices.

## How it is connected

- **Vault (list endpoint):** `api/vault/files/index.ts` handles `GET /api/vault/files`. It returns the signed-in user's
  files, newest first, and a `costSummary` computed with `summarizeCosts` from the files that are `pending` or `available`.
  The same route handles owner-scoped `DELETE`; completed deletion refreshes the panel.
- **Web:** `lib/api.ts` accepts the optional `costSummary` and rejects a malformed one; `hooks/useVaultFiles.ts` keeps it;
  `VaultWorkspace.tsx` shows `<CostComparison />` in the "Your storage locations" modal.

With `STORAGE_MODE=local`, files sit in MinIO but the panel still shows B2, R2 and S3 estimates. Label any screenshot
"modelled at list prices".
