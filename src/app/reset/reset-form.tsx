"use client";
import Link from "next/link";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { PASSWORD_MIN } from "@/shared/accounts/rules";

export function ResetForm({ token }: { token: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setState("busy");
    setError(null);
    const newPassword = String(new FormData(e.currentTarget).get("password"));
    const res = await authClient.resetPassword({ newPassword, token });
    if (res.error) {
      setError("That link has expired or was already used. Ask for a new one.");
      setState("idle");
      return;
    }
    setState("done");
  }

  if (state === "done")
    return (
      <div className="flex flex-col gap-3">
        <p className="rounded-lg bg-ok-bg px-3 py-2 text-sm text-ok">Password changed. Every device was signed out.</p>
        <Link href="/sign-in" className="btn btn-primary self-start">
          Sign in
        </Link>
      </div>
    );
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div>
        <label className="label" htmlFor="password">
          New password <span className="normal-case">({PASSWORD_MIN}+ characters)</span>
        </label>
        <input id="password" name="password" type="password" minLength={PASSWORD_MIN} className="input" autoComplete="new-password" required />
      </div>
      {error && <p className="rounded-lg bg-bad-bg px-3 py-2 text-sm text-bad">{error}</p>}
      <button className="btn btn-primary" disabled={state === "busy"}>
        {state === "busy" ? "One moment…" : "Save password"}
      </button>
    </form>
  );
}
