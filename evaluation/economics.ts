/// <reference types="node" />
// Monthly economics: MODELLED from list prices, not an invoice.
// Run from the repo root: npx tsx evaluation/economics.ts
// Optional: create evaluation/assignment2.json to compare with Assignment 2 (see ASSIGNMENT2_EXAMPLE).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { choosePlacement, estimateCost } from "../api/placement/_lib/cost";
import { PRICES, PRICING_DATE } from "../api/placement/_lib/pricing";

// ===== ASSUMPTIONS: agree these with the team, then update =====
const CHARGES_PER_USER = [0.5, 1, 2]; // USD per user per month (the middle one is the main case)
const FILES_PER_USER = 20;
const FILE_MB = 50;
const RETENTION_DAYS = 30;
const READS = { Light: 1, Heavy: 10 }; // downloads of each file over its retention period
const FIXED_HOSTING = { "Vercel Pro, 1 seat": 20, "Supabase Pro": 25 }; // USD per month, checked 2026-12-13
const LOADS = { Low: 10, Normal: 100, Peak: 500 }; // paying users
// ================================================================

const ASSIGNMENT2_EXAMPLE = { Low: { monthlyCostUsd: 0, revenueUsd: 0 }, Normal: { monthlyCostUsd: 0, revenueUsd: 0 }, Peak: { monthlyCostUsd: 0, revenueUsd: 0 } };
type A2 = typeof ASSIGNMENT2_EXAMPLE;
const a2: A2 | null = existsSync("evaluation/assignment2.json")
  ? JSON.parse(readFileSync("evaluation/assignment2.json", "utf8"))
  : null;

const usd = (v: number) => `${v < 0 ? "-" : ""}$${Math.abs(v) < 0.01 && v !== 0 ? Math.abs(v).toFixed(4) : Math.abs(v).toFixed(2)}`;
const fixed = Object.values(FIXED_HOSTING).reduce((a, b) => a + b, 0);
const file = (reads: number) => ({ sizeBytes: FILE_MB * 1_000_000, retentionDays: RETENTION_DAYS, expectedReads: reads });

function perUser(reads: number) {
  const f = file(reads);
  const best = choosePlacement(f)!;
  const b2 = FILES_PER_USER * estimateCost(f, PRICES.b2).total;
  const r2 = FILES_PER_USER * estimateCost(f, PRICES.r2).total;
  return {
    provider: best.provider.toUpperCase(),
    omnistore: FILES_PER_USER * best.estimatedCostUsd,
    bestSingle: Math.min(b2, r2),
    s3: FILES_PER_USER * estimateCost(f, PRICES.s3).total,
  };
}

const main = CHARGES_PER_USER[1];
const light = perUser(READS.Light);
const heavy = perUser(READS.Heavy);
const gbPerUserMonth = (FILES_PER_USER * FILE_MB) / 1000;
const L: string[] = [];

L.push(
  "# Economic analysis (modelled)",
  "",
  `Storage prices dated ${PRICING_DATE}; hosting prices checked 2026-12-13. All figures are **modelled at list prices**, not invoices. Provider free tiers are ignored, so the Low load could really cost less.`,
  "",
  "## Assumptions",
  `- Each user stores ${FILES_PER_USER} files of ${FILE_MB} MB (${gbPerUserMonth} GB), kept ${RETENTION_DAYS} days, so a month of use is one retention period.`,
  `- Light use: each file is downloaded ${READS.Light} time. Heavy use: ${READS.Heavy} times.`,
  `- Customer charge: ${CHARGES_PER_USER.map(usd).join(", ")} per user per month (main case ${usd(main)}).`,
  `- Fixed hosting: ${Object.entries(FIXED_HOSTING).map(([n, v]) => `${n} ${usd(v)}`).join(", ")} = ${usd(fixed)} per month.`,
  "",
  `## 1. Monthly picture at ${usd(main)} per user (light use)`,
  "",
  "| Load | Users | Revenue (OmniStore) | Storage charges (providers) | Hosting charges | Total operating cost | Profit |",
  "|---|---|---|---|---|---|---|",
);
for (const [name, users] of Object.entries(LOADS)) {
  const revenue = users * main;
  const storage = users * light.omnistore;
  L.push(`| ${name} | ${users} | ${usd(revenue)} | ${usd(storage)} | ${usd(fixed)} | ${usd(storage + fixed)} | ${usd(revenue - storage - fixed)} |`);
}
L.push("", `Placement sends light-use files to ${light.provider}.`, "", "## 2. Does placement matter? Savings against total cost", "", "| Load | Saving vs all S3 | Saving vs best single provider | Operating cost with OmniStore | Operating cost if all in S3 | Placement saving as share of the S3 cost |", "|---|---|---|---|---|---|");
for (const [name, users] of Object.entries(LOADS)) {
  const vsS3 = users * (light.s3 - light.omnistore);
  const total = users * light.omnistore + fixed;
  const totalS3 = users * light.s3 + fixed;
  L.push(`| ${name} | ${usd(vsS3)} | ${usd(users * (light.bestSingle - light.omnistore))} | ${usd(total)} | ${usd(totalS3)} | ${((vsS3 / totalS3) * 100).toFixed(1)}% |`);
}
L.push(
  "",
  "Against S3 the saving grows with load: fixed hosting dominates total cost at small scale, so placement matters little at Low and a lot at Peak.",
  "In this table every user behaves the same, so one provider is cheapest for everyone and placement equals the best single provider (saving $0.00). Placement beats a single provider only when files differ in how often they are read: see evaluation/results.md (mixed synthetic workload).",
  "",
  "## 3. Light and heavy downloading (per user per month)",
  "",
  "| Use | Provider chosen | OmniStore | Best single provider | All S3 |",
  "|---|---|---|---|---|",
  `| Light (${READS.Light} read per file) | ${light.provider} | ${usd(light.omnistore)} | ${usd(light.bestSingle)} | ${usd(light.s3)} |`,
  `| Heavy (${READS.Heavy} reads per file) | ${heavy.provider} | ${usd(heavy.omnistore)} | ${usd(heavy.bestSingle)} | ${usd(heavy.s3)} |`,
  "",
  "## 4. Profit by customer charge",
  "",
  `| Charge per user | Break-even users | ${Object.entries(LOADS).map(([n, u]) => `${n} (${u}) profit`).join(" | ")} |`,
  `|---|---|${Object.keys(LOADS).map(() => "---|").join("")}`,
);
for (const charge of CHARGES_PER_USER) {
  const margin = charge - light.omnistore;
  const breakEven = margin > 0 ? String(Math.ceil(fixed / margin)) : "never";
  L.push(`| ${usd(charge)} | ${breakEven} | ${Object.values(LOADS).map((u) => usd(u * margin - fixed)).join(" | ")} |`);
}
L.push(
  "",
  "## 5. Who pays whom",
  "",
  "| Party | Money in or out | Notes |",
  "|---|---|---|",
  `| Customers | Pay OmniStore ${usd(main)} per user per month | Assumption, not a market price |`,
  "| OmniStore | Receives revenue; pays providers and hosting | Profit is revenue minus the two charges below |",
  `| Storage providers (B2, R2) | Charge OmniStore for storage, requests and downloads | ${usd(light.omnistore)} per user per month at light use |`,
  `| Hosting (Vercel, Supabase) | Charge OmniStore a fixed ${usd(fixed)} per month | Usage above plan allowances not modelled |`,
  `| End users | Use their own internet to move about ${gbPerUserMonth} GB up and down per month | Priced by their own provider; not an OmniStore cost |`,
  "",
  "## 6. Estimated operating cost for the workload table",
  "",
  "| | Low | Normal | Peak |",
  "|---|---|---|---|",
  `| Estimated monthly operating cost | ${Object.values(LOADS).map((u) => usd(u * light.omnistore + fixed)).join(" | ")} |`,
  "",
  "## 7. Comparison with Assignment 2",
  "",
);
if (a2) {
  L.push("| Load | A2 monthly cost | Implemented model | Difference | A2 revenue | Implemented revenue |", "|---|---|---|---|---|---|");
  for (const [name, users] of Object.entries(LOADS)) {
    const ours = users * light.omnistore + fixed;
    const theirs = a2[name as keyof A2];
    L.push(`| ${name} | ${usd(theirs.monthlyCostUsd)} | ${usd(ours)} | ${usd(ours - theirs.monthlyCostUsd)} | ${usd(theirs.revenueUsd)} | ${usd(users * main)} |`);
  }
} else {
  L.push("Not filled in yet. Create `evaluation/assignment2.json` with each load's `monthlyCostUsd` and `revenueUsd` from Assignment 2, then rerun this script.");
}
L.push(
  "",
  "## Not included",
  "Payment fees, tax, support, labour, and usage above hosting plan allowances. Modelled costs are not actual bills.",
);

writeFileSync("evaluation/economics.md", L.join("\n") + "\n");
console.log(L.join("\n"));
