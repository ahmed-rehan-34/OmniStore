import type { VercelRequest, VercelResponse } from "@vercel/node";
import type {
  FileStatus,
  FileSummary,
  ListFilesResponse,
  Provider,
} from "../../../shared/src/index";
import { summarizeCosts } from "../../placement/_lib/summary";
import { deleteOwnedFile } from "../_lib/deleteFile";
import { admin, requireUser } from "../_lib/supabase";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIST_LIMIT = 1000;

interface FileRow {
  id: string;
  encrypted_name: string;
  size_bytes: number | string;
  provider: Provider;
  status: FileStatus;
  retention_days: number;
  expected_reads: number;
  expires_at: string;
  created_at: string;
}

async function listFiles(userId: string, res: VercelResponse) {
  const { data, error } = await admin
    .from("files")
    .select(
      "id, encrypted_name, size_bytes, provider, status, retention_days, expected_reads, expires_at, created_at"
    )
    .eq("owner_id", userId)
    .order("created_at", { ascending: false })
    .limit(LIST_LIMIT);

  if (error) {
    console.error("files list failed:", error.code);
    return res
      .status(500)
      .json({ error: "db_error", message: "Could not list files" });
  }

  const rows = (data ?? []) as FileRow[];
  const files: FileSummary[] = rows.map((row) => ({
    id: row.id,
    encryptedName: row.encrypted_name,
    sizeBytes: Number(row.size_bytes),
    provider: row.provider,
    status: row.status,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  }));

  const COSTED_STATUSES: FileStatus[] = ["pending", "available"];

  const body: ListFilesResponse = {
    files,
    costSummary: summarizeCosts(
      rows
        .filter((row) => COSTED_STATUSES.includes(row.status))
        .map((row) => ({
          sizeBytes: Number(row.size_bytes),
          retentionDays: row.retention_days,
          expectedReads: row.expected_reads,
        }))
    ),
  };
  return res.status(200).json(body);
}

async function deleteFile(userId: string, req: VercelRequest, res: VercelResponse) {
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
  return deleteFile(userId, req, res);
}