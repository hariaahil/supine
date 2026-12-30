"use client";

import { useCallback, useEffect, useState } from "react";
import { createFrameForgeAuthClient } from "@/lib/neon-auth-client";

type AccountUser = {
  id: string;
  name: string;
  email: string;
};

type Wallet = {
  balance: number;
  lifetimeEarned: number;
  lifetimeSpent: number;
};

type WalletResponse = {
  wallet: Wallet;
};

export default function AccountPanel() {
  const [user, setUser] = useState<AccountUser | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [awaitingVerification, setAwaitingVerification] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const refreshAccount = useCallback(async () => {
    const authClient = await createFrameForgeAuthClient();
    const { data, error: sessionError } = await authClient.getSession();
    if (sessionError) throw sessionError;

    const currentUser = data?.user as AccountUser | undefined;

    if (!currentUser) {
      setUser(null);
      setBalance(null);
      return;
    }

    // The session cookie contains an opaque session identifier, not a JWT.
    // Ask Managed Better Auth's JWT plugin for the short-lived bearer token.
    const tokenResponse = await fetch("/api/auth/token", {
      credentials: "include",
      cache: "no-store",
    });
    const tokenData = (await tokenResponse.json()) as { token?: string };
    const token = tokenData.token;
    if (!tokenResponse.ok || typeof token !== "string" || token.length === 0) {
      setUser(currentUser);
      setBalance(null);
      throw new Error("Could not obtain a secure cloud session token. Please sign in again.");
    }

    setUser(currentUser);
    const response = await fetch("/api/credits", {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    const result = (await response.json()) as WalletResponse & { error?: string };
    if (!response.ok) {
      setBalance(null);
      throw new Error(result.error ?? "Could not load your credit wallet.");
    }
    setBalance(result.wallet.balance);
  }, []);

  useEffect(() => {
    let active = true;
    // Initial asynchronous session hydration intentionally updates the account UI after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refreshAccount().catch((reason: unknown) => {
      if (active) {
        setError(reason instanceof Error ? reason.message : "Could not load your account.");
      }
    });
    return () => {
      active = false;
    };
  }, [refreshAccount]);

  async function submitAuth(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const authClient = await createFrameForgeAuthClient();
      if (awaitingVerification) {
        const result = await authClient.emailOtp.verifyEmail({ email, otp });
        if (result.error) throw result.error;
        setAwaitingVerification(false);
        setOtp("");
        setMessage("Email verified. Your account is ready.");
        await refreshAccount();
      } else if (mode === "sign-up") {
        const result = await authClient.signUp.email({ email, name, password });
        if (result.error) throw result.error;
        setAwaitingVerification(true);
        setMessage("A verification code was sent to your email. Enter it here to activate your account and receive 5,000 Free Cloud credits.");
      } else {
        const result = await authClient.signIn.email({ email, password });
        if (result.error) throw result.error;
        await refreshAccount();
        setMessage("Signed in successfully.");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Authentication failed. Check your details and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      const authClient = await createFrameForgeAuthClient();
      const result = await authClient.signOut();
      if (result.error) throw result.error;
      setUser(null);
      setBalance(null);
      setMessage("Signed out.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Sign-out failed.");
    } finally {
      setBusy(false);
    }
  }

  if (user) {
    return (
      <details className="account-menu">
        <summary className="account-summary">
          <span className="account-avatar">{user.name?.slice(0, 1).toUpperCase() || "F"}</span>
          <span className="account-summary-copy">
            <b>{balance === null ? "Wallet" : `${balance.toLocaleString()} credits`}</b>
            <small>{user.email}</small>
          </span>
          <span className="account-caret">⌄</span>
        </summary>
        <div className="account-popover">
          <b>{user.name || "FrameForge account"}</b>
          <small>{user.email}</small>
          <div className="account-balance">
            <span>FREE CLOUD BALANCE</span>
            <strong>{balance === null ? "Loading…" : balance.toLocaleString()}</strong>
          </div>
          <button type="button" className="account-action" onClick={signOut} disabled={busy}>
            {busy ? "Signing out…" : "Sign out"}
          </button>
          {error && <p className="account-error">{error}</p>}
        </div>
      </details>
    );
  }

  return (
    <details className="account-menu">
      <summary className="account-summary account-summary-guest">
        <span className="account-avatar">F</span>
        <span className="account-summary-copy">
          <b>Sign in</b>
          <small>Free Cloud · 5,000 credits</small>
        </span>
        <span className="account-caret">⌄</span>
      </summary>
      <div className="account-popover account-form-popover">
        <div className="account-mode">
          <button type="button" className={mode === "sign-in" ? "selected" : ""} onClick={() => { setMode("sign-in"); setAwaitingVerification(false); setMessage(""); setError(""); }}>Sign in</button>
          <button type="button" className={mode === "sign-up" ? "selected" : ""} onClick={() => { setMode("sign-up"); setAwaitingVerification(false); setMessage(""); setError(""); }}>Create account</button>
        </div>
        <form className="account-form" onSubmit={submitAuth}>
          {mode === "sign-up" && !awaitingVerification && (
            <label>
              Name
              <input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} />
            </label>
          )}
          <label>
            Email
            <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={254} />
          </label>
          {!awaitingVerification && (
            <label>
              Password
              <input type="password" autoComplete={mode === "sign-up" ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} required minLength={8} maxLength={128} />
            </label>
          )}
          {awaitingVerification && (
            <label>
              Email verification code
              <input inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={(event) => setOtp(event.target.value)} required minLength={6} maxLength={8} />
            </label>
          )}
          <button className="account-action" type="submit" disabled={busy}>
            {busy ? "Please wait…" : awaitingVerification ? "Verify email" : mode === "sign-up" ? "Create account" : "Sign in"}
          </button>
        </form>
        {message && <p className="account-message">{message}</p>}
        {error && <p className="account-error">{error}</p>}
      </div>
    </details>
  );
}
