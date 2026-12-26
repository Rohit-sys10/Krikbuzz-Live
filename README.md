# Krikbuzz Live

A mobile-first real-time cricket match centre. The foundation, Module 2 live-match data and
Module 2.5 resource optimization, commentary history and dashboard refinements are implemented on
a production-shaped MERN stack.

> **Implemented:** Express API, MongoDB models, pure cricket rules engine, transactional match
> service, single-instance automatic demo simulator, match discovery/replay/admin simulation REST
> endpoints, WebSocket live/replay delivery, the synchronized protected dashboard, JWT auth, role
> checks and admin provisioning. Prediction submission, server-side over locking and settlement,
> restart recovery, the cross-cycle leaderboard and their dashboard integrations are implemented.
> Fan Chat includes moderated submission, approved history and live WebSocket updates.
> Module 6 adds durable AI-assisted commentary, verified gzip archives and Ask the Match.

## Tech stack

| Layer    | Tools                                                                                   |
| -------- | --------------------------------------------------------------------------------------- |
| Frontend | React 19, Vite, JavaScript, Tailwind CSS v4, React Router, Zustand, Axios, Lucide React |
| Backend  | Node.js, Express 5, JavaScript ES Modules, MongoDB + Mongoose, JWT, bcrypt, Zod         |
| Testing  | Vitest, Supertest, `mongodb-memory-server` (isolated test database)                     |

The backend supports OpenAI moderation, Gemini generation and optional Groq generation fallback.
Redis Pub/Sub remains deferred.

## Folder structure

```
.
├── client/                      # React (Vite) single-page app
│   ├── public/images/           # Stadium visual for the auth screen
│   ├── src/
│   │   ├── components/          # Dashboard, scorecard, ball feed, auth and feature-state components
│   │   ├── hooks/               # Shared match synchronization and view hooks
│   │   ├── layouts/             # AuthLayout (split screen), DashboardLayout
│   │   ├── pages/               # DashboardPage, AuthPage (3 modes), match route redirect
│   │   ├── services/            # Shared Axios instance + auth/match API calls
│   │   ├── stores/              # Zustand auth and authoritative match stores
│   │   ├── utils/               # Formatting, match view adapter, API errors, form validation
│   │   ├── App.jsx              # Routes + one app-level match synchronizer
│   │   ├── index.css            # Design tokens + shared component classes
│   │   └── main.jsx
│   ├── index.html
│   ├── vite.config.js           # Dev proxy: /api -> http://localhost:5000
│   └── package.json
├── server/                      # Express API and match services (ES modules)
│   ├── config/                  # env validation (Zod), MongoDB connection
│   ├── controllers/             # Thin HTTP handlers (auth, matches)
│   ├── engines/                 # Pure cricket state transitions
│   ├── middleware/              # authenticate/authorize, Zod body validation, error handling
│   ├── models/                  # User, Match, Ball, Prediction, ChatMessage
│   ├── routes/                  # /api router + auth and match routes
│   ├── scripts/create-admin.js  # Backend-only administrator provisioning
│   ├── services/                # Auth, transactional match and simulator services
│   ├── tests/                   # Vitest + Supertest suites, including match API integration tests
│   ├── utils/                   # JWT, bcrypt, HttpError, cricket calculations
│   ├── validators/              # Zod request schemas
│   ├── app.js                   # Express app factory (no listening)
│   ├── server.js                # HTTP server, DB connection, graceful shutdown
│   └── vitest.config.js
├── ARCHITECTURE.md              # Data model, auth design, future compatibility contracts
├── .env.example                 # Shared local environment template
└── README.md
```

## Getting started

### Prerequisites

- Node.js 20.19 or newer.
- A MongoDB connection string for real persistence. Transactional match services require a replica
  set or sharded cluster (MongoDB Atlas supports this); a standalone server is insufficient.

> **Local fallback:** if `MONGODB_URI` is left empty while `NODE_ENV` is `development`, the server
> starts a temporary single-node in-memory MongoDB replica set via `mongodb-memory-server`. This
> supports transactions locally, but data is lost when the server restarts. `MONGODB_URI` is
> mandatory in production.

### 1. Configure environment (repository root)

```bash
cp .env.example .env        # fill in local MongoDB/JWT settings as needed
```

The backend and Vite read this root `.env` regardless of their working directory.
Existing process/platform environment variables take precedence over this local file.
Never put backend secrets in `VITE_` variables: Vite exposes those to browser code.

### 2. Backend

```bash
cd server
npm install
npm run dev                 # http://localhost:5000
```

Check it:

```bash
curl http://localhost:5000/api/health
# {"status":"ok"}
```

### 3. Frontend

```bash
cd client
npm install
npm run dev                 # http://localhost:5173
```

Open `http://localhost:5173` and create a fan account at `/signup` to use the protected live
dashboard. `/dashboard` is the canonical match centre; `/matches/demo` redirects there.
Administrators can sign in at `/admin/login` and use the dashboard's one-delivery control.
In development, administrators can also pause or resume the automatic simulator.
Vite proxies `/api` and upgrades `/ws` to `http://localhost:5000`, so no CORS setup is needed in development.
Browser authentication is tab-local: refreshing a tab restores only that tab's
`sessionStorage` JWT/user pair. Logging out or receiving a 401 in one tab does not
modify another same-origin tab's session.

### 4. Create an administrator

Administrators cannot be created through the public API. Provision one from the backend:

```bash
cd server
ADMIN_NAME="Match Admin" ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD="ChangeMeAdmin1" npm run create-admin
```

Then sign in at `/admin/login`. The script validates the inputs, hashes the password with bcrypt,
refuses to overwrite an existing account, and works against whatever `MONGODB_URI` is configured.

## Environment variables

Use the repository-root `.env` locally. Set production values in the deployment platform instead
of uploading a local `.env`: Render receives backend variables (`NODE_ENV`,
`MONGODB_URI`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `CLIENT_URL`); Vercel receives the public
`VITE_API_BASE_URL` build variable. Platform-provided values override local dotenv values.

| Variable | Purpose |
| --- | --- |
| `PORT` | Backend port. Defaults to `5000` locally and uses Render's injected value when deployed. |
| `NODE_ENV` | `development`, `test`, or `production`; defaults to `development`. |
| `MONGODB_URI` | MongoDB connection string; required in production. |
| `JWT_SECRET` | Backend-only signing secret (at least 32 characters); required in production. |
| `JWT_EXPIRES_IN` | Token lifetime; defaults to `7d`. |
| `CLIENT_URL` | Comma-separated exact browser origins. Development defaults to `http://localhost:5173`. Production allows only configured HTTPS origins. |
| `SIMULATOR_ENABLED` | Enables automatic deliveries in development; defaults to `true`. Production/competition mode always enables the simulator; test mode always disables it. |
| `SIMULATOR_INTERVAL_MS` | Automatic simulator target interval from 1–3000 ms; defaults to `2500`. |
| `SIMULATOR_MANUAL_CONTROLS` | Administrator pause/resume and one-delivery controls. Defaults to `true` in development and `false` in production. |
| `SIMULATOR_START_PAUSED` | Start the development simulator paused; defaults to `false`. A configured pause requires explicit administrator resume. |
| `SIMULATOR_IDLE_PAUSE` | Legacy setting. Runtime keeps automatic idle pause disabled. |
| `DEMO_MAX_OVERS` | Legal-ball limit is six times this per-innings over count; defaults to `5`. |
| `BALL_ARCHIVE_ENABLED` | Explicitly enables completed-cycle archival; defaults to `false` so existing records are never migrated automatically. |
| `BALL_RETENTION_HOURS` | Minimum age for individual delivery retention before archival; defaults to `24` (range 1–720). |
| `BALL_ARCHIVE_INTERVAL_MS` | Delay between bounded archival passes; defaults to `900000` (15 minutes). |
| `VITE_API_BASE_URL` | Public browser API base URL; defaults to `/api` for the local Vite proxy. |
| `API_PROXY_TARGET` | Optional Vite development proxy target; defaults to `http://localhost:5000`. |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | One-time inputs for `npm run create-admin`; supply through the command environment, not frontend variables. |

In development, an ephemeral JWT secret is generated if `JWT_SECRET` is empty or missing, so
sessions reset whenever the backend restarts. Production refuses to start without both
`MONGODB_URI` and `JWT_SECRET`. Vite only exposes names beginning with `VITE_`; keep all credentials
and other backend settings server-side. Test mode forces automatic simulation off. The server
connects to MongoDB, verifies transaction support, idempotently initializes the `demo` match, and
then starts the automatic loop unless the demo has a persisted manual pause. Production disables
idle pause and requires explicit opt-in for manual controls. The viewer endpoint remains available,
and explicit pause/resume preserves match and sequence state. Each tick waits for the previous operation and targets one
delivery per configured interval. Graceful shutdown drains in-flight simulation and archival work
before closing the database.

Archival is opt-in. When enabled, the server archives eligible deliveries from completed demo cycles
only after the configured retention period. It stores at most 200 deliveries per gzip batch, caps
compressed documents at 512 KiB, verifies SHA-256 and decompressed event content before deleting
source documents, and performs archive insertion/deletion in one transaction. An active commentary lease keeps its delivery hot. Pending or expired work archives with terminal template text. Replay transparently merges live and
archived records in sequence order. No TTL index or permanent history deletion is used.

An isolated replica-set measurement over 31 existing Ball documents recorded 13,899 BSON bytes;
gzip-compressed JSON was 985 bytes (7.09% of sampled BSON bytes). Archiving those 31 events used
1,244 archive BSON bytes plus 4,096 index bytes, or 172.3 measured bytes/event in that test database.
This is a sample result, not a guarantee of Atlas index allocation or production compression.

### WebSocket and local reliability testing

The backend exposes the native WebSocket contract:

```text
/ws?matchId=demo&since=<sequence>
```

Run the focused backend suite and frontend tests/build:

```bash
cd server && npm test
cd ../client && npm test && npm run build
```

Run the 50-client benchmark from the server package. It starts its own loopback server and temporary
MongoDB replica set. The workload uses 14 deterministic demo balls at a 2.5-second cadence,
10 planned reconnects, one match-isolation probe and an asynchronous mock commentary provider.

```bash
cd server
npm run test:ws-load
```

The script reports p50, p95, p99 and maximum for post-commit delivery, transaction and match
computation, and simulator invocation to client receipt. It checks the one-second target for
every expected live receipt, the three-second publication cadence, sequence and room integrity,
replay overlap, and socket cleanup. Its CPU and memory readings cover the Node process.
The loopback run measures local behavior. Production should use exactly one simulator-owning
backend instance.

## API reference (implemented)

All errors use the shape `{ "error": { "code", "message", "details?" } }`.

### `GET /api/health`

`200` → exactly `{ "status": "ok" }`

### `POST /api/auth/signup`

```json
{ "name": "Cricket Fan", "email": "fan@example.com", "password": "FanPassword1" }
```

`201` → `{ "token": "<jwt>", "user": { "id", "name", "email", "role": "fan" } }`
Public signup **always** creates a `fan`; any submitted `role` is ignored.
Validation rules include a 2 to 60 character name, a valid email, and a password with at least
eight characters, at most 72 UTF-8 bytes, and a letter and a number. Legacy passwords above
the bcrypt byte limit need to be reset through an authorized administrative workflow.
`409 EMAIL_IN_USE` for duplicates (email is normalized to lowercase).

### `POST /api/auth/login`

```json
{ "email": "fan@example.com", "password": "FanPassword1", "expectedRole": "fan" }
```

`200` → `{ "token", "user" }`. `expectedRole` is optional; the `/admin/login` form sends
`"admin"` and receives `403 ROLE_NOT_ALLOWED` when the verified account is not an administrator.
Wrong credentials always return the same `401 INVALID_CREDENTIALS` message.

### `GET /api/auth/me`

Requires `Authorization: Bearer <token>`. `200` → `{ "user": { "id", "name", "email", "role" } }`.
`401 INVALID_TOKEN` for malformed or expired tokens.

### `GET /api/matches`

Publicly lists match snapshots:

```json
{
  "matches": [{
    "matchId": "demo", "cycle": 1, "status": "upcoming", "innings": 1,
    "teams": [
      { "id": "aurora-falcons", "name": "Aurora Falcons", "shortName": "AUR" },
      { "id": "cinder-waves", "name": "Cinder Waves", "shortName": "CND" }
    ],
    "battingTeam": "aurora-falcons", "bowlingTeam": "cinder-waves",
    "runs": 0, "wickets": 0, "legalBalls": 0, "overs": "0.0",
    "runRate": 0, "lastSeq": 0, "maxOvers": 5,
    "striker": { "id": "af-ari-vale", "name": "Ari Vale" },
    "nonStriker": { "id": "af-mira-sol", "name": "Mira Sol" },
    "bowler": { "id": "cw-asha-ember", "name": "Asha Ember" }, "target": null
  }]
}
```

Each public team includes its player `id`, `name` and `battingOrder` so the scoreboard can render
real player figures. The projection omits private/internal fields such as MongoDB identifiers and
the squads' non-display metadata.

### `GET /api/matches/:id/balls?since=<seq>`

Public replay validates `since` as a non-negative safe integer (default `0`) and returns every
matching event after that sequence, ascending, with no server-side truncation:

```json
{ "balls": [{ "matchId": "demo", "seq": 35, "cycle": 1, "innings": 1,
  "over": 6, "deliveryInOver": 2, "batRuns": 1, "extras": 0, "totalRuns": 1,
  "isLegal": true, "isWicket": false, "scoreAfter": { "runs": 43, "wickets": 2, "legalBalls": 32 } }] }
```

An empty replay is `{ "balls": [] }`; unknown matches return `404 MATCH_NOT_FOUND`, and invalid
query values return `400 VALIDATION_ERROR`.

### `GET /api/matches/:id/balls/history?before=<seq>&limit=<n>`

Returns an older commentary page in ascending sequence order, with an exclusive `before` cursor and
a bounded limit (default `60`, maximum `100`): `{ "balls": [...], "hasMore": true }`. It reads both
live and archived history without changing the existing replay contract.

### `POST /api/matches/:id/viewers`

Public dashboard heartbeat body: `{ "viewerId": "<stable browser-tab id>" }`. In development this
refreshes the idle-pause viewer lease. The response includes current simulator status. In production
viewer tracking is a no-op.

### Simulator status and controls

`GET /api/matches/:id/simulator`, `POST /api/matches/:id/simulator/pause`, and
`POST /api/matches/:id/simulator/resume` require an administrator. On Render, set
`SIMULATOR_MANUAL_CONTROLS=true` and keep `NODE_ENV=production`. Mutations return
`403 SIMULATOR_CONTROLS_DISABLED` when controls are disabled. While automatic simulation is
running, a manual delivery returns `409`. Conflicting commands also return `409`.
A confirmed manual pause survives backend restarts and remains in effect until an administrator
resumes it. Use pause for temporary maintenance and resume before the competition needs live play.

### `GET /api/matches/:id/storage`

Administrator-only on-demand logical storage report: uncompressed BSON data plus index bytes for
the database, ball/archive collection stats, and gzip measurements over a bounded sample of existing
Ball documents. It does not modify the sample records.

### `POST /api/matches/:id/simulate`

Requires `Authorization: Bearer <token>` for a database-verified administrator. Unauthenticated
requests receive `401`, fans receive `403`, and unknown matches receive `404`. A successful `200`
returns `{ "event", "scoreboard", "transition" }`. The generated outcome is committed through the
same transaction path as the automatic simulator; requests are serialized with automatic ticks.

### Prediction API

`POST /api/matches/:id/predictions` requires a fan Bearer token. The dashboard sends the cycle
from the displayed prediction window:

```json
{ "cycle": 1, "innings": 1, "over": 1, "bucket": "6-10" }
```

`bucket` is one of `"0-5"`, `"6-10"` or `"11+"`; `innings` is 1 or 2 and `over` is a positive
integer. `cycle` is an optional positive integer for compatibility with existing callers. A
supplied cycle that has already changed returns `409`. A successful response is
`201 { "prediction": ... }` with the persisted cycle, prediction,
status and settlement fields. `GET /api/matches/:id/predictions` uses the same fan authorization and
returns only the authenticated user's records. Invalid bodies return `400`; unauthenticated and
non-fan callers receive `401` and `403`; unknown matches return `404`.

Eligibility is derived from the persisted match. Over 1 is open when the match/innings initializes;
the first over of a later innings opens immediately after its innings transition. The eligible over
locks at its first delivery attempt, including a wide or no-ball. A transaction writes the Match
document for prediction submission, serializing acceptance against delivery transactions. Past,
started and unsupported future overs return `409`.

Settlement sums persisted `Ball.totalRuns` for the over, including extras. Six legal deliveries end
an ordinary over; an innings-ending shortened over settles against its final partial total. Totals
0-5, 6-10 and 11+ map to the corresponding buckets; exact predictions score 10, adjacent buckets
score 3 and non-adjacent predictions score 0. Pending records with no recoverable final result are
voided; startup recovery settles closed overs from stored balls/archives and only updates pending
records, so retries do not award points twice. The unique user+match+cycle+innings+over index allows
one submission per fan in each demo cycle without replacing history.

### `GET /api/matches/:id/leaderboard`

Publicly returns `{ "matchId", "leaderboard": [...] }` across all match cycles. Entries include
rank, `{ "id", "name" }`, total points, prediction count and correct-prediction count; private user
fields are omitted. Ordering is total points, correct count, prediction count, case-insensitive
fan name, then user ID. Empty matches return an empty array. A minimal match-scoped WebSocket
`leaderboard` marker follows successful settlement; clients fetch the authoritative REST result
after a marker or reconnect. `prediction-window` events and reconnect sync publish server-derived
eligibility without a ball sequence number.

## Frontend routes

| Route         | Access                                | Purpose                                     |
| ------------- | ------------------------------------- | ------------------------------------------- |
| `/login`      | public                                | Fan login                                   |
| `/signup`     | public                                | Fan signup                                  |
| `/admin/login`| public (requires an admin account)    | Administrator login                         |
| `/matches/:matchId` | redirect                         | Redirect to the canonical dashboard |
| `/matches`    | redirect                              | Redirect to `/matches/demo`                  |
| `/dashboard`  | authenticated fans and administrators | Live match centre and dashboard sections |
| `/` and `*`   | redirect                              | Redirect to `/dashboard`                     |

### Dashboard sections

The dashboard retains its original layout and scroll-linked sections: `Live Match`, `Scorecard`,
`Ball-by-Ball Commentary`, `Predictions`, `Leaderboard`, `Match Interaction` (Fan Chat + Ask the
Match tabs) and `Administrator Controls` (rendered only for administrators). The prediction card
uses the authenticated tab user's persisted predictions and authoritative prediction-window events;
the leaderboard card renders public API rankings. Fan Chat uses approved match history and the
shared match socket. Ask the Match uses the authenticated match API.

Desktop uses consistent 65/35 grid rows: live scoreboard with predictions, scorecard with
leaderboard, then commentary with match interaction. Mobile stacks those same cards into one column;
the fixed bottom navigation never covers content (`padding-bottom` reserves its height). The default
commentary feed shows the current and preceding over, with older history fetched only when expanded.
Commentary labels use one-based over/delivery identifiers, while scoreboard overs remain derived from
legal-ball counts.

## Design system

Tokens live in `client/src/index.css` (Tailwind v4 `@theme`):

| Token            | Value     | Use                          |
| ---------------- | --------- | ---------------------------- |
| `background`     | `#0B1018` | App background               |
| `surface`        | `#192333` | Cards                        |
| `surface-2`      | `#131B27` | Secondary surfaces / inputs  |
| `primary`        | `#10B981` | Accent, live indicators, CTAs|
| `foreground`     | `#F1F5F9` | Main text                    |
| `muted`          | `#94A3B8` | Secondary text               |
| `warning`        | `#F59E0B` | Pending / preview states     |
| `danger`         | `#F43F5E` | Wickets, errors              |

Typography: Manrope (display, via `font-display`) and Inter (body). Dark mode only in this phase.
All score numerals use `tabular-nums`.

## Fan Chat and AI configuration

Authenticated `POST /api/matches/:id/chat` accepts `{ text }` (1–280 characters after trimming).
Approved submissions return `201 { message }`; moderation rejection returns `422`, and an
unavailable decision returns `503`. Each account has five validated attempts per rolling ten seconds
across tabs and matches, with `Retry-After` on `429`. Public `GET /api/matches/:id/chat` serves approved
messages newest first with a `before` cursor and a page size of 20 by default (maximum 50). The
dashboard merges POST, history and live messages by ID and recovers up to 100 recent messages on reconnect.

Configure provider keys, model IDs and RPM/RPD caps in the backend environment using the names in
`.env.example`. Keep keys out of `VITE_` variables. A provider with incomplete configuration is
disabled. Set `AI_MODERATION_FALLBACK` to `gemini` or `groq` to enable a configured structured
classifier when OpenAI cannot decide. A confirmed rejection is final. Provider concurrency, deadline
and per-purpose caps are configurable. Each provider has at most one scheduled retry, and requests
over concurrency are shed. Chat limits and local provider counters are per process and reset at restart.

## Match commentary and Ask the Match

Every committed delivery includes a template summary. `AI_BALL_COMMENTARY_ENABLED=true` persists
pending work for up to eight deliveries per worker batch. Set the generation provider model, RPM,
RPD and TPM from the quota available to this process. Configure the per-purpose ceilings in
`.env.example`. `AI_COMMENTARY_QA_RESERVE_PERCENT` defaults to 25% of shared generation-provider
requests and configured tokens, rounded down in whole units. Gemini's daily cap resets at Pacific
midnight. Groq and OpenAI use a rolling 24-hour local cap. The provider still enforces its own
limits, and local counters reset on restart.

The dashboard labels AI-selected wording once it is persisted. Template text remains available
during generation, failure or quota exhaustion. At 2.5 seconds per delivery, a budget of 50
commentary requests per day covers at most 400 of 34,560 deliveries (1.16%) at the eight-ball limit,
before token and failure losses. Effective coverage depends on the actual batch size.

Authenticated `POST /api/matches/:id/ask` accepts `{ question }` with 1 to 160 trimmed
characters and still returns `{ answer }`. Pass the optional `conversationId` from a prior
response to ask a follow-up. Each account has five validated attempts per minute, with
`Retry-After` on 429. Answers are private to the tab and render as plain text.

Ask about the live score, previous innings, players at the crease, batting or bowling figures,
player comparisons, boundaries, extras, dot balls, recent deliveries, overs and over comparisons,
chase requirements, phases, partnerships and match summaries. For example, ask "Compare Ari Vale
and Mira Sol by runs" and then "What is the second player's strike rate?" Named stands require
recorded evidence for both batters. Phase labels divide the scheduled innings into thirds.
Previous-cycle support covers its final over when the archived or live boundary is verifiable.
Official powerplay analysis, predictions, private data and absent or incomplete statistics are
unavailable. Delivery-derived full-cycle reads are capped at 1,500 attempts.

Local statistical matching and bounded Gemini/Groq intent planning share the existing AI provider
and Q&A quota controls. Verified facts come from MongoDB and the existing hot/cold replay layer.
The model can choose among exact server-authored phrasings. The dashboard labels recorded-data
fallback when generation is unavailable or the match advances during formatting. Conversations
expire after 20 minutes of inactivity or when the cycle changes. Only five recent turns of
resolved references are retained in process memory.

### Module 6.4 isolated benchmark

From `server/`, run `node --import ./tests/setup.js scripts/module6-benchmark.js` to reproduce the
storage fixture on a disposable replica set. The realtime and commentary figures below are
historical Module 6.4 results. Use `npm run test:ws-load` for the current loopback measurement
and the backend integration suite for mocked provider failure coverage.

- **Realtime:** 50 clients, 10 completed reconnects, 30 replayed deliveries and 570 live latency
  samples over 12 observed sequences. Publish-to-receive p95 was 9 ms and max was 10 ms. Maximum
  reconnect-to-sync time was 29.02 ms. Maximum observed delivery interval was 2,538 ms. There were
  zero missing, duplicate or out-of-order balls, invalid sync cursors or unexpected closes. Zero
  sockets remained after the test.
- **Commentary:** The mock took four seconds to approve the first batch, then returned a 429
  with a ten-minute cooldown. Two requests carried four deliveries each. At load completion,
  four deliveries had AI wording, four had template fallback and five were pending. After drain,
  four of 13 deliveries had AI wording (30.8%) and nine fell back. AI finalization took
  4,581?12,127 ms from delivery completion. Template finalization took 683?20,465 ms.
- **Storage:** 742 deliveries from 12 completed five-over cycles and an active cycle were measured
  with 30 synthetic users, 120 predictions and 120 chat messages. Database BSON plus indexes fell
  from 508,196 to 180,220 bytes. Ball and archive collections fell from 398,765 to 78,789 bytes.
  The 718 cold deliveries used 42,407 bytes including archive indexes, or 59.06 bytes/delivery.
  The other collections used 101,431 bytes, including users (13,392), Match (12,807),
  predictions (49,454) and chat (33,778).

For capacity planning at 2.5 seconds per delivery, budget about 18.00 MB for one hot day and
2.04 MB per additional archived day at the measured mix, plus archival lag and other collections.
As an illustration, 30 days from an empty database with 24-hour retention, about 420 additional
hot deliveries for the 15-minute archive scan and cycle boundary, 10 predictions per cycle,
120 chat messages per day and a fixed user/Match footprint project to about 149.84 MB. At an
assumed 512 MiB cap that leaves about 369 MiB of headroom. The actual deadline, storage cap,
starting usage, fan activity and deployment index growth determine production headroom. The
benchmark used template-heavy stored data and loopback transport.

Module 7.4.3 reran the fixture. For 742 deliveries, total logical BSON plus indexes was
508,222 bytes before archival and 180,498 bytes afterward. The 718 archived deliveries used
42,659 bytes including archive indexes, and the largest archive document was 2,730 bytes.
For a shared-cluster illustration, assume 30 days, continuous production, local simulation
two hours daily, 2.5-second deliveries, 24-hour hot retention in both databases, and a small
archive backlog. At 521 bytes per hot ball, 59.4 bytes per archived ball, 180,000 combined
predictions and 4,200 chat messages, the estimate is roughly 160 MB with archival or 660 MB
with the same balls kept hot. Add existing usage and reserve headroom for users, match records,
index growth, longer commentary, and archival lag. The ball measurements include template-heavy
commentary. These are synthetic logical sizes, and Atlas allocation and real traffic will vary.

### Production availability

The deployed API reports `503 BACKEND_UNAVAILABLE` when MongoDB is disconnected or the backend is
draining shutdown. The readiness check reflects driver connection state and does not probe Atlas
on every request. The simulator resumes persisted state after startup, including a confirmed
manual pause. The per-match write queue rejects overload at 256 admitted operations for one match.
Render Free web services spin down after 15 minutes without inbound traffic and can take about
a minute to wake. Background simulation alone does not keep the instance available. Use an
always-on instance for an always-live demo and keep one simulator owner during deploys. A rolling
deploy can overlap old and new processes, and the process-local queue cannot coordinate them.

[Render Free web services](https://render.com/docs/free) and [Render deploys](https://render.com/docs/deploys)

## Testing and build checks

```bash
cd server && npm test       # Vitest + Supertest
cd client && npm test       # Vitest
cd client && npm run build  # Vite production build
```

The server suites use isolated in-memory databases and a single-node replica set for transaction
integration tests (`tests/helpers/testDb.js`). They never read `MONGODB_URI` from the environment,
so they cannot touch a real database. Covered:
exact health response, registration validation, duplicate/normalized email, password hashing and
hash exclusion, login success/failure, admin role-gated login, missing/invalid/expired JWTs,
fan/admin middleware restrictions, and database uniqueness constraints/indexes for `User`, `Match`,
`Ball`, `Prediction` and `ChatMessage`. The live-match foundation suite checks simulator
configuration, fictional team integrity and match-id/since validators. Pure cricket engine tests
cover scoring, extras, statistics, over/innings transitions, wickets, results and immutability.
Match-service integration tests cover transactions, rollback, concurrency, restart recovery, cycle
transitions, archive integrity/retry and replay across archive boundaries; match API integration
tests cover public projections, bounded history, authorization, viewer heartbeats, storage reporting,
delivery persistence and cycle continuity. Simulator unit tests cover weights, idempotent
pause/resume, idle behavior and manual-pause precedence. Dashboard presentation tests cover current /
previous-over selection, grouping and one-based delivery notation. Prediction integration tests
cover fan authorization, all buckets, duplicate and concurrent submissions, locking on legal and
illegal first deliveries, race with over start, cycle identity, extras, shortened overs, conditional
settlement/recovery and privacy-safe leaderboard ranking. WebSocket tests cover multi-client ball,
prediction-window and leaderboard events plus replay/reconnect ordering. Client tests verify API
contracts, tab-local auth, stale-window rejection and keeping non-ball events out of ball sequences.
Module 5.4 passed 191 backend and 30 frontend tests and the production build. Provider responses
were mocked. Separate deterministic checks exercised sender expiry and the one-retry limit under
concurrent calls. The bounded loopback benchmark used an isolated
replica set, 50 clients and 10 reconnects. Across 12 deliveries and 570 live latency samples, p95
was 8 ms and max was 9 ms, with zero missing, duplicate or out-of-order deliveries, unexpected
closes or samples above one second. Vite reports the existing advisory for the >500 kB JavaScript chunk.

## Frontend match synchronization

The app-level synchronizer fetches the match snapshot and replays deliveries after the last
applied sequence over one match-scoped native WebSocket, reconnecting with REST recovery as needed.
The dashboard registers a stable viewer ID during bootstrap. A Zustand match store
deduplicates by `matchId + seq`, keeps snapshots monotonic across cycles, and retains only the latest
60 recent deliveries. Expanded commentary keeps up to 240 older deliveries and pages on demand. The
backend retains replay continuity across live and compressed archive batches. The dashboard scoreboard,
mobile bar, current over, scorecards, previous-innings summary and ball feed all read this same
state. The store also holds the authoritative prediction window and feature-refresh revisions;
prediction records stay in component state scoped to the current tab user. Prediction-window and
leaderboard messages do not advance ball sequences. Leaderboard state is recovered from REST on a
marker or reconnect; no per-ball polling is used. Failed requests retain the last snapshot with an
explicit reconnecting/stale message and retry action; no static score fallback is used.
`/matches/:matchId` redirects to the protected `/dashboard` route. Admin-triggered and automatic
deliveries share the server processing path.

## Production deployment

**Render backend** with service root `server` and one instance:

- Install with `npm ci --omit=dev`. Start with `npm start`. Use Node.js 20.19 or newer.
- Set `NODE_ENV=production`, `MONGODB_URI` for a transaction-capable MongoDB deployment,
  `JWT_SECRET` (32 or more characters), and `CLIENT_URL` to the exact HTTPS frontend origin.
  Render provides `PORT`. The server listens on `0.0.0.0` in production. Configure the
  health check at `/api/health`. Keep the production database separate from local development.
  Once Vercel assigns the production domain, update `CLIENT_URL` on Render to that exact
  origin, for example `https://your-project.vercel.app`, and redeploy the existing service.
  HTTP CORS and browser WebSocket upgrades both use this allowlist.
- Provision an admin separately with `npm run create-admin` and `ADMIN_NAME`, `ADMIN_EMAIL`,
  and `ADMIN_PASSWORD` against the intended MongoDB database.
- For chat, set `OPENAI_MODERATION_API_KEY`, `OPENAI_MODERATION_MODEL`, `OPENAI_MODERATION_RPM`,
  and `OPENAI_MODERATION_RPD`, or configure the supported moderation fallback. For generation,
  set `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_RPM` and `GEMINI_RPD`, with optional matching
  `GROQ_*` settings. Opt into AI commentary with `AI_BALL_COMMENTARY_ENABLED=true` and verified
  `GEMINI_TPM` or `GROQ_TPM` capacity. See `.env.example` for the remaining optional caps.
- Enable `BALL_ARCHIVE_ENABLED` only after verifying database capacity and retention needs.
  The simulator runs continuously in production.

**Vercel frontend** with project root `client` and the Vite preset:

- Install with `npm ci`, build with `npm run build`, publish `dist`.
- Set `VITE_API_BASE_URL=https://krikbuzz-live-ey9w.onrender.com/api` in the Production environment
  before deployment. Keep Vercel's system environment variable exposure enabled so the build can
  enforce an HTTPS backend URL. Browser WebSocket connections use
  `wss://krikbuzz-live-ey9w.onrender.com/ws` directly. The Vite proxy serves local development.
- `client/vercel.json` provides the SPA fallback for direct navigation and reloads. For another
  static host, configure the equivalent fallback and keep static asset requests routed to their files.
- The build uses React's production runtime even when the local root `.env` sets the backend to
  development. The dashboard chunk loads after authentication.

[Render WebSockets](https://render.com/docs/websocket) and
[Vercel SPA rewrites](https://vercel.com/docs/frameworks/frontend/vite)

## Authentication storage trade-off

The JWT and user profile are stored in tab-local `sessionStorage` through the Zustand store; Axios
reads the active tab's token for each request. Separate tabs therefore retain independent fan/admin
sessions, and a 401 only clears the matching tab session. **Trade-off:** `sessionStorage` remains
JavaScript-readable, so an XSS bug could steal the token. Production hardening should use an
httpOnly + `Secure` + `SameSite` cookie with a CSRF strategy; `services/api.js` is the single request
boundary.

## Intentionally deferred

- Additional simulator owners / distributed coordination (one simulator-owning backend instance only)
- Refresh tokens, auth rate limiting, password reset

## Known limitations

- Development without `MONGODB_URI` uses a throwaway in-memory database; restart resets accounts.
- `/dashboard` is the authenticated live match centre; `/matches/:matchId` redirects to it.
- Only one simulator-owning backend is supported; deployment must not run multiple automatic
  simulator instances for the same database.
- Archival is disabled by default and currently targets completed demo cycles; enable it explicitly
  only after validating the deployment database and its transaction support.
- No refresh-token rotation; when the JWT expires the fan signs in again.
- Auth endpoints have validation but no rate limiting yet.
- Sending chat requires a reliable moderation decision from a configured provider.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for data model conventions, auth design, request flow and
the implemented Module 3/4 contracts.
