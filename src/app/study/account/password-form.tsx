"use client";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { PASSWORD_MIN, passwordProblem } from "@/shared/accounts/rules";

/** A player changes their own password: the one they have now (or the one a coach gave them), then a new one twice. */
export function PasswordForm() {
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    const currentPassword = String(fd.get("current"));
    const newPassword = String(fd.get("password"));
    const problem = passwordProblem(newPassword) ?? (newPassword !== String(fd.get("again")) ? "The two new passwords don't match." : null);
    if (problem) return setError(problem);
    setState("busy");
    setError(null);
    // signs out every other device, so a password someone else knew stops working everywhere
    const res = await authClient.changePassword({ currentPassword, newPassword, revokeOtherSessions: true });
    if (res.error) {
      setError(res.error.code === "INVALID_PASSWORD" ? "That isn't your current password. If a coach gave you a new one, use that." : "That didn't work. Try again.");
      setState("idle");
      return;
    }
    form.reset();
    setState("done");
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div>
        <label className="label" htmlFor="current">
          Current password
        </label>
        <input id="current" name="current" type="password" className="input" autoComplete="current-password" required />
        <p className="mt-1 text-xs text-muted">If a coach gave you a new password, type that one here.</p>
      </div>
      <div>
        <label className="label" htmlFor="password">
          New password <span className="normal-case">({PASSWORD_MIN}+ characters)</span>
        </label>
        <input id="password" name="password" type="password" minLength={PASSWORD_MIN} className="input" autoComplete="new-password" required />
      </div>
      <div>
        <label className="label" htmlFor="again">
          New password again
        </label>
        <input id="again" name="again" type="password" minLength={PASSWORD_MIN} className="input" autoComplete="new-password" required />
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-bad-bg px-3 py-2 text-sm text-bad">
          {error}
        </p>
      )}
      {state === "done" && (
        <p role="status" className="rounded-lg bg-ok-bg px-3 py-2 text-sm text-ok">
          Password changed. Any other phone or computer you were signed in on is signed out.
        </p>
      )}
      <button className="btn btn-primary self-start" disabled={state === "busy"}>
        {state === "busy" ? "One moment…" : "Change password"}
      </button>
    </form>
  );
}
