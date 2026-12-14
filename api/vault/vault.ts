import type { VercelRequest, VercelResponse } from "@vercel/node";
import { admin, requireUser } from "./_lib/supabase";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const userId = await requireUser(req, res);
  if (!userId) return;

  if (req.method === "GET") {
    const { data, error } = await admin
      .from("vaults")
      .select("kdf_salt, wrapped_vault_key")
      .eq("owner_id", userId)
      .maybeSingle();
    if (error) return res.status(500).json({ error: "db_error", message: error.message });
    if (!data) return res.status(404).json({ error: "not_found", message: "No vault yet" });
    return res.status(200).json({
      kdfSalt: data.kdf_salt,
      wrappedVaultKey: data.wrapped_vault_key,
    });
  }

  if (req.method === "PUT") {
    const { kdfSalt, wrappedVaultKey } = req.body ?? {};
    if (typeof kdfSalt !== "string" || typeof wrappedVaultKey !== "string") {
      return res.status(400).json({ error: "bad_request", message: "kdfSalt and wrappedVaultKey required" });
    }
    const { error } = await admin.from("vaults").insert({
      owner_id: userId,
      kdf_salt: kdfSalt,
    wrapped_vault_key: wrappedVaultKey,
    });
    if (error?.code === "23505") {
      return res.status(409).json({ error: "vault_exists", message: "Vault already exists" });
    }
    if (error) return res.status(500).json({ error: "db_error", message: error.message });
      return res.status(201).json({ kdfSalt, wrappedVaultKey });

    }

  return res.status(405).json({ error: "method_not_allowed", message: "Use GET or PUT" });
}