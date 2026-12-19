import type { SupabaseClient } from "@supabase/supabase-js";
import type { Provider } from "../../../shared/src/index";
import { deleteObject } from "../../lifecycle/_lib/storage";
import { admin } from "./supabase";

// Statuses a user may delete from. `pending` is excluded because an upload
// may still be in flight; `deleting` is excluded because someone else owns it.
const DELETABLE_STATUSES = ["available", "expired", "delete_failed"];

export type DeleteFileResult =
  | { outcome: "deleted" }
  | { outcome: "not_found" }
  | { outcome: "conflict"; status: string }
  | { outcome: "failed"; step: "claim" | "storage_delete" | "db_delete" };

export interface DeleteFileDeps {
  db?: SupabaseClient;
  removeObject?: (provider: Provider, objectKey: string) => Promise<void>;
  log?: (line: string) => void;
}

function errorName(err: unknown): string {
  return err instanceof Error ? err.name : "unknown";
}

/**
 * Deletes a file owned by `ownerId`: claim the row as `deleting`, delete the
 * object from storage, then delete the row. If storage or the DB delete fails,
 * the row is marked `delete_failed` (only if still `deleting`) so the lifecycle
 * service can retry it. Never throws; callers map the outcome to a response.
 */
export async function deleteOwnedFile(
  fileId: string,
  ownerId: string,
  deps: DeleteFileDeps = {}
): Promise<DeleteFileResult> {
  const db = deps.db ?? admin;
  const removeObject = deps.removeObject ?? deleteObject;
  const log = deps.log ?? ((line: string) => console.log(line));

  // 1. Atomic claim, scoped to the owner.
  const { data: claimed, error: claimErr } = await db
    .from("files")
    .update({ status: "deleting" })
    .eq("id", fileId)
    .eq("owner_id", ownerId)
    .in("status", DELETABLE_STATUSES)
    .select("id, provider, object_key");

  if (claimErr) {
    log(JSON.stringify({ event: "vault_delete_failed", fileId, step: "claim", error: claimErr.code ?? "unknown" }));
    return { outcome: "failed", step: "claim" };
  }

  if (!claimed || claimed.length === 0) {
    // Nothing claimed: either not the caller's file, or it is in another state.
    const { data: existing, error: readErr } = await db
      .from("files")
      .select("status")
      .eq("id", fileId)
      .eq("owner_id", ownerId)
      .maybeSingle();
    if (readErr) {
      log(JSON.stringify({ event: "vault_delete_failed", fileId, step: "claim", error: readErr.code ?? "unknown" }));
      return { outcome: "failed", step: "claim" };
    }
    if (!existing) return { outcome: "not_found" };
    return { outcome: "conflict", status: String(existing.status) };
  }

  const file = claimed[0] as { id: string; provider: Provider; object_key: string };

  const markFailed = async () => {
    try {
      const { error } = await db
        .from("files")
        .update({ status: "delete_failed" })
        .eq("id", fileId)
        .eq("status", "deleting");
      if (error) {
        log(JSON.stringify({ event: "vault_mark_failed_error", fileId, error: error.code ?? "unknown" }));
      }
    } catch (err) {
      log(JSON.stringify({ event: "vault_mark_failed_error", fileId, error: errorName(err) }));
    }
  };

  // 2. Delete the object. Not-found counts as success inside deleteObject.
  try {
    await removeObject(file.provider, file.object_key);
  } catch (err) {
    log(JSON.stringify({ event: "vault_delete_failed", fileId, step: "storage_delete", error: errorName(err) }));
    await markFailed();
    return { outcome: "failed", step: "storage_delete" };
  }

  // 3. Delete the row (file_keys must be removed by ON DELETE CASCADE).
  const { error: deleteErr } = await db
    .from("files")
    .delete()
    .eq("id", fileId)
    .eq("status", "deleting");
  if (deleteErr) {
    log(JSON.stringify({ event: "vault_delete_failed", fileId, step: "db_delete", error: deleteErr.code ?? "unknown" }));
    await markFailed();
    return { outcome: "failed", step: "db_delete" };
  }

  return { outcome: "deleted" };
}