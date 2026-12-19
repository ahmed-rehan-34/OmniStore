import type { VercelRequest, VercelResponse } from "@vercel/node";
import { randomUUID } from "node:crypto";
import { recommendPlacement, storageTarget } from "../_lib/placement";
import { presignUpload } from "../_lib/storage";
import { admin, requireUser } from "../_lib/supabase";

const MAX = 104_857_600;
const MAX_RETENTION_DAYS = 3650;
const MAX_EXPECTED_READS = 1_000_000;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "method_not_allowed", message: "Use POST" });
  }
  const userId = await requireUser(req, res);
  if (!userId) return;

  const { encryptedName, sizeBytes, retentionDays, expectedReads, wrappedKey, iv } = req.body ?? {};

  if (
    typeof encryptedName !== "string" || typeof wrappedKey !== "string" || typeof iv !== "string" ||
    !Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX ||
    !Number.isInteger(retentionDays) || retentionDays <= 0 || retentionDays > MAX_RETENTION_DAYS ||
    !Number.isInteger(expectedReads) || expectedReads < 0 || expectedReads > MAX_EXPECTED_READS
  ) {
    return res.status(400).json({
      error: "bad_request",
      message:
        "Invalid input: size 1 byte to 100 MB, retentionDays 1 to 3650, expectedReads 0 to 1,000,000",
    });
  }

  let placement;
  try {
    placement = await recommendPlacement({ sizeBytes, retentionDays, expectedReads });
  } catch (error) {
    console.error("Placement failed:", error);
    return res.status(502).json({
      error: "placement_failed",
      message: "Could not choose a storage provider",
    });
  }
  const provider = storageTarget(placement.provider);
  const { estimatedCostUsd } = placement;

  const fileId = randomUUID();
  const objectKey = `${userId}/${fileId}`;
  const expiresAt = new Date(Date.now() + retentionDays * 86_400_000).toISOString();

  // Presign first: it is local, and a failure here must not leave DB rows behind.
  let upload;
  try {
    upload = await presignUpload(provider, objectKey, sizeBytes);
  } catch (error) {
    console.error("Presign failed:", error instanceof Error ? error.message : "unknown");
    return res.status(500).json({
      error: "storage_error",
      message: "Could not prepare the upload",
    });
  }

  const { error: fileErr } = await admin.from("files").insert({
    id: fileId,
    owner_id: userId,
    encrypted_name: encryptedName,
    size_bytes: sizeBytes,
    provider,
    object_key: objectKey,
    status: "pending",
    retention_days: retentionDays,
    expected_reads: expectedReads,
    estimated_cost: estimatedCostUsd,
    expires_at: expiresAt,
  });
  if (fileErr) {
    console.error("files insert failed:", fileErr.code);
    return res.status(500).json({ error: "db_error", message: "Could not create the file record" });
  }

  const { error: keyErr } = await admin.from("file_keys").insert({
    file_id: fileId,
    wrapped_key: wrappedKey,
    iv,
  });
  if (keyErr) {
    console.error("file_keys insert failed:", keyErr.code);
    // Don't leave an orphan file row behind
    const { error: cleanupErr } = await admin.from("files").delete().eq("id", fileId);
    if (cleanupErr) console.error("orphan cleanup failed:", fileId, cleanupErr.code);
    return res.status(500).json({ error: "db_error", message: "Could not store the file key" });
  }

  return res.status(200).json({
    fileId,
    provider,
    estimatedCostUsd,
    uploadUrl: upload.uploadUrl,
    uploadHeaders: upload.uploadHeaders,
    expiresAt,
  });
}