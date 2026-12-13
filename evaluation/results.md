# Modelled placement cost (synthetic workload)

Prices dated 2026-12-13. List prices, account free tiers ignored, lifetime cost in USD.
Assumes 20 files per user. Placement uses expected downloads over the retention period; cost uses actual downloads.

| Load | Files | OmniStore | All B2 | All R2 | All S3 | Saving vs best single | Saving vs S3 |
|---|---|---|---|---|---|---|---|
| Low (10 users) | 200 | $0.3850 | $1.0611 | $0.6448 | $11.8606 | 40.3% | 96.8% |
| Normal (100 users) | 2000 | $3.6097 | $9.0571 | $5.8852 | $109.7915 | 38.7% | 96.7% |
| Peak (500 users) | 10000 | $18.7676 | $46.7832 | $30.1591 | $558.7810 | 37.8% | 96.6% |
