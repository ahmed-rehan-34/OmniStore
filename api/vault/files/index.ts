import type { VercelRequest, VercelResponse } from "@vercel/node";
import type { FileSummary, ListFilesResponse, Provider, FileStatus } from "../../../shared/src/index";
import { summarizeCosts } from "../../placement/_lib/summary";
import { deleteOwnedFile } from "../_lib/deleteFile";
import { admin, requireUser } from "../_lib/supabase";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ROWS = 1000;

// /api/vault/files
//   GET    the signed-in user's files, newest first, plus a modelled cost comparison
//          for the files that are still pending or available (Placement dashboard).
//   DELETE ?id=<file id> deletes one of the user's files (Vault delete flow).
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET" && req.method !== "DELETE") {
    res.setHeader("Allow", "GET, DELETE");
    return res
      .status(405)
      .json({ error: "method_not_allowed", message: "Use GET or DELETE" });
  }

  const userId = await requireUser(req, res);
  if (!userId) return;

  if (req.method === "GET") return listFiles(userId, res);
  return removeFile(req, res, userId);
}

async function listFiles(userId: string, res: VercelResponse) {
  const { data, error } = await admin
    .from("files")
    .select(
      "id, encrypted_name, size_bytes, provider, status, expires_at, created_at, retention_days, expected_reads",
    )
    .eq("owner_id", userId)
    .order("created_at", { ascending: false })
    .limit(MAX_ROWS);

  if (error) {
    console.error("files list failed:", error.code);
    return res.status(500).json({ error: "db_error", message: "Could not list your files" });
  }

  const rows = data ?? [];
  const files: FileSummary[] = rows.map((row) => ({
    id: row.id as string,
    encryptedName: row.encrypted_name as string,
    sizeBytes: Number(row.size_bytes),
    provider: row.provider as Provider,
    status: row.status as FileStatus,
    expiresAt: row.expires_at as string,
    createdAt: row.created_at as string,
  }));

  const costSummary = summarizeCosts(
    rows
      .filter((row) => row.status === "pending" || row.status === "available")
      .map((row) => ({
        sizeBytes: Number(row.size_bytes),
        retentionDays: Number(row.retention_days),
        expectedReads: Number(row.expected_reads),
      })),
  );

  const body: ListFilesResponse = { files, costSummary };
  return res.status(200).json(body);
}

async function removeFile(req: VercelRequest, res: VercelResponse, userId: string) {
  const fileId = req.query.id;
  if (typeof fileId !== "string" || !UUID_RE.test(fileId)) {
    return res
      .status(400)
      .json({ error: "bad_request", message: "id query parameter must be a valid file id" });
  }

  const result = await deleteOwnedFile(fileId, userId);

  switch (result.outcome) {
    case "deleted":
      return res.status(200).json({ fileId, status: "deleted" });
    case "not_found":
      return res.status(404).json({ error: "not_found", message: "File not found" });
    case "conflict":
      return res.status(409).json({
        error: "wrong_status",
        message: `File is ${result.status} and cannot be deleted right now`,
      });
    case "failed":
      if (result.step === "storage_delete") {
        return res.status(502).json({
          error: "storage_unavailable",
          message: "Could not delete the stored file. It will be retried automatically.",
        });
      }
      return res.status(500).json({
        error: "db_error",
        message: "Could not complete the deletion",
      });
  }
}
