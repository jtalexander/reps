import Link from "next/link";
import { redirect } from "next/navigation";
import { emailConfigured } from "@/lib/email";
import { requestReset } from "@/shared/accounts/server";

export const metadata = { title: "Forgot your password" };

async function send(fd: FormData) {
  "use server";
  await requestReset(String(fd.get("login") ?? "").slice(0, 254));
  redirect("/forgot?sent=1");
}

/** Start a password reset. The answer is the same whether or not the account exists. */
export default async function Forgot({ searchParams }: PageProps<"/forgot">) {
  const { sent } = await searchParams;
  const canEmail = emailConfigured();
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col gap-5 px-4 py-12">
      <h1 className="text-4xl">Forgot your password</h1>
      <p className="card p-4 text-sm">
        <b>Players:</b> the quickest fix is your coach. They can give you a new password from the roster.
      </p>
      {!canEmail ? (
        <p className="text-sm text-muted">Reset emails aren&apos;t turned on yet. Coaches: ask your head coach or RepWon for help.</p>
      ) : sent ? (
        <p className="rounded-lg bg-ok-bg px-3 py-2 text-sm text-ok">
          If that account exists, a reset link is on its way. A player&apos;s link goes to the parent or guardian email on the account. It works for an hour.
        </p>
      ) : (
        <form action={send} className="flex flex-col gap-4">
          <div>
            <label className="label" htmlFor="login">
              Email or username
            </label>
            <input id="login" name="login" className="input" autoCapitalize="none" spellCheck={false} autoComplete="username" required />
            <p className="mt-1 text-xs text-muted">A player&apos;s reset link is sent to their parent or guardian.</p>
          </div>
          <button className="btn btn-primary">Send reset link</button>
        </form>
      )}
      <Link href="/sign-in" className="text-sm text-muted underline">
        Back to sign in
      </Link>
    </main>
  );
}
