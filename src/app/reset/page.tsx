import Link from "next/link";
import { ResetForm } from "./reset-form";

export const metadata = { title: "Choose a new password" };

/** Where a reset link lands: Better Auth checks the link and sends the token (or an error) here. */
export default async function Reset({ searchParams }: PageProps<"/reset">) {
  const { token, error } = await searchParams;
  const ok = typeof token === "string" && token && !error;
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col gap-5 px-4 py-12">
      <h1 className="text-4xl">Choose a new password</h1>
      {ok ? (
        <ResetForm token={token} />
      ) : (
        <>
          <p className="rounded-lg bg-bad-bg px-3 py-2 text-sm text-bad">That link has expired or was already used.</p>
          <Link href="/forgot" className="btn btn-outline self-start">
            Send a new link
          </Link>
        </>
      )}
    </main>
  );
}
