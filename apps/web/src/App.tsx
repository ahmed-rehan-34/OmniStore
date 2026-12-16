import { useCallback, useEffect, useMemo, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { ConfigurationScreen, SignInScreen } from "./components/AccessScreen";
import { auth } from "./lib/auth";
import { createVaultApi } from "./lib/api";
import { VaultSession } from "./VaultSession";

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const signOut = useCallback(() => {
    setSession(null);
    void auth?.auth.signOut({ scope: "local" });
  }, []);
  const api = useMemo(
    () =>
      createVaultApi(async () => {
        const result = await auth?.auth.getSession();
        return result?.data.session?.access_token;
      }, signOut),
    [signOut],
  );
  useEffect(() => {
    const subscription = auth?.auth.onAuthStateChange((_event, next) =>
      setSession(next),
    );
    return () => subscription?.data.subscription.unsubscribe();
  }, []);
  if (!auth) return <ConfigurationScreen />;
  return session ? (
    <VaultSession
      key={session.user.id}
      session={session}
      api={api}
      onSignOut={signOut}
    />
  ) : (
    <SignInScreen />
  );
}
