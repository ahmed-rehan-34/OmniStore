# Placement service

## API
`POST /api/placement`

```json
{ "sizeBytes": 5000000, "retentionDays": 30, "expectedDownloads": 2, "excludeProviders": [] }
```

- `expectedDownloads` is the total over the whole retention period.
- `200`: `provider` (`b2` or `r2`), `estimatedCostUsd`, `pricingDate`, `options`, `baselines.allS3Usd`
- `400` invalid input, `405` not POST, `503` every eligible provider excluded

## Model
- cost = storage + requests + egress; 1 month = 30 days; 1 GB = 10^9 bytes
- Account free tiers are ignored, so a small prototype's real bill may be zero.
- B2 free egress is applied per file (3 x size x months), an approximation of the account-wide rule.
- For large files, B2 is cheaper below about 3.8 downloads per month and R2 above it.

## Commands
    npm install
    npm run typecheck
    npx tsx --test api/placement/_tests/placement.test.ts
    npx tsx evaluation/compare.ts
