import { createClient } from "@supabase/supabase-js";
import type { VercelRequest, VercelResponse } from "@vercel/node";

const url = process.env.SUPABASE_URL!;
const secretKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

// Backend-only client. Bypasses RLS, so always check ownership in code.
export const admin = createClient(url, secretKey, {
  auth: { persistSession: false },
});

// Verifies the Bearer token. Returns the user id, or sends 401 and returns null.
export async function requireUser(
  req: VercelRequest,
  res: VercelResponse
): Promise<string | null> {
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) {
    res.status(401).json({ error: "unauthorized", message: "Missing token" });
    return null;
  }
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) {
    res.status(401).json({ error: "unauthorized", message: "Invalid token" });
    return null;
  }
  return data.user.id;
}