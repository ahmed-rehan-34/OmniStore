# Economic analysis (modelled, built on the Assignment 2 model)

Storage prices dated 2026-12-13 (the Placement price table). Assignment 2 read prices on 5 December 2026. All figures are **modelled**, not invoices. Hosting formulas and the customer model come from Assignment 2, Appendix B.

## Assumptions (from Assignment 2)
- Customers: Low 40, Normal 300, Peak 1500 (hypothetical). Each stores 36 GB on average, in 5 MB objects.
- OmniStore charges $0.03 per GB-month, billed yearly. 10% of stored volume is uploaded each month.
- Reads per month: archive 70% x 0.1, occasional 25% x 1, frequent 5% x 8 (blended 0.72).
- Payment fee 5% + $0.50 per yearly payment; domain $1.25; labour $15.00/hour.

## 0. Check: does the implemented Placement engine agree with Assignment 2?

Assignment 2 assumed 95% of data on B2 and 5% on R2. This is what the real engine chooses for each kind of 5 MB file kept 30 days:

| Kind of file | Share of data | Downloads per month | Engine chooses |
|---|---|---|---|
| archive | 70% | 0.1 | B2 |
| occasional | 25% | 1 | B2 |
| frequent | 5% | 8 | R2 |

Result: 95% B2 and 5% R2, the same as Assignment 2.

## 1. Monthly results (compare with Assignment 2, Table 6.1)

| Line | Low | Normal | Peak |
|---|---|---|---|
| Customers | 40 | 300 | 1500 |
| Stored data (GB) | 1,440 | 10,800 | 54,000 |
| Revenue | $43.20 | $324.00 | $1,620.00 |
| Hosting (Vercel + Supabase) | $45.00 | $50.00 | $107.01 |
| Storage (B2, R2, database disk) | $10.37 | $79.19 | $398.52 |
| Download charges | $0.00 | $0.00 | $0.00 |
| Payment fees | $3.83 | $28.70 | $143.50 |
| Domain | $1.25 | $1.25 | $1.25 |
| **Total operating cost (this model)** | **$60.44** | **$159.14** | **$650.28** |
| Total operating cost (Assignment 2) | $60.45 | $159.14 | $650.28 |
| Difference | -$0.01 | -$0.00 | -$0.00 |
| **Cash operating profit (this model)** | **-$17.24** | **$164.86** | **$969.72** |
| Cash operating profit (Assignment 2) | -$17.25 | $164.86 | $969.72 |
| Labour | $195.00 | $390.00 | $780.00 |
| Profit after labour | -$212.24 | -$225.14 | $189.72 |

Download charges are zero when reads stay inside B2's free allowance (3 times the data stored there) and R2's free operations. Differences from Assignment 2 of a few cents come from rounding.

## 2. Does placement matter? (infrastructure cost, Normal customer base, compare Assignment 2 Table 6.3)

| Approach | Read-light (Normal use) | Assignment 2 | Egress-heavy | Assignment 2 |
|---|---|---|---|---|
| All on S3 | $940.94 | $940.94 | $5,406.08 | $5,406.08 |
| All on B2 | $74.99 | $74.99 | $370.91 | $370.91 |
| All on R2 | $161.85 | $161.85 | $162.71 | $162.71 |
| OmniStore placement | $79.19 | $79.19 | $101.52 | $101.52 |

Read-light: placement is 91.6% below all-S3 but $4.20 above all-B2, because the 5% of frequently read data sits on R2. Egress-heavy (30% hot -> R2, 30% warm -> B2, 40% cold -> B2): placement is cheapest, 38% below all-R2 and 98% below all-S3.
A single provider wins when all data is read at a similar rate. Placement pays off for mixed data and limits the risk of heavy downloads.

## 3. Break-even

| Item | Value |
|---|---|
| Fixed monthly costs (Vercel Pro + Supabase Pro + domain) | $46.25 |
| Contribution per average customer | $0.70 (64% of $1.08 revenue) |
| Break-even customers, cash costs only | 67 |
| Break-even customers, with 6 hours a week of labour | 628 |

## 4. Who pays whom

| Party | Money in or out | Notes |
|---|---|---|
| Customers | Pay OmniStore $0.03 per GB-month (about $1.08 a month for 36 GB) | Hypothesis, billed yearly |
| OmniStore | Receives revenue; pays providers, hosting, payment fees and domain | Cash profit excludes labour |
| Storage providers (B2, R2) | Charge OmniStore for stored GB, requests and downloads above free allowances | $79.19 at Normal |
| Hosting (Vercel, Supabase) | Charge OmniStore a plan fee plus usage | $50.00 at Normal |
| Payment processor | Takes 5% + $0.50 per yearly payment | Assumption from Assignment 2 |
| End users | Pay their own internet provider | Not an OmniStore cost |

## 5. Estimated operating cost for the workload table

| | Low | Normal | Peak |
|---|---|---|---|
| Estimated monthly operating cost | $60.44 | $159.14 | $650.28 |

## Not included, and limits
- Not measured: customers, stored data, reads and per-request CPU are Assignment 2 modelling choices. The workload experiments cover the Placement service only.
- The 3 hour a week labour tier is not used, as Assignment 2 shows it cannot apply.
- Provider free tiers are applied once per account, as in Assignment 2. Currency, tax and international fees are not modelled.
- Assignment 2's S3 rates beyond the free tier came from a secondary source; verify them on AWS's page.

## 6. Validation against the implemented prototype (20 December 2026)

The prototype is running on Vercel Hobby with real Supabase, B2 and R2. Small production checks verified actual provider selection, encrypted object size, original-byte recovery, deletion and the cost panel. Logs and screenshots are in [the evidence directory](evidence/). Load and replica-scaling experiments are local only; they generate no cloud workload charges.

| Per-customer view | Low | Normal | Peak |
|---|---|---|---|
| Modelled operating cost per customer/month | $1.51 | $0.53 | $0.43 |
| Proposed charge per customer/month for 36 GB | $1.08 | $1.08 | $1.08 |

The paid hosting tiers in sections 1–5 are commercial estimates inherited from Assignment 2, not the prototype's actual bill. [Vercel Hobby](https://vercel.com/pricing) has a $0 base plan; its Hobby status was checked using the authenticated team API. The actual Supabase subscription and provider invoices were not inspected. No revenue is collected and the payment fee is hypothetical. Do not report the modelled costs or savings as measured invoices.

Published-price check: [B2](https://www.backblaze.com/cloud-storage/pricing) lists $6.95/TB per 30 days and $0.01/GB egress beyond 3× average storage, matching this engine. [R2 pricing](https://developers.cloudflare.com/r2/pricing/) retains $0.015/GB-month for existing pre-January-2027 subscriptions until 15 March 2027; new subscriptions from 1 January use $0.0185. Class A/B remain $4.50/$0.36 per million. The engine keeps its dated $0.015 rate; reprice the model when the account's effective rate changes.

[Supabase pricing](https://supabase.com/pricing) publishes Free and Pro plans, with Pro starting at $25. Free-tier allowances are account-wide and cannot be promised for an individual file. The cost panel ignores those allowances; the commercial model applies them once per provider account.

A small verification upload is not equivalent to the hypothetical customer population. For example, one million expected reads is an input to Placement, not one million requests sent during verification. Metadata/HEAD calls, cleanup retries, logging, version histories and taxes can add overhead not fully represented here. Compare measured file sizes and real provider choices with the model, while keeping actual charges unknown until invoices are available.
