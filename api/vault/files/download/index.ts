import type { VercelRequest, VercelResponse } from "@vercel/node";
import type { DownloadResponse, Provider } from "../../../../shared/src";
import { requireUser, admin } from "../../_lib/supabase";
import { presignDownload } from "../../_lib/storage";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface FileDownloadRow {
  id: string;
  owner_id: string;
  encrypted_name: string;
  object_key: string;
  provider: Provider;
  status: string;
  expires_at: string;
}

interface FileKeyRow {
  wrapped_key: string;
  iv: string;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res
      .status(405)
      .json({ error: "method_not_allowed", message: "Use GET" });
  }

  const userId = await requireUser(req, res);
  if (!userId) return;

  const rawId = req.query?.id;
  const fileId = typeof rawId === "string" ? rawId.trim() : "";
  if (!fileId || !UUID_RE.test(fileId)) {
    return res
      .status(400)
      .json({
        error: "invalid_request",
        message: "Valid file id query parameter is required",
      });
  }

  const { data: fileRow, error: fileError } = await admin
    .from("files")
    .select(
      "id, owner_id, encrypted_name, object_key, provider, status, expires_at",
    )
    .eq("id", fileId)
    .maybeSingle<FileDownloadRow>();

  if (fileError) {
    console.error("download file lookup failed", fileError);
    return res
      .status(500)
      .json({
        error: "database_error",
        message: "Failed to load file metadata",
      });
  }

  if (!fileRow || fileRow.owner_id !== userId) {
    return res
      .status(404)
      .json({ error: "not_found", message: "File not found" });
  }

  if (fileRow.status !== "available") {
    return res
      .status(409)
      .json({
        error: "conflict",
        message: `File is not available for download (${fileRow.status})`,
      });
  }

  const expiresAt = Date.parse(fileRow.expires_at);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    return res
      .status(409)
      .json({ error: "expired", message: "File retention has ended" });
  }

  const { data: keyRow, error: keyError } = await admin
    .from("file_keys")
    .select("wrapped_key, iv")
    .eq("file_id", fileId)
    .maybeSingle<FileKeyRow>();

  if (keyError) {
    console.error("download key lookup failed", keyError);
    return res
      .status(500)
      .json({
        error: "database_error",
        message: "Failed to load file key metadata",
      });
  }

  if (!keyRow) {
    return res
      .status(404)
      .json({ error: "not_found", message: "Encryption metadata not found" });
  }

  try {
    const downloadUrl = await presignDownload(
      fileRow.provider,
      fileRow.object_key,
    );

    const body: DownloadResponse = {
      downloadUrl,
      wrappedKey: keyRow.wrapped_key,
      iv: keyRow.iv,
      encryptedName: fileRow.encrypted_name,
    };

    return res.status(200).json(body);
  } catch (err) {
    console.error("presignDownload failed", err);
    return res
      .status(500)
      .json({
        error: "storage_error",
        message: "Failed to generate download URL",
      });
  }
}
