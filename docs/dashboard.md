# Cost comparison dashboard

Placement owns the calculation (`api/placement/_lib/summary.ts`, `summarizeCosts`) and the panel
(`apps/web/src/components/CostComparison.tsx`). The type is `CostSummary` in `shared/src/index.ts`,
returned as an optional `costSummary` field of `GET /api/vault/files`.

Figures are modelled from list prices over each file's retention period, not invoices.

## To connect it

**Vault (list endpoint)**, once `GET /api/vault/files` exists:

```ts
import { summarizeCosts } from "../../placement/_lib/summary";
// rows = the user's files with status pending or available
const costSummary = summarizeCosts(
  rows.map((r) => ({ sizeBytes: r.size_bytes, retentionDays: r.retention_days, expectedReads: r.expected_reads })),
);
return res.status(200).json({ files, costSummary });
```

**Web**

1. `lib/api.ts`: type `listFiles` as `ListFilesResponse` so `costSummary` is kept.
2. `hooks/useVaultFiles.ts`: keep `costSummary` from the response and return it.
3. `VaultWorkspace.tsx`, in the "Your storage locations" modal:
   `{costSummary && <CostComparison summary={costSummary} />}`
