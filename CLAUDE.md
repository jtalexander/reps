@AGENTS.md

# Reps

Football playbook study and quiz app (working name; change in `src/app/layout.tsx` metadata and `src/lib/auth.ts` appName). A coach uploads a playbook PDF; the app splits it into plays, Claude drafts each play as structured data, the coach confirms it, and players are quizzed only on confirmed plays. Separate from Chalk on purpose (Jeremy, 2026-11-17).

Read `docs/DECISIONS.md` before changing the play schema, the approval gate or the quiz rules.

## Stack

Next.js 16.4 App Router · TypeScript · Tailwind v4 · Drizzle + `pg` (embedded-postgres locally, Neon in prod) · Better Auth (coaches by email, players by username) · Anthropic SDK (vision extraction, `ANTHROPIC_MODEL`, default `claude-opus-5-5`) · pdfjs-dist + @napi-rs/canvas (render/crop) · Vitest · pnpm 11 · Netlify.

## Commands

```bash
pnpm dev:db        # local Postgres on :54348 (keep running)
pnpm db:migrate    # apply drizzle/ migrations
pnpm dev           # :3500
pnpm db:seed       # needs pnpm dev running: coach@example.com (password in .env.local), team "Demo Hawks" (scripts find it by its unused join code DEMO42), 4 approved plays
pnpm test          # unit + integration (throwaway Postgres on :54349)
pnpm typecheck && pnpm lint && pnpm build
NODE_OPTIONS=--conditions=react-server pnpm tsx scripts/dev-upload.ts DEMO42 file.pdf 6   # load a PDF as if uploaded
pnpm tsx scripts/render-pages.ts file.pdf outDir 1-5      # print detected boxes per page
pnpm tsx scripts/check-calibration.ts file.pdf 6 outDir   # crop + yard calibration check
pnpm tsx scripts/breakdown-report.ts marked-frames.json  # Breakdown: formation rules vs hand-marked frames
```

## Layout

- `src/domain/` — pure, no I/O, fully unit-tested:
  - `play.ts` the play schema (zod) — the backbone. `"unknown"` = not read yet; `null` = not applicable. Geometry in yards from the ball (x right, y downfield).
  - `routes.ts` route tree (shapes by name + depth, outside-positive frame), `concepts.ts` concept library + `applyConcept` (fills only unknown fields; tracks `suggested` and `from_concept`), `defense.ts` generated fronts/coverages/read-key roles, `readiness.ts` the approval gate + QB-ready + level rules, `quiz.ts` question generators, `srs.ts` Leitner scheduling + quiz builder, `terms.ts` coach terminology, `extraction.ts` the model's output schema + pixel→PlayData conversion.
- `src/ingest/` — `pdf.ts` (render, text layer), `boxes.ts` (play box detection: bordered frames first, XY-cut fallback, grid presets), `calibrate.ts` (LOS + yard scale from the crop), `extract.ts` (Claude call, retries, refusal handling).
- `src/server/` — services, all team-scoped by `teamId` arguments: `teams.ts` (auth guards `requireCoach`; `requireUser` turns player accounts away), `player-session.ts` (the signed-in player's roster spot; a cookie only remembers which team and position), `ingest.ts` (upload → render → crop → extract), `plays.ts` (save/approve/concept propagation), `quiz.ts` (sessions, server-side grading, diagram sanitizing), `results.ts`.
- `src/app/t/[teamId]/` coach pages + `actions.ts` (every action calls `requireCoach` first). `src/app/join`, `src/app/study` player pages (`study/layout.tsx` is the player frame: a menu row on phones, a side column on wide screens). `src/components/play-svg.tsx` the one renderer.
- `src/shared/` — the layer every RepWon product may import: `field/` (the coordinate standard, field dimensions, picture-to-field mapping), `football/` and `teams/` (re-exports of Install's play record, formations and coach guards until those files move). Imports no product.
- `src/breakdown/` — film breakdown (see `docs/BREAKDOWN-AUDIT.md`). Imports only `@/shared` and itself; ESLint enforces it. So far: `rules/` (formation read from anonymous pre-snap positions, team formation name match, lineup for the play builder), `marking/` (hand-marking page at `/t/[teamId]/film/mark`, scoring, noise test), `db/schema.ts` (`opponents`, `games`, `scout_plays`) and `scout/service.ts` (opponents by season and staff, schedule, scout playbooks, the week's scout install). Pages: `/t/[teamId]/scout`, `/t/[teamId]/schedule`, `/study/scout`. `scripts/breakdown-report.ts` prints per-field accuracy from a marked-frames export.
- `src/shared/access/` — `permissions.ts` (roles, standard permissions, products; pure) and `server.ts` (`getAccess`, `requirePermission`, `requireProduct`, `requireEditor`, product tracking). Tables `team_products` and `team_role_permissions` in `src/shared/db/access-schema.ts`. `src/app/t/[teamId]/product-shell.tsx` is the two-app frame (switch, menus, print guard).
- `src/shared/roster/program.ts` — programs: a school's teams (Varsity, JV Blue) under one `programs` row; one kid on two teams has a spot on each with the same `players.person_id` (`setOnTeam`, `syncPerson`, `programOf`). Adding a team: `addTeamToProgram` in `src/server/teams.ts`.
- `src/shared/roster/` — the roster every product shares: `rules.ts` (pure: reading "Sam K 12, X Z" lines, jersey and position cleanup, `rosterProblems` for shared or missing numbers and positions no play uses, `positionsByJersey` for Breakdown, class year and grade, the CSV reader that keeps only first name and last initial) and `server.ts` (`listRoster`, `rosterPlayer`, add from lines or a CSV, update, remove, restore, `startSeason`, delete, counts). The roster stores the graduation year (`players.class_year`), never the grade: `gradeOf` works it out, turning over on July 1. Prospect shows the roster's class year and keeps none of its own. The Roster page is read-only without `roster.manage` (head coach, admins, coordinators by default).
- `src/shared/accounts/` — one sign-in system for coaches, players and trainers: `rules.ts` (usernames, passwords, placeholder emails; pure) and `server.ts` (a player claims a roster spot and makes an account, `claimSpot`, `unlinkSpot`, `coachResetPassword`, `requestReset`). Players make their account only from their own invite link (`src/shared/roster/invites.ts`, `player_invites`, page `/i/[code]`); `/join` lists a signed-in player's teams. Pages: `/i/[code]`, `/join`, `/sign-in`, `/forgot`, `/reset`; coach controls on the Roster.
- `src/shared/usage/` and `src/app/study/usage.tsx` — player time in the app (`player_activity`): add `<Usage kind="..." />` to any new player page. `src/server/player-report.ts` grades assigned study sets. `/admin/subscriptions` is where RepWon sets what each team has.
- Teaching pictures and video: `src/server/teach-media.ts` (`teach_media`, stored in 4 MB pieces), served only by `src/app/teach-media/[id]/route.ts` to the team's coaches and players; coach page `/t/[teamId]/media`, players at `/study/signals` and in a topic's lesson.
- Email: `src/lib/email.ts` (Resend; a no-op until `RESEND_API_KEY` and `EMAIL_FROM` are set). Message emails to coaches never include the player's text.
- Messages: `src/db/messages-schema.ts`, `src/server/messages.ts`; players at `/study/messages`, coaches at `/t/[teamId]/messages`.
- `src/prospect/` — player profiles, development plans and recruiting visibility (see the Prospect section of `docs/DECISIONS.md`). Imports only `@/shared` and itself; ESLint enforces it. Pure rules: `publish.ts` (what the public may see: the one place that decides), `grants.ts` (trainer access), `metrics.ts` (measurables, presets per sport, progress), `links.ts`, `theme.ts`, `forms.ts`. `db/schema.ts` (`prospect_*` tables). `server/` (`profiles.ts` settings, measurables, profiles, consent, publishing; `training.ts` plans, workouts, verification; `trainers.ts` grants; `extras.ts` highlights and camps; `public.ts` the only loaders public pages use). `ui/` shared components. Pages: staff `/t/[teamId]/prospect`, players `/study/prospect`, trainers `/trainer`, guardians `/consent/[token]`, public `/p/[slug]`.
- `src/shared/grades/` — a player's quiz grades for any product: the team's own playbook, and the shared concept library.
- `services/vision-engine/` — Python, separate from the web app and sharing no code with it: film in, player tracks out (RF-DETR, ByteTrack, team split, result contract). Read its `README.md` and `LICENSES.md` first; permissive licences only, never Ultralytics or RF-DETR XL/2XL weights.
- `tests/unit/domain.test.ts`, `tests/integration/flow.test.ts` (real PDFs from `../chalk/reference/`, canned model answers, tenancy, quiz flow), `tests/fixtures/sample-plays.ts` (also used by the seed).

## Rules that are easy to break

- Players are only ever quizzed on `status = 'approved'` plays. Approval requires `readiness(...).complete`.
- Quiz answers and explanations never reach the client before the player answers; diagrams sent to players go through `diagramData()` (strips names, reads, and the hidden player's route).
- Every query on team data filters by `team_id`. Never look up a play/upload/session by id alone.
- A coach edit to a field removes it from `suggested`, `from_concept` and `field_confidence` — concept edits must not overwrite what a coach typed.
- Roster rows are added, changed and deleted only in `src/shared/roster/server.ts` (and the sign-in link in `src/shared/accounts`); `tests/unit/roster.test.ts` fails otherwise. Products look players up there, or join `players` read-only on `team_id` too. Never add a product's column to `players`: product data goes in the product's own tables, keyed by player id. A player's positions are the letters the team's plays use (the same strings as play player ids).
- Player data is first name + last initial, jersey, positions, class year, a parent or guardian's email that a coach puts on the roster (`players.guardian_email`, from the Roster or a file column headed Parent or Guardian email, never a plain Email column), and their account: a username. Never ask a player for their own email, a birthday, a phone number or a photo. A player never sets or changes the parent email: when the roster has one the invite page doesn't ask and the account takes it; one a player typed (roster had none) is used for nothing but password resets until a coach confirms it. Consent requests go only to the roster's parent email.
- A player's identity comes from their account (`players.user_id`), never from a cookie or a form field. `users.kind` and `users.guardian_email` are set only by the server (`input: false` in `src/lib/auth.ts`); a player account must never reach a coach page or accept a coach invite. Teaching pictures and videos may show players: they are team-private, never given a public link, and never used outside the team.
- Messages involve minors: every coach with `messages.reply` can read every thread (never build a channel only one coach and one player can see), players only write to each other in their position group's thread (a question a player ticks as shared can be read by teammates, never written in by them, and a coach can stop sharing it), a player's question is sent to the coach he picks (position coach, side coordinator or head coach) plus the head coach, always at least two adults (`recipientsFor` in `src/domain/message-routing.ts`), and to nobody else, while staying readable by every coach, players send text only, and messages are hidden (`removed_at`) but never deleted.
- Every generated play-quiz question passes `questionProblem()` in `src/domain/quiz.ts` before it is asked (`questionsFor` filters on it). A new kind of bad question is fixed there, with a test in `tests/unit/question-quality.test.ts`, not inside one generator.
- Grades: a question is right or wrong; only a drawn play earns half credit (`answers.score`). Use the credit sum in `src/server/results.ts`, not a count of `correct`.
- Changes are logged. Pass the action name as the last argument (`requireEditor(teamId, "nameAction")`, `requirePermission(teamId, "scout.edit", "scout.play_saved")`) or call `audit()` from `src/shared/access/audit.ts`. The `audit_log` table is add-only: never update or delete rows.
- A changing action checks a permission, not just the coach: `requireEditor(teamId)` for Install content, `requirePermission(teamId, "...")` otherwise. Breakdown pages call `requireProduct(teamId, "breakdown")`. Print pages check the print permission. Players never print (`src/app/study/layout.tsx`).
- Prospect: players are minors. A public page shows only what `publicProfile()` in `src/prospect/publish.ts` returns, loaded through `src/prospect/server/public.ts`; never query Prospect tables from a `/p` page directly, and never add contact details, a date of birth or an address to that shape or to a Prospect table. Publishing needs a live consent in `prospect_consents`; never update or delete consent rows other than to mark them given or withdrawn.
- A trainer is never a coach: every trainer page and action starts from `trainerGrant(grantId, user.id)` and checks `trainerMay(...)` for the category of data; the player and team come from the grant, never from the request.
- Measurables, positions and concepts are data (`prospect_metrics`, the roster, the library). Don't hard-code a football measurable or position in Prospect's logic.
- An opponent's plays live in `scout_plays`, never in `plays`: they must not reach our playbook, installs or quizzes. Players see scout cards only when a coach ticks them into the week's scout install, and are never quizzed on them.

## Gotchas

- The test Postgres will not start as root (cloud sessions): unit tests still run with a config that has no `globalSetup`; integration tests need a non-root user (`setpriv --reuid=nobody --regid=nogroup --clear-groups env HOME=/tmp/x TMPDIR=/tmp/x ./node_modules/.bin/vitest run` works once `node_modules/.vite-temp` is writable by that user).
- Scripts importing `src/server/*` need `NODE_OPTIONS=--conditions=react-server` (the `server-only` package).
- Long bash heredocs mangle backslashes; write files with the Write tool.
- Test Postgres runs with `io_method=sync`: PG18 io workers outlive the postmaster on Windows and hold the port.
- Hudl prints draw the field border in light gray; ink threshold for box detection is 235, not 200.
- Text layers include yard numbers ("30", "20"); `textIn` drops them.
