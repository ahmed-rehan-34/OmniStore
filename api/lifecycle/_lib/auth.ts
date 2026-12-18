import { timingSafeEqual } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import type { ApiError } from "../../../shared/src/index";

/** Sends a JSON error matching the shared ApiError shape. */
export function sendError(
  res: VercelResponse,
  status: number,
  error: string,
  message: string
): void {
  const body: ApiError = { error, message };
  res.status(status).json(body);
}

/** Extracts a short error name without leaking message details or secrets. */
export function safeErrorName(err: unknown): string {
  if (err instanceof Error && err.name) {
    return err.name;
  }
  if (err && typeof err === "object" && "name" in err) {
    const name = (err as { name?: unknown }).name;
    if (typeof name === "string" && name.length > 0) {
      return name;
    }
  }
  return "UnknownError";
}

function constantTimeMatch(provided: string, expected: string): boolean {
  const providedBuf = Buffer.from(provided, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Validates HTTP method and x-service-key against LIFECYCLE_SERVICE_KEY.
 * Sends 405, 500, or 401 and returns false on failure.
 */
export function requireServiceRequest(
  req: VercelRequest,
  res: VercelResponse,
  expectedMethod: "GET" | "POST"
): boolean {
  if (req.method !== expectedMethod) {
    sendError(
      res,
      405,
      "method_not_allowed",
      `Only ${expectedMethod} is supported`
    );
    return false;
  }

  const expectedKey = process.env.LIFECYCLE_SERVICE_KEY;
  if (!expectedKey) {
    sendError(
      res,
      500,
      "server_error",
      "LIFECYCLE_SERVICE_KEY is not configured"
    );
    return false;
  }

  const rawHeader = req.headers["x-service-key"];
  const providedKey = typeof rawHeader === "string" ? rawHeader : "";
  if (!providedKey || !constantTimeMatch(providedKey, expectedKey)) {
    sendError(res, 401, "unauthorized", "Invalid or missing service key");
    return false;
  }

  return true;
}

/** Validates the lifecycle run endpoint's service-key POST or Vercel Cron GET. */
export function requireLifecycleRunRequest(
  req: VercelRequest,
  res: VercelResponse
): boolean {
  if (req.method !== "GET") {
    return requireServiceRequest(req, res, "POST");
  }

  const expectedSecret = process.env.CRON_SECRET;
  const authorization = req.headers.authorization;
  const match =
    typeof authorization === "string"
      ? /^Bearer\s+(\S+)$/i.exec(authorization)
      : null;

  if (
    !expectedSecret ||
    !match ||
    !constantTimeMatch(match[1], expectedSecret)
  ) {
    sendError(res, 401, "unauthorized", "Invalid or missing cron bearer token");
    return false;
  }

  return true;
}
