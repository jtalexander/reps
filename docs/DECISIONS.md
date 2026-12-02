# Decisions

Rulings made while building v1 (2026-11-17). Source brief: Jeremy's "Football Playbook Quiz App" build prompt.

## Product

- **Standalone app, not part of Chalk.** Jeremy, 2026-11-17: "separate from Chalk. We may add it in later." No shared code or database. Low-level PDF rendering ideas were borrowed; nothing imports Chalk. The Hawks and Spartans PDFs in `../chalk/reference/` are used as test fixtures only.
- **Everyone has an account** (Jeremy, 2026-11-28; replaces "players join with team code + name, no account"). One sign-in system (Better Auth `users`) for coaches, players and trainers across Install, Breakdown and Prospect; what an account can do comes from what it is linked to (`team_coaches`, a roster spot via `players.user_id`, later a trainer's grants). Code in `src/shared/accounts/`.
  - **Players sign in with a username and password and give a parent or guardian's email, never their own** (Jeremy's pick). Youth teams include kids under 13, and collecting a child's own email needs verifiable parental consent (COPPA). The account's `email` column holds a placeholder at `players.repwon.invalid` that nothing can be delivered to. The guardian is told when the account is made and receives password resets.
  - **A player claims the roster spot the coach made, with their own invite link** (Jeremy, 2026-12-02; replaces the team join code and picking a name). Each spot gets a link (`/i/<code>`, `player_invites`) that works once, for that spot only, for 30 days; the coach copies or shares it from the Roster, makes a new one (the old stops working) or cancels it, and each row shows Not invited, Invited or Has an account. Nobody can claim a teammate's name. No printed slips. A player who already has an account adds the team by opening the link signed in. A coach with `roster.manage` can take the account off a spot (the wrong kid claimed it) or set a new password and read it out. One account can hold a spot on several teams, one per team.
  - **Hard switch** (Jeremy's pick): the old join cookie stopped working when accounts shipped. Every player makes an account before using anything, Install included.
  - **One account follows the player from team to team** (Jeremy, 2026-12-02): youth to high school, or a transfer, is the new coach's invite link opened while signed in. Each team keeps its own roster spot and sees only its own data; the team left keeps its history. A parent email already on a player account gets "sign in instead" on the invite page, with a box for a brother or sister; a username reminder by email comes once email is set up.
  - **Class year:** the roster stores it per spot. A new team's blank class year takes the player's year from their other teams when they claim the spot. A reclass is a coach edit on that team's Roster, or the player changes it under My account: that changes every team they're on now, never a team they've left, so history stays as it was.
  - **Programs** (Jeremy, 2026-12-02): every team belongs to a program (`programs`, `teams.program_id`); a single team is a program of one and never sees levels. The head coach or an admin adds a team in Settings (name it JV Blue; the first time, rename this one Varsity); they become its head coach, and it starts with this team's terminology, naming rules, route tree, blocking, formations, preferences, AI access, products and role permissions, not its plays. One roster: a kid on two teams has a spot on each joined by `players.person_id`; name and class year are kept the same on all of them, jersey and positions are per team (copied from their other team when ticked). Ticking needs `roster.manage` on the team being changed. One invite link per kid covers the whole program; claiming one spot claims all of them, and "Not their account" takes all of them back. Phased: #8 roster and roles, #9 the program playbook, #10 the program schedule.
  - **Program playbook, planned for #9** (Jeremy, 2026-12-02): each team keeps its own linked copy of the Varsity plays it ticks (or all of them), with the same call and wristband number. Varsity's changes flow to copies a level hasn't changed; a copy the level changed becomes "JV's version", and a later Varsity change offers "keep yours or take theirs", never an overwrite. The program head coach sets each team to Locked (pick plays only), Adjustable (may make their own version) or Open (may also add their own plays). Approval and quizzes stay per team.
  - **Big programs** (Jeremy, 2026-12-02; Texas programs bring in 150 freshmen a year): the Roster is a compact list with search and filters (grade, position, account, other team), opening a player to edit; bulk actions on ticked players (invite links, put on or take off another team, remove); "Download invite links (CSV)" for the school's own texting or email tool, logged, storing nothing new; the season step ticks or unticks a whole grade; a paste or file reads up to 500 players and says how many were left out.
  - **Parent email on the roster** (Jeremy, 2026-12-02): a coach enters it per player or it comes from the school's file (only a column headed Parent or Guardian email; a plain Email column may be the player's own and is skipped). Only roster managers see it. A kid can't set or change it, so a kid can't send consent to a made-up address: with a roster parent email the invite page doesn't ask and the account takes it; without one the kid types one, which the Roster shows as typed by the player with a Confirm button, and consent never uses it. A coach's change updates the account (password resets) and the kid's other teams in the program. Parents changing it themselves waits for email (Resend stays off for now, to save cost): it must be confirmed from the current address.
  - **Open (ask Jeremy 2026-12-02):** how the Prospect story (profile, measurables, highlights) follows a player across teams with parent consent. Today it belongs to one team's spot.
  - **Player accounts can't coach.** `users.kind = 'player'` is set only by the server; `requireUser` sends a player to Study and `joinAsCoach` refuses them. Deleting a player deletes the account once it holds no other roster spot.
  - The team join code is gone from every page (`teams.join_code` and `join_code_version` stay in the table, unused, and the dev scripts still find the demo team by it). Access is taken away on the Roster.
- **Coaches sign in with email + password** (Better Auth). Password reset by emailed link (`/forgot`, `/reset`) works once `RESEND_API_KEY` and `EMAIL_FROM` are set. Magic links and Google can be added when an OAuth client exists.
- **Working name "Reps".** Change it in `src/app/layout.tsx` and `src/lib/auth.ts`.

## The play model

- One JSON document per play (`plays.data`, validated by `PlayDataSchema`), with denormalized columns (`name`, `play_type`, `concept_key`, `status`, `qb_ready`) for lists and filters.
- `"unknown"` vs `null`: unknown = not read / not sure (shows on the checklist); null = not applicable.
- The spec's schema had no coordinates; redrawing needs them. Players carry `x, y` in yards from the ball. Routes carry a name + depth and, when the card's drawing is not a standard shape, the drawn `path`. Changing a route's name or break in review clears the drawn path so the route tree redraws it.
- `option_details.decisions` (reaction → give/keep/pitch/throw) was added beyond the spec: the decision quiz needs a machine-checkable answer, not just prose rules. Library concepts fill it; the coach confirms.
- `concept_key` lives on the play (not only in pass details) so run and option concepts link too.

## AI extraction

- Model: `ANTHROPIC_MODEL`, default `claude-opus-5-5`, effort high, structured output via zod (`messages.parse`), up to 3 attempts; refusals and truncation are reported as failures the coach fills in by hand.
- The model locates players and paths in **pixels**; `calibrate.ts` converts to yards (blue line of scrimmage + 5-yard lines; falls back to offensive-line spacing, then crop width).
- **OCR fallback = Claude reading the image.** The PDF text layer is passed when present (Hudl prints often have none — titles are outlines); otherwise the prompt tells the model to read text from the image. No separate OCR engine.
- The model is told to fill reads only from text printed on the card. Standard reads come from the concept library and are marked `suggested`.
- Extraction runs one play per server action, 4 at a time from the coach's browser, so no single request runs long and progress is visible. **Risk on Netlify:** a slow read can exceed the synchronous function timeout; if that shows up in production, move `extractPlayRow` to a Netlify background function and poll.
- **Box detection:** bordered frames (pairs of long vertical borders + top edge, title above joins the box) first; XY-cut on whitespace gutters as a fallback; coach can drag/resize/add/delete boxes or apply a 1/2/4/6/8 grid.

## Review and approval

- **Approval requires every requirement for the play type** (the spec's QB-ready gate, applied to approval itself), so a quiz can never draw on an incomplete play. "QB-ready" = an approved pass/play-action/screen/RPO/option play.
- Level rules: youth 1 read per pass play; middle school 2; high school 2 + best throw vs at least 2 coverages.
- Approving confirms all `suggested` values. Team concept edits flow into plays' `from_concept` fields even after approval (the coach changed the concept knowingly); fields the coach typed on a play are never overwritten.

## Quizzes

- Every question is generated from approved play data; distractors come from other approved plays and the route tree. Every answer carries an explanation drawn from the play (route description, the player's progression step, coverage reasoning, rules, coaching points addressed to that player).
- Grading is server-side; the client gets questions without answers, and diagrams with the hidden assignment, names and reads stripped.
- QB "what's your job" questions are skipped unless the QB carries it or runs a route (fakes/meshes are covered by the read questions).
- Spaced repetition: Leitner boxes per (player, play, quiz type), intervals 0/1/2/4/8/16 days; a miss comes back in 10 minutes.
- Flip: when the team allows it, ~30% of assignment/presnap diagrams are mirrored and the prompt says "(flipped)". Formation ID is never flipped (names often encode the side).
- Speed round: assignment questions, no diagram, 5 s (8 s youth); a timeout counts as a miss.

## Prospect (player profiles, development, recruiting visibility)

Jeremy's brief, 2026-11-28. Prospect is its own module (`src/prospect/`, tables `prospect_*`) sharing teams, the roster, accounts and roles with Install and Breakdown. It imports only `@/shared` and itself (ESLint enforces it); Install never imports Prospect.

- **Nothing is public by default.** A profile is public only when the team's public page is on, the player is on the roster, a parent or guardian's consent is on record and not withdrawn, and a coach published it. Each group (measurables, quiz grades, highlights) then has its own switch. `src/prospect/publish.ts` is the one place that decides, and every public read goes through it, so a flag set by mistake still shows nothing without consent.
- **The public shape has no field for contact details, a date of birth or an address**, and Prospect stores none of them. Recruiters reach a player through the coaching staff.
- **Consent is recorded two ways**, both with who and when: the guardian gives it themselves through a private link (`/consent/[token]`), or a coach records that they hold a signed form. Rows in `prospect_consents` are kept, not overwritten. Withdrawing (by a coach, or by the guardian through the same link) takes the profile down in the same transaction. The guardian email on a player's account is not verified, so the link is also shown to the coach to send by hand.
- **Full names live only on the Prospect profile** (`display_name`). The roster keeps first name and last initial.
- **Public pages** are `/p/[slug]` (the team's players page) and `/p/[slug]/[token]` (one player; the token is unguessable). They are themed with the school's two colors by overriding the app's CSS variables (`src/prospect/theme.ts`, text colors chosen for contrast), may be embedded anywhere (`frame-ancestors *`: there is nothing to click-jack), and always ask search engines not to index them.
- **Measurables are data.** `prospect_metrics` rows per team, seeded from a preset per sport (`src/prospect/metrics.ts`); a team can add or retire its own. Positions are already free text on the roster; concepts come from the Football basics library. Nothing football-specific is a constant in Prospect's logic.
- **Every number carries who reported it** (`player`, `staff`, `trainer`) and, when a trainer measured it, who verified it and when. Self-reported numbers may be shown, always labeled. Results can be deleted with their workout but not edited, so a verification can never outlive the number it was given to.
- **Trainers are never coaches.** A grant (`prospect_trainer_grants`) gives one account access to one player's strength and/or speed data, with separate rights to log and to verify, an optional end date, and a one-use invite link. Every trainer action looks the grant up by its id and the signed-in account, then checks the category of the data.
- **Quiz grades come from Install through `src/shared/grades`**: "playbook" is play quizzes plus lessons on the team's own topics; "concepts" is the shared library (`topics.library_key`). A grade is shown only after 10 answered questions.
- **Highlights are links to hudl.com only.** Nothing is fetched or embedded.
- **Staff permissions:** `prospect.edit` (profiles, plans, workouts, highlights, camps, measurables; assistants have it) and `prospect.publish` (consent, publishing, the public page, trainers; coordinators and above).
- Not built: profile photos, a guardian account, a recruiter contact form, Hudl API, indexing public pages, editing a plan after it is written (pause, delete and rewrite).

## Not built yet

- Drawing a route on a blank field as a quiz answer (the spec's "tap the correct route on a blank diagram"): v1 uses multiple choice and "name this route shape".
- Dragging players / redrawing paths in review (positions come from the model; routes redraw from the route tree).
- Email/OAuth sign-in for coaches, inviting a second coach to a team.
