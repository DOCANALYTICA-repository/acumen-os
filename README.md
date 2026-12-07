# Acumen event website

Website for Acumen: home page, registration with teams, 5 rounds (Round 1 host-led guesstimate, Rounds 2/3/5 played off the site with "mark as done" and organiser marks, Round 4 an economy simulation with a setup auction), organizer admin panel and analytics. Built from the Acumen PRD.

## Run it locally

Requires Node.js 20+ and a Postgres database: a free test Supabase project, or a local one from
`npx prisma dev --name acumen-test`. Copy `.env.example` to `.env` and fill in `DATABASE_URL` and `DIRECT_URL`
(see [docs/deploy.md](docs/deploy.md#local-development)).

```bash
npm install
npm run db:reset   # WIPES the database in .env, then loads rounds, sample guesstimates and demo teams
npm run dev        # http://localhost:3000
```

Test logins are listed at the top of `prisma/seed.ts` (admin, judge, demo participants). Change or delete them before going live. `SEED_DEMO=0 npm run db:reset` seeds without demo teams.

## What's where

| Area | Path |
| --- | --- |
| Home page (content editable in Admin → Content & settings) | `src/app/page.tsx` |
| Register / log in | `src/app/(auth)` |
| Team dashboard: create/join team, invite code, payment proof, rounds, results | `src/app/dashboard` |
| Round pages for teams (guesstimate answer screen, mark-as-done, simulation, legacy Excel/submission types) | `src/app/rounds/[id]` (`live-player.tsx` for the guesstimate) |
| Guesstimate: host screen (projector) | `src/app/host/[roundId]` |
| Guesstimate: state, scoring, polling API | `src/lib/live-quiz-types.ts` (scoring tiers), `src/lib/live-quiz.ts`, `src/lib/live-quiz-commands.ts`, `src/app/api/live/[roundId]` (GET state, POST commands/answers) |
| Admin panel | `src/app/admin` |
| Judge scoring | `src/app/judge` |
| CSV exports | `src/app/api/admin/export/[kind]` |
| Protected file downloads | `src/app/api/files/[...path]` |
| Database schema | `prisma/schema.prisma` |
| Scoring + leaderboard | `src/lib/scoring.ts` |
| Economy simulation: template, engine, auction, persistence | `src/lib/sim/` (`model.ts`, `engine.ts`, `service.ts`) |
| Simulation workspace (participants) | `src/app/rounds/[id]/sim-view.tsx`, `sim-workspace.tsx` |
| Simulation control room (organisers) | `src/app/admin/simulation/[roundId]` |

Registration is one wizard (modelled on Bidwave): the captain enters the team name, both members, a password, then pays on the payment portal (link and step-by-step guide set in Admin → Content) and attaches the receipt. The team is active immediately; organisers review receipts in Admin → Teams and can reject one, which locks the team until the captain re-uploads. Only the captain logs in. Payment receipts are the only files stored by the site (locally in `./storage`, git-ignored; Supabase Storage when deployed). Round work lives on Google Classroom / Drive and is shared as links.

## How the main rules work

- **Teams**: everyone registers individually, then creates a team (becomes lead, gets a 6-character invite code) or joins with a code. Teams are exactly 2 people (`TEAM_SIZE` in `src/lib/rounds.ts`): a team with 1 member is Incomplete and cannot pay or enter rounds, and a full team stops accepting joins. The registration deadline is set in Admin → Content & settings; rosters lock at the deadline.
- **Payment**: the lead uploads a screenshot + transaction ID. It is auto-accepted (team becomes Paid); admins can reject it on the Teams page. Duplicate transaction IDs are flagged.
- **Rounds**: only Paid, non-disqualified teams can enter. Scheduled rounds open/close on their dates (IST).
- **Round 1, Guesstimate (round type `QUIZ`)**: host-led. An admin opens the host screen (Admin → round → Open host screen) on the projector and opens the lobby; teams join by opening the round on any device. Whichever question the host shows (forwards or back, or by number), every team sees that question with a box for one number and a Save button. Any teammate can save; the latest save counts, and it can be changed while the host is on that question. Scoring per question by percentage error from the correct answer: within 5% = 5, within 15% = 4, within 20% = 3, within 25% = 2, within 30% = 1, otherwise 0 (tiers in `src/lib/live-quiz-types.ts`). Each question has a timer (60 s by default; change it, pause, or add 15 s on the host screen) with beeps at 10 s and 5–1 s; answers lock at 0 and the host presses Next to move on. Questions can store hints: with the round's hints switch on (Admin → round), the host screen can show the current hint on the projector; with it off, no hint text leaves the server, and team devices never receive hints. The question set lives in `prisma/guesstimates.ts`. "End round" locks all answers, writes marks and shows teams a read-only answer sheet (correct answers and points appear once results are published). "Reopen" undoes an accidental end; "Reset game" wipes answers and marks. State is polled about once a second.
- **Rounds 2, 3 and 5, off-platform (round type `MANUAL`)**: the round happens elsewhere (in person, or Google Classroom). Teams press "Mark as done" (and can undo until marks are entered). The admin round page lists every eligible team with its done status and a marks box; set maximum marks and an optional link (e.g. the Classroom assignment) in the round settings. Only organiser marks count on the leaderboard.
- **Elimination**: on Results, pick "Top N by <round or overall>" for the next round; only those teams can enter it.
- **Leaderboard**: each round is converted to a percentage of its max marks. Overall = weighted average over the rounds reached so far (a round counts once it is live or closed, or once anyone has a score in it, along with every earlier round). Final weights are 5 / 5 / 20 / 30 / 40 (Round 1 → 5); before the last round, the weights of the rounds reached are rescaled to 100% (after Round 2: 50/50; after Round 3: 16.7/16.7/66.7). Weights are set per round in Admin → round. Results shows each round's current share and a cut-off preview (who goes through, who is cut, the cut-off score, ties at the line) before any cut is applied.
- **Round 1 answers CSV**: Admin → Results → "Round 1 answers CSV": every team's answer to every question with variance, band and points, a check against the current scoring tiers, and team totals against the marks on record.
- **Round 4, Economy simulation (round type `SIMULATION`)**: about eight teams (one per company type: eight types, each with four deal partners) run companies in one shared electric-mobility economy for five simulated years (one decision window per year; 9 minutes each by default, about 45 minutes in total).
  - **Setup auction**: every team starts with the same budget. Lots are business identities (the ten industry roles: EV maker, battery maker, charging, swapping, fleet, delivery, leasing, recycling, fleet software, maintenance) and resources with lasting perks (prime location, patents, cheap power, skilled workforce, brand ambassador, land, permits, customer data). The organiser opens one lot at a time; bids are live with a soft close; budgets are enforced and every team must keep enough for an identity. Teams without an identity at the end get a leftover one at the reserve price. Unspent budget becomes starting cash. Organisers can skip the auction and auto-assign identities.
  - **Each year** teams set price, production, new capacity, bank borrowing/repayment and spending on six levers: marketing, sales force, customer service, employee welfare, technology & R&D, sustainability. Levers drive four indices (technology, brand, customer satisfaction, employee satisfaction, 0–100) that change demand, unit costs and effective capacity, with diminishing returns and carry-over between years.
  - **Deals**: supply contracts (only along real input relationships), technology licences, loans between companies and co-marketing alliances. The deal type fixes what it does; units, prices, fees, interest and duration are negotiated. Accepted deals are binding and change both companies' results. Everyone sees who has deals with whom; terms stay private.
  - **Economy**: GDP growth (market size), inflation (costs, wages, price level), interest rate, corporate tax (losses carry forward), consumer confidence and EV adoption. Every market also has a simulated incumbent, so market share is meaningful even with one team per role. Scheduled and live events, and the control room's economy controls, move these parameters. **Saved events**: build events ahead of time in the control room ("Create an event" → "Save for later", using a preset or simple fields for demand %, cost %, tax, interest, inflation, GDP and confidence); during any open year press "Run now" to announce one to every team immediately. It applies when that year is processed, and the saved copy stays in the library for reuse (resets and template reloads keep it).
  - **End**: awards for most profitable, highest revenue, highest market share, best return, fastest growing, happiest customers, best employer, most innovative, strongest brand, top deal-maker and biggest taxpayer. Marks combine profit (ROE), revenue, market share, satisfaction, brand and reliability (weights and floor configurable) and are written to the round's scores.
  - All outcomes come from a deterministic server-side engine (`src/lib/sim/engine.ts`). Participants may use any outside tools, including AI; there is no AI inside the platform.
  - Use the dry run in the control room to test a configuration with bot teams before the event. Do not deploy or migrate the schema while a simulation is running.
- **Judged link rounds**: the `SUBMISSION` round type (teams submit up to 5 links; judges mark them with a rubric) still works if you create such a round, but the seeded event doesn't use it. Off-platform rounds take an optional link when a team marks them done. Nothing except payment proof is uploaded to the site.

## Not in v1 yet

- Email (OTP login, confirmations, announcements by email) — needs an email provider such as Resend or Brevo.
- Bulk ZIP download of submissions, certificate generation (handled outside the site per PRD), virus scanning.

## Deploying

Vercel for the site and Supabase for the database and file storage. Step-by-step instructions are in [docs/deploy.md](docs/deploy.md). In short: create the Supabase project and a private `uploads` bucket, run `npm run db:setup` once against it, then import the repo on Vercel with the variables from `.env.example`.

## Docs

- [Deploying the site](docs/deploy.md): Vercel + Supabase setup, limits, registration test checklist.
- [Simulation calculations](docs/simulation-calculations.md): everything the Round 4 engine computes.
