import type { CostSummary } from "shared";

export function formatUsd(value: number): string {
  if (value === 0) return "$0.00";
  return value < 0.01 ? `$${value.toFixed(6)}` : `$${value.toFixed(2)}`;
}

/** Percentage saved against a baseline, or null when there is nothing to compare. */
export function savingPercent(baseline: number, actual: number): number | null {
  return baseline > 0 ? ((baseline - actual) / baseline) * 100 : null;
}

export function costRows(summary: CostSummary) {
  return [
    { key: "omnistore", label: "OmniStore placement", usd: summary.omnistoreUsd },
    { key: "b2", label: "Everything in Backblaze B2", usd: summary.allB2Usd },
    { key: "r2", label: "Everything in Cloudflare R2", usd: summary.allR2Usd },
    { key: "s3", label: "Everything in AWS S3", usd: summary.allS3Usd },
  ];
}
