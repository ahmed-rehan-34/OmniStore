import type { SupabaseClient } from "@supabase/supabase-js";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import type { FileStatus } from "../../shared/src/index";
import {
  requireServiceRequest,
  safeErrorName,
  sendError,
} from "./_lib/auth";
import { getSupabaseAdmin } from "./_lib/supabase";

const FILE_STATUSES: readonly FileStatus[] = [
  "pending",
  "available",
  "expired",
  "deleting",
  "delete_failed",
];

const OVERDUE_STATUSES: readonly FileStatus[] = ["available", "expired"];

export interface LifecycleStatusResponse {
  generatedAt: string;
  counts: Record<FileStatus, number>;
  overdueCount: number;
  oldestOverdueAgeSeconds: number | null;
  deletingCount: number;
}

export interface LifecycleStatusStore {
  countByStatus(status: FileStatus): Promise<number>;
  countOverdue(nowIso: string): Promise<number>;
  findOldestOverdueExpiresAt(nowIso: string): Promise<string | null>;
}

export interface StatusHandlerDeps {
  store?: LifecycleStatusStore;
  now?: () => Date;
  log?: (line: string) => void;
}

function toSupabaseError(code?: string | null): Error {
  const err = new Error("Supabase query failed");
  err.name = code ? `Supabase_${code}` : "SupabaseError";
  return err;
}

/** Creates a read-only status store backed by count queries and a single-row oldest lookup. */
export function createSupabaseStatusStore(
  client: SupabaseClient
): LifecycleStatusStore {
  return {
    async countByStatus(status: FileStatus): Promise<number> {
      const { count, error } = await client
        .from("files")
        .select("id", { count: "exact", head: true })
        .eq("status", status);
      if (error) {
        throw toSupabaseError(error.code);
      }
      return count ?? 0;
    },

    async countOverdue(nowIso: string): Promise<number> {
      const { count, error } = await client
        .from("files")
        .select("id", { count: "exact", head: true })
        .in("status", [...OVERDUE_STATUSES])
        .lte("expires_at", nowIso);
      if (error) {
        throw toSupabaseError(error.code);
      }
      return count ?? 0;
    },

    async findOldestOverdueExpiresAt(nowIso: string): Promise<string | null> {
      const { data, error } = await client
        .from("files")
        .select("expires_at")
        .in("status", [...OVERDUE_STATUSES])
        .lte("expires_at", nowIso)
        .order("expires_at", { ascending: true })
        .limit(1);
      if (error) {
        throw toSupabaseError(error.code);
      }
      const rows = (data ?? []) as Array<{ expires_at?: unknown }>;
      const oldest = rows[0]?.expires_at;
      return typeof oldest === "string" ? oldest : null;
    },
  };
}

/** Computes current lifecycle queue counts and overdue age without returning any file IDs or keys. */
export async function getLifecycleStatus(
  deps: StatusHandlerDeps = {}
): Promise<LifecycleStatusResponse> {
  const nowFn = deps.now ?? (() => new Date());
  const nowDate = nowFn();
  const nowIso = nowDate.toISOString();
  const store = deps.store ?? createSupabaseStatusStore(getSupabaseAdmin());

  const [statusCounts, overdueCount, oldestExpiresAt] = await Promise.all([
    Promise.all(
      FILE_STATUSES.map(async (status) => [
        status,
        await store.countByStatus(status),
      ] as const)
    ),
    store.countOverdue(nowIso),
    store.findOldestOverdueExpiresAt(nowIso),
  ]);

  const counts = Object.fromEntries(statusCounts) as Record<FileStatus, number>;

  let oldestOverdueAgeSeconds: number | null = null;
  if (oldestExpiresAt !== null) {
    const oldestMs = Date.parse(oldestExpiresAt);
    if (Number.isFinite(oldestMs)) {
      oldestOverdueAgeSeconds = Math.max(
        0,
        Math.floor((nowDate.getTime() - oldestMs) / 1000)
      );
    }
  }

  return {
    generatedAt: nowIso,
    counts,
    overdueCount,
    oldestOverdueAgeSeconds,
    deletingCount: counts.deleting,
  };
}

/** Builds a Vercel HTTP handler for GET /api/lifecycle/status. */
export function createStatusHandler(deps: StatusHandlerDeps = {}) {
  const log = deps.log ?? ((line: string) => console.log(line));

  return async function handler(
    req: VercelRequest,
    res: VercelResponse
  ): Promise<void> {
    if (!requireServiceRequest(req, res, "GET")) {
      return;
    }

    try {
      const status = await getLifecycleStatus(deps);
      res.status(200).json(status);
    } catch (err) {
      log(
        JSON.stringify({
          event: "lifecycle_status_error",
          error: safeErrorName(err),
        })
      );
      sendError(res, 500, "server_error", "Lifecycle status failed");
    }
  };
}

export default createStatusHandler();
