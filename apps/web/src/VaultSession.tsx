import { useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import type { VaultRecord } from "shared";
import { AccessLayout, VaultPassphraseScreen } from "./components/AccessScreen";
import { ApiError, errorMessage, type VaultApi } from "./lib/api";
import { createVault, unlockVault } from "./lib/crypto";
import { VaultWorkspace } from "./VaultWorkspace";

export function VaultSession({
  session,
  api,
  onSignOut,
}: {
  session: Session;
  api: VaultApi;
  onSignOut: () => void;
}) {
  const [record, setRecord] = useState<VaultRecord | null>();
  const [key, setKey] = useState<CryptoKey | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const operations = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    operations.current = controller;
    setError("");
    void api
      .getVault(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setRecord(value);
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        if (failure instanceof ApiError && failure.status === 404)
          setRecord(null);
        else setError(errorMessage(failure));
      });
    return () => {
      controller.abort();
      operations.current?.abort();
    };
  }, [api, attempt]);

  useEffect(() => {
    if (!key) return;
    const lock = () => setKey(null);
    let timer = window.setTimeout(lock, 15 * 60_000);
    const reset = () => {
      clearTimeout(timer);
      timer = window.setTimeout(lock, 15 * 60_000);
    };
    window.addEventListener("pointerdown", reset);
    window.addEventListener("keydown", reset);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", reset);
      window.removeEventListener("keydown", reset);
    };
  }, [key]);

  function signOut() {
    operations.current?.abort();
    setKey(null);
    onSignOut();
  }
  async function unlock(passphrase: string) {
    if (busy || record === undefined) return;
    const controller = new AbortController();
    operations.current?.abort();
    operations.current = controller;
    setBusy(true);
    setError("");
    try {
      let unlocked: CryptoKey;
      if (record === null) {
        const created = await createVault(passphrase);
        controller.signal.throwIfAborted();
        const stored = await api.saveVault(created.record, controller.signal);
        if (
          stored.kdfSalt !== created.record.kdfSalt ||
          stored.wrappedVaultKey !== created.record.wrappedVaultKey
        ) {
          throw new Error(
            "The saved vault does not match. Reload before trying again.",
          );
        }
        setRecord(stored);
        unlocked = created.key;
      } else unlocked = await unlockVault(passphrase, record);
      controller.signal.throwIfAborted();
      setKey(unlocked);
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure instanceof ApiError && failure.status === 409) {
        setRecord(undefined);
        setAttempt((value) => value + 1);
      } else setError(errorMessage(failure));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  if (key)
    return (
      <VaultWorkspace
        api={api}
        vaultKey={key}
        userLabel={session.user.email?.split("@")[0] || "Your account"}
        onLock={() => setKey(null)}
        onSignOut={signOut}
      />
    );
  if (record === undefined)
    return (
      <AccessLayout
        title={error ? "Couldn't open your vault" : "Opening your workspace"}
        description={error || "Checking your vault configuration..."}
      >
        {error && (
          <button
            className="button button-primary full-width"
            onClick={() => setAttempt((value) => value + 1)}
          >
            Try again
          </button>
        )}
        <button className="text-action access-switch" onClick={signOut}>
          Sign out
        </button>
      </AccessLayout>
    );
  return (
    <VaultPassphraseScreen
      key={record ? "unlock" : "create"}
      creating={record === null}
      busy={busy}
      error={error}
      onSubmit={unlock}
      onSignOut={signOut}
    />
  );
}
