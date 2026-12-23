# Krikbuzz Live

A mobile-first real-time cricket match centre. This repository is the **foundation phase**: a
production-shaped MERN setup with real MongoDB-backed authentication and a responsive dashboard
skeleton that every upcoming feature module can plug into.

> **Foundation scope.** Real and working: Express API, MongoDB models, pure cricket rules engine,
> transactional match service and single-instance automatic demo simulator, JWT auth, role checks,
> admin provisioning script, fan/admin authentication UI and protected dashboard routing.
> Visual preview only (clearly labelled static demo data): live scoreboard, commentary, prediction
> panel, leaderboard, fan chat, Ask the Match and admin controls. Match HTTP routes, WebSocket
> transport, prediction scoring, AI commentary, AI moderation and Q&A are **not** implemented yet.

## Tech stack

| Layer    | Tools                                                                                   |
| -------- | --------------------------------------------------------------------------------------- |
| Frontend | React 19, Vite, JavaScript, Tailwind CSS v4, React Router, Zustand, Axios, Lucide React |
| Backend  | Node.js, Express 5, JavaScript ES Modules, MongoDB + Mongoose, JWT, bcrypt, Zod         |
| Testing  | Vitest, Supertest, `mongodb-memory-server` (isolated test database)                     |

Deferred on purpose: `ws`, Gemini/Groq, Redis Pub/Sub.

## Folder structure

```
.
├── client/                      # React (Vite) single-page app
│   ├── public/images/           # Stadium visual for the auth screen
│   ├── src/
│   │   ├── components/          # Navbar, AuthForm, ProtectedRoute, Scoreboard, FanChat, ...
│   │   ├── data/demoMatch.js    # STATIC demonstration data (single source for previews)
│   │   ├── layouts/             # AuthLayout (split screen), DashboardLayout
│   │   ├── pages/               # AuthPage (3 modes), DashboardPage
│   │   ├── services/            # Axios instance + auth API calls
│   │   ├── stores/              # Zustand auth store (token, user, session restore)
│   │   ├── utils/               # Formatting, API error parsing, form validation
│   │   ├── App.jsx              # Routes + protected route wiring
│   │   ├── index.css            # Design tokens + shared component classes
│   │   └── main.jsx
│   ├── index.html
│   ├── vite.config.js           # Dev proxy: /api -> http://localhost:5000
│   └── package.json
├── server/                      # Express API and match services (ES modules)
│   ├── config/                  # env validation (Zod), MongoDB connection
│   ├── controllers/             # HTTP handlers (auth)
│   ├── engines/                 # Pure cricket state transitions
│   ├── middleware/              # authenticate/authorize, Zod body validation, error handling
│   ├── models/                  # User, Match, Ball, Prediction, ChatMessage
│   ├── routes/                  # /api router + auth routes
│   ├── scripts/create-admin.js  # Backend-only administrator provisioning
│   ├── services/                # Auth business logic
│   ├── tests/                   # Vitest + Supertest suites, including engine unit tests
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

Open `http://localhost:5173`, create a fan account at `/signup`, and you land on the dashboard.
Vite proxies `/api` to `http://localhost:5000`, so no CORS setup is needed in development.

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
| `SIMULATOR_ENABLED` | Enables the future simulator outside test mode; defaults to `true`. |
| `SIMULATOR_INTERVAL_MS` | Simulator interval from 1–3000 ms; defaults to `2500`. |
| `DEMO_MAX_OVERS` | Default over limit for the automatic demo match; defaults to `5`. |
| `VITE_API_BASE_URL` | Public browser API base URL; defaults to `/api` for the local Vite proxy. |
| `API_PROXY_TARGET` | Optional Vite development proxy target; defaults to `http://localhost:5000`. |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | One-time inputs for `npm run create-admin`; supply through the command environment, not frontend variables. |

In development, an ephemeral JWT secret is generated if `JWT_SECRET` is empty or missing, so
sessions reset whenever the backend restarts. Production refuses to start without both
`MONGODB_URI` and `JWT_SECRET`. Vite only exposes names beginning with `VITE_`; keep all credentials
and other backend settings server-side. Test mode forces `SIMULATOR_ENABLED` off. These settings
configure the forthcoming simulator but do not start one in this phase.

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

## Frontend routes

| Route         | Access                                | Purpose                                     |
| ------------- | ------------------------------------- | ------------------------------------------- |
| `/login`      | public                                | Fan login                                   |
| `/signup`     | public                                | Fan signup                                  |
| `/admin/login`| public (requires an admin account)    | Administrator login                         |
| `/dashboard`  | authenticated fans and administrators | Main dashboard with all feature previews   |
| `/` and `*`   | redirect                              | Redirect to `/dashboard` (then `/login`)    |

### Dashboard sections

The single dashboard page contains scroll-linked sections so dedicated feature routes can be added
later without redesigning the shell: `Live Match`, `Scorecard`, `Ball-by-Ball Commentary`,
`Predictions`, `Leaderboard`, `Match Interaction` (Fan Chat + Ask the Match tabs) and
`Administrator Controls` (rendered only for administrators).

Desktop uses a ~65/35 split (match centre / interaction panel) with predictions and leaderboard
beneath. Mobile stacks: sticky compact score bar → predictions → live match → scorecard → interaction
→ commentary → leaderboard, with a fixed bottom navigation that never covers content
(`padding-bottom` reserves its height).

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
cd server && npm test       # Vitest + Supertest, 84 tests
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
transitions and untruncated ordered replay; simulator unit tests cover weights and lifecycle.

## Demo data vs. real data

`client/src/data/demoMatch.js` is the **only** source of match, commentary, leaderboard, chat and
Q&A content on the dashboard. Everything from it is static and labelled as such in the UI
("Demo Match", "Preview data", "Sample data", "Sample standings", "Static preview"). Nothing in
the UI reports a connected WebSocket, live fan counts, live AI output, or a successful prediction,
chat or Q&A submission. All authentication data is real and stored in MongoDB.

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
- Admin-triggered match-control routes and delivery scheduling controls
- WebSocket endpoint `/ws?matchId=demo&since=sequence` (`type: "ball"` events with increasing `seq`)
- `GET /api/matches`, `GET /api/matches/:id/balls?since=sequence`
- Prediction submission, server-side locking and scoring (10 / 3 / 0 points)
- Leaderboard API and full-page table
- Fan chat persistence, AI moderation and rate limiting
- Ask the Match AI answers (verified match data vs. unsupported questions)
- AI commentary generation workers and full commentary page
- Dedicated SPA routes per feature, refresh tokens, auth rate limiting, password reset

## Known limitations

- Development without `MONGODB_URI` uses a throwaway in-memory database; restart resets accounts.
- The live scoreboard is a hand-authored coherent snapshot (T20 chase), not derived from recorded
  deliveries yet. When the simulator lands, totals should be derived from `Ball` documents.
- No refresh-token rotation; when the JWT expires the fan signs in again.
- Auth endpoints have validation but no rate limiting yet.
- The dashboard's admin section is an honest placeholder; it exposes no match controls.

## Suggested next module

**Match API + Live Ball Feed**: expose `GET /api/matches` and
`GET /api/matches/:id/balls?since=sequence`, then attach the WebSocket server to the exported HTTP
server in `server.js`. Reuse the transactional service and `applyDelivery` engine rather than
reimplementing match state transitions. Replace `demoMatch` reads in `Scoreboard`, `CurrentOver`, `CommentaryFeed`
and `MatchStatusBar` with a store fed by those endpoints — the component contracts already accept
the same shapes.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for data model conventions, auth design and the full
future-contract mapping.
