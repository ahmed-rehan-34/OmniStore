/// <reference types="node" />
// DRAFT monthly economics. Modelled, not measured.
// Run from the repo root: npx tsx evaluation/economics.ts
import { writeFileSync } from "node:fs";
import { choosePlacement, estimateCost } from "../api/placement/_lib/cost";
import { PRICES, PRICING_DATE } from "../api/placement/_lib/pricing";

// PROPOSED assumptions: agree these with the team and compare with Assignment 2
const PRICE_PER_USER = 1; // USD per month
const FILES_PER_USER = 20;
const FILE = { sizeBytes: 50_000_000, retentionDays: 30, expectedReads: 1 }; // one month of one file
const FIXED = { "Vercel Pro, 1 seat": 20, "Supabase Pro": 25 }; // USD per month
const LOADS = { Low: 10, Normal: 100, Peak: 500 };

const fixed = Object.values(FIXED).reduce((a, b) => a + b, 0);
const storagePerUser = FILES_PER_USER * choosePlacement(FILE)!.estimatedCostUsd;
const s3PerUser = FILES_PER_USER * estimateCost(FILE, PRICES.s3).total;
const usd = (v: number) => `${v < 0 ? "-" : ""}$${Math.abs(v).toFixed(2)}`;

const lines = [
  "# Draft monthly economics (modelled)",
  "",
  `Storage prices dated ${PRICING_DATE}, hosting prices checked 2026-12-13. Proposed charge: ${usd(PRICE_PER_USER)} per user per month.`,
  `Each user keeps ${FILES_PER_USER} files of 50 MB and downloads each once a month.`,
  `Fixed hosting: ${Object.entries(FIXED).map(([n, v]) => `${n} ${usd(v)}`).join(", ")}.`,
  "",
  "| Load | Users | Revenue | Storage | Fixed | Profit | Saving vs all S3 |",
  "|---|---|---|---|---|---|---|",
  ...Object.entries(LOADS).map(([name, users]) => {
    const revenue = users * PRICE_PER_USER;
    const storage = users * storagePerUser;
    return `| ${name} | ${users} | ${usd(revenue)} | ${usd(storage)} | ${usd(fixed)} | ${usd(revenue - storage - fixed)} | ${usd(users * (s3PerUser - storagePerUser))} |`;
  }),
  "",
  `Break-even: ${Math.ceil(fixed / (PRICE_PER_USER - storagePerUser))} paying users.`,
  "",
  "Not included: payment fees, tax, support, labour, usage above hosting plan allowances.",
  "Separate from these figures: what end users spend on their own internet connection.",
];

writeFileSync("evaluation/economics.md", lines.join("\n") + "\n");
console.log(lines.join("\n"));
