import type { SupabaseClient } from "@supabase/supabase-js";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import type {
  FileStatus,
  LifecycleRunResponse,
  Provider,
} from "../../shared/src/index";
import {
  requireLifecycleRunRequest,
  safeErrorName,
  sendError,
} from "./_lib/auth";
import { deleteObject } from "./_lib/storage";
import { getSupabaseAdmin } from "./_lib/supabase";

const DEFAULT_BATCH_LIMIT = 50;
const RETRY_RESERVED_SLOTS = 10;
const DEFAULT_TIME_BUDGET_MS = 8000;
// Longer than the 30-second function lifetime and 15-minute upload URL TTL.
const STALE_DELETION_MS = 15 * 60 * 1000;
const ABANDONED_UPLOAD_MS = 24 * 60 * 60 * 1000;
const PROVIDER_NAMES: readonly Provider[] = ["minio", "b2", "r2"];

export interface LifecycleFileRecord {
  id: string;
  provider: Provider;
  object_key: string;
  status: FileStatus;
}

export interface LifecycleStore {
  prepareCleanup(nowIso: string, providers?: Provider[]): Promise<void>;
  fetchBatch(
    limit: number,
    providers?: Provider[]
  ): Promise<LifecycleFileRecord[]>;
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

function toSupabaseError(code?: string | null): Error {
  const err = new Error("Supabase query failed");
  err.name = code ? `Supabase_${code}` : "SupabaseError";
  return err;
}

async function fetchByStatus(
  client: SupabaseClient,
  status: Extract<FileStatus, "expired" | "delete_failed">,
  limit: number,
  providers?: Provider[]
): Promise<LifecycleFileRecord[]> {
  if (limit <= 0) {
    return [];
  }
  let query = client
    .from("files")
    .select("id, provider, object_key, status")
    .eq("status", status)
    .order("expires_at", { ascending: true });
  if (providers) {
    query = query.in("provider", providers);
  }
  const { data, error } = await query.limit(limit);
  if (error) {
    throw toSupabaseError(error.code);
  }
  return (data ?? []) as LifecycleFileRecord[];
}

/** Creates a LifecycleStore backed by a Supabase service-role client. */
export function createSupabaseStore(client: SupabaseClient): LifecycleStore {
  return {
    async prepareCleanup(nowIso: string, providers?: Provider[]): Promise<void> {
      const nowMs = Date.parse(nowIso);
      // Every transition rechecks status in the database. A confirmation or
      // another worker that wins the race therefore keeps its current state.
      const transitions = [
        { from: "available", to: "expired", column: "expires_at", cutoff: nowIso },
        { from: "deleting", to: "delete_failed", column: "updated_at",
          cutoff: new Date(nowMs - STALE_DELETION_MS).toISOString() },
        { from: "pending", to: "expired", column: "created_at",
          cutoff: new Date(nowMs - ABANDONED_UPLOAD_MS).toISOString() },
      ];
      for (const transition of transitions) {
        let query = client.from("files")
          .update({ status: transition.to })
          .eq("status", transition.from)
          .lte(transition.column, transition.cutoff);
        if (providers) query = query.in("provider", providers);
        const { error } = await query;
        if (error) throw toSupabaseError(error.code);
      }
    },

    async fetchBatch(
      limit: number,
      providers?: Provider[]
    ): Promise<LifecycleFileRecord[]> {
      if (limit <= 0) {
        return [];
      }
      // Fetch expired first (oldest first), reserve up to 10 slots for retries,
      // and allow either group to use any remaining unused capacity.
      const [expiredRows, failedRows] = await Promise.all([
        fetchByStatus(client, "expired", limit, providers),
        fetchByStatus(client, "delete_failed", limit, providers),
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
      const { error } = await client.from("files").delete()
        .eq("id", id).eq("status", "deleting");
      if (error) {
        throw toSupabaseError(error.code);
      }
    },

    async markDeleteFailed(id: string): Promise<void> {
      const { error } = await client
        .from("files")
        .update({ status: "delete_failed" })
        .eq("id", id)
        .eq("status", "deleting");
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
        step: "mark_delete_failed",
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

function resolveProviderAllowlist(): Provider[] | undefined {
  const configured = process.env.LIFECYCLE_PROVIDERS;
  if (configured === undefined) {
    return undefined;
  }

  const providers: Provider[] = [];
  const configuredProviders = configured
    .split(",")
    .map((provider) => provider.trim());
  for (const value of configuredProviders) {
    if (!value) {
      continue;
    }
    const provider = PROVIDER_NAMES.find((name) => name === value);
    if (!provider) {
      throw new Error(
        "LIFECYCLE_PROVIDERS must contain only minio, b2, or r2"
      );
    }
    if (!providers.includes(provider)) {
      providers.push(provider);
    }
  }
  if (providers.length === 0) {
    throw new Error("LIFECYCLE_PROVIDERS must not be empty");
  }
  return providers;
}

/**
 * Recovers interrupted work, expires old uploads, then runs bounded deletion.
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
  const providers = resolveProviderAllowlist();
  const log = deps.log ?? ((line: string) => console.log(line));

  log(
    JSON.stringify({
      event: "lifecycle_run_start",
      batchLimit,
      timeBudgetMs,
      activeProviders: providers ?? PROVIDER_NAMES,
    })
  );

  await store.prepareCleanup(nowFn().toISOString(), providers);
  const candidates = await store.fetchBatch(batchLimit, providers);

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
      const safeMessage = safeStorageConfigErrorMessage(err);
      log(
        JSON.stringify({
          event: "lifecycle_delete_failed",
          fileId: file.id,
          step: "storage_delete",
          error: safeErrorName(err),
          ...(safeMessage ? { message: safeMessage } : {}),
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

function safeStorageConfigErrorMessage(err: unknown): string | undefined {
  if (!(err instanceof Error)) {
    return undefined;
  }
  return /^Missing required environment variable: [A-Z][A-Z0-9_]*$/.test(
    err.message
  )
    ? err.message
    : undefined;
}

/** Builds the cron-triggered lifecycle run handler with optional dependency overrides. */
export function createRunHandler(deps: RunHandlerDeps = {}) {
  const log = deps.log ?? ((line: string) => console.log(line));

  return async function handler(
    req: VercelRequest,
    res: VercelResponse
  ): Promise<void> {
    if (!requireLifecycleRunRequest(req, res)) {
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
