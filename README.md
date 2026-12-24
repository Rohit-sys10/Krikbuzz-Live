# Krikbuzz Live

A mobile-first real-time cricket match centre. The foundation, Module 2 live-match data and
Module 2.5 resource optimization, commentary history and dashboard refinements are implemented on
a production-shaped MERN stack.

> **Implemented:** Express API, MongoDB models, pure cricket rules engine, transactional match
> service, single-instance automatic demo simulator, match discovery/replay/admin simulation REST
> endpoints, WebSocket live/replay delivery, the synchronized protected dashboard, JWT auth, role
> checks and admin provisioning. Prediction scoring, leaderboard, fan chat, Ask the Match and AI
> remain future work;
> their dashboard sections are honest disabled or empty states.

## Tech stack

| Layer    | Tools                                                                                   |
| -------- | --------------------------------------------------------------------------------------- |
| Frontend | React 19, Vite, JavaScript, Tailwind CSS v4, React Router, Zustand, Axios, Lucide React |
| Backend  | Node.js, Express 5, JavaScript ES Modules, MongoDB + Mongoose, JWT, bcrypt, Zod         |
| Testing  | Vitest, Supertest, `mongodb-memory-server` (isolated test database)                     |

Deferred on purpose: Gemini/Groq, Redis Pub/Sub. Native `ws` is implemented for Modules 3.1–3.4.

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

- Node.js 20 or newer (tested on Node 24).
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
Vite proxies `/api` to `http://localhost:5000`, so no CORS setup is needed in development.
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
of uploading a local `.env`: Railway receives backend variables (`PORT`, `NODE_ENV`,
`MONGODB_URI`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `CLIENT_URL`); Vercel receives the public
`VITE_API_BASE_URL` build variable. Platform-provided values override local dotenv values.

| Variable | Purpose |
| --- | --- |
| `PORT` | Backend port; defaults to `5000`, uses Railway's injected value when deployed. |
| `NODE_ENV` | `development`, `test`, or `production`; defaults to `development`. |
| `MONGODB_URI` | MongoDB connection string; required in production. |
| `JWT_SECRET` | Backend-only signing secret (at least 32 characters); required in production. |
| `JWT_EXPIRES_IN` | Token lifetime; defaults to `7d`. |
| `CLIENT_URL` | Comma-separated allowed browser origins; defaults to `http://localhost:5173`. |
| `SIMULATOR_ENABLED` | Enables automatic deliveries in development; defaults to `true`. Production/competition mode always enables the simulator; test mode always disables it. |
| `SIMULATOR_INTERVAL_MS` | Automatic simulator target interval from 1–3000 ms; defaults to `2500`. |
| `SIMULATOR_MANUAL_CONTROLS` | Development-only administrator pause/resume and one-delivery controls; defaults to `true`. |
| `SIMULATOR_START_PAUSED` | Start the development simulator paused; defaults to `false`. A configured pause requires explicit administrator resume. |
| `SIMULATOR_IDLE_PAUSE` | In development, pause after 30 seconds with no active dashboard viewers and resume only from an idle pause when a viewer returns; defaults to `true`. |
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
then starts the automatic loop. Production is competition mode: the loop always runs, idle pause is
disabled, and manual simulator controls return `403`. Development controls are configurable; viewer
heartbeats expire after 30 seconds, idle pause never overrides a manual pause, and pause/resume does
not modify match or sequence state. Each tick waits for the previous operation and targets one
delivery per configured interval. Graceful shutdown drains in-flight simulation and archival work
before closing the database.

Archival is opt-in. When enabled, the server archives eligible deliveries from completed demo cycles
only after the configured retention period. It stores at most 200 deliveries per gzip batch, caps
compressed documents at 512 KiB, verifies SHA-256 and decompressed event content before deleting
source documents, and performs archive insertion/deletion in one transaction. Records marked with
`commentaryStatus: "pending"` stay in the live collection. Replay transparently merges live and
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

Run the 50-client concurrency script only against an isolated local or explicitly authorized test
server. It does not create a simulator and does not target public or production hosts:

```bash
cd server
WS_LOAD_TEST=true API_TEST_URL=http://127.0.0.1:5000/api \
WS_TEST_URL=ws://127.0.0.1:5000/ws npm run test:ws-load
```

The script tracks duplicates, missing and out-of-order sequences, reconnection replay and
`publishedAtMs`-based end-to-end latency for every client. It reports minimum, average, p95, p99,
maximum and violations over 1000 ms. Do not interpret an average or p95 alone as acceptance:
any individual delivery over one second is reported. Production WebSocket hosting must support
long-lived upgrade connections and should run exactly one simulator-owning backend instance.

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
Validation rules: name 2–60 chars, valid email, password 8–72 chars with a letter and a number.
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
`POST /api/matches/:id/simulator/resume` require an administrator. Pause/resume are development-only
and return `403 SIMULATOR_CONTROLS_DISABLED` when disabled by configuration or in competition mode.
Manual pause is never auto-resumed by viewer activity. The existing
`POST /api/matches/:id/simulate` endpoint is also disabled in competition mode.

### `GET /api/matches/:id/storage`

Administrator-only on-demand logical storage report: uncompressed BSON data plus index bytes for
the database, ball/archive collection stats, and gzip measurements over a bounded sample of existing
Ball documents. It does not modify the sample records.

### `POST /api/matches/:id/simulate`

Requires `Authorization: Bearer <token>` for a database-verified administrator. Unauthenticated
requests receive `401`, fans receive `403`, and unknown matches receive `404`. A successful `200`
returns `{ "event", "scoreboard", "transition" }`. The generated outcome is committed through the
same transaction path as the automatic simulator; requests are serialized with automatic ticks.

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
Match tabs) and `Administrator Controls` (rendered only for administrators). The match panels use
the live API; unfinished feature sections show disabled or empty states instead of sample activity.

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

## Testing and build checks

```bash
cd server && npm test       # Vitest + Supertest, 115 tests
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
previous-over selection, grouping and one-based delivery notation. The client package has no lint or test script configured; its production build is the available
automated check. Module 2.5 browser smoke checks were performed at 1440px desktop and 390px mobile
for paired card alignment, mobile overflow, expandable commentary and simulator controls.

## Frontend match synchronization

The app-level synchronizer fetches the match snapshot, then replays deliveries after the last
applied sequence every 2.5 seconds using the existing Axios instance. Dashboard viewers also send a
stable heartbeat for development idle-pause handling. A Zustand match store
deduplicates by `matchId + seq`, keeps snapshots monotonic across cycles, and retains only the latest
60 deliveries for rendering; older commentary is fetched in bounded pages only when expanded. The
backend retains replay continuity across live and compressed archive batches. The dashboard scoreboard,
mobile bar, current over, scorecards, previous-innings summary and ball feed all read this same
state. Failed requests retain the last snapshot with an explicit reconnecting/stale message and
retry action; no static score fallback is used. `/matches/:matchId` redirects to the protected
`/dashboard` route. Admin-triggered and automatic deliveries share the server processing path.

## Authentication storage trade-off

The JWT and user profile are stored in `localStorage` through the Zustand store, so sessions
survive refreshes and work with the separate Express API. **Trade-off:** `localStorage` is readable
by JavaScript, so an XSS bug could steal the token. Mitigations in this phase: short-lived
credentials are avoided (7-day JWT is configurable), React escapes rendered text by default, the
token is only attached to API requests by the Axios interceptor, and 401 responses clear the
session. For a production hardening pass, move to an httpOnly + `Secure` + `SameSite` cookie with a
CSRF strategy; the `services/api.js` boundary is the single place to change.

## Intentionally deferred

- Additional simulator owners / distributed coordination (one simulator-owning backend instance only)
- WebSocket endpoint `/ws?matchId=demo&since=sequence` (`type: "ball"` events with increasing `seq`)
- Development-only administrator pause/resume controls and bounded opt-in ball archival are
  implemented; distributed simulator ownership remains unsupported.
- Prediction submission, server-side locking and scoring (10 / 3 / 0 points)
- Leaderboard API and full-page table
- Fan chat persistence, AI moderation and rate limiting
- Ask the Match AI answers (verified match data vs. unsupported questions)
- AI commentary generation workers and full commentary page
- Refresh tokens, auth rate limiting, password reset

## Known limitations

- Development without `MONGODB_URI` uses a throwaway in-memory database; restart resets accounts.
- `/dashboard` is the authenticated live match centre; `/matches/:matchId` redirects to it.
- Polling is temporary until Module 3 WebSocket delivery. Only one simulator-owning backend is
  supported; deployment must not run multiple automatic simulator instances for the same database.
- Archival is disabled by default and currently targets completed demo cycles; enable it explicitly
  only after validating the deployment database and its transaction support.
- No refresh-token rotation; when the JWT expires the fan signs in again.
- Auth endpoints have validation but no rate limiting yet.
- Prediction, leaderboard, chat and Ask the Match sections remain disabled/empty until their
  respective APIs are implemented.

## Suggested next module

**Module 3 — WebSocket/replay integration**: attach the WebSocket server to the exported HTTP
server in `server.js`, replay from each client's last `seq` using the existing
`GET /api/matches/:id/balls?since=sequence` contract, and publish committed Ball events only after
the match transaction succeeds. Keep the REST scoreboard snapshot as the initial synchronization
source and retain polling as a fallback only if the next module requires it.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for data model conventions, auth design, request flow and
the Module 3 integration boundary.
