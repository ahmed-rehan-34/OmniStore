/// <reference types="node" />
// Modelled storage cost on SYNTHETIC files. Not a load test and not a bill.
// Run from the repo root: npx tsx evaluation/compare.ts
import { writeFileSync } from "node:fs";
import { choosePlacement, estimateCost } from "../api/placement/_lib/cost";
import type { PlacementRequest } from "../shared/src";
import { PRICES, PRICING_DATE, ProviderId } from "../api/placement/_lib/pricing";

// Assumptions to agree with the team
const FILES_PER_USER = 20;
const LOADS = { Low: 10, Normal: 100, Peak: 500 };

function random(seed: number) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

function makeFiles(n: number) {
  const r = random(42);
  return Array.from({ length: n }, () => {
    const retentionDays = [7, 30, 90, 365][Math.floor(r() * 4)];
    const expected: PlacementRequest = {
      sizeBytes: Math.round(100_000 + r() * 99_900_000),
      retentionDays,
      expectedReads: Math.floor(r() * r() * 30),
    };
    // Users guess wrong: real downloads are 0x to 3x the expectation, or a few surprises
    const actual = {
      ...expected,
      expectedReads: Math.round(expected.expectedReads * r() * 3 + r() * 2),
    };
    return { expected, actual };
  });
}

const lines = [
  "# Modelled placement cost (synthetic workload)",
  "",
  `Prices dated ${PRICING_DATE}. List prices, account free tiers ignored, lifetime cost in USD.`,
  `Assumes ${FILES_PER_USER} files per user. Placement uses expected downloads over the retention period; cost uses actual downloads.`,
  "",
  "| Load | Files | OmniStore | All B2 | All R2 | All S3 | Saving vs best single | Saving vs S3 |",
  "|---|---|---|---|---|---|---|---|",
];

for (const [name, users] of Object.entries(LOADS)) {
  const files = makeFiles(users * FILES_PER_USER);
  const sum = (pick: (f: (typeof files)[number]) => ProviderId) =>
    files.reduce((total, f) => total + estimateCost(f.actual, PRICES[pick(f)]).total, 0);

  const omni = sum((f) => choosePlacement(f.expected)!.provider as ProviderId);
  const b2 = sum(() => "b2");
  const r2 = sum(() => "r2");
  const s3 = sum(() => "s3");
  const saving = (base: number) => `${(((base - omni) / base) * 100).toFixed(1)}%`;
  const usd = (v: number) => `$${v.toFixed(4)}`;

  lines.push(
    `| ${name} (${users} users) | ${files.length} | ${usd(omni)} | ${usd(b2)} | ${usd(r2)} | ${usd(s3)} | ${saving(Math.min(b2, r2))} | ${saving(s3)} |`,
  );
}

writeFileSync("evaluation/results.md", lines.join("\n") + "\n");
console.log(lines.join("\n"));
