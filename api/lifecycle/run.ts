import { timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import type {
  ApiError,
  FileStatus,
  LifecycleRunResponse,
  Provider,
} from "../../shared/src/index";
import { deleteObject } from "./_lib/storage";
import { getSupabaseAdmin } from "./_lib/supabase";

const DEFAULT_BATCH_LIMIT = 50;
const RETRY_RESERVED_SLOTS = 10;
const DEFAULT_TIME_BUDGET_MS = 8000;

export interface LifecycleFileRecord {
  id: string;
  provider: Provider;
  object_key: string;
  status: FileStatus;
}

export interface LifecycleStore {
  markExpired(nowIso: string): Promise<void>;
  fetchBatch(limit: number): Promise<LifecycleFileRecord[]>;
  claimForDeletion(id: string): Promise<boolean>;
  deleteFileRow(id: string): Promise<void>;
  markDeleteFailed(id: string): Promise<void>;
}

export interface RunHandlerDeps {
  store?: LifecycleStore;
  deleteObject?: (provider: Provider, objectKey: string) => Promise<void>;
  batchLimit?: number;
  timeBudgetMs?: number;
  now?: () => Date;
  log?: (line: string) => void;
}

function sendError(
  res: VercelResponse,
  status: number,
  error: string,
  message: string
): void {
  const body: ApiError = { error, message };
  res.status(status).json(body);
}

function safeErrorName(err: unknown): string {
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

function toSupabaseError(code?: string | null): Error {
  const err = new Error("Supabase query failed");
  err.name = code ? `Supabase_${code}` : "SupabaseError";
  return err;
}

async function fetchByStatus(
  client: SupabaseClient,
  status: Extract<FileStatus, "expired" | "delete_failed">,
  limit: number
): Promise<LifecycleFileRecord[]> {
  if (limit <= 0) {
    return [];
  }
  const { data, error } = await client
    .from("files")
    .select("id, provider, object_key, status")
    .eq("status", status)
    .order("expires_at", { ascending: true })
    .limit(limit);
  if (error) {
    throw toSupabaseError(error.code);
  }
  return (data ?? []) as LifecycleFileRecord[];
}

/** Creates a LifecycleStore backed by a Supabase service-role client. */
export function createSupabaseStore(client: SupabaseClient): LifecycleStore {
  return {
    async markExpired(nowIso: string): Promise<void> {
      const { error } = await client
        .from("files")
        .update({ status: "expired" })
        .eq("status", "available")
        .lte("expires_at", nowIso);
      if (error) {
        throw toSupabaseError(error.code);
      }
    },

    async fetchBatch(limit: number): Promise<LifecycleFileRecord[]> {
      if (limit <= 0) {
        return [];
      }
      // Fetch expired first (oldest first), reserve up to 10 slots for retries,
      // and allow either group to use any remaining unused capacity.
      const [expiredRows, failedRows] = await Promise.all([
        fetchByStatus(client, "expired", limit),
        fetchByStatus(client, "delete_failed", limit),
      ]);

      const retryReserve =
        limit > RETRY_RESERVED_SLOTS
          ? RETRY_RESERVED_SLOTS
          : Math.floor(limit / 2);
      const expiredTarget = limit - retryReserve;

      const selectedExpired = expiredRows.slice(0, expiredTarget);
      const selectedFailed = failedRows.slice(0, retryReserve);
      let remaining = limit - selectedExpired.length - selectedFailed.length;

      if (remaining > 0 && expiredRows.length > selectedExpired.length) {
        const extraExpired = expiredRows.slice(
          selectedExpired.length,
          selectedExpired.length + remaining
        );
        selectedExpired.push(...extraExpired);
        remaining -= extraExpired.length;
      }

      if (remaining > 0 && failedRows.length > selectedFailed.length) {
        const extraFailed = failedRows.slice(
          selectedFailed.length,
          selectedFailed.length + remaining
        );
        selectedFailed.push(...extraFailed);
      }

      return [...selectedExpired, ...selectedFailed];
    },

    async claimForDeletion(id: string): Promise<boolean> {
      const { data, error } = await client
        .from("files")
        .update({ status: "deleting" })
        .eq("id", id)
        .in("status", ["expired", "delete_failed"])
        .select("id");
      if (error) {
        throw toSupabaseError(error.code);
      }
      return Array.isArray(data) && data.length > 0;
    },

    async deleteFileRow(id: string): Promise<void> {
      const { error } = await client.from("files").delete().eq("id", id);
      if (error) {
        throw toSupabaseError(error.code);
      }
    },

    async markDeleteFailed(id: string): Promise<void> {
      const { error } = await client
        .from("files")
        .update({ status: "delete_failed" })
        .eq("id", id);
      if (error) {
        throw toSupabaseError(error.code);
      }
    },
  };
}

async function safelyMarkDeleteFailed(
  store: LifecycleStore,
  fileId: string,
  log: (line: string) => void
): Promise<void> {
  try {
    await store.markDeleteFailed(fileId);
  } catch (err) {
    log(
      JSON.stringify({
        event: "lifecycle_mark_failed_error",
        fileId,
        error: safeErrorName(err),
      })
    );
  }
}

function resolveTimeBudgetMs(override?: number): number {
  if (override !== undefined) {
    return override;
  }
  const raw = process.env.LIFECYCLE_TIME_BUDGET_MS?.trim();
  if (!raw) {
    return DEFAULT_TIME_BUDGET_MS;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_TIME_BUDGET_MS;
}

/**
 * Runs one bounded expiry and deletion pass across expired and delete_failed files.
 */
export async function executeLifecycleRun(
  deps: RunHandlerDeps = {}
): Promise<LifecycleRunResponse> {
  const nowFn = deps.now ?? (() => new Date());
  const startedAtMs = nowFn().getTime();
  const store = deps.store ?? createSupabaseStore(getSupabaseAdmin());
  const removeObject = deps.deleteObject ?? deleteObject;
  const batchLimit = deps.batchLimit ?? DEFAULT_BATCH_LIMIT;
  const timeBudgetMs = resolveTimeBudgetMs(deps.timeBudgetMs);
  const log = deps.log ?? ((line: string) => console.log(line));

  await store.markExpired(nowFn().toISOString());
  const candidates = await store.fetchBatch(batchLimit);

  let scanned = 0;
  let deleted = 0;
  let failed = 0;
  let budgetStopped = false;

  for (const file of candidates) {
    if (nowFn().getTime() - startedAtMs >= timeBudgetMs) {
      budgetStopped = true;
      break;
    }

    let claimed = false;
    try {
      claimed = await store.claimForDeletion(file.id);
    } catch (err) {
      scanned += 1;
      failed += 1;
      log(
        JSON.stringify({
          event: "lifecycle_delete_failed",
          fileId: file.id,
          step: "claim",
          error: safeErrorName(err),
        })
      );
      continue;
    }
    if (!claimed) {
      continue;
    }
    scanned += 1;

    try {
      await removeObject(file.provider, file.object_key);
    } catch (err) {
      failed += 1;
      log(
        JSON.stringify({
          event: "lifecycle_delete_failed",
          fileId: file.id,
          step: "storage_delete",
          error: safeErrorName(err),
        })
      );
      await safelyMarkDeleteFailed(store, file.id, log);
      continue;
    }

    try {
      await store.deleteFileRow(file.id);
      deleted += 1;
    } catch (err) {
      failed += 1;
      log(
        JSON.stringify({
          event: "lifecycle_delete_failed",
          fileId: file.id,
          step: "db_delete",
          error: safeErrorName(err),
        })
      );
      await safelyMarkDeleteFailed(store, file.id, log);
    }
  }

  const duration = Math.max(0, nowFn().getTime() - startedAtMs);
  log(
    JSON.stringify({
      event: "lifecycle_run_complete",
      scanned,
      deleted,
      failed,
      duration,
      budgetStopped,
    })
  );

  return { scanned, deleted, failed };
}

/** Builds a Vercel HTTP handler for POST /api/lifecycle/run with optional dependency overrides. */
export function createRunHandler(deps: RunHandlerDeps = {}) {
  const log = deps.log ?? ((line: string) => console.log(line));

  return async function handler(
    req: VercelRequest,
    res: VercelResponse
  ): Promise<void> {
    if (req.method !== "POST") {
      sendError(res, 405, "method_not_allowed", "Only POST is supported");
      return;
    }

    const expectedKey = process.env.LIFECYCLE_SERVICE_KEY;
    if (!expectedKey) {
      sendError(
        res,
        500,
        "server_error",
        "LIFECYCLE_SERVICE_KEY is not configured"
      );
      return;
    }

    const rawHeader = req.headers["x-service-key"];
    const providedKey = typeof rawHeader === "string" ? rawHeader : "";
    if (!providedKey || !constantTimeMatch(providedKey, expectedKey)) {
      sendError(res, 401, "unauthorized", "Invalid or missing service key");
      return;
    }

    try {
      const result = await executeLifecycleRun(deps);
      res.status(200).json(result);
    } catch (err) {
      log(
        JSON.stringify({
          event: "lifecycle_run_error",
          error: safeErrorName(err),
        })
      );
      sendError(res, 500, "server_error", "Lifecycle run failed");
    }
  };
}

export default createRunHandler();
