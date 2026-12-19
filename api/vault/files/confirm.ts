import type { VercelRequest, VercelResponse } from "@vercel/node";
import type { Provider } from "../../../shared/src/index";
import { headObject } from "../_lib/storage";
import { admin, requireUser } from "../_lib/supabase";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "method_not_allowed", message: "Use POST" });
  }
  const userId = await requireUser(req, res);
  if (!userId) return;

  const { fileId } = req.body ?? {};
  if (typeof fileId !== "string") {
    return res.status(400).json({ error: "bad_request", message: "fileId required" });
  }

  const { data: file, error: readErr } = await admin
    .from("files")
    .select("id, status, provider, object_key, size_bytes")
    .eq("id", fileId)
    .eq("owner_id", userId)
    .maybeSingle();

  if (readErr) {
    console.error("files read failed:", readErr.code);
    return res.status(500).json({ error: "db_error", message: "Could not read the file record" });
  }
  if (!file) return res.status(404).json({ error: "not_found", message: "File not found" });
  if (file.status !== "pending") {
    return res.status(409).json({ error: "wrong_status", message: `File is ${file.status}` });
  }

  let head;
  try {
    head = await headObject(file.provider as Provider, file.object_key);
  } catch (error) {
    console.error("Storage check failed:", error instanceof Error ? error.name : "unknown");
    return res.status(502).json({
      error: "storage_unavailable",
      message: "Could not verify the upload",
    });
  }
  if (!head.exists) {
    return res.status(409).json({
      error: "upload_missing",
      message: "The file has not been uploaded",
    });
  }
  if (head.sizeBytes !== Number(file.size_bytes)) {
    return res.status(409).json({
      error: "size_mismatch",
      message: "Uploaded size does not match the declared size",
    });
  }

  const { data: updated, error } = await admin
    .from("files")
    .update({ status: "available", confirmed_at: new Date().toISOString() })
    .eq("id", fileId)
    .eq("status", "pending")
    .select("id");
  if (error) {
    console.error("files update failed:", error.code);
    return res.status(500).json({ error: "db_error", message: "Could not update the file record" });
  }
  if (!updated || updated.length === 0) {
    return res.status(409).json({ error: "wrong_status", message: "File is no longer pending" });
  }

  return res.status(200).json({ fileId, status: "available" });
}