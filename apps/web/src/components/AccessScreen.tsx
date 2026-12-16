import { useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, LockKeyhole, LogOut } from "lucide-react";
import { auth } from "../lib/auth";

export function AccessLayout({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <main className="locked-page">
      <a className="locked-brand" href="/" aria-label="OmniStore home">
        <span className="brand-mark" aria-hidden="true" />
        OmniStore
      </a>
      <section
        className="locked-card access-card"
        aria-labelledby="access-heading"
      >
        <span className="locked-icon">
          <LockKeyhole size={30} strokeWidth={1.6} />
        </span>
        <p className="access-kicker">Your space. Your key.</p>
        <h1 id="access-heading">{title}</h1>
        <p>{description}</p>
        {children}
      </section>
    </main>
  );
}

export function ConfigurationScreen() {
  return (
    <AccessLayout
      title="Connect your workspace"
      description="OmniStore needs its Supabase connection before you can sign in."
    >
      <p className="access-notice">
        Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to apps/web/.env.local,
        then restart the frontend. Use the public anon or publishable key.
      </p>
      <a
        className="button button-secondary full-width"
        href="https://github.com/ahmed-rehan-34/OmniStore#run-locally"
        target="_blank"
        rel="noreferrer"
      >
        Setup instructions
        <ArrowRight size={16} />
      </a>
    </AccessLayout>
  );
}

export function SignInScreen() {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!auth || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result =
        mode === "signin"
          ? await auth.auth.signInWithPassword({
              email: email.trim(),
              password,
            })
          : await auth.auth.signUp({ email: email.trim(), password });
      setPassword("");
      if (result.error) {
        setError(
          mode === "signin"
            ? "Could not sign in. Check your email and password, and confirm your email if needed."
            : "Could not create this account. Check your details or try signing in.",
        );
      } else if (!result.data.session) {
        setNotice(
          "Check your email to confirm your account, then return here and sign in.",
        );
        setMode("signin");
      }
    } catch {
      setError(
        "Cannot reach the sign-in service. Check your connection and try again.",
      );
    } finally {
      setPassword("");
      setBusy(false);
    }
  }
  return (
    <AccessLayout
      title={
        mode === "signin" ? "Welcome to your vault" : "Make room for your files"
      }
      description="Sign in to your account. You'll unlock your files with a separate vault passphrase."
    >
      <form className="access-form" onSubmit={submit}>
        <fieldset disabled={busy}>
          <label>
            Email address
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            Account password
            <input
              type="password"
              autoComplete={
                mode === "signin" ? "current-password" : "new-password"
              }
              minLength={mode === "signup" ? 12 : undefined}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {notice && (
            <p className="access-notice" role="status">
              {notice}
            </p>
          )}
          <button className="button button-primary full-width" type="submit">
            {busy
              ? "Please wait..."
              : mode === "signin"
                ? "Sign in"
                : "Create account"}
            <ArrowRight size={16} />
          </button>
        </fieldset>
      </form>
      <button
        className="text-action access-switch"
        type="button"
        disabled={busy}
        onClick={() => {
          setMode(mode === "signin" ? "signup" : "signin");
          setError("");
          setNotice("");
          setPassword("");
        }}
      >
        {mode === "signin"
          ? "New here? Create an account"
          : "Already have an account? Sign in"}
      </button>
    </AccessLayout>
  );
}

export function VaultPassphraseScreen({
  creating,
  busy,
  error,
  onSubmit,
  onSignOut,
}: {
  creating: boolean;
  busy: boolean;
  error: string;
  onSubmit: (passphrase: string) => Promise<void>;
  onSignOut: () => void;
}) {
  const [passphrase, setPassphrase] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [localError, setLocalError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (creating && passphrase !== confirmation) {
      setLocalError("The passphrases do not match.");
      return;
    }
    setLocalError("");
    const secret = passphrase;
    setPassphrase("");
    setConfirmation("");
    await onSubmit(secret);
  }
  return (
    <AccessLayout
      title={creating ? "Set up your private vault" : "Your vault is locked"}
      description={
        creating
          ? "Choose a separate passphrase to protect your encryption key. It stays in your browser."
          : "Enter your vault passphrase to unlock your files on this device."
      }
    >
      <form className="access-form" onSubmit={submit}>
        <fieldset disabled={busy}>
          <label>
            Vault passphrase
            <input
              type="password"
              autoComplete={creating ? "new-password" : "current-password"}
              minLength={creating ? 12 : undefined}
              required
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
            />
          </label>
          {creating && (
            <>
              <label>
                Confirm passphrase
                <input
                  type="password"
                  autoComplete="new-password"
                  required
                  value={confirmation}
                  onChange={(e) => setConfirmation(e.target.value)}
                />
              </label>
              <label className="access-checkbox">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  onChange={(e) => setAcknowledged(e.target.checked)}
                  required
                />
                <span>
                  I have saved this passphrase. Losing it means losing access to
                  my files.
                </span>
              </label>
            </>
          )}
          {(localError || error) && (
            <p className="form-error" role="alert">
              {localError || error}
            </p>
          )}
          <button
            className="button button-primary full-width"
            type="submit"
            disabled={creating && !acknowledged}
          >
            {busy ? "Unlocking..." : creating ? "Create vault" : "Unlock vault"}
            <ArrowRight size={16} />
          </button>
        </fieldset>
      </form>
      <button
        className="text-action access-switch"
        type="button"
        onClick={onSignOut}
      >
        <LogOut size={15} />
        Sign out
      </button>
    </AccessLayout>
  );
}
