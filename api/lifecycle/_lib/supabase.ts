import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let cachedAdmin: SupabaseClient | null = null;

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

/**
 * Returns a backend-only Supabase client authenticated with the service-role key.
 * Bypasses RLS; only call from trusted Lifecycle handlers.
 */
export function getSupabaseAdmin(): SupabaseClient {
  if (cachedAdmin) {
    return cachedAdmin;
  }

  const url = requireEnv("SUPABASE_URL");
  const secretKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");

  cachedAdmin = createClient(url, secretKey, {
    auth: { persistSession: false },
  });
  return cachedAdmin;
}
