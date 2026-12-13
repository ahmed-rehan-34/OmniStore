import { PRICES, PRICING_DATE, ProviderId, ProviderPrice } from "./pricing";

export interface FileProfile {
  sizeBytes: number;
  retentionDays: number;
  /** Total downloads expected over the whole retention period */
  expectedDownloads: number;
}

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
export function estimateCost(file: FileProfile, price: ProviderPrice): CostEstimate {
  const gb = file.sizeBytes / 1e9;
  const months = file.retentionDays / 30;

  const storage = gb * months * price.storagePerGbMonth;
  const requests = price.perUpload + file.expectedDownloads * price.perDownload;
  const downloadedGb = gb * file.expectedDownloads;
  const freeGb = gb * months * price.freeEgressMultiple;
  const egress = Math.max(0, downloadedGb - freeGb) * price.egressPerGb;

  return { provider: price.id, storage, requests, egress, total: storage + requests + egress };
}

export interface Placement {
  provider: ProviderId;
  estimatedCostUsd: number;
  pricingDate: string;
  options: CostEstimate[];
  baselines: { allS3Usd: number };
}

/** Cheapest eligible provider, skipping any reported as unavailable. */
export function choosePlacement(file: FileProfile, exclude: ProviderId[] = []): Placement | null {
  const options = Object.values(PRICES)
    .filter((p) => p.eligible && !exclude.includes(p.id))
    .map((p) => estimateCost(file, p))
    .sort((a, b) => a.total - b.total);

  if (options.length === 0) return null;

  return {
    provider: options[0].provider,
    estimatedCostUsd: options[0].total,
    pricingDate: PRICING_DATE,
    options,
    baselines: { allS3Usd: estimateCost(file, PRICES.s3).total },
  };
}
