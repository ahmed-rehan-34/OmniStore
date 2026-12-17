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
| Estimated operating cost per month | $45.07 | $45.70 | $48.48 | `economics.ts`, section 1 (modelled) |

Operating cost uses the draft assumptions (20 files of 50 MB per user, light downloading, $45 fixed hosting). It will change when the team confirms its figures.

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

Source: `evaluation/economics.md`. List prices dated 2026-12-13; free tiers ignored.

- **Hosting dominates at small scale.** Fixed hosting is $45 a month against $0.07 to $3.47 of storage charges. Better provider choice cannot fix a fixed-cost problem.
- **At $1 per user per month**, profit is -$35.07 (Low), $54.31 (Normal) and $451.52 (Peak). Break-even is 46 paying users.
- **Placement vs S3 (storage only, mixed synthetic files, `evaluation/results.md`)**: 96.6% to 96.8% saved. **Against the best single provider**: 37.8% to 40.3% saved. These depend on the mix of files and on the 20-files-per-user assumption.
- **Placement vs S3 (total operating cost, uniform users)**: 2.3% (Low), 18.9% (Normal), 52.3% (Peak).
- **When placement equals the best single provider.** If every file is read at the same rate, one provider is cheapest for all of them, so saving is $0. Placement helps when read rates differ.
- **Who pays whom.** Customers pay OmniStore; OmniStore pays storage providers and hosting; end users pay only their own internet and devices.

**TODO before quoting:** confirm the customer charge, files per user, file size and downloads per file with the team, and compare with Assignment 2 (`evaluation/assignment2.json`).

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
| Final economics | Assignment 2 or the team's assumptions | Edit the ASSUMPTIONS block, rerun, update section 3 |
| Real-provider savings check | Real B2 and R2 uploads | Compare modelled and billed cost |
| Evidence pack | Final deployment | Save screenshots and logs with the tested commit; redact secrets |
