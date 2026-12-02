"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient, safeNext } from "@/lib/auth-client";
import { PASSWORD_MIN, isEmailLogin } from "@/shared/accounts/rules";

/**
 * One sign-in for everyone: coaches and trainers type their email, players
 * their username. Only coaches make an account here; players make theirs
 * from the team's join code, trainers from an invite.
 */
export function AuthForm({ mode, next, who = "coach" }: { mode: "sign-in" | "sign-up"; next?: string; who?: "coach" | "trainer" }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    const login = String(fd.get("login")).trim();
    const password = String(fd.get("password"));
    const res =
      mode === "sign-up"
        ? await authClient.signUp.email({ email: login, password, name: String(fd.get("name") || login.split("@")[0]) })
        : isEmailLogin(login)
          ? await authClient.signIn.email({ email: login, password })
          : await authClient.signIn.username({ username: login, password });
    setBusy(false);
    if (res.error) {
      setError(mode === "sign-in" ? "That sign-in didn't match. Check it and try again." : (res.error.message ?? "That didn't work."));
      return;
    }
    // with nowhere else to go this is /coach, which sends a player on to Study
    router.push(safeNext(next));
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      {mode === "sign-up" && (
        <div>
          <label className="label" htmlFor="name">
            Your name
          </label>
          <input id="name" name="name" className="input" autoComplete="name" required />
        </div>
      )}
      <div>
        <label className="label" htmlFor="login">
          {mode === "sign-in" ? "Email or username" : "Email"}
        </label>
        <input
          id="login"
          name="login"
          type={mode === "sign-in" ? "text" : "email"}
          className="input"
          autoComplete={mode === "sign-in" ? "username" : "email"}
          autoCapitalize="none"
          spellCheck={false}
          required
        />
        {mode === "sign-in" && <p className="mt-1 text-xs text-muted">Coaches use their email. Players use their username.</p>}
      </div>
      <div>
        <label className="label" htmlFor="password">
          Password {mode === "sign-up" && <span className="normal-case">({PASSWORD_MIN}+ characters)</span>}
        </label>
        <input id="password" name="password" type="password" minLength={mode === "sign-up" ? PASSWORD_MIN : undefined} className="input" autoComplete={mode === "sign-in" ? "current-password" : "new-password"} required />
      </div>
      {error && <p className="rounded-lg bg-bad-bg px-3 py-2 text-sm text-bad">{error}</p>}
      <button className="btn btn-primary" disabled={busy}>
        {busy ? "One moment…" : mode === "sign-in" ? "Sign in" : `Create ${who} account`}
      </button>
      {mode === "sign-in" ? (
        <div className="flex flex-col gap-2 text-center text-sm text-muted">
          <p>
            <Link className="font-semibold text-ink underline" href="/forgot">
              Forgot your password?
            </Link>
          </p>
          <p>
            New coach?{" "}
            <Link className="font-semibold text-ink underline" href={`/sign-up${next ? `?next=${encodeURIComponent(next)}` : ""}`}>
              Create an account
            </Link>
          </p>
          <p>
            New player?{" "}
            <Link className="font-semibold text-ink underline" href="/join">
              Join with your team&apos;s code
            </Link>
          </p>
        </div>
      ) : (
        <p className="text-center text-sm text-muted">
          Have an account?{" "}
          <Link className="font-semibold text-ink underline" href="/sign-in">
            Sign in
          </Link>
        </p>
      )}
    </form>
  );
}
