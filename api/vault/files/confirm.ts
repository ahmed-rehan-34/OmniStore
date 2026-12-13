import type { VercelRequest, VercelResponse } from "@vercel/node";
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

  const { data: file } = await admin
    .from("files")
    .select("id, status")
    .eq("id", fileId)
    .eq("owner_id", userId)
    .maybeSingle();

  if (!file) return res.status(404).json({ error: "not_found", message: "File not found" });
  if (file.status !== "pending") {
    return res.status(409).json({ error: "wrong_status", message: `File is ${file.status}` });
  }

  // TODO: once presigned URLs exist, HEAD the object in storage to verify it was uploaded

  const { error } = await admin
    .from("files")
    .update({ status: "available", confirmed_at: new Date().toISOString() })
    .eq("id", fileId);
  if (error) return res.status(500).json({ error: "db_error", message: error.message });

  return res.status(200).json({ fileId, status: "available" });
}