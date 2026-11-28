import Link from "next/link";

export const metadata = { title: "Privacy" };

/** What Reps keeps about players, in plain words for players and parents. */
export default function Privacy() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4 px-4 py-8 text-sm leading-relaxed">
      <Link href="/" className="text-muted underline">
        Reps
      </Link>
      <h1 className="text-4xl">Privacy for players and parents</h1>
      <p>Reps helps a football team learn its playbook. Your coach sets up the team and approves everything you study.</p>
      <h2 className="text-2xl">What Reps keeps about a player</h2>
      <ul className="list-inside list-disc">
        <li>The name and positions your coach enters (first name and last initial is enough), and a jersey number if your coach adds one.</li>
        <li>Your answers to quiz questions, how long they took, and when each question comes back for review.</li>
        <li>Which lessons you&apos;ve read, questions you ask about the playbook, and questions you flag as wrong.</li>
        <li>How long you spend in each part of the app.</li>
        <li>Messages you send your coaches or your position group, if your team uses messages.</li>
        <li>Your account: the username you pick and your password (stored scrambled, so nobody can read it, us included).</li>
        <li>A parent or guardian&apos;s email address. We tell them when the account is made, a password reset goes there, and a coach&apos;s request for consent to a recruiting profile goes there. It isn&apos;t used for anything else.</li>
      </ul>
      <p>
        Players never give an email address, birthday, phone number, home address or photo of their own. You join with your team&apos;s code, pick your name from your
        coach&apos;s roster, and make your account. After that the name is yours: nobody else on the team can sign in as you.
      </p>
      <h2 className="text-2xl">Who sees it</h2>
      <p>Only your team&apos;s coaches. Other teams never see your name or answers. Reps doesn&apos;t sell data or show ads.</p>
      <p>
        Messages are never private between one coach and one player: every coach on your team who answers messages can read all of them, and the people in your position
        group can read that group&apos;s thread. Messages are kept, not deleted, so there is always a record. A coach can hide a message from players.
      </p>
      <p>
        When you type an answer in your own words or ask the playbook a question, the text is sent to Anthropic&apos;s Claude AI to grade or answer it. Your name isn&apos;t
        sent with it.
      </p>
      <h2 className="text-2xl">Recruiting profiles (RepWon Prospect)</h2>
      <p>If your school uses RepWon Prospect, the coaching staff can also keep a profile for recruiters and a training plan for each player:</p>
      <ul className="list-inside list-disc">
        <li>The name to show recruiters, graduation year, height and weight, and a short note from the staff.</li>
        <li>Strength and speed plans, the workouts logged by the player, the staff or a trainer, and who reported or verified each number.</li>
        <li>Links to highlight video on Hudl.</li>
      </ul>
      <p>
        <b>Nothing in a profile is public unless a parent or guardian consents.</b> The staff then choose what to show, with a separate switch for strength and speed
        numbers, quiz grades and highlight links. A parent or guardian can withdraw consent at any time with the same link they used to give it, and the profile comes
        down at once.
      </p>
      <p>
        A public profile never shows a phone number, an email address, a date of birth or a home address, and RepWon doesn&apos;t collect a date of birth or address at
        all. Profile pages ask search engines not to list them.
      </p>
      <p>
        The staff can give an outside trainer access to one player&apos;s strength or speed data so they can log workouts and verify numbers. A trainer sees only that
        player and only that data, and the staff can end it at any time.
      </p>
      <h2 className="text-2xl">Deleting it</h2>
      <p>Your coach can delete a player, everything about them and their account at any time. Ask your coach, or have a parent ask.</p>
    </main>
  );
}
