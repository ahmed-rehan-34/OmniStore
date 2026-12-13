import type { PlacementRequest, PlacementResponse, ProviderEstimate } from "../../../shared/src";
import { PRICES, PRICING_DATE, ProviderId, ProviderPrice } from "./pricing";

export interface CostEstimate {
  provider: ProviderId;
  storage: number;
  requests: number;
  egress: number;
  total: number;
}

/**
 * Lifetime cost of one file at list price.
 * Account-wide free tiers are ignored because one file cannot claim them.
 * B2's free egress is approximated per file: 3 x size x months retained.
 */
export function estimateCost(file: PlacementRequest, price: ProviderPrice): CostEstimate {
  const gb = file.sizeBytes / 1e9;
  const months = file.retentionDays / 30;

  const storage = gb * months * price.storagePerGbMonth;
  const requests = price.perUpload + file.expectedReads * price.perDownload;
  const downloadedGb = gb * file.expectedReads;
  const freeGb = gb * months * price.freeEgressMultiple;
  const egress = Math.max(0, downloadedGb - freeGb) * price.egressPerGb;

  return { provider: price.id, storage, requests, egress, total: storage + requests + egress };
}

/** Cheapest eligible provider, skipping any that are excluded. */
export function choosePlacement(file: PlacementRequest, exclude: ProviderId[] = []): PlacementResponse | null {
  const candidates: ProviderEstimate[] = [PRICES.b2, PRICES.r2].map((price) => {
    const eligible = price.eligible && !exclude.includes(price.id);
    return {
      provider: price.id as ProviderEstimate["provider"],
      estimatedCostUsd: estimateCost(file, price).total,
      eligible,
      ...(eligible ? {} : { reason: "excluded by request" }),
    };
  });

  const [best] = candidates
    .filter((c) => c.eligible)
    .sort((a, b) => a.estimatedCostUsd - b.estimatedCostUsd);
  if (!best) return null;

  return {
    provider: best.provider,
    estimatedCostUsd: best.estimatedCostUsd,
    allS3CostUsd: estimateCost(file, PRICES.s3).total,
    pricesDated: PRICING_DATE,
    candidates,
  };
}
