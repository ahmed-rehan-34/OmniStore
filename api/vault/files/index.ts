import type { VercelRequest, VercelResponse } from "@vercel/node";
import { deleteOwnedFile } from "../_lib/deleteFile";
import { requireUser } from "../_lib/supabase";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "DELETE") {
    res.setHeader("Allow", "DELETE");
    return res
      .status(405)
      .json({ error: "method_not_allowed", message: "Use DELETE" });
  }

  const userId = await requireUser(req, res);
  if (!userId) return;

  const fileId = req.query.fileId;
  if (typeof fileId !== "string" || !UUID_RE.test(fileId)) {
    return res
      .status(400)
      .json({ error: "bad_request", message: "fileId query parameter must be a valid id" });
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