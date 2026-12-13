import { timingSafeEqual } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import type { ApiError } from "../../shared/src";
import { choosePlacement } from "./_lib/cost";
import { parseRequest } from "./_lib/validate";

function fail(res: VercelResponse, status: number, error: string, message: string) {
  const body: ApiError = { error, message };
  return res.status(status).json(body);
}

function sameKey(given: unknown, expected: string) {
  if (typeof given !== "string") return false;
  const a = new Uint8Array(Buffer.from(given));
  const b = new Uint8Array(Buffer.from(expected));
  return a.length === b.length && timingSafeEqual(a, b);
}

export default function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return fail(res, 405, "method_not_allowed", "Use POST");
  }

  const key = process.env.PLACEMENT_SERVICE_KEY;
  if (!key) return fail(res, 500, "server_misconfigured", "PLACEMENT_SERVICE_KEY is not set");
  if (!sameKey(req.headers["x-service-key"], key))
    return fail(res, 401, "unauthorized", "Missing or wrong service key");

  let body: unknown;
  try {
    body = req.body; // Vercel throws here on malformed JSON
  } catch {
    return fail(res, 400, "invalid_input", "Invalid JSON");
  }

  const parsed = parseRequest(body);
  if (!parsed.ok) return fail(res, 400, "invalid_input", parsed.error);

  const placement = choosePlacement(parsed.file, parsed.exclude);
  if (!placement) return fail(res, 503, "no_provider", "No eligible provider available");

  return res.status(200).json(placement);
}
