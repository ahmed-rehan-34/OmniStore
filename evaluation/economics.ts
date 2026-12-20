/// <reference types="node" />
// Monthly economics, MODELLED from list prices and the team's Assignment 2 model. Not an invoice.
// Run from the repo root: npx tsx evaluation/economics.ts   (writes evaluation/economics.md)
// The provider chosen for each kind of file comes from the real Placement engine, not from an assumption.
import { writeFileSync } from "node:fs";
import { choosePlacement } from "../api/placement/_lib/cost";
import { PRICES, PRICING_DATE } from "../api/placement/_lib/pricing";

// ===== ASSUMPTIONS: taken from Assignment 2 (Tables 5.1 and 6.1, Appendix B). Change here only. =====
const CUSTOMERS = { Low: 40, Normal: 300, Peak: 1500 }; // hypothetical customers
const GB_PER_CUSTOMER = 36; // average stored data
const PRICE_PER_GB_MONTH = 0.03; // what OmniStore charges, billed yearly
const OBJECT_GB = 0.005; // 5 MB per object
const RETENTION_DAYS = 30;
const UPLOAD_SHARE = 0.1; // each month, 10% of stored volume is uploaded
const NORMAL_USE = [
  { name: "archive", share: 0.7, reads: 0.1 },
  { name: "occasional", share: 0.25, reads: 1 },
  { name: "frequent", share: 0.05, reads: 8 },
]; // reads = downloads of each object per month
const HEAVY_USE = [
  { name: "hot", share: 0.3, reads: 18 },
  { name: "warm", share: 0.3, reads: 1 },
  { name: "cold", share: 0.4, reads: 0.1 },
]; // Assignment 2 "egress-heavy" comparison
const FREE_GB = 10; // free allowance per provider account (B2 and R2)
const INVOCATIONS = { perUpload: 2, perDownload: 1.5, cpuSeconds: 0.05, wallSeconds: 0.1, memoryGb: 1 };
const VERCEL = { base: 20, credit: 20, perMillionInvocations: 0.6, freeInvocationsM: 1, perCpuHour: 0.128, freeCpuHours: 4, perGbHour: 0.0106, freeGbHours: 360 };
const SUPABASE_PER_SCENARIO = { Low: 25, Normal: 30, Peak: 75 }; // Pro $25 + compute tier - $10 credit (Micro, Small, Medium)
const DB = { bytesPerObject: 2000, freeDiskGb: 8, perGb: 0.125 };
const PAYMENT = { percent: 0.05, fixedPerYearlyPayment: 0.5 };
const DOMAIN_PER_MONTH = 1.25;
const LABOUR = { perHour: 15, hoursPerMonth: (n: number) => (n < 100 ? 13 : n < 1000 ? 26 : 52) };
// ===============================================================================================

// What Assignment 2 reported, for comparison (Tables 6.1 and 6.3).
const A2 = {
  Low: { revenue: 43.2, cost: 60.45, profit: -17.25 },
  Normal: { revenue: 324, cost: 159.14, profit: 164.86 },
  Peak: { revenue: 1620, cost: 650.28, profit: 969.72 },
};
const A2_COMPARE = {
  Normal: { s3: 940.94, b2: 74.99, r2: 161.85, omni: 79.19 },
  Heavy: { s3: 5406.08, b2: 370.91, r2: 162.71, omni: 101.52 },
};

type Use = typeof NORMAL_USE;
type Name = keyof typeof CUSTOMERS;
const usd = (v: number) => `${v < 0 ? "-" : ""}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const MB = (gb: number) => gb * 1e9;

// The real Placement engine decides where each kind of file goes.
function placeUse(use: Use) {
  return use.map((u) => ({
    ...u,
    provider: choosePlacement({ sizeBytes: MB(OBJECT_GB), retentionDays: RETENTION_DAYS, expectedReads: u.reads })!.provider,
  }));
}
const readsPerGbStored = (use: Use) => use.reduce((a, u) => a + u.share * u.reads, 0);

function omnistore(stored: number, use: Use) {
  const placed = placeUse(use);
  const sum = (provider: string, f: (u: (typeof placed)[number]) => number) => placed.filter((u) => u.provider === provider).reduce((a, u) => a + f(u), 0);
  const b2Gb = stored * sum("b2", (u) => u.share);
  const r2Gb = stored * sum("r2", (u) => u.share);
  const b2Reads = stored * sum("b2", (u) => u.share * u.reads);
  const r2Reads = stored * sum("r2", (u) => u.share * u.reads);
  const uploads = (UPLOAD_SHARE * stored) / OBJECT_GB;
  const r2Uploads = stored ? uploads * (r2Gb / stored) : 0;
  const b2Storage = Math.max(0, b2Gb - FREE_GB) * PRICES.b2.storagePerGbMonth;
  const r2Storage = Math.max(0, r2Gb - FREE_GB) * PRICES.r2.storagePerGbMonth;
  const b2Egress = Math.max(0, b2Reads - PRICES.b2.freeEgressMultiple * b2Gb) * PRICES.b2.egressPerGb;
  const r2Ops = Math.max(0, r2Uploads - 1e6) * PRICES.r2.perUpload + Math.max(0, r2Reads / OBJECT_GB - 10e6) * PRICES.r2.perDownload;
  return { placed, b2Gb, r2Gb, b2Storage, r2Storage, b2Egress, r2Ops, total: b2Storage + r2Storage + b2Egress + r2Ops };
}
function allS3(stored: number, readsGb: number) {
  const uploads = (UPLOAD_SHARE * stored) / OBJECT_GB;
  let left = Math.max(0, readsGb - 100); // first 100 GB free
  let egress = 0;
  for (const [size, rate] of [[10240, 0.09], [40960, 0.085], [Infinity, 0.07]] as const) {
    const part = Math.min(left, size);
    egress += part * rate;
    left -= part;
  }
  return stored * PRICES.s3.storagePerGbMonth + uploads * PRICES.s3.perUpload + (readsGb / OBJECT_GB) * PRICES.s3.perDownload + egress;
}
function allB2(stored: number, readsGb: number) {
  return Math.max(0, stored - FREE_GB) * PRICES.b2.storagePerGbMonth + Math.max(0, readsGb - 3 * stored) * PRICES.b2.egressPerGb;
}
function allR2(stored: number, readsGb: number) {
  const uploads = (UPLOAD_SHARE * stored) / OBJECT_GB;
  return Math.max(0, stored - FREE_GB) * PRICES.r2.storagePerGbMonth + Math.max(0, uploads - 1e6) * PRICES.r2.perUpload + Math.max(0, readsGb / OBJECT_GB - 10e6) * PRICES.r2.perDownload;
}

function scenario(name: Name) {
  const n = CUSTOMERS[name];
  const stored = n * GB_PER_CUSTOMER;
  const o = omnistore(stored, NORMAL_USE);
  const uploads = (UPLOAD_SHARE * stored) / OBJECT_GB;
  const downloads = (readsPerGbStored(NORMAL_USE) * stored) / OBJECT_GB;
  const invocations = INVOCATIONS.perUpload * uploads + INVOCATIONS.perDownload * downloads;
  const cpuHours = (invocations * INVOCATIONS.cpuSeconds) / 3600;
  const gbHours = (invocations * INVOCATIONS.wallSeconds * INVOCATIONS.memoryGb) / 3600;
  const usage =
    Math.max(0, invocations / 1e6 - VERCEL.freeInvocationsM) * VERCEL.perMillionInvocations +
    Math.max(0, cpuHours - VERCEL.freeCpuHours) * VERCEL.perCpuHour +
    Math.max(0, gbHours - VERCEL.freeGbHours) * VERCEL.perGbHour;
  const vercel = VERCEL.base + Math.max(0, usage - VERCEL.credit);
  const compute = vercel + SUPABASE_PER_SCENARIO[name];
  const dbDisk = Math.max(0, ((stored / OBJECT_GB) * DB.bytesPerObject) / 1e9 - DB.freeDiskGb) * DB.perGb;
  const storage = o.total + dbDisk;
  const revenue = stored * PRICE_PER_GB_MONTH;
  const operations = PAYMENT.percent * revenue + (PAYMENT.fixedPerYearlyPayment * n) / 12;
  const cost = compute + storage + operations + DOMAIN_PER_MONTH;
  const labour = LABOUR.hoursPerMonth(n) * LABOUR.perHour;
  return { n, stored, o, invocations, compute, storage, operations, cost, revenue, profit: revenue - cost, labour, profitAfterLabour: revenue - cost - labour, vercel, dbDisk };
}

const S = { Low: scenario("Low"), Normal: scenario("Normal"), Peak: scenario("Peak") };
const names = Object.keys(CUSTOMERS) as Name[];
const placedNormal = placeUse(NORMAL_USE);
const share = (p: string) => placedNormal.filter((u) => u.provider === p).reduce((a, u) => a + u.share, 0);

// Break-even from per-customer contribution (Assignment 2, section 6.5)
const normalS = S.Normal;
const perCustomerRevenue = GB_PER_CUSTOMER * PRICE_PER_GB_MONTH;
const perCustomerPayment = PAYMENT.percent * perCustomerRevenue + PAYMENT.fixedPerYearlyPayment / 12;
const perCustomerStorage = GB_PER_CUSTOMER * (share("b2") * PRICES.b2.storagePerGbMonth + share("r2") * PRICES.r2.storagePerGbMonth);
const costPerInvocation =
  (VERCEL.perMillionInvocations / 1e6) + (INVOCATIONS.cpuSeconds * VERCEL.perCpuHour) / 3600 + (INVOCATIONS.wallSeconds * INVOCATIONS.memoryGb * VERCEL.perGbHour) / 3600;
const perCustomerFunctions = (normalS.invocations / CUSTOMERS.Normal) * costPerInvocation;
const contribution = perCustomerRevenue - perCustomerPayment - perCustomerStorage - perCustomerFunctions;
const fixedCosts = VERCEL.base + 25 + DOMAIN_PER_MONTH;
const breakEvenCash = Math.ceil(fixedCosts / contribution);
const breakEvenLabour = Math.ceil((fixedCosts + LABOUR.hoursPerMonth(300) * LABOUR.perHour) / contribution);

// Comparison with single providers (Assignment 2, Table 6.3)
function compare(use: Use) {
  const stored = S.Normal.stored;
  const readsGb = readsPerGbStored(use) * stored;
  return { readsGb, s3: allS3(stored, readsGb), b2: allB2(stored, readsGb), r2: allR2(stored, readsGb), omni: omnistore(stored, use).total, placed: placeUse(use) };
}
const CN = compare(NORMAL_USE);
const CH = compare(HEAVY_USE);

const L: string[] = [];
L.push(
  "# Economic analysis (modelled, built on the Assignment 2 model)",
  "",
  `Storage prices dated ${PRICING_DATE} (the Placement price table). Assignment 2 read prices on 5 December 2026. All figures are **modelled**, not invoices. Hosting formulas and the customer model come from Assignment 2, Appendix B.`,
  "",
  "## Assumptions (from Assignment 2)",
  `- Customers: ${names.map((n) => `${n} ${CUSTOMERS[n]}`).join(", ")} (hypothetical). Each stores ${GB_PER_CUSTOMER} GB on average, in ${OBJECT_GB * 1000} MB objects.`,
  `- OmniStore charges ${usd(PRICE_PER_GB_MONTH)} per GB-month, billed yearly. ${UPLOAD_SHARE * 100}% of stored volume is uploaded each month.`,
  `- Reads per month: ${NORMAL_USE.map((u) => `${u.name} ${u.share * 100}% x ${u.reads}`).join(", ")} (blended ${readsPerGbStored(NORMAL_USE).toFixed(2)}).`,
  `- Payment fee ${PAYMENT.percent * 100}% + ${usd(PAYMENT.fixedPerYearlyPayment)} per yearly payment; domain ${usd(DOMAIN_PER_MONTH)}; labour ${usd(LABOUR.perHour)}/hour.`,
  "",
  "## 0. Check: does the implemented Placement engine agree with Assignment 2?",
  "",
  "Assignment 2 assumed 95% of data on B2 and 5% on R2. This is what the real engine chooses for each kind of 5 MB file kept 30 days:",
  "",
  "| Kind of file | Share of data | Downloads per month | Engine chooses |",
  "|---|---|---|---|",
  ...placedNormal.map((u) => `| ${u.name} | ${u.share * 100}% | ${u.reads} | ${u.provider.toUpperCase()} |`),
  "",
  `Result: ${(share("b2") * 100).toFixed(0)}% B2 and ${(share("r2") * 100).toFixed(0)}% R2, ${Math.abs(share("r2") - 0.05) < 1e-9 ? "the same as Assignment 2" : "different from Assignment 2's 95/5"}.`,
  "",
  "## 1. Monthly results (compare with Assignment 2, Table 6.1)",
  "",
  "| Line | Low | Normal | Peak |",
  "|---|---|---|---|",
  `| Customers | ${names.map((n) => S[n].n).join(" | ")} |`,
  `| Stored data (GB) | ${names.map((n) => S[n].stored.toLocaleString("en-US")).join(" | ")} |`,
  `| Revenue | ${names.map((n) => usd(S[n].revenue)).join(" | ")} |`,
  `| Hosting (Vercel + Supabase) | ${names.map((n) => usd(S[n].compute)).join(" | ")} |`,
  `| Storage (B2, R2, database disk) | ${names.map((n) => usd(S[n].storage)).join(" | ")} |`,
  `| Download charges | ${names.map((n) => usd(S[n].o.b2Egress + S[n].o.r2Ops)).join(" | ")} |`,
  `| Payment fees | ${names.map((n) => usd(S[n].operations)).join(" | ")} |`,
  `| Domain | ${names.map(() => usd(DOMAIN_PER_MONTH)).join(" | ")} |`,
  `| **Total operating cost (this model)** | ${names.map((n) => `**${usd(S[n].cost)}**`).join(" | ")} |`,
  `| Total operating cost (Assignment 2) | ${names.map((n) => usd(A2[n].cost)).join(" | ")} |`,
  `| Difference | ${names.map((n) => usd(S[n].cost - A2[n].cost)).join(" | ")} |`,
  `| **Cash operating profit (this model)** | ${names.map((n) => `**${usd(S[n].profit)}**`).join(" | ")} |`,
  `| Cash operating profit (Assignment 2) | ${names.map((n) => usd(A2[n].profit)).join(" | ")} |`,
  `| Labour | ${names.map((n) => usd(S[n].labour)).join(" | ")} |`,
  `| Profit after labour | ${names.map((n) => usd(S[n].profitAfterLabour)).join(" | ")} |`,
  "",
  "Download charges are zero when reads stay inside B2's free allowance (3 times the data stored there) and R2's free operations. Differences from Assignment 2 of a few cents come from rounding.",
  "",
  "## 2. Does placement matter? (infrastructure cost, Normal customer base, compare Assignment 2 Table 6.3)",
  "",
  "| Approach | Read-light (Normal use) | Assignment 2 | Egress-heavy | Assignment 2 |",
  "|---|---|---|---|---|",
  `| All on S3 | ${usd(CN.s3)} | ${usd(A2_COMPARE.Normal.s3)} | ${usd(CH.s3)} | ${usd(A2_COMPARE.Heavy.s3)} |`,
  `| All on B2 | ${usd(CN.b2)} | ${usd(A2_COMPARE.Normal.b2)} | ${usd(CH.b2)} | ${usd(A2_COMPARE.Heavy.b2)} |`,
  `| All on R2 | ${usd(CN.r2)} | ${usd(A2_COMPARE.Normal.r2)} | ${usd(CH.r2)} | ${usd(A2_COMPARE.Heavy.r2)} |`,
  `| OmniStore placement | ${usd(CN.omni)} | ${usd(A2_COMPARE.Normal.omni)} | ${usd(CH.omni)} | ${usd(A2_COMPARE.Heavy.omni)} |`,
  "",
  `Read-light: placement is ${((1 - CN.omni / CN.s3) * 100).toFixed(1)}% below all-S3 but ${usd(CN.omni - CN.b2)} above all-B2, because the 5% of frequently read data sits on R2. Egress-heavy (${CH.placed.map((u) => `${u.share * 100}% ${u.name} -> ${u.provider.toUpperCase()}`).join(", ")}): placement is cheapest, ${((1 - CH.omni / CH.r2) * 100).toFixed(0)}% below all-R2 and ${((1 - CH.omni / CH.s3) * 100).toFixed(0)}% below all-S3.`,
  "A single provider wins when all data is read at a similar rate. Placement pays off for mixed data and limits the risk of heavy downloads.",
  "",
  "## 3. Break-even",
  "",
  "| Item | Value |",
  "|---|---|",
  `| Fixed monthly costs (Vercel Pro + Supabase Pro + domain) | ${usd(fixedCosts)} |`,
  `| Contribution per average customer | ${usd(contribution)} (${((contribution / perCustomerRevenue) * 100).toFixed(0)}% of ${usd(perCustomerRevenue)} revenue) |`,
  `| Break-even customers, cash costs only | ${breakEvenCash} |`,
  `| Break-even customers, with 6 hours a week of labour | ${breakEvenLabour} |`,
  "",
  "## 4. Who pays whom",
  "",
  "| Party | Money in or out | Notes |",
  "|---|---|---|",
  `| Customers | Pay OmniStore ${usd(PRICE_PER_GB_MONTH)} per GB-month (about ${usd(perCustomerRevenue)} a month for 36 GB) | Hypothesis, billed yearly |`,
  "| OmniStore | Receives revenue; pays providers, hosting, payment fees and domain | Cash profit excludes labour |",
  `| Storage providers (B2, R2) | Charge OmniStore for stored GB, requests and downloads above free allowances | ${usd(S.Normal.o.b2Storage + S.Normal.o.r2Storage)} at Normal |`,
  `| Hosting (Vercel, Supabase) | Charge OmniStore a plan fee plus usage | ${usd(S.Normal.compute)} at Normal |`,
  "| Payment processor | Takes 5% + $0.50 per yearly payment | Assumption from Assignment 2 |",
  "| End users | Pay their own internet provider | Not an OmniStore cost |",
  "",
  "## 5. Estimated operating cost for the workload table",
  "",
  "| | Low | Normal | Peak |",
  "|---|---|---|---|",
  `| Estimated monthly operating cost | ${names.map((n) => usd(S[n].cost)).join(" | ")} |`,
  "",
  "## Not included, and limits",
  "- Not measured: customers, stored data, reads and per-request CPU are Assignment 2 modelling choices. The workload experiments cover the Placement service only.",
  "- The 3 hour a week labour tier is not used, as Assignment 2 shows it cannot apply.",
  "- Provider free tiers are applied once per account, as in Assignment 2. Currency, tax and international fees are not modelled.",
  "- Assignment 2's S3 rates beyond the free tier came from a secondary source; verify them on AWS's page.",
  "",
  "## 6. Validation against the implemented prototype (20 December 2026)",
  "",
  "The prototype is running on Vercel Hobby with real Supabase, B2 and R2. Small production checks verified actual provider selection, encrypted object size, original-byte recovery, deletion and the cost panel. Logs and screenshots are in [the evidence directory](evidence/). Load and replica-scaling experiments are local only; they generate no cloud workload charges.",
  "",
  "| Per-customer view | Low | Normal | Peak |",
  "|---|---|---|---|",
  `| Modelled operating cost per customer/month | ${names.map(n => usd(S[n].cost / S[n].n)).join(" | ")} |`,
  `| Proposed charge per customer/month for 36 GB | ${names.map(() => usd(perCustomerRevenue)).join(" | ")} |`,
  "",
  "The paid hosting tiers in sections 1–5 are commercial estimates inherited from Assignment 2, not the prototype's actual bill. [Vercel Hobby](https://vercel.com/pricing) has a $0 base plan; its Hobby status was checked using the authenticated team API. The actual Supabase subscription and provider invoices were not inspected. No revenue is collected and the payment fee is hypothetical. Do not report the modelled costs or savings as measured invoices.",
  "",
  "Published-price check: [B2](https://www.backblaze.com/cloud-storage/pricing) lists $6.95/TB per 30 days and $0.01/GB egress beyond 3× average storage, matching this engine. [R2 pricing](https://developers.cloudflare.com/r2/pricing/) retains $0.015/GB-month for existing pre-January-2027 subscriptions until 15 March 2027; new subscriptions from 1 January use $0.0185. Class A/B remain $4.50/$0.36 per million. The engine keeps its dated $0.015 rate; reprice the model when the account's effective rate changes.",
  "",
  "[Supabase pricing](https://supabase.com/pricing) publishes Free and Pro plans, with Pro starting at $25. Free-tier allowances are account-wide and cannot be promised for an individual file. The cost panel ignores those allowances; the commercial model applies them once per provider account.",
  "",
  "A small verification upload is not equivalent to the hypothetical customer population. For example, one million expected reads is an input to Placement, not one million requests sent during verification. Metadata/HEAD calls, cleanup retries, logging, version histories and taxes can add overhead not fully represented here. Compare measured file sizes and real provider choices with the model, while keeping actual charges unknown until invoices are available.",
);

writeFileSync("evaluation/economics.md", L.join("\n") + "\n");
console.log(L.join("\n"));
