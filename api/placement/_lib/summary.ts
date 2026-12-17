import type { CostSummary, PlacementRequest } from "../../../shared/src";
import { estimateCost } from "./cost";
import { PRICES, PRICING_DATE } from "./pricing";

/** Lifetime cost of a set of files: OmniStore placement against single-provider baselines. */
export function summarizeCosts(files: PlacementRequest[]): CostSummary {
  const summary: CostSummary = {
    fileCount: files.length,
    omnistoreUsd: 0,
    allB2Usd: 0,
    allR2Usd: 0,
    allS3Usd: 0,
    pricesDated: PRICING_DATE,
  };
  for (const file of files) {
    const b2 = estimateCost(file, PRICES.b2).total;
    const r2 = estimateCost(file, PRICES.r2).total;
    summary.allB2Usd += b2;
    summary.allR2Usd += r2;
    summary.allS3Usd += estimateCost(file, PRICES.s3).total;
    summary.omnistoreUsd += Math.min(b2, r2);
  }
  return summary;
}
