# Placement service

## API
`POST /api/placement/recommend`, header `x-service-key: <PLACEMENT_SERVICE_KEY>`

Request and response types are `PlacementRequest` and `PlacementResponse` in `shared/src/index.ts`.

- `expectedReads` = expected downloads over the retention period (total, not per month).
- Optional `excludeProviders` (for example `["b2"]`) skips a provider.
- `400` invalid input, `401` wrong key, `405` not POST, `500` key not set, `503` no eligible provider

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
