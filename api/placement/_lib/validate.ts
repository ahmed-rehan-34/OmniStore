import type { FileProfile } from "./cost";
import { PRICES, ProviderId } from "./pricing";

// "About 100 MB" plus room for encryption overhead. Confirm with the team.
export const MAX_SIZE_BYTES = 105_000_000;
export const MAX_RETENTION_DAYS = 3650;
export const MAX_DOWNLOADS = 1_000_000;

export type Parsed =
  | { ok: true; file: FileProfile; exclude: ProviderId[] }
  | { ok: false; error: string };

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

export function parseRequest(body: unknown): Parsed {
  if (typeof body !== "object" || body === null) return { ok: false, error: "JSON object body required" };
  const { sizeBytes, retentionDays, expectedDownloads, excludeProviders = [] } =
    body as Record<string, unknown>;

  if (!isInt(sizeBytes, 1, MAX_SIZE_BYTES))
    return { ok: false, error: `sizeBytes must be an integer from 1 to ${MAX_SIZE_BYTES}` };
  if (!isInt(retentionDays, 1, MAX_RETENTION_DAYS))
    return { ok: false, error: `retentionDays must be an integer from 1 to ${MAX_RETENTION_DAYS}` };
  if (!isInt(expectedDownloads, 0, MAX_DOWNLOADS))
    return { ok: false, error: `expectedDownloads must be an integer from 0 to ${MAX_DOWNLOADS}` };
  if (
    !Array.isArray(excludeProviders) ||
    !excludeProviders.every((p) => typeof p === "string" && Object.prototype.hasOwnProperty.call(PRICES, p))
  )
    return { ok: false, error: "excludeProviders must be an array of provider ids" };

  return {
    ok: true,
    file: { sizeBytes, retentionDays, expectedDownloads },
    exclude: excludeProviders as ProviderId[],
  };
}
