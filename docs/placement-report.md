# Placement: workload, economics and demo section

Author: Hamza. Status: DRAFT. Items marked **TODO** need data that does not exist yet
(deployment, Vercel metrics, Assignment 2 figures). Nothing here is an invoice.

## 1. What the Placement service does

For each upload, Vault sends `sizeBytes`, `retentionDays` and `expectedReads` (total expected
downloads over the retention period) to `POST /api/placement/recommend`, with the shared service key.
Placement estimates the lifetime cost at Backblaze B2 and Cloudflare R2 from a dated price table
(2026-12-13) and returns the cheaper one. S3 is used only as a comparison baseline.
B2 has cheaper storage but charges for downloads beyond a free allowance. R2 charges more for
storage but nothing for downloads, so rarely read files go to B2 and heavily read files go to R2.

## 2. Workload experiment

### 2.1 Test settings (local run)

- Tool: `npx tsx evaluation/load.ts` (server runs as a separate child process, so its CPU and memory exclude the load generator).
- Low / Normal / Peak = 10 / 100 / 500 virtual users, each sending 50 requests one after another.
- Target: Placement endpoint only. No sign-in, database or file transfer.
- Machine: 12th Gen Intel Core i5-1245U laptop, Node v24.14.1, commit 27dcd8b. The load generator shares this machine.

### 2.2 Results

| Required measurement | Low | Normal | Peak | Source |
|---|---|---|---|---|
| Users | 10 | 100 | 500 | settings |
| Requests processed | 500 | 5,000 | 25,000 | load.ts |
| Errors | 0 | 0 | 0 | load.ts |
| Median response time | 5.9 ms | 31.3 ms | 141.2 ms | load.ts (local) |
| p95 response time | 16.6 ms | 55.9 ms | 470.1 ms | load.ts (local) |
| Throughput | 1,267 req/s | 2,783 req/s | 2,366 req/s | load.ts (local) |
| CPU (server, % of one core) | 4% | 3% | 8% | load.ts (local) |
| Peak memory | 63 MB | 67 MB | 80 MB | load.ts (local) |
| Instances | 1 process | 1 process | 1 process | local |
| Concurrent executions (deployed) | TODO | TODO | TODO | Vercel dashboard |
| Deployed response time | TODO | TODO | TODO | `load.ts --remote` |
| Estimated operating cost per month | $60.44 | $159.14 | $650.28 | `economics.ts`, section 5 (modelled, Assignment 2 customer model) |

Operating cost uses the Assignment 2 customer model: 40, 300 and 1,500 customers storing 36 GB each. Those customer counts are different from the 10, 100 and 500 virtual users in the load test, because Assignment 2 treats the virtual users as a stress envelope, not as customers.

### 2.2b Paced run (Assignment 2 definition)

Assignment 2 defines each virtual user as one request every 10 s, so 10, 100 and 500 users send 1, 10 and 50 requests per second. The back-to-back run above is a much harder stress test than that. This run follows the Assignment 2 definition (60 s per level, local laptop, commit 12beb29, run 2026-12-17).

| Load | Users | Requests | Errors | Median ms | p95 ms | Requests/s | CPU | Peak memory | Instances | Assignment 2 p95 target |
|---|---|---|---|---|---|---|---|---|---|---|
| Low | 10 | 60 | 0 | 3.5 | 7.6 | 1.0 | 0% | 74 MB | 1 process | 500 ms: met |
| Normal | 100 | 600 | 0 | 2.6 | 4.3 | 10.0 | 0% | 73 MB | 1 process | 800 ms: met |
| Peak | 500 | 3000 | 0 | 1.8 | 3.7 | 50.0 | 1% | 70 MB | 1 process | 1200 ms: met |

With one request per user every 10 seconds, as Assignment 2 defines it, 3,660 requests from 10, 100 and 500 users completed with no errors. The 95th-percentile response time was 7.6, 4.3 and 3.7 ms, well under Assignment 2's targets of 500, 800 and 1,200 ms. This measures the Placement service alone on one laptop, so it does not show the whole application's latency or cloud scaling. Assignment 2 gives two sets of p95 limits (Table 5.2: 500, 800 and 1,200 ms; Section 2.6: 500 ms normal and 1,000 ms peak); every result is under both.

### 2.3 Explanation (scaling, bottlenecks, idle resources)

**As load rises.** Throughput rose from 1,267 to 2,783 requests per second between Low and Normal,
then fell to 2,366 at Peak, while p95 response time grew from 17 ms to 470 ms. Past about 100 users,
extra users mostly queued rather than being served faster. Memory grew only from 63 to 80 MB and there were no errors.

**Bottleneck.** Server CPU never exceeded 8% of one core, so the Placement process itself was not
the limit. The likely cause is the load generator competing for the same laptop. This is a probable
explanation, not a proven one, and the measurement cannot tell the two apart.

**What this does not show.** It is one local process, so it shows nothing about cloud autoscaling.
Run-to-run variation is large: an earlier shorter run reached 4,355 req/s at Peak.
Report the median of three runs for firmer numbers.

**Deployed behaviour (to confirm with Vercel figures).** Placement is a serverless function, so
Vercel starts more instances as concurrent requests rise and releases them when load falls. Cold
starts can add delay when load first rises. Resources that stay allocated regardless of load are the
fixed plans ($20 Vercel Pro, $25 Supabase Pro) and stored files; these are the idle costs behind the
cost table. **TODO:** replace this paragraph with what the Vercel dashboard actually shows.

## 3. Economic analysis (modelled)

Source: `evaluation/economics.md`, built on the Assignment 2 model (Tables 5.1, 6.1, 6.3, Appendix B). Storage prices dated 2026-12-13.

- **The implemented engine agrees with Assignment 2.** For 5 MB files kept 30 days, the real Placement engine sends archive (0.1 downloads a month) and occasional (1) files to B2, and frequent (8) files to R2. That is 95% B2 and 5% R2, exactly what Assignment 2 assumed.
- **Totals match Assignment 2.** Monthly operating cost is $60.44 (Low), $159.14 (Normal) and $650.28 (Peak), within one cent of Assignment 2's $60.45, $159.14 and $650.28.
- **Revenue and profit at $0.03 per GB-month.** Revenue is $43.20, $324.00 and $1,620.00. Cash operating profit is -$17.24, $164.86 and $969.72. After labour at $15 an hour, profit is -$212.24, -$225.14 and $189.72, so only Peak pays for the team's time.
- **Break-even.** 67 customers on cash costs, 628 with 6 hours a week of labour. Fixed costs are $46.25 a month.
- **Placement against single providers (Normal customer base).** Read-light data: $79.19 for OmniStore against $940.94 all-S3 (91.6% less), $74.99 all-B2 and $161.85 all-R2. Placement is $4.20 above all-B2 because 5% of data sits on R2. Egress-heavy data: $101.52 for OmniStore, against $162.71 all-R2 (38% less) and $5,406.08 all-S3 (98% less).
- **When placement helps.** A single provider wins when all data is read at a similar rate. Placement pays off for mixed data and limits the risk of heavy downloads.
- **Who pays whom.** Customers pay OmniStore; OmniStore pays storage providers, hosting, the payment processor and the domain; end users pay only their own internet.

Limits: customers, data per customer, reads and per-request CPU are Assignment 2 modelling choices, not measurements. The free tiers are applied once per account, as in Assignment 2.

## 4. Demo section script (about 3 minutes, adjust to the confirmed length)

1. **Say what it does (30 s).** Show one request and response: a rarely read 100 MB file goes to B2, a heavily read file goes to R2. Explain the B2 vs R2 trade-off in one sentence.
2. **Show the dashboard (30 s).** The cost comparison panel against all-S3 and the cheapest single provider. **Only if wired** (see section 5); otherwise show `evaluation/results.md`.
3. **Workload results (60 s).** Show the table in 2.2. Say the three honest points: no errors, response time grew faster than throughput, and CPU stayed low so the test machine likely limited it.
4. **Economics (45 s).** Show the $1 per user case: break-even 46 users, hosting dominates, placement saving grows with load.
5. **Limits (15 s).** Savings are modelled from list prices, not billed; free tiers ignored; one copy per file.

Likely questions and short answers:

- *Why not always R2?* Rarely read files cost less at B2.
- *Is the saving real?* Modelled, not measured, until real uploads reach both providers.
- *Why is profit negative at Low?* Fixed hosting of $45 exceeds revenue from 10 users.

## 5. Open items

| Item | Waiting on | Then |
|---|---|---|
| Dashboard shows real data | Armaghan: `GET /api/vault/files` returning `costSummary`. Ahmed: render `<CostComparison />` | Take a screenshot |
| Deployed experiments | Armaghan's deployed address | `load.ts --remote`; copy CPU, memory and executions from Vercel |
| Paced load test | Run on your laptop | `npx tsx evaluation/load.ts --paced` (one request per user every 10 s, as Assignment 2 defines it). Compare p95 with Assignment 2's targets and add the table to section 2.2 |
| Real-provider savings check | Real B2 and R2 uploads | Compare modelled and billed cost |
| Evidence pack | Final deployment | Save screenshots and logs with the tested commit; redact secrets |
