import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();

function validConfig(): boolean {
  if (!url || !key || key.startsWith("sb_secret_")) return false;
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== "https:" &&
      !(
        parsed.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(parsed.hostname)
      )
    )
      return false;
    if (key.startsWith("eyJ")) {
      const claims: unknown = JSON.parse(
        atob(key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
      );
      if (
        !claims ||
        typeof claims !== "object" ||
        !("role" in claims) ||
        claims.role !== "anon"
      )
        return false;
    } else if (!key.startsWith("sb_publishable_")) return false;
    return true;
  } catch {
    return false;
  }
}

// Sessions and vault keys are deliberately not persisted to browser storage.
export const auth = validConfig()
  ? createClient(url!, key!, {
      auth: {
        persistSession: false,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  : null;
