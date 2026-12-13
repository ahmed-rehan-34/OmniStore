import { MAX_FILE_SIZE_BYTES, PlacementRequest } from "../../../shared/src";
import { PRICES, ProviderId } from "./pricing";

export const MAX_RETENTION_DAYS = 3650;
export const MAX_READS = 1_000_000;

export type Parsed =
  | { ok: true; file: PlacementRequest; exclude: ProviderId[] }
  | { ok: false; error: string };

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

export function parseRequest(body: unknown): Parsed {
  if (typeof body !== "object" || body === null) return { ok: false, error: "JSON object body required" };
  // excludeProviders is optional and not part of the shared type; used for failure demos
  const { sizeBytes, retentionDays, expectedReads, excludeProviders = [] } =
    body as Record<string, unknown>;

  if (!isInt(sizeBytes, 1, MAX_FILE_SIZE_BYTES))
    return { ok: false, error: `sizeBytes must be an integer from 1 to ${MAX_FILE_SIZE_BYTES}` };
  if (!isInt(retentionDays, 1, MAX_RETENTION_DAYS))
    return { ok: false, error: `retentionDays must be an integer from 1 to ${MAX_RETENTION_DAYS}` };
  if (!isInt(expectedReads, 0, MAX_READS))
    return { ok: false, error: `expectedReads must be an integer from 0 to ${MAX_READS}` };
  if (
    !Array.isArray(excludeProviders) ||
    !excludeProviders.every((p) => typeof p === "string" && Object.prototype.hasOwnProperty.call(PRICES, p))
  )
    return { ok: false, error: "excludeProviders must be an array of provider ids" };

  return {
    ok: true,
    file: { sizeBytes, retentionDays, expectedReads },
    exclude: excludeProviders as ProviderId[],
  };
}
