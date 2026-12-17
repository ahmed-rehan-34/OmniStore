# Economic analysis (modelled)

Storage prices dated 2026-12-13; hosting prices checked 2026-12-13. All figures are **modelled at list prices**, not invoices. Provider free tiers are ignored, so the Low load could really cost less.

## Assumptions
- Each user stores 20 files of 50 MB (1 GB), kept 30 days, so a month of use is one retention period.
- Light use: each file is downloaded 1 time. Heavy use: 10 times.
- Customer charge: $0.50, $1.00, $2.00 per user per month (main case $1.00).
- Fixed hosting: Vercel Pro, 1 seat $20.00, Supabase Pro $25.00 = $45.00 per month.

## 1. Monthly picture at $1.00 per user (light use)

| Load | Users | Revenue (OmniStore) | Storage charges (providers) | Hosting charges | Total operating cost | Profit |
|---|---|---|---|---|---|---|
| Low | 10 | $10.00 | $0.07 | $45.00 | $45.07 | -$35.07 |
| Normal | 100 | $100.00 | $0.69 | $45.00 | $45.70 | $54.31 |
| Peak | 500 | $500.00 | $3.47 | $45.00 | $48.48 | $451.52 |

Placement sends light-use files to B2.

## 2. Does placement matter? Savings against total cost

| Load | Saving vs all S3 | Saving vs best single provider | Operating cost with OmniStore | Operating cost if all in S3 | Placement saving as share of the S3 cost |
|---|---|---|---|---|---|
| Low | $1.06 | $0.00 | $45.07 | $46.13 | 2.3% |
| Normal | $10.62 | $0.00 | $45.70 | $56.31 | 18.9% |
| Peak | $53.08 | $0.00 | $48.48 | $101.55 | 52.3% |

Against S3 the saving grows with load: fixed hosting dominates total cost at small scale, so placement matters little at Low and a lot at Peak.
In this table every user behaves the same, so one provider is cheapest for everyone and placement equals the best single provider (saving $0.00). Placement beats a single provider only when files differ in how often they are read: see evaluation/results.md (mixed synthetic workload).

## 3. Light and heavy downloading (per user per month)

| Use | Provider chosen | OmniStore | Best single provider | All S3 |
|---|---|---|---|---|
| Light (1 read per file) | B2 | $0.0069 | $0.0069 | $0.11 |
| Heavy (10 reads per file) | R2 | $0.02 | $0.02 | $0.92 |

## 4. Profit by customer charge

| Charge per user | Break-even users | Low (10) profit | Normal (100) profit | Peak (500) profit |
|---|---|---|---|---|
| $0.50 | 92 | -$40.07 | $4.30 | $201.53 |
| $1.00 | 46 | -$35.07 | $54.30 | $451.52 |
| $2.00 | 23 | -$25.07 | $154.31 | $951.52 |

## 5. Who pays whom

| Party | Money in or out | Notes |
|---|---|---|
| Customers | Pay OmniStore $1.00 per user per month | Assumption, not a market price |
| OmniStore | Receives revenue; pays providers and hosting | Profit is revenue minus the two charges below |
| Storage providers (B2, R2) | Charge OmniStore for storage, requests and downloads | $0.0069 per user per month at light use |
| Hosting (Vercel, Supabase) | Charge OmniStore a fixed $45.00 per month | Usage above plan allowances not modelled |
| End users | Use their own internet to move about 1 GB up and down per month | Priced by their own provider; not an OmniStore cost |

## 6. Estimated operating cost for the workload table

| | Low | Normal | Peak |
|---|---|---|---|
| Estimated monthly operating cost | $45.07 | $45.70 | $48.48 |

## 7. Comparison with Assignment 2

Not filled in yet. Create `evaluation/assignment2.json` with each load's `monthlyCostUsd` and `revenueUsd` from Assignment 2, then rerun this script.

## Not included
Payment fees, tax, support, labour, and usage above hosting plan allowances. Modelled costs are not actual bills.
