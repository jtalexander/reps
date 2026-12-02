# RepWon Breakdown: audit and plan

Written 2026-11-28 from Jeremy's "RepWon Breakdown: project brief". This is the audit and the proposals the brief asks for. Nothing else in the repo was changed: no code moved, no migrations written or run. Nothing here is decided until Jeremy approves it.

How this was produced: by reading the code at commit `640ecfd`. The test suite was not run, and no film or Hudl export was available, so everything about film is reasoning, not measurement.

## Summary

1. **Coordinates: Install already stores plays field-relative, in yards from the ball**, x toward the offense's right, y downfield. It matches the brief's proposed standard. No unit conversion is needed.
2. **The units are right but the depths are not all measured.** Positions drawn in the play builder are what the coach placed. Positions read from a playbook PDF are either scaled from the drawing (sometimes from a guessed scale) or placed "by football norms" by the model. Many routes have no depth. Phase 3 grading will need a coach to confirm depths on the plays it grades. Details in section 2.
3. **Hash, yard line and field dimensions are stored nowhere today.** I propose they go on the film snap and the team, not on the playbook play (section 2.4). This differs slightly from the brief.
4. **The repo is one Next.js app with no product boundary yet**, and its internal layers import each other in both directions. I propose adding Breakdown beside it behind a small shared layer first, and moving Install's files later as a separate, mechanical step (section 3).
5. **A tagged snap and a playbook play should be linked records, not the same record** (section 4).
6. **One decision changes the shape of everything: where the football rules run.** I recommend the vision engine outputs player positions in field yards and the rules run in the web app's own code, not on the GPU (section 3.3, decision D1).
7. **Netlify cannot receive or store game film.** Breakdown needs private object storage with direct, resumable browser uploads (section 6).
8. First milestone stays the one-game test, with the hand-marked drive in front of it as a no-GPU step that should take days (section 5).

Decisions needed from Jeremy are collected in section 8.

---

## 1. How the repo is organized today

### 1.1 Stack and hosting

| Piece | What it is |
| --- | --- |
| Web app | Next.js 16.4 App Router, React 19, TypeScript, Tailwind v4. One app, one deploy. |
| Hosting | Netlify (`netlify.toml`). Production deploys run `pnpm db:migrate` before the build. |
| Database | Postgres through Drizzle and `pg`. Embedded Postgres locally, Neon in production (per `CLAUDE.md`). 26 migrations in `drizzle/`. |
| Files | `src/media/store.ts`: Netlify Blobs in production, a local `.media/` folder in development. Keys start with the team id. Served through `src/app/media/[...key]/route.ts`. |
| Auth | Better Auth, coach email and password. Players join with a team code and a signed cookie; they have no account. |
| AI | Anthropic SDK. Vision reads of playbook pages, structured output through zod. Every call is logged to `ai_usage` with token counts and priced in `src/teach/usage.ts`; each team has a monthly dollar cap and an admin-controlled on/off switch. |
| Background work | A `jobs` table plus one Netlify background function (15-minute limit) that runs a job or works a queue and hands off to a fresh worker. Whole-playbook reads go through the Message Batches API (`read_batches`), checked by a scheduled function every 10 minutes. |
| Tests | Vitest: 15 unit files, 12 integration files against a throwaway Postgres. |

The repo is 11 days old (first commit 2026-11-17, 33 commits). `CLAUDE.md`'s layout section and the "Not built yet" list in `docs/DECISIONS.md` are both behind the code: neither mentions `src/teach`, `src/library` or `src/media`, and the play builder that DECISIONS lists as not built exists.

### 1.2 Directories

| Directory | Contents |
| --- | --- |
| `src/domain/` | Pure football logic, no I/O: the play schema (`play.ts`), routes, concepts, formations, defense looks, blocking rules, readiness gate, quiz generators, spaced repetition, terminology (`terms.ts`), naming rules (`naming.ts`), wristbands, hand-drawing recognition (`sketch.ts`, `draw-grade.ts`). Imports nothing outside itself. |
| `src/ingest/` | The first playbook reader: PDF rendering, play-box detection, pixel-to-yard calibration, one Claude call per play box. |
| `src/teach/` | The second, larger reader (24 files): decodes whole pages into topics, interviews the coach about gaps, writes lessons and questions, converts drawings into plays, runs jobs and batches, tracks AI spend, shared learning across teams. |
| `src/library/` | "Football basics": built-in lessons and diagrams written in code, copied into a team on request. |
| `src/server/` | Services, each taking a `teamId`: teams and auth guards, plays, quiz, results, formations, game plans, wristbands, blocking. |
| `src/db/` | `schema.ts` (core tables) and `teach-schema.ts` (Teach tables). |
| `src/app/` | Routes. `t/[teamId]/…` coach pages, `study/…` and `join/…` player pages, `admin`. |
| `src/components/` | `play-svg.tsx` is the one play renderer and also the play builder's drawing surface. |
| `netlify/functions/` | The background worker and the batch checker. |

Import directions today (counts of `from "@/x"` lines):

- `domain` → nothing. Clean.
- `db` → `domain`, `ingest`, `library`, `teach` (for JSON column types).
- `ingest` → `domain`, `teach`.
- `server` → `db`, `domain`, `ingest`, `teach`, `media`.
- `teach` → `db`, `domain`, `library`, `media`, `server`.
- `library` → `db`, `domain`, `server`, `teach`.
- `components` → `domain`, `library`, `teach`, `app`.

So `teach`, `server` and `library` depend on each other in a loop, and the database schema depends on feature code. That is fine for one product; it matters once a second product must not reach into the first.

### 1.3 Data model

Every team-owned table has a non-null `team_id`. Migration `0014_team_guard.sql` adds a second layer in Postgres itself: composite foreign keys so a row can only point at a parent row of the same team. Breakdown tables should follow both rules.

| Area | Tables |
| --- | --- |
| Coaches | `users`, `sessions`, `auth_accounts`, `verifications`, `admins` |
| Teams and roster | `teams`, `team_coaches`, `players` (first name + last initial, jersey, positions, active) |
| Playbook files | `uploads`, `upload_pages` |
| Plays | `plays`, `team_concepts` |
| Coach tools | `study_sets`, `game_plans` (opponent is a text field), plus JSON on `teams`: `terms`, `naming`, `route_tree`, `blocking`, `formations`, `wristband`, `playbook_views` |
| Old quiz | `quiz_sessions`, `answers`, `srs_items` |
| Teach | `teach_pages`, `topics`, `gaps`, `lessons`, `questions`, `attempts`, `question_srs`, `lesson_progress`, `question_flags`, `ask_log` |
| Jobs and spend | `jobs`, `read_batches`, `ai_usage` |

Things the brief assumes that are not there yet:

- **No program level.** `docs/TODO.md` records the agreed plan (a program with Varsity, JV and Freshman teams under it, one roster, one playbook) but none of it is built. Films belong to a level, so Breakdown and this plan touch the same tables.
- **No games or opponents.** `game_plans.opponent` is free text. TODO plans a program schedule; Breakdown needs the same thing (a film belongs to a game against an opponent).
- **No depth chart, no substitutions.** Only roster rows. Needed for phase 3 only.

### 1.4 How plays are stored

One row per play in `plays`. The play itself is one JSON document in `plays.data`, validated by `PlayDataSchema` in `src/domain/play.ts` every time it is written. A few values are copied into columns for lists and filters: `name`, `play_type`, `concept_key`, `side` (offense or defense), `status`, `qb_ready`.

The document holds: name, play type (`run`, `pass`, `play_action`, `rpo`, `screen`, `option`, `special`), concept key, formation (`name`, `personnel`, `strength`, `backfield_alignment`), one motion, the players, run/option/pass details, coaching points, a blocking scheme, and three bookkeeping lists (`field_confidence`, `suggested`, `from_concept`). `"unknown"` means not read yet; `null` means not applicable.

Each player has an `id` (the letter on the diagram), `x`, `y`, `on_ball`, `side`, an assignment type, and up to one of: a `route` (name, depth, break direction, optionally a drawn path and dotted option branches), a `block` (type, target, path), or a bare `path` (carry, fake, lead).

Plays reach the table three ways, recorded in `plays.ai_raw`:

1. **Old play reader** (`src/ingest`, `src/domain/extraction.ts`): Claude locates players and lines in pixels on a crop; `calibrate.ts` converts to yards.
2. **Teach drawing conversion** (`src/teach/convert.ts`): Claude reads a drawing and places players directly in yards.
3. **Play builder** (`plays/build/play-builder.tsx`): the coach drags players and draws lines.

### 1.5 How the play drawer saves positions

The drawing surface is `PlaySvg` (`src/components/play-svg.tsx`). Its SVG `viewBox` is defined in yards: x from -27 to +27 around the ball, y from -12 to +22, screen y = 22 − field y. Pointer events are converted with the SVG's own screen matrix (`getScreenCTM().inverse()`), so the browser does the pixel-to-yard conversion and the code never sees pixels.

- Dragging a player calls `onPlayerDrag(id, x, y)` with yards snapped to the half yard (`play-svg.tsx:184-191`).
- A hand-drawn line is collected in yards, simplified, rounded to a tenth of a yard, and stored relative to the player it starts from (`play-builder.tsx:334`).
- Save sends the whole `PlayData` to `saveBuiltPlayAction` → `savePlayData` (`src/server/plays.ts`), which re-validates it and writes `plays.data`.

Saved team formations (`teams.formations`) are the same player objects without jobs, in the same yards.

---

## 2. The coordinate question

### 2.1 Answer

**Field-relative.** Jeremy's belief is correct, and in fact the stored play has been in yards since the first commit; `docs/DECISIONS.md` records it ("Players carry `x, y` in yards from the ball"). Pixels exist only in transit, while a playbook crop is being read, and are converted before anything is saved.

The convention, from the header of `src/domain/play.ts`:

- Origin at the ball. The line of scrimmage is y = 0.
- x in yards, positive to the offense's right.
- y in yards, positive downfield, negative in the backfield.
- A defensive call uses the same frame: defenders have y > 0.

This is the brief's proposed standard exactly. I recommend adopting it as written and not changing Install's data.

Three display-only things that look like other units but are not:

- `field-diagram.tsx` (library lessons) squeezes x beyond 7 yards so wideouts fit on a phone. It changes the picture, not the data.
- `PlaySvg`'s `fit` and `compact` options change the view box only.
- Quizzes mirror plays with `flipPlay`, in memory, per question.

### 2.2 What needs care: paths are relative

A player's `x, y` are absolute (from the ball). His route, block and run paths are stored **relative to him**, or relative to where his motion ends. A motion's `end` is absolute but its `path` is relative. Standard routes store no path at all: only a name and a depth, and `routePath()` in `routes.ts` generates the line from the team's route tree in an "outside is positive" frame.

Comparing a tracked path to a drawn assignment therefore needs one function that turns a play into absolute paths for every player. The logic exists inside the renderer (`extent()` in `play-svg.tsx`) but not as a reusable function. Proposal: add `assignmentPaths(play)` to the shared field module, used by the renderer and later by grading, so there is one definition.

### 2.3 What needs care: yards are not always measured yards

The brief asks whether existing drawings recorded real depths. The honest answer is: it depends on how the play got in, and the play does not record which.

| Source | Where positions come from | Real depths? |
| --- | --- | --- |
| Play builder | Coach places players on a canvas scaled in yards, half-yard snap | As real as the coach drew them. Coaches often draw splits tighter than they play them. |
| Old play reader | Pixel positions scaled by `calibrate.ts`: from the diagram's 5-yard lines when found; otherwise from offensive-line spacing assumed to be 1.3 yards; otherwise by assuming the crop is 40 yards wide | Measured only in the first case. The third is a guess. Which case applied is not saved. Players are also clamped to y ≤ 0.5. |
| Teach conversion | The model "places players by football norms" straight into yards (`convert.ts:203`) | Conventional, not measured. Alignments are plausible, not surveyed. |
| Route depths | `route.depth_yards`. Teach conversion writes `null`; the old reader writes the model's estimate or unknown | Often missing. The drawn line then comes from the route tree's default depth. |

What this means:

- For phase 1 it does not matter. Film tagging does not read Install's geometry, except to match a pre-snap alignment against the team's saved formations, which tolerates a yard or two.
- For phase 3 it matters. "Ran the right route to the right depth" needs a depth the coach has confirmed. Proposal for later, not now: a per-play "depths confirmed" mark that grading requires, in the same spirit as the approval gate. Plays without it can still be graded on alignment side, route shape and direction.
- Cheap thing worth doing when Install is next touched: save which calibration case was used on new reads, so guessed scales can be told apart.

### 2.4 What is missing: hash, yard line, field dimensions

None of these is stored anywhere. The renderer has a fixed half-width of 27 yards and no hash marks.

The brief says the hash and field dimensions are "stored with the play". I recommend a small change to that:

- **A playbook play has no hash.** The coach draws it once and runs it from either hash. Putting a hash on the Install play would be a made-up value. The play stays ball-relative, as now.
- **The film snap carries the spot:** yard line, hash (left, middle, right, plus the measured lateral position of the ball), and which way the offense is going.
- **The field carries the dimensions**, as data on the team (and optionally overridden per film for away games on odd fields).

If a coach wants hash-specific versions of a play (boundary and field calls), that can be added to Install later as an optional tag without changing the frame.

### 2.5 Proposed field standard

Two frames and a spec, defined once in a shared module with no dependencies.

**Play frame** (exists today; used by Install plays, formations, and Breakdown's per-snap positions and tracks): origin at the ball on the line of scrimmage, x toward the offense's right, y downfield, yards.

**Field frame** (new; used only for where a snap happened): `along` = yards from the goal line the offense is defending (0 to 100), `across` = yards from the offense's left sideline. The snap stores the ball's spot in this frame, so play-frame positions can always be placed on the real field: hash, numbers and sideline distances are derived, not stored per player.

**Field spec** (new; data, not constants):

```
FieldSpec {
  rules: "nfhs" | "ncaa" | "other"   // which book the field is lined to
  players: 11 | 9 | 8 | 6
  width_yd, length_yd, endzone_yd
  hash_from_sideline_yd
  source: "preset" | "coach" | "measured"
}
```

The brief says to confirm dimensions from the governing rules instead of assuming them. What I can say, and how sure:

- NFHS 11-player: field 160 feet wide (53⅓ yards), hash marks 53 feet 4 inches from each sideline, dividing the field in thirds. A state association page quoting the rule book and an NFHS study guide both give 53'4". I could not open the 2026 NFHS rule book itself, so the preset should be checked against it before it ships.
- College hash marks are 60 feet from each sideline (40 feet apart). This matters for high school: some states do not play NFHS rules (Texas plays NCAA rules), and some high schools play on college-lined fields.
- 6-, 8- and 9-player fields are narrower and state rules differ (one Minnesota 9-player modification lists 48'4"). Youth leagues vary further.

So: presets for the common cases, the coach confirms which one applies, and the film pipeline measures hash spacing from the video as a cross-check and flags a mismatch. This is the same "Reps fills it in, the coach taps Looks right" pattern TODO already uses for state quarter rules.

---

## 3. Proposed module structure

### 3.1 Target layout

One web app and one database, with three product directories and a common layer. The vision engine is a separate service in its own language with its own dependencies.

```
src/
  shared/              the common layer; imports no product
    field/             coordinate standard, FieldSpec, frame conversions, assignmentPaths   (new)
    football/          play schema, play types, routes, concepts, formations,
                       positions, terminology, naming rules                                  (from src/domain)
    teams/             teams, coaches, auth guards, player session, roster                   (from src/server)
    games/             opponents, games (the program schedule in TODO)                       (new)
    db/                connection; schema split into shared / install / breakdown files
    media/             file storage interface                                                (from src/media)
    ai/                Claude client, usage logging, budgets                                 (from src/teach/ai.ts, usage.ts)
    jobs/              job table and dispatch                                                (from src/teach/dispatch.ts)
  install/             everything Install owns: quiz, readiness, srs, teach, library,
                       playbook ingest, blocking, wristband, game plans
  breakdown/           films, snaps, tags, rules, review queue, corrections, evaluation,
                       and the client for the vision engine
  prospect/            a README. Nothing else.
  app/                 routes only; each route calls one product
services/
  vision-engine/       Python. Detection, tracking, team split, registration, snap detection.
                       Own lockfile, own LICENSES.md, deployed to on-demand GPU.
```

Rules, enforced by an ESLint import rule so they cannot erode:

- `shared` imports nothing from `install`, `breakdown` or `prospect`.
- A product imports from `shared` and from itself. Never from another product.
- `app` routes import from one product plus `shared`.
- The vision engine shares no code with the web app. They meet only at the contract in 3.3.

Coach routes for Breakdown would live at `/t/[teamId]/film/…`, beside the existing pages and behind the same `requireCoach` guard.

### 3.2 Proposed moves, and the order

The brief says not to restructure Install without showing the moves first. These are the moves; none has been made.

**Step A (with the first Breakdown code, no files moved).** Create `src/shared/` as thin re-export files pointing at today's locations (`shared/football/play.ts` re-exports `@/domain/play`, and so on). Create `src/breakdown/` importing only from `shared`. Add the import rule for `breakdown` only. Install is untouched, its tests keep passing unchanged, and the boundary is real from Breakdown's first line.

**Step B (later, one mechanical change, its own review).** Move files to match 3.1 and delete the re-exports:

| From | To |
| --- | --- |
| `src/domain/play.ts`, `routes.ts`, `route-tree.ts`, `concepts.ts`, `formations.ts`, `positions.ts`, `terms.ts`, `naming.ts`, and the shape and personnel functions from `blocking.ts` and `facets.ts` | `src/shared/football/` |
| `src/domain/` everything else (quiz, srs, readiness, blocking, wristband, calling, matchups, sketch, draw-grade, concept-draw, motion-draw, defense, defense-play, extraction, fronts, limits) | `src/install/domain/` |
| `src/server/teams.ts`, `coaches.ts`, `player-session.ts`, `player-data.ts` | `src/shared/teams/` |
| `src/server/` everything else | `src/install/server/` |
| `src/teach/`, `src/library/`, `src/ingest/` | `src/install/teach/`, `src/install/library/`, `src/install/ingest/` |
| `src/teach/ai.ts` (client part), `usage.ts`, `dispatch.ts` | `src/shared/ai/`, `src/shared/jobs/` |
| `src/media/`, `src/db/` | `src/shared/media/`, `src/shared/db/` |
| `src/components/play-svg.tsx` | stays shared: both products draw plays |

Step B also has to untangle two real knots, not just rename paths: `db/schema.ts` imports types from feature code (those types move to `shared` or the columns are typed in the product), and `teach`, `server` and `library` import each other.

I recommend A now and B after the one-game test says Breakdown is worth building. If the test fails, Install was never disturbed.

Renaming Reps to Install in the product (page titles, `appName`, the `reps-media` store) is a separate small change and is not part of this.

### 3.3 The vision engine contract (decision D1)

The brief's contract is "film goes in, tagged plays with confidence scores come out". I recommend moving the line one step earlier:

> **Film goes in. Snaps come out, each with every player's position in play-frame yards over time, a team label per player, the snap's spot on the field, and a confidence for each of those.**

The football rules (formation, strength, backfield, run/pass/play action, result) then run in `src/breakdown/rules/` as plain TypeScript on those positions. Reasons:

- **The cheapest test in the brief is exactly this layer.** The hand-marked drive runs the formation rules with no engine. If the rules are web-app code, the test exercises production code, not a prototype to be rewritten.
- **Rules need the team's data.** Matching an alignment to the team's formation names uses `teams.formations` and the naming rules, which live in the app's database. Install already has the pieces: `lineupCost()` in `name-drawing.ts` scores how close two alignments are, and `personnelOf()` in `facets.ts` counts backs and tight ends.
- **Reprocessing becomes free for rule changes.** Improving a rule or a team's terminology re-tags a whole library with no GPU. GPU reprocessing is needed only when detection, tracking or registration improves.
- **The black box gets blacker.** The engine knows nothing about football concepts, teams or terminology. It can be replaced or fail without touching either product.
- **Corrections sort themselves.** A coach's fix to a formation is training data for rules; a fix to a player's position is training data for the engine.

The cost is that the engine's output is larger than a list of tags. It is still small: 22 players × about 12 frames a second × about 8 seconds × about 150 snaps is roughly 300,000 points a game, a few megabytes compressed. Pre-snap positions go in the database per snap; full tracks go in one file per film in private storage.

Contract sketch:

```
Request  { job_id, film: signed read URL, field_spec, perspective_hint, tier: "fast" | "batch",
           engine_version, result: signed write URL, callback: signed URL }
Result   { engine_version, film: { duration_s, fps_sampled },
           snaps: [{ index, t_start, t_snap, t_end,
                     spot: { along, across, offense_direction, confidence },
                     registration_confidence,
                     players: [{ track_id, team: "offense" | "defense" | "unknown", team_confidence,
                                 presnap: [x, y], confidence }],
                     tracks_ref }],
           cost: { gpu_type, gpu_seconds } }
```

Perspective (sideline or drone) appears only as a hint on the request. Nothing in the result depends on it, which is the brief's rule that the two cameras differ only inside registration.

If Jeremy prefers the brief's original line (rules inside the engine), the schema in section 4 does not change; only where the rules code lives does.

---

## 4. Proposed shared schema

Table and column proposals only. No migration has been written.

### 4.1 What Install and Breakdown both use

| Shared thing | Today | Proposal |
| --- | --- | --- |
| Teams, coaches, roster | `teams`, `team_coaches`, `players` | Unchanged. Program level arrives per TODO; Breakdown keys on `team_id` and inherits it. |
| Play record | `plays` + `PlayDataSchema` | Unchanged. This is the playbook definition. |
| Play types | `PLAY_TYPES` in `play.ts` | Unchanged; already the brief's list plus `option` and `special`. Breakdown uses the same enum. |
| Concept list | 20 concepts in code (`CONCEPT_LIBRARY`), string keys such as `smash`; per-team edits in `team_concepts` | Unchanged. `concept_key` is the shared concept ID. The list is small and pass-heavy; film will need more run concepts. Adding entries is additive. |
| Terminology | Two things: `teams.terms` (canonical key → coach's word, for positions, routes, concepts, coverages, read keys) and `teams.naming` (the team's own words for formations, tags, backfields, motions and plays, each with a free-text meaning and a call order) | Keep both. See the gap below. |
| Team formations | `teams.formations`: name + where everyone lines up, in yards | Unchanged. Breakdown matches pre-snap alignments against these to name our formations. |
| Field standard | Convention in a code comment | `shared/field` module; `teams.field` JSON (`FieldSpec`). |
| Opponents and games | `game_plans.opponent` text | New `opponents` and `games` tables (below). |

**Gap: there is no canonical formation vocabulary.** A play's formation is a free-text name. That works for our own plays, where the team's words are the truth. It does not work for opponent film (an opponent has no naming table in our system) or for comparing across teams. Proposal: a computed, team-independent **formation shape** in `shared/football`, derived from geometry alone: receivers left and right (2x2, 3x1, …), tight ends and wings per side, quarterback depth (under center, pistol, gun), backs and their offset, personnel. The team's formation name is then a label on a shape. Install's `offenseShape()` in `blocking.ts` is most of this already. Breakdown stores both: the shape (always) and the team's name for it (when one matches).

The naming table maps words to free-text meanings, not to canonical keys, so "map a classified play to the team's terminology" has structured data for formations (through saved lineups) and concepts (through `terms.concepts`), and only prose for play names. This is where the brief's Claude step earns its place.

### 4.2 New shared tables

```
opponents        id, team_id, name
games            id, team_id, opponent_id, game_date, home_away, season
                 (game_plans gains game_id later; TODO's program schedule is this table)
teams.field      FieldSpec JSON, null until confirmed
```

### 4.3 New Breakdown tables

```
films            id, team_id, game_id,
                 subject: "our_game" | "opponent_scout" | "practice",
                 perspective: "sideline" | "endzone" | "drone_high" | "drone_behind" | "drone_overhead" | "unknown",
                 source: "hudl_manual",              -- the ingest interface; a future connector adds a value
                 media_key, bytes, duration_s, width, height,
                 field: FieldSpec override or null,
                 upload_status, uploaded_by, created_at,
                 training_use: "none" | "own_team" | "all_teams"   -- default "none"; see section 7
film_imports     id, team_id, film_id, kind: "hudl_breakdown", rows JSON as exported, filename
                 -- Hudl's export kept exactly as it arrived
engine_runs      id, team_id, film_id, engine_version, rules_version, tier,
                 status, error, started_at, finished_at,
                 gpu_type, gpu_seconds, gpu_usd, api_input_tokens, api_output_tokens, api_usd, storage_bytes
                 -- the per-film cost log the brief asks for
snaps            id, team_id, film_id, index, t_start_ms, t_snap_ms, t_end_ms,
                 offense: "us" | "opponent",
                 quarter, series, down, distance, yard_line, hash, spot JSON (field frame),
                 formation_shape, formation_name, strength, personnel, backfield,
                 play_type, play_call, concept_key, result, yards_gained,
                 play_id → plays (same-team composite key), nullable,
                 presnap JSON (players in play-frame yards), tracks_key,
                 review: "auto" | "needs_review" | "confirmed"
snap_tag_events  id, team_id, snap_id, field, value, confidence,
                 source: "rules" | "engine" | "claude" | "hudl" | "coach",
                 run_id, user_id, created_at
```

Notes:

- **`snaps` carries every field phase 2 needs:** down, distance, hash, yard line, formation, strength, backfield, play type, play call, result, yards gained, plus personnel and quarter.
- **`snap_tag_events` is append-only and is the corrections log.** Every statement about one field of one snap is a row: what was said, by which source, how confident, when, and by whom if a person. The columns on `snaps` hold the current value. A coach's correction is a new row with `source = "coach"`; the prediction it replaced is still there. This gives the brief's "original prediction, correction, who, when" without a second mechanism.
- **Hudl's tags are one more source.** The review pile for the other nine games is a query: snaps where the `hudl` value and the `rules` value differ. The gold game is a film where every field has a `coach` row.
- **Confidence is per field**, on the event, as the brief requires. `review` on the snap is derived from the lowest confidence and from specific flags (suspected RPO).
- Composite same-team foreign keys on every link, following migration 0014.

### 4.4 Same play record, or linked?

Linked. A row in `plays` is the call as drawn: one per play in the playbook. A row in `snaps` is one time something happened on film. Thirty snaps of Trips Right 24 Power are thirty snap rows pointing at one play row through `snaps.play_id`.

They share the play-type enum, `concept_key`, the formation shape, the team's terminology and the coordinate frame, so a snap and its play can be laid on top of each other. That overlay is phase 3's grading.

Opponent snaps have no `play_id`: the opponent's playbook is not in our system. They still get a formation shape, play type and concept key. A later option is "make a scout card from this snap", which would create a `plays` row from a snap's pre-snap positions for the scout team to study in Install; the shared frame makes that a copy, not a conversion.

---

## 5. Phased plan

### Milestone 0: the hand-marked drive (no GPU, no model)

Purpose: find out whether formation rules work on real alignments before any vision work.

1. Jeremy picks one drive from the game that will become the gold set.
2. A small internal marking page: show the pre-snap frame; the marker clicks four or more field landmarks whose positions are known (yard line and hash or sideline intersections), then clicks each player and the ball. The page solves the image-to-field mapping from the landmarks and saves players in play-frame yards.
3. `shared/field` and the formation-shape, strength and backfield rules are written as pure code with unit tests, and run on the marked frames.
4. Report, per field, how many snaps the rules got right against Jeremy's answers, and what the misses have in common.
5. Add noise to the marked positions and re-run, to learn how accurate the engine's positions must be before the rules break. That number becomes the engine's target.

Two side benefits: the landmark clicks are the first training labels for the yard-line keypoint model, and the marking page is the seed of the coach's correction screen.

Builds: `src/shared/field`, `src/breakdown/rules` (formation only), the marking page, re-export files for step A. No new tables are required; results can live in files.

### Milestone 1: the one-game test

Purpose: the go or no-go for the approach, measured on one verified game.

1. Gold set: every snap of one game verified by Jeremy or a coach (open question 3).
2. Engine prototype run by hand on a rented GPU, not yet a service: detection, tracking, team split, registration for the sideline view, snap detection. Registration may start semi-manual (landmarks marked on a few frames per clip and propagated) so the test does not wait on training the keypoint model.
3. Rules for run, pass, play action and result added to the formation rules.
4. Run the gold game. Report accuracy separately for formation, strength, backfield, play type, play call and result, with the common causes of error for each. No blended number.
5. Run the other nine. Produce the review pile of disagreements with the Hudl tags, split after review into pipeline errors and tagging errors.
6. Record GPU seconds, wall time and API tokens per film: the first real cost data.

Reported as a floor test: the offense was simplified and had no RPOs.

Risks I expect this milestone to surface:

- **Lateral position from a sideline camera.** A sideline camera sees the length of the field well and the width poorly, because the width is the direction pointing away from the lens. Depth off the line of scrimmage should be good; how wide a receiver is split will be noisy. Receiver counts per side survive this (order is preserved); exact splits may not.
- **Yard-line identity.** Registration finds lines; knowing which line is the 35 needs the painted numbers to be readable or continuity from the previous snap.
- **Down and distance are not on the film.** They come from the Hudl export when it exists, or are derived from the chain of spots and results, with low confidence. Without an export, opponent film will have weaker down-and-distance than our own.
- **Linemen in the pile** for the run/pass rule, which depends on tracking exactly the players who are hardest to track.
- **Clip boundaries.** If Hudl delivers one clip per play, snap detection is easy and each clip may include a second angle. If it delivers one long file, clip segmentation is a stage of its own (open question 1).

### Milestone 2: a coach can use it

Only if milestone 1 passes. Private object storage and resumable uploads; `films`, `snaps`, `snap_tag_events`, `engine_runs`, `opponents`, `games`; the engine deployed as an on-demand service behind the contract; the review queue and correction capture; Claude for low-confidence snaps and terminology, through the batch API when nobody is waiting; cost logging per film; the Hudl breakdown import; the slow, cheap processing tier.

### Milestone 3: drone

A second registration adapter. Evaluate BoT-SORT for the moving camera. Nothing downstream changes; if something has to, that is the design problem the brief warns about.

### Not built, not blocked

- Phase 2 (tendencies): `snaps` has the fields.
- Phase 3 (grading): the shared frame, `snaps.play_id`, stored tracks, and `assignmentPaths()` are what it needs. Depth confirmation (2.3) and roster-to-track identity are its own work.
- Prospect: an empty directory.
- A Hudl connector: `films.source` and the ingest interface leave the slot. Nothing logs in to Hudl, stores Hudl credentials, scrapes pages or fetches share links.

---

## 6. Infrastructure and cost

### 6.1 What the existing hosting can and cannot do

Open question 6 asks what the app runs on. The repo answers most of it: Netlify for the app and functions, Neon for Postgres, Netlify Blobs for files. Accounts, plans and regions are not in the repo.

- **Film cannot go through Netlify.** Requests are limited to about 6 MB, which is why playbook PDFs are uploaded in 4 MB pieces through server actions, capped at 150 MB (`src/domain/limits.ts`). A game film is gigabytes. The browser must upload straight to object storage with a resumable protocol (S3 multipart or tus), and the app only issues short-lived signed URLs.
- **Film should not live in Netlify Blobs.** Breakdown needs a private bucket with signed, expiring access for the browser and the engine. Options are Cloudflare R2 (no charge for downloads, which matters when a GPU pulls every film) or S3. I lean R2; prices need checking before choosing.
- **Postgres is fine** for snaps and tag events. Tracks go in files.
- **Jobs:** the existing `jobs` table and background function are enough for the web side (start a run, receive the callback, run rules, queue Claude calls). The 15-minute limit does not matter because the long work is in the engine.

### 6.2 GPU options

The brief asks for options with current pricing. These came from comparison articles dated 2026, not from the providers' own price pages, and the articles disagree with each other in places. Treat them as indicative and confirm before budgeting.

| Provider | Model | Indicative price | Notes |
| --- | --- | --- | --- |
| Modal | T4 | about $0.59/hour, billed per second | Starts on demand, stops when idle. Python-native deploy. |
| Modal | L4 | about $0.80/hour | |
| Modal | A10 | about $1.10/hour | |
| Modal | L40S | about $1.95/hour | |
| RunPod Serverless | 24 GB class (L4, A5000, 3090) | about $0.69/hour | Starts on demand. Cheaper per hour, more setup. |
| RunPod Serverless | L40S | about $1.75/hour | |
| RunPod Pods | L4 about $0.49/hour, L40S about $1.09/hour | | Rented by the hour, not on demand; the candidate for the slow, cheap tier and bulk reprocessing. |

Both on-demand services bill the time a machine takes to start and load models, so short jobs cost more than the hourly rate suggests.

Recommendation: do milestone 1 on whichever is quickest to rent by hand, measure, then choose. Nothing in the contract depends on the provider.

### 6.3 Rough cost per film (an estimate to be replaced)

Not measured. A game is roughly 150 snaps and 20 to 30 minutes of action if clipped per play. At 12 frames a second that is about 20,000 frames. If the detector processes tens of frames a second on an L4-class card, that is on the order of 10 to 30 minutes of GPU, well under a dollar at the prices above, and consistent with the 30-minute turnaround target only if frames are processed faster than real time. A full unclipped two-hour file costs several times more unless dead time is skipped cheaply first. Claude calls for uncertain snaps and terminology should be cents to tens of cents per film, half that through batches.

On these numbers the "few dollars per film" target looks reachable with room to spare, and storage may end up the larger recurring cost: 50 to 60 films a season at a few gigabytes each is a few hundred gigabytes per school. Whether to keep the original video after processing is therefore a real question (section 8).

`engine_runs` records GPU seconds, tokens and dollars per film from the first run so these guesses can be thrown away.

### 6.4 Licences

Proposed `services/vision-engine/LICENSES.md`, listing each dependency and each set of model weights separately. What I found so far:

| Component | Licence | Status |
| --- | --- | --- |
| RF-DETR code (`rfdetr`) | Apache 2.0 | OK |
| RF-DETR detection weights, Nano to Large | Apache 2.0 | OK |
| RF-DETR detection weights, XL and 2XL | Roboflow Platform Model License 1.0 | **Do not use.** Tied to a Roboflow plan. |
| Roboflow Trackers | Believed Apache 2.0 | Not confirmed in this audit; check the repo's LICENSE. |
| ByteTrack, BoT-SORT (original repos) | Believed MIT | Check, and check any re-identification weights BoT-SORT pulls in. |
| OpenCV | Apache 2.0 | OK |
| ffmpeg | LGPL or GPL depending on how it was built | Use an LGPL build. Easy to get wrong: many prebuilt binaries are GPL. |
| Ultralytics YOLO | AGPL | Excluded, as the brief says. Also watch for it arriving as a dependency of something else. |

Roboflow's own licensing page lists three very small RF-DETR sizes as platform-licensed while other sources do not mention them, so the weights table should be checked against the repository at the version actually installed.

---

## 7. Film privacy

Rules I propose to build in from the first table, because they are hard to add afterwards:

- Film and everything derived from it sits under the owning team's id in a private bucket. No public URLs. Access only through short-lived signed URLs issued after `requireCoach`.
- The engine receives one signed URL per job and deletes its copy when the job ends.
- `films.training_use` defaults to `"none"`. Opponent film received through exchange stays `"none"` until Jeremy answers open question 4. Nothing trains across schools without a recorded agreement.
- **Install's shared learning must not extend to Breakdown.** Today `teams.share_answers` defaults to on and lets one team's approved answers improve suggestions for others (`src/teach/shared.ts`). That is a reasonable default for football knowledge in text. It is the wrong default for video of minors and for a team's corrections, so Breakdown gets its own, off-by-default switch and does not read the existing one.
- Corrections are stored per team. Using them to improve models that serve other schools is the same question as film and needs the same agreement.

Two existing statements will need a deliberate update when film arrives, not a silent one:

- `CLAUDE.md`: "Player data is first name + last initial, jersey, positions. Nothing else." Film is more than that.
- The `/privacy` page, which describes only playbook study.

---

## 8. Decisions and open questions for Jeremy

### Decisions this plan needs

- **D1. Where the football rules run.** Recommended: in the web app's code, with the engine returning positions (3.3). Alternative: inside the engine, as the brief words it.
- **D2. Hash and field dimensions on the snap and the team, not on the playbook play** (2.4). Recommended.
- **D3. Snap and play as linked records** (4.4). Recommended.
- **D4. Module boundary by re-exports now, file moves later** (3.2). Recommended. The alternative is to move Install's files first.
- **D5. Order relative to the program plan in TODO** (Varsity, JV, Freshman). Breakdown needs games and opponents, which is the program schedule. Recommended: build `opponents` and `games` once, shared, at milestone 2, and let the program work reuse them.
- **D6. Which field rules Jeremy's team plays under** (NFHS 11-player, or something else), to pick the first preset.

### The brief's open questions

1. What does a Hudl download produce: one file or a clip per play, and at what resolution? What columns are in the breakdown export? Searching did not settle it: one third-party guide says Hudl offers a choice of one file or several and emails a link; another says downloads are restricted. It probably depends on the account. The quickest answer is for Jeremy to download one game and one export and share the file names, sizes and column headings.
2. Which drone angle does the team's own film use?
3. Who verifies the gold-set game, and which game is it?
4. May opponent film be used for training, or only for tagging? Until answered: tagging only.
5. Does the staff want the same depth of breakdown on JV and freshman film as on varsity?
6. Hosting: the repo shows Netlify, Neon and Netlify Blobs. Still needed: which object storage account Jeremy wants film in, and whether there is a preference for where GPUs run.

### Questions the audit added

7. Does the Hudl film include an end zone angle as well as the wide angle? A tight end-zone copy would help line play and hurt nothing.
8. After a film is processed, should RepWon keep the original video, or only the results and a pointer back to Hudl? This drives storage cost and privacy exposure.
9. In the ten tagged games, are the opponent's plays tagged too, and in whose terms?
10. May Breakdown's coach pages assume a coach has already set up formations and naming in Install, or must it work for a school that only buys Breakdown? This decides whether team formation names are required or optional in the rules.

---

## 9. What happens next

Nothing, until Jeremy approves. On approval of D1 to D4, the first work is milestone 0: `shared/field`, the formation rules with tests, the marking page, and the re-export files. No migration is needed for milestone 0.

## 10. Jeremy's answers, 2026-11-28

Recorded from Jeremy's reply. Where an answer was tentative it is marked so.

- **D1, rules in the web app's code:** agreed, tentatively.
- **D2, hash on the snap, not the play:** agreed in general. Jeremy has seen plays with a hash requirement but considers them rare or trick plays. So the play stays hash-free, with room for an optional hash tag later.
- **D3, linked records:** agreed, with an addition. **A pre-snap penalty is not a snap but must be recorded.** Change to 4.3: the film's timeline holds two kinds of row, a snap and a dead-ball event (penalty, yardage, which side). Dead-ball events have no positions or tags, are left out of snap counts and tendencies, and keep the down-and-distance chain correct.
- **D4, re-exports now and file moves later:** agreed, tentatively.
- **D5, games and opponents built once and shared:** yes, tentatively, with a requirement. **The schedule must handle several teams at one level**, for example two freshman teams and two JV teams. Change to 4.2 and to the program plan in `TODO.md`: a team has a level and its own name within the program ("Freshman A", "JV Blue"), a game belongs to one team, and the roster's per-team ticks become a list of the program's teams instead of three fixed boxes (V / JV / F).
- **D6, field rules:** answered "yes"; taken to mean NFHS 11-player. To confirm.
- **Opponent formations.** A competing product names opponent formations with the home team's own formation names; they come out close but not exact. Adopt the same approach: an opponent's alignment is given the name of our nearest saved formation, and how close the match was is stored with it so loose matches can be shown as such. The formation shape in 4.1 is still computed underneath, because it costs nothing and does not depend on any team's names.
- **Film storage.** Nothing moves off Netlify. Film goes to a separate private storage bucket that the browser uploads to directly; the app on Netlify only issues the signed links (6.1).

## 11. Milestone 0, as built (2026-11-28)

Approved by Jeremy: NFHS 11-player field, and go ahead with the hand-marked drive. Built, with no migration and no change to Install's files:

- `src/shared/field`: the field spec (NFHS 11-player preset), the play frame and camera field frame with conversions, the ball's spot (yard line, hash), and the picture-to-field mapping from four or more known spots.
- `src/shared/football`, `src/shared/teams`: re-exports only (step A of 3.2).
- `src/breakdown/rules`: formation read from anonymous positions (receivers per side, strength, quarterback spot, backs, personnel, each with a confidence), and the nearest saved team formation with how close it was.
- `src/breakdown/marking`: the marking page at `/t/<team>/film/mark` (not in the coach menu), scoring per field, and the noise test. The video or picture is opened from the marker's computer and never uploaded; only clicks and answers are kept, in the browser and in an exported file.
- `scripts/breakdown-report.ts`: per-field accuracy, every miss, and the noise table from an exported file.
- ESLint: `src/breakdown` may import only `@/shared` and itself; `src/shared` imports no product.

Not built: `assignmentPaths()` (2.2), which nothing needs until grading.

How it was checked: unit tests for the field math and rules, and one synthetic frame clicked through the page in a browser. No real film has been through it yet.

Things to know before reading results:

- **Strength** is the side with more receivers (tight ends and wings count); a tie goes to the tight end's side, then the wing's, else balanced. If the staff calls strength differently, this is one rule to change.
- **An unbalanced line cannot be told from a tight end** without jersey numbers. The rules take the five in a row centered on the ball as the interior line.
- **Same spots, different players is a different formation.** "Trips Right" with the Z outside and "Trey Right" with the H outside look identical from the press box and carry different calls. `matchFormation` reports the other one as a lookalike with the spots that differ, and caps its confidence at 30% until it knows who is where. A player can carry `may`: the positions the roster gives the jersey number read on him (`positionsByJersey` in `src/shared/roster/rules.ts`). One such player in a spot that isn't his decides between lookalikes, so only confident number reads should be passed. A player listed at both Z and H settles nothing. The marking page shows unsettled lookalikes. Whether numbers can be read at all waits on the first real film (the cost test's players sheet).
- **Jersey numbers are how RepWon tells lookalikes apart, because the Hudl export won't.** Jeremy (2026-12-02): only a handful of games will have a Hudl breakdown; after that RepWon does the breakdown itself, so the staff's typed formation name is not there to fall back on. The engine reports every number read on a track (`Track.jersey_reads`) and the web app votes across the whole clip against the roster (`jerseyOfTrack`, `identify` in `src/breakdown/rules/identity.ts`): numbers are clearest walking out of the huddle or near the camera, not at the snap, so tracks that hold from the huddle to the snap matter. Planned, not built: a lookalike still unsettled after that goes to the coach as one question ("Z or H outside?") on the review screen, and the answer is kept as a label. The Hudl-tagged games (formation names only where the staff typed them) are what RepWon learns from: the number reader, the lookalike rules and their thresholds. Hold one of them back, never used for learning, to measure honestly how often lookalikes come up and how often numbers settle them. After those, RepWon does the breakdown for the staff.
- **Tight end versus wing** depends on a mark being within about a yard of the line. Both count the same for shape and personnel.
- **First noise numbers, from one made-up trips formation only:** with every player off by about a quarter yard, every field held at least 95% of the time. At half a yard, shape held 86%, backs 71%, personnel 69%. At one yard side to side, shape held 62%. Strength was the sturdiest field throughout. Real frames will replace these; if they look similar, the engine's positions need to be good to about half a yard, or the rules need to lean on more than single-player cut-offs.

What is needed from Jeremy: mark one drive from the gold-set game on the page, answer each field, save the file, and share it.

## 12. Added scope, 2026-11-28: opponent playbook and practice plans

Requested by Jeremy. Recorded here as proposals; neither is built and neither is scheduled yet.

### 12.1 Opponent playbook for the scout team

Goal: turn an opponent's film into the plays the scout team runs in practice.

- **One play record, with an owner.** A scout play is a row in `plays` like any other, in the same yards, drawn by the same renderer and printed by the same print page. Proposed change: `plays.opponent_id`, null for our own plays. This replaces the "make a scout card from this snap" idea in 4.4 with a first-class feature.
- **Kept apart from our playbook.** Opponent plays never appear in our Playbook tab, our installs or our players' quizzes on our own plays. The rule that players are only quizzed on approved plays stays; a scout play is shown to the scout team only when a coach puts it in a scout install.
- **Three ways in, cheapest first.** (1) A coach draws it in the existing play builder while watching film: needs no vision at all. (2) From a tagged snap: pre-snap positions become the lineup, and the coach draws the paths. (3) From tracks: each player's tracked path becomes his drawn line, for the coach to clean up. Only (2) and (3) need the vision engine.
- **Grouped the way a scout report is.** Snaps of the same formation and play collapse into one card with a count and when they ran it ("7 times, 4 on third down"). The counts come from the snap record, so this needs no tendency engine.
- **Names.** Opponent formations take our nearest formation name, as decided in section 10. Opponent plays are named by the coach, with Claude offering a name from our terminology.
- **Defense too.** An opponent's fronts and coverages for our offense to practice against use the existing defensive-call play type.

### 12.2 Practice plans

Goal: Breakdown holds the practice plan, in a form a coach who plans in Excel will accept.

- **It is a grid, so make it a grid.** Rows are periods (start time, minutes, name); columns are groups or fields (offense, defense, each position group, scout). Editing should feel like a spreadsheet: type in a cell, tab across, drag to reorder, times recalculate.
- **Meet Excel where it is.** Paste a block of cells from Excel straight into the grid. Import an existing `.xlsx` plan. Export to Excel and print on one page. A coach can keep a spreadsheet habit and still have the plan in RepWon.
- **Templates.** Save a plan as a template (Monday, Tuesday, walk-through) and start each day from one.
- **Where it stops being a spreadsheet.** A team or scout period can hold a script: an ordered list of our plays against a scout look, picked from the playbook, the game plan and the opponent playbook. The script prints as cards for the scout team and can be sent to players as the day's install.
- **Links it gains for free.** A plan belongs to a team and a date, and to a game week through `games`. Practice film (already a film subject in 4.3) can later be matched to the periods it covers.

Placement: Jeremy wants practice plans in Breakdown. They use nothing from the vision engine, so inside `src/breakdown` they are their own area with their own tables (`practice_plans`, `practice_periods`, `period_scripts`), reading plays and games through `src/shared`.

### 12.3 What this changes in the plan

- Neither feature depends on the one-game test passing. Hand-drawn scout plays and practice plans work with no vision at all, so they can ship to coaches while the engine is still being proven. That fits the brief's rule of getting useful work to coaches sooner.
- Both need `opponents` and `games` (4.2) earlier than milestone 2.
- Open questions: what a current practice plan looks like (a real Excel file would settle the grid's columns); whether scripts are part of the first version; and whether these come before or alongside the one-game test.

## 13. Schedule and opponent playbook, as built (2026-11-28)

Jeremy's answers: opponents and games, yes; practice plans, not yet; the opponent playbook is kept **by opponent, season, head coach, OC and DC**; plays should come from film and flow into the scout playbook for the week's install; new tables, an Excel dependency and menu entries approved (no Excel dependency was needed yet).

Built:

- **Migration `0026_breakdown_scout`**: three new tables, `opponents`, `games`, `scout_plays`. It only adds tables; nothing existing changes. Every row has a team, and a game or scout play can only point at an opponent of the same team.
- **Scout** (`/t/<team>/scout`, in the coach menu): opponents grouped by season, each with head coach, OC and DC. The same school in the same season can be added once; next season is a new entry with its own staff and playbook.
- **An opponent's page**: their offense and defense as cards, a tick per play for this week's scout install, edit, remove, print.
- **Drawing their plays**: the existing play builder and defense builder, saving into the opponent's playbook instead of ours.
- **From film**: on the film marking page, a marked snap has "Draw their play from this lineup". It opens the builder with the eleven lined up where they were marked, with the usual letters; the coach draws what each one did. This is the part of "build the plays from film" that works today. Lines from tracked paths wait for the vision engine.
- **Players**: when scout cards are in the week's install, the Study page shows "Scout team cards", a page of the opponent's plays to look at. They are never quizzed.
- **Schedule** (`/t/<team>/schedule`, in the coach menu): this team's games, with each opponent linked to their playbook, and below it the games of every other team the coach is on. A school with two freshman teams and two JV teams makes a team for each.

Two things differ from what sections 4 and 12 proposed:

- **Scout plays have their own table**, not an opponent column on `plays`. About 40 queries across Install read `plays`; one missed filter would put an opponent's play in front of a player as ours. A separate table makes that impossible. The play document, the yards and the renderer are the same, so nothing is lost.
- **Levels are not modeled yet.** Several teams per level works because each is its own team with its own name. A level field and the shared program roster and playbook remain the plan in `TODO.md`.

Install files touched, all small: the two builders take an optional "save somewhere else" setting; the coach menu has two new entries; the player Study page has one new link.

Checked in a browser against a stand-in database (all 27 migrations applied to it): add opponent with staff, duplicate refused, add games including a new opponent, other teams listed, draw from a film lineup, save, card appears, not in our playbook, install tick, edit, player joins and sees the scout cards. That run caught and fixed one bug (the install tick could send the wrong value).

Not checked: the integration test suite, which needs the real test database and will not start in the cloud session. The stand-in database is Postgres-compatible but is not the production engine.

Worth knowing: in the scout builder, "Save this lineup as a formation" saves to **our** formations, as it does everywhere. That may be what a coach wants (a name for their look) or not; say if it should be hidden there.

## 14. Scout naming, 2026-11-28

Jeremy: the scout builder must not save a lineup into our formations; opponent formations and plays are named in our terms, kept in each opponent's scout playbook; where we have nothing similar the app names it; play names are suggested, from our naming scheme where possible. The reason: a scout team runs cards efficiently only when the names are familiar.

Built:

- In the scout builder, "Save this lineup as a formation" is gone.
- Names are suggested as the coach draws, and at once when the lineup came from film. Our words first: the formation of ours that lines up the same way, the play of ours drawn the same way, or the concept word in our naming rules.
- Where nothing of ours fits, a plain name is filled in from common terms: the formation from its shape ("GUN TRIPS", "I PRO", "GUN EMPTY TRIPS"), the play from what was drawn ("VERTICALS", "HITCH-CORNER", "OUTSIDE RUN"). A note says it was named that way, and the coach can change it.
- Each opponent's cards show their formation name and sit together by formation.

No AI is used for these names; it is matching and rules, so it costs nothing per play.

## 15. Two apps, roles, and what a school has bought (2026-11-28)

Jeremy: Install and Breakdown should look like two apps, sold as a bundle or as modules; standard role rules with the ability to customize; protect the data (players can't print the playbook, some coaches can't); players are viewers and never do film breakdown; little to manage, a lot pre-baked; track what each school has bought; the strength call is made when the playbook is read; the switch includes Prospect marked coming soon.

Built:

- **Two apps.** A switch at the top of every coach page: Install, Breakdown, Prospect (coming soon). Each app has its own name, color and menu. Roster and Settings are in both. Breakdown has a home page (next game, opponents, film).
- **What a school has** (migration `0027_access`, table `team_products`): per team and product, on / trial / off, sold as bundle / single module / pilot, an optional end date after which access stops by itself, and who set it and when. RepWon sets it on the admin page. A product a school doesn't have shows a lock on the switch and a "not on your plan" page; its actions refuse. Teams that existed before this are recorded as pilots with both apps. A new team has Install only until RepWon turns Breakdown on.
- **Roles, ready to use**: Head coach, Coordinator, Assistant coach, View only.

  | | Head coach | Coordinator | Assistant | View only |
  | --- | --- | --- | --- | --- |
  | Change the playbook, installs, game plans, lessons | yes | yes | yes | no |
  | Print the playbook, call sheets, wristbands | yes | yes | no | no |
  | See players' results | yes | yes | yes | no |
  | Build opponent playbooks and scout installs | yes | yes | yes | no |
  | Print scout cards | yes | yes | no | no |
  | Break down film | yes | yes | yes | no |
  | Change the schedule | yes | yes | no | no |
  | Add and remove players | yes | yes | no | no |
  | Team settings, coaches and roles | yes | no | no | no |

- **Customizing** (Settings, "Roles and what each can do"): the head coach picks each coach's role and can tick or untick any box for coordinators, assistants and view-only coaches (table `team_role_permissions`). One click returns to the standard. The head coach's own powers and "who manages the team" cannot be changed.
- **Printing.** A coach whose role can't print cannot open the print page, and anything they try to print from the app comes out as a one-line note instead of the plays. Player pages do the same for every player.
- **Players** are not coaches and are not on the grid: they see what a coach sends them (installs, scout cards), cannot break down film, cannot print. Scout cards reach players only when the school has Breakdown.
- **Strength call.** The naming rules read from the playbook now include how the staff calls the strong side (more receivers, or the tight end's side). The coach confirms it with the rest of the naming rules, and the formation rules use it.

Honest limits:

- **Print blocking is a deterrent, not a lock.** A screenshot or a phone photo still works. Nothing in a browser can prevent that.
- **Coaches who join by invite link become Assistant coaches**, as before, but an assistant can no longer print, change the schedule or manage the roster until the head coach changes the role. This changes what existing assistants can do.
- **"View" is not limited by role**, with one exception: players' results pages need the "See players' results" permission. Otherwise every coach on a team can see everything in the apps the school has.
- **Install's buttons are not hidden for a View-only coach.** The action refuses with a message; a form-style button shows an error page. Hiding them is follow-up work.
- Products are tracked per team. When the program level (Varsity, JV, Freshman under one school) is built, what a school bought should move up to the program.
- Checked in a browser against the stand-in database: lock and "not on your plan", the switch and colors, assistant blocked from printing, head coach granting print, view-only blocked from scout editing and film marking. Not checked in a browser: the admin page's product form, and a View-only coach pressing an Install button. Integration tests still cannot run in the cloud session.

### Admin role (added 2026-11-28)

Jeremy: some head coaches are not technologists, so a school needs someone, coach or not, who is in charge of making RepWon work for them.

- A fifth role, **Admin**, sits beside the head coach: everything the head coach can do, including settings, coaches, roles and invites. A team can have several.
- The head coach or an admin gives the role on the roles page. Managing the team cannot be unticked for an admin; anything else can.
- **Handing over the head coach's seat.** The person who sets a team up is its head coach to begin with. If that is the technology person, he invites the real head coach and presses "Make head coach": the coach becomes head coach, and he stays on as an admin. Only the current head coach can do this.
- One thing stays with the head coach alone: deleting every player's data.

Checked in a browser: the role is offered, the handover swaps the two roles, the new admin still manages roles and settings, and only the head coach sees the handover button.

Not built: an admin at the school level across Varsity, JV and Freshman. Today an admin is added per team. That belongs with the program level.

### Changing the head coach needs two people, and everything is logged (2026-11-28)

Jeremy: an admin should be able to change the head coach, with a secondary approval; and this, like basically everything, needs an audit log. Migration `0028_audit` adds `audit_log` and `head_coach_changes`.

**Changing the head coach**

- The head coach handing over his own seat still takes effect at once.
- An admin can only ask. Nothing changes until a second person approves: the head coach or another admin. The person who asked cannot approve, and neither can the person named.
- The request shows as a banner on the roles page with Approve, Decline, or (for the asker) Cancel. One request at a time per team.
- If a team has nobody else who can approve (the head coach left and one admin remains), RepWon approves or declines it on the admin page.
- An admin cannot name himself.

**Audit log** ("Who did what", under Coaches and roles; head coach and admins only)

- Rows are only ever added. Nothing in the app edits or deletes one. Each has who, what, when, and the particulars. The person's name is copied in, so the record still reads right after an account is removed.
- Logged with particulars: role changes, permission changes, resets, every step of a head coach change, and RepWon's changes to what a school has.
- Logged by name: invites and coach removals, join code resets, settings, roster changes including deletions, opponents, games, scout plays and scout installs, opening the playbook print page, and 60 of Install's changing actions (approving a play, saving a game plan, installs, naming, and so on).

Limits, stated plainly:

- **Not logged:** signing in, a coach joining by invite link, anything a player does, pages merely viewed, and RepWon's AI switches and caps. A handful of constant background actions (upload pieces, name suggestions while drawing, job polling) are left out on purpose.
- **Most entries say what was done but not to which play or opponent.** Access and product entries carry full particulars; the rest carry the action name only. Adding the particulars is follow-up work.
- **Install and Breakdown entries are written when the action starts**, so an action that then fails still shows. Access entries are written after the change succeeds.
- **Printing through the browser is not seen by the server.** Opening the print page is logged; pressing Print is not.
- The log is deleted with its team if a team is ever deleted. Nothing in the app deletes teams today.
- There is no RepWon-wide view of the log yet, only per team.

Checked in a browser: an admin's request changes nothing, the admin gets no Approve button, the head coach approves and the roles swap, and the three steps appear in the log.

### Player usage, assigned-set grades, subscriptions, Youth placeholder (2026-11-28)

Jeremy: track players' app usage (time watching film, quizzes taken, study sets studied, practice quizzes); the assigned quiz needs grades, what was right and what needs review; a RepWon admin page for team subscriptions; a youth version later, with a coming-soon placeholder for now.

**Usage** (migration `0029_player_activity`, table `player_activity`)

- Every player page counts the time it is actually in front of the player: it reports every 15 seconds while the tab is showing and stops when the tab is hidden or closed. A glance under two seconds is not recorded. The player is taken from the signed cookie, never from the page.
- Kinds: study home, lessons, study sets, practice quizzes, play quizzes, looking at plays, scout cards, asking the playbook, and **film**.
- **Film time is a slot with nothing in it yet.** Players cannot watch film in the app today, so there is nothing to time. When player film exists it reports into the same table and shows in the same columns.
- Coach Results page: per player for the last 7 days, total time and time by area, and the day last in the app.
- A player's page: time by area for 7 and 30 days, recent visits, and counts of play quizzes started and finished, play-quiz questions right, practice questions answered with average score, lesson checks, and lessons finished.

**Assigned quiz grades**

- A study set is the assigned quiz. On a player's page each set assigned to that player's positions shows a grade, a status (done, done late, in progress, not started) against the due date, the questions **got right**, and the questions that **need review**, lowest score first, with the number of tries.
- The grade is the player's latest answer to each approved question in the set. A question not answered yet counts as zero, so the grade reads as "how much of the assignment is right so far".
- Nothing new is stored for this: it is computed from the answers already kept.

**Subscriptions** (`/admin/subscriptions`, RepWon admins only)

- Every team with Install and Breakdown: on, trial or off; sold as bundle, single module or pilot; last day; a note; when it started and who last changed it.
- Counts across the top (teams, each product on, on trial, ending within 30 days), a search by team, coach or email, and filters for ending soon, on trial, ended or off, bundle, single module.
- Each change is written to that team's log.

**Youth**

- "RepWon Youth, coming soon" is on the front page and on the subscriptions page. Nothing can be sold or switched on as Youth yet.
- The app already has a youth level on a team (it relaxes the approval and quiz rules). That is unchanged and is not the Youth edition.

Limits:

- Time is counted from the day this ships; there is no history before it.
- Time is what the browser reports. A page left open and visible counts even if nobody is looking, and a player who blocks the reports counts as zero.
- The grade counts every approved question in the set's topics, including any written for other position groups.
- Subscriptions are still per team, with no prices, invoices or payments. It records what was sold, not billing.
- Checked in a browser: a visit is timed, the coach sees it, a set shows 33% with one right, one to review and one not answered, and a trial with an end date shows as ending soon. Not checked: a long session across many pages, and the Results page with a full roster.

### Grades right or wrong; pictures and video for concepts and signals (2026-11-28)

Jeremy: a question is pass or fail for most question types, 5 of 10 right is 50%, and draw-the-play questions can earn partial credit. And coaches need to upload pictures and video to teach concepts and the signals for play calls. Migration `0030_teach_media` adds `teach_media` and one nullable column, `answers.score`.

**Grades**

- An assigned study set is graded right or wrong per question on the player's latest answer: right answers over all the set's questions. 5 of 10 is 50%. A question not answered yet is not right. Own-words answers count as right or wrong too, by the same call the app already makes when it marks them.
- A drawn play earns 1, one half, or 0. Half is the right job with one thing off: the right route at the wrong depth, the right route or pull going the wrong way. Anything else wrong is 0.
- Drawn plays are in the real-play quizzes, not in study sets, so the half credit shows in the real-play quiz percentages (by player, by play, by question type). Spaced repetition still treats only a fully right drawing as known.
- Drawn answers from before this change have no stored credit and keep counting as right or wrong.

**Pictures and video** (Install menu, "Media")

- A coach uploads a picture or a short video and says what it teaches: **a signal** (with the call it means) or **a concept** (attached to a topic).
- Players see signals on a new Signals page, linked from Study when there are any, and see a concept's pictures and videos at the top of that topic's lesson. Time on the Signals page is counted with the rest of their usage.
- Pictures are shrunk in the browser to 1600 pixels on the long side before they are sent. Videos go up in 4 MB pieces, each retried on a dropped connection, with progress shown. Limit: 60 MB a video, which is a signal or a rep, not a practice.
- The server checks the first bytes really are a JPEG, PNG, WebP, MP4, MOV or WebM, whatever the file is named. A refused or abandoned upload leaves nothing behind.
- **Private to the team.** These show players. A file is served only to that team's coaches and signed-in players, in ranges of at most one piece; there is no public link, and a signed-out request gets "not found".
- Uploading and removing need the "change the playbook" permission and are logged.

Limits:

- **60 MB is a ceiling set by where files are stored today.** Game and practice film still waits on the storage bucket; this is for teaching clips.
- **A video is stored as uploaded.** Nothing converts it. A phone's MP4 or MOV plays in every current browser; an unusual format may not.
- Media can be attached to a topic or marked as a signal. It cannot yet be attached to one play, one lesson, or a wristband signal entry, and a quiz question cannot show one.
- No approval step: what a coach with the permission uploads is visible to players at once.
- Checked in a browser: a 3000-pixel picture stored at 45 KB; a 12.7 MB video stored in 4 pieces, served in ranges, byte-for-byte identical on the way back, and playing in the page; a signed-out request refused; a script renamed to a picture refused; the player's Signals page and lesson showing them. Not checked: an iPhone MOV, and upload over a poor connection.

### Messages (2026-11-28)

Jeremy: players can send their position coach, a coordinator or the head coach questions about a topic, a play or anything else, and position groups have threads. Migration `0031_messages` adds five tables; nothing existing changes.

**What players do**

- Ask a coach: pick who it is for (position coach, a coordinator, the head coach, each shown with the coach's name), what it is about (general, one of the team's topics, one of its approved plays), and type the question. A topic's lesson has an "Ask a coach about this" link that fills the topic in.
- Read and write in their position group's thread (receivers, linebackers, and so on). A player in two groups has two.
- See "Messages (2 new)" on their Study page.

**What coaches do** (Install menu, "Messages")

- "For you": open questions addressed to them. A position-coach question goes to the coach who ticked that player's group, or to the head coach when nobody has. Then questions waiting on other coaches, each position thread, and answered questions.
- Answer, mark answered or reopen. A player writing again reopens it.
- Each coach ticks the position groups they coach.

**The safeguards, because the players are minors**

- **No private line between one adult and one player.** Every coach whose role answers messages can read every thread. Who a question is "for" only decides whose list it tops. The screen tells the player so before sending.
- **Players cannot message each other**, except in their position group's thread, which every coach is in.
- **Text only.** Players cannot send pictures, files or links that open as anything but text.
- **Nothing is deleted.** The head coach or an admin can hide a message from players; the staff still sees it, marked as hidden, and the hiding is logged.
- **A switch.** The head coach or an admin can turn messages off for the team; players can then read but not send.
- A player can send 30 messages an hour, and a message is at most 1,000 characters.
- Answering needs a new permission, "Answer players' messages" (standard for everyone but view-only coaches). Replies, hiding, the switch and position picks are in the audit log.
- The privacy page now says what is kept and who can read it.

**Limits**

- **No notifications outside the app.** No email, text or push: players have no accounts or phone numbers on file, by design. A coach or player sees new messages when they open the app.
- **Parents are not in it.** Some schools and leagues require a parent or second adult to be copied on any message to a minor. Here every coach can read every thread, but a parent cannot. Check what your district and state association require before turning it on for a school.
- **Messages are on by default** for a team, with the switch to turn them off.
- No search, no attachments from coaches, no reactions, no editing.
- A question is about one topic or one approved play by name; it does not link to a timestamp in film.
- Checked in a browser: asking from a lesson, the coach's list, answering, the unread count, another player refused on both a question and another group's thread, hiding a message, picking positions, the off switch, and the log. Not checked: many players at once, or a thread with hundreds of messages.

### Messages: decisions and coach email (2026-11-28)

Jeremy's answers: messages start **on** for a team; coaches **do** get email; parent access is **not required** (the film product schools already use has none), so none is built.

**Email to coaches** (migration `0032_coach_notify`, one small table for each coach's choice)

- When a player writes, the coach the thread is for gets an email: the coach who has that player's position group, a coordinator, or the head coach, as the question was addressed. For a position thread it is the coaches of that group.
- One email per thread until the coach opens it, not one per message.
- **The email never carries what the player wrote.** It says who wrote and what about, with a link into the app. A minor's words stay in the app, not in a coach's personal inbox.
- Each coach can untick "Email me" on the Messages page. A coach whose role can't answer messages gets none.
- Sending happens after the player's message is saved and answered, so a slow or failed email never holds up or loses a message.

**To switch it on, three things in Netlify's settings, which only Jeremy can do:**

1. An account with the email service the code uses (Resend), and the sending domain verified there.
2. Environment variable `RESEND_API_KEY`: the key from that account.
3. Environment variable `EMAIL_FROM`: the address mail comes from, for example `RepWon <messages@yourdomain>`.

Until both variables are set nothing is sent, and the Messages page says so.

Limits:

- **No email has actually been sent.** The choice of who is emailed and when was run against a test database (addressed coach, fallback to the head coach, no repeat until opened, opt-out, barred role). The call to the email service itself is written from its documented shape and has not been run against the real service.
- If a question is addressed to a position coach whose role has been barred from answering messages, nobody is emailed; it still shows in every coach's list.
- Players are never emailed: they have no email on file.
- Other email (invites, password reset) still does not exist; this adds only message notifications.

## 16. Plan from here

In order. Items 1 to 3 need nothing from Jeremy.

1. **Finish access**: hide buttons a role can't use; enforce `results.view`; a level on each team and products at the school level.
2. **Vision engine, started without film**: `services/vision-engine` in Python with the open-source stack (RF-DETR detection weights Nano to Large, a permissively licensed tracker, OpenCV), its `LICENSES.md`, the request and result contract from 3.3, and a command that runs a clip and writes tracks. Proven here only as far as "it installs and runs on a test clip on a CPU".
3. **Run/pass and result rules** written against the track format, tested on made-up tracks.
4. **First real film** (needs a short clip from Jeremy): run detection and tracking on it, look at what the camera actually gives, pick the registration approach.
5. **Hand-marked drive** (needs a drive marked by Jeremy on the marking page): the formation accuracy numbers, and the first labels for the yard-line model.
6. **One-game test** (needs the gold game verified, the Hudl export, and a GPU account).
7. **Film upload and storage** (needs a storage account).
8. Practice plans, when the spreadsheet arrives.

What only Jeremy can supply: a short clip and later a full game; the Hudl breakdown export; a GPU account and a storage account (paid accounts in his name, with keys handed over through the secure form, never pasted in chat); the practice plan spreadsheet; and the answers still open in section 8.

"One drive marked" means a football drive: one series of plays from one game, marked on the film marking page. It is not a storage drive or bucket. Nothing is uploaded for it; the page saves a small file of clicks and answers.

## 17. Vision engine, first cut (2026-11-28)

`services/vision-engine` (Python). Built with the open-source stack and run end to end on a CPU:

- RF-DETR Small for detection, ByteTrack for tracking, jersey-color team split, an optional fixed field mapping from spots marked on the film marking page, and the result file from 3.3 (positions over time, team, confidences, run time).
- `LICENSES.md`: every direct dependency and the weights, and a scan of all 85 installed packages. Nothing is GPL or AGPL and Ultralytics is not present. Two things are not permissive and are listed there: NVIDIA's GPU runtime libraries, and the LGPL FFmpeg inside the OpenCV package.
- Unit tests for the team split, the field mapping and the result file.

What the one test run showed, on a public sample clip of two basketball players: both found with high confidence, tracked, and split into two teams. One player was lost behind the other and came back as a new track. About 3 frames a second on a CPU including model load, so a CPU is fine for trying a short clip and useless for a game.

It has not seen football film. Wide sideline film has players a fraction of the size of that sample, twenty-two of them, in piles. Nothing here says how well it will do; the first real clip will.

Session note: the detection weights and sample clip are downloaded from `repo.roboflow.com` and `media.roboflow.com`. A cloud environment named "reps" that allows those two hosts was created for this repository.

## Sources for the outside facts

- GPU prices: [RunPod's 2026 provider comparison](https://www.runpod.io/articles/guides/top-serverless-gpu-clouds), [RunPod vs Modal listed prices, September 2026](https://www.glamdringresearch.com/post/runpod-vs-modal), [Modal per-second pricing summary](https://markaicode.com/pricing/modal-pricing/), [six providers compared](https://tech-insider.org/gpu-cloud-providers-serverless-gpu-pricing-modal-runpod-nebius-2026/)
- RF-DETR licences: [Roboflow's RF-DETR licensing page](https://roboflow.com/model-licenses/rf-detr), [RF-DETR docs](https://rfdetr.roboflow.com/latest/), [rfdetr-plus on PyPI](https://pypi.org/project/rfdetr-plus/), [Roboflow forum on XL sizes](https://discuss.roboflow.com/t/plan-required-for-new-rfdetrlarge-sizes/11827)
- Hudl downloads: [Pixellot's guide to downloading from Hudl](https://docs.pixellot.tv/portal/en/kb/articles/downloading-video-from-hudl-to-upload-to-vidswap), [SportsRecruits help article](https://help.sportsrecruits.com/hc/en-us/articles/7989831712781)
- Field markings: [WIAA on hash marks](https://www.wiaawi.org/about-wiaa/news/field-markings-hash-marks), [NSAA football notes](https://secure.nsaahome.org/textfile/fbl/fbnotes.pdf), [hash mark distances by level](https://en.wikipedia.org/wiki/Hash_mark_(sports))
