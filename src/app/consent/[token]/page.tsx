import { redirect } from "next/navigation";
import { audit } from "@/shared/access/audit";
import { text } from "@/prospect/forms";
import { GROUPS, GROUP_LABEL } from "@/prospect/publish";
import { consentByToken, grantConsentByToken, revokeConsentByToken } from "@/prospect/server/profiles";

export const metadata = { title: "Consent to publish a player profile", robots: { index: false, follow: false } };

async function give(token: string, fd: FormData) {
  "use server";
  const found = await consentByToken(token);
  const name = text(fd, "guardianName");
  if (!found || fd.get("agree") !== "on" || !(await grantConsentByToken(token, name))) redirect(`/consent/${token}?e=1`);
  await audit(found.consent.teamId, { id: null, name: `${name} (parent or guardian)` }, "prospect.consent_given", { playerId: found.consent.playerId });
  redirect(`/consent/${token}`);
}

async function withdraw(token: string) {
  "use server";
  const found = await consentByToken(token);
  if (found && (await revokeConsentByToken(token))) await audit(found.consent.teamId, { id: null, name: `${found.consent.guardianName || "Parent or guardian"} (parent or guardian)` }, "prospect.consent_withdrawn", { playerId: found.consent.playerId });
  redirect(`/consent/${token}`);
}

/**
 * Where a parent or guardian answers a coach's request. It says plainly what
 * could be published and what never is, and the same link withdraws consent.
 */
export default async function Consent({ params, searchParams }: PageProps<"/consent/[token]">) {
  const { token } = await params;
  const { e } = await searchParams;
  const found = await consentByToken(token);
  if (!found)
    return (
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-3 px-4 py-10">
        <h1 className="text-4xl">This link doesn&rsquo;t work</h1>
        <p className="text-sm text-muted">Ask your child&rsquo;s coach to send a new one.</p>
      </main>
    );
  const { consent, playerName, teamName } = found;
  const school = found.school || teamName;
  const state = consent.revokedAt ? "withdrawn" : consent.grantedAt ? "given" : "asked";
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-4 py-8 text-sm leading-relaxed">
      <div>
        <p className="eyebrow">{school}</p>
        <h1 className="mt-1 text-4xl">A recruiting profile for {playerName}</h1>
      </div>
      {state === "given" && <p className="rounded-lg bg-ok-bg px-3 py-2 text-ok">You gave consent as {consent.guardianName}. The coaching staff can now publish {playerName}&rsquo;s profile. You can withdraw below at any time.</p>}
      {state === "withdrawn" && <p className="rounded-lg bg-bad-bg px-3 py-2 text-bad">Consent was withdrawn and the profile has been taken down. To publish again, ask the coach for a new link.</p>}
      <p>
        {consent.requestedByName || "A coach"} at {school} would like to publish a profile of {playerName} for college recruiters, on a page the program links from its own website. Your child is a minor, so <b>nothing is published unless you agree</b>.
      </p>
      <section className="card flex flex-col gap-2 p-4">
        <h2 className="text-2xl">What could be published</h2>
        <ul className="list-inside list-disc">
          <li>Name, position, jersey number, graduation year, height and weight, and a short note from the coaching staff.</li>
          {GROUPS.map((g) => (
            <li key={g}>
              {GROUP_LABEL[g]}
              {g === "measurables" ? ", with how they have improved and who reported or verified each one" : g === "grades" ? ": how the player scores on quizzes about the team's playbook and standard football concepts" : ": links to video on Hudl"}.
            </li>
          ))}
        </ul>
        <p className="text-muted">The coaching staff switch each of these on separately and can publish less than this, never more.</p>
      </section>
      <section className="card flex flex-col gap-2 p-4">
        <h2 className="text-2xl">What is never published</h2>
        <ul className="list-inside list-disc">
          <li>Phone numbers, email addresses or any way to contact your child directly. Recruiters go through the coaching staff.</li>
          <li>Date of birth or home address. RepWon doesn&rsquo;t collect either.</li>
          <li>Your name or your email address.</li>
          <li>Photos, messages, or individual quiz answers.</li>
        </ul>
        <p className="text-muted">The profile page asks search engines not to list it.</p>
      </section>
      {state === "asked" && (
        <form action={give.bind(null, token)} className="card flex flex-col gap-3 border-brand p-4">
          <h2 className="text-2xl">Your answer</h2>
          <label className="flex flex-col gap-1">
            <span className="label">Your full name</span>
            <input name="guardianName" minLength={3} maxLength={80} autoComplete="name" className="input" required />
          </label>
          <label className="flex items-start gap-3">
            <input type="checkbox" name="agree" className="mt-1 size-5" required />
            <span>
              I am {playerName}&rsquo;s parent or legal guardian, and I agree that {school} may publish the profile described above.
            </span>
          </label>
          {e && <p className="rounded-lg bg-bad-bg px-3 py-2 text-bad">Type your full name and tick the box to give consent.</p>}
          <button className="btn btn-primary min-h-12 self-start">I give my consent</button>
          <p className="text-muted">If you don&rsquo;t agree, simply close this page. Nothing is published.</p>
        </form>
      )}
      {state === "given" && (
        <form action={withdraw.bind(null, token)} className="card flex flex-col gap-3 p-4">
          <h2 className="text-2xl">Changed your mind?</h2>
          <p>Withdrawing takes the profile down immediately. Keep this link: it is how you withdraw.</p>
          <button className="btn btn-ghost self-start">Withdraw my consent</button>
        </form>
      )}
    </main>
  );
}
