import type { PlacementRequest, PlacementResponse, Provider } from "../../../shared/src";

/** Asks the Placement service where a file should go. Throws if it cannot answer. */
export async function recommendPlacement(input: PlacementRequest): Promise<PlacementResponse> {
  const url = process.env.PLACEMENT_SERVICE_URL;
  const key = process.env.PLACEMENT_SERVICE_KEY;
  if (!url || !key) throw new Error("PLACEMENT_SERVICE_URL or PLACEMENT_SERVICE_KEY is not set");

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-service-key": key },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Placement returned ${response.status}`);

  const result = (await response.json()) as PlacementResponse;
  if (!["b2", "r2"].includes(result.provider) ||
    !Number.isFinite(result.estimatedCostUsd) || result.estimatedCostUsd < 0)
    throw new Error("Placement returned an unexpected response");
  return result;
}

/** Local development stores in MinIO; the cost estimate still comes from Placement. */
export function storageTarget(recommended: Provider): Provider {
  return process.env.STORAGE_MODE === "local" ? "minio" : recommended;
}
