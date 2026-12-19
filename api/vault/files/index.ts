import type { VercelRequest, VercelResponse } from "@vercel/node";
import type { FileSummary, ListFilesResponse, Provider, FileStatus } from "../../../shared/src/index";
import { summarizeCosts } from "../../placement/_lib/summary";
import { admin, requireUser } from "../_lib/supabase";

const MAX_ROWS = 1000;

// GET /api/vault/files: the signed-in user's files, newest first, plus a modelled
// cost comparison for the files that are still pending or available.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "method_not_allowed", message: "Use GET" });
  }
  const userId = await requireUser(req, res);
  if (!userId) return;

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
