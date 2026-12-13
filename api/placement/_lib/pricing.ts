// Published list prices in USD. 1 GB = 1,000,000,000 bytes.
// Re-check every source and update PRICING_DATE before reporting results.
export const PRICING_DATE = "2026-12-13";

export type ProviderId = "b2" | "r2" | "s3";

export interface ProviderPrice {
  id: ProviderId;
  name: string;
  /** false = used only as a comparison baseline, never chosen for a file */
  eligible: boolean;
  storagePerGbMonth: number;
  perUpload: number;
  perDownload: number;
  egressPerGb: number;
  /** Free download volume, as a multiple of the data stored, per month */
  freeEgressMultiple: number;
  source: string;
}

export const PRICES: Record<ProviderId, ProviderPrice> = {
  b2: {
    id: "b2",
    name: "Backblaze B2",
    eligible: true,
    storagePerGbMonth: 0.00695, // $6.95 per TB per 30 days
    perUpload: 0,
    perDownload: 0,
    egressPerGb: 0.01,
    freeEgressMultiple: 3,
    source: "https://www.backblaze.com/pricing.md",
  },
  r2: {
    id: "r2",
    name: "Cloudflare R2 (Standard)",
    eligible: true,
    storagePerGbMonth: 0.015,
    perUpload: 4.5 / 1_000_000, // Class A
    perDownload: 0.36 / 1_000_000, // Class B
    egressPerGb: 0,
    freeEgressMultiple: 0,
    source: "https://developers.cloudflare.com/r2/pricing/",
  },
  s3: {
    id: "s3",
    name: "AWS S3 Standard (us-east-1)",
    eligible: false,
    storagePerGbMonth: 0.023,
    perUpload: 0.005 / 1_000,
    perDownload: 0.0004 / 1_000,
    egressPerGb: 0.09,
    freeEgressMultiple: 0,
    source: "https://aws.amazon.com/s3/pricing/",
  },
};
