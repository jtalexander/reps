# Decisions

Rulings made while building v1 (2026-11-17). Source brief: Jeremy's "Football Playbook Quiz App" build prompt.

## Product

- **Standalone app, not part of Chalk.** Jeremy, 2026-11-17: "separate from Chalk. We may add it in later." No shared code or database. Low-level PDF rendering ideas were borrowed; nothing imports Chalk. The Hawks and Spartans PDFs in `../chalk/reference/` are used as test fixtures only.
- **Everyone has an account** (Jeremy, 2026-11-28; replaces "players join with team code + name, no account"). One sign-in system (Better Auth `users`) for coaches, players and trainers across Install, Breakdown and Prospect; what an account can do comes from what it is linked to (`team_coaches`, a roster spot via `players.user_id`, later a trainer's grants). Code in `src/shared/accounts/`.
  - **Players sign in with a username and password and give a parent or guardian's email, never their own** (Jeremy's pick). Youth teams include kids under 13, and collecting a child's own email needs verifiable parental consent (COPPA). The account's `email` column holds a placeholder at `players.repwon.invalid` that nothing can be delivered to. The guardian is told when the account is made and receives password resets.
  - **A player claims the roster spot the coach made.** The join code gets them to the roster; they tap their name once and make the account. A claimed name can't be picked by anyone else. A coach with `roster.manage` can take the account off a spot (the wrong kid claimed it) or set a new password and read it out. One account can hold a spot on several teams, one per team.
  - **Hard switch** (Jeremy's pick): the old join cookie stopped working when accounts shipped. Every player makes an account before using anything, Install included.
  - **Player accounts can't coach.** `users.kind = 'player'` is set only by the server; `requireUser` sends a player to Study and `joinAsCoach` refuses them. Deleting a player deletes the account once it holds no other roster spot.
  - Resetting the join code no longer signs players out (`join_code_version` is unused); it only stops new players using the old code. Access is taken away on the Roster.
- **Coaches sign in with email + password** (Better Auth). Password reset by emailed link (`/forgot`, `/reset`) works once `RESEND_API_KEY` and `EMAIL_FROM` are set. Magic links and Google can be added when an OAuth client exists.
- **Working name "Reps".** Change it in `src/app/layout.tsx` and `src/lib/auth.ts`.

## The play model

- One JSON document per play (`plays.data`, validated by `PlayDataSchema`), with denormalized columns (`name`, `play_type`, `concept_key`, `status`, `qb_ready`) for lists and filters.
- `"unknown"` vs `null`: unknown = not read / not sure (shows on the checklist); null = not applicable.
- The spec's schema had no coordinates; redrawing needs them. Players carry `x, y` in yards from the ball. Routes carry a name + depth and, when the card's drawing is not a standard shape, the drawn `path`. Changing a route's name or break in review clears the drawn path so the route tree redraws it.
- `option_details.decisions` (reaction → give/keep/pitch/throw) was added beyond the spec: the decision quiz needs a machine-checkable answer, not just prose rules. Library concepts fill it; the coach confirms.
- `concept_key` lives on the play (not only in pass details) so run and option concepts link too.
- **A formation drawing is not a play** (Jeremy, 2026-12-22). `plays.kind` is `play` or `formation`. A drawing is a formation when the page reader says so, or when it is an offensive lineup (7 or more players) with no play type and nobody given a job (`isFormationDrawing` in `src/domain/formations.ts`); it is set when the drawing is read or drawn, and migration 0038 sorted the plays already read. Formation drawings stay out of the coach's play lists, counts, install picker, print and wristband, and wait on the Formations page, where the coach ticks the ones to keep (copied into `teams.formations`) or sends one back as a play. The row is kept, not archived: its drawing would be read again otherwise. Giving a formation drawing a job or a play type makes it a play; nothing turns a play into a formation except the coach. Players' side is unchanged: an approved formation drawing still gives "name this formation" questions.

## Installs and call sheets

- **The coach's sorting tags** (Jeremy, 2026-12-22): `plays.call_tags` holds what a coach knows that the drawing doesn't say: yards expected (1-3, 4-7, 8-15, 16+), boundary or field, and a direction that overrules Reps' read (the only way a play is "middle"). Only the coach sets them (`src/domain/call-tags.ts`); Reps never guesses. They are playbook facets like any other, so they filter the Playbook and group the install.
- **Group by** (`groupPlays` in `src/domain/facets.ts`): the install lays plays out by formation, play type, good against, yards expected, boundary or field, direction, concept or personnel. A play with several values is in each group; plays with none are in a last group. 
- **The play sheet belongs to a game plan** (Jeremy, 2026-12-22): every opponent gets its own sheet (`game_plans.sheet`, rules in `src/domain/play-sheet.ts`, page `/t/[teamId]/gameplan/sheet`). A sheet is the coach's sections, each a name and an ordered list of the plan's plays; Reps can lay it out from any grouping to start, and the coach renames, reorders and adds his own (openers, 3rd and short). A play may be in several sections; a play taken out of the plan leaves the sheet. The plan's wristband is the sheet's calls in sheet order (a play in no section is not on the band), and the printed call sheet follows the sections. A plan with no sheet works as before.
- **Describe how you call it** (Jeremy, 2026-12-22): staffs call plays and build sheets too many ways for fixed choices, so a coach describes his system in his own words (`/t/[teamId]/plays/calling`) and the model turns that into settings. The model decides how, never what: it sets the band's way of calling, the team's numbering and the play sheet's layout, and is never asked to write or change a play. Its draft is cleaned against the playbook (`cleanDraft` in `src/domain/call-system.ts`: only real formations, tags and values), shown on the coach's own plays, and saved only when he says so (`teams.call_system` keeps his words and the layout). After that there is no model: calls come from the band's recipe (`recipe` in `CallingSchema`: formation, strength, motion, play, concept in any order) and sheet sections fill themselves by rule (`rule` on a section, `resolveSheet`). What the settings can't do is said to the coach (`cannot`), never approximated.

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
