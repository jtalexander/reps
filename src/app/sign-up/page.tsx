import { AuthForm } from "../sign-in/auth-form";

export const metadata = { title: "Create an account" };

export default async function SignUp({ searchParams }: PageProps<"/sign-up">) {
  const { next } = await searchParams;
  // a trainer arrives from a coach's invite and makes the same kind of account
  const trainer = typeof next === "string" && next.startsWith("/trainer/join/");
  return (
    <main className="mx-auto w-full max-w-sm flex-1 px-4 py-12">
      <h1 className="mb-6 text-4xl">{trainer ? "Create a trainer account" : "Create a coach account"}</h1>
      <AuthForm mode="sign-up" next={typeof next === "string" ? next : undefined} who={trainer ? "trainer" : "coach"} />
    </main>
  );
}
