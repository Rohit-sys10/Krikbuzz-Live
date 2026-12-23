# Krikbuzz Live — Architecture

This document describes the foundation architecture: how requests flow, how data is modelled,
how authentication and authorization work, where the boundaries between real and static data sit,
and how the mandatory future competition contracts fit in without rewrites.

## 1. System overview

```
┌──────────────────────────────┐        ┌────────────────────────────────┐
│  client/  (React + Vite SPA) │        │  server/  (Express 5 ESM API)  │
│                              │        │                                │
│  React Router routes         │  HTTP  │  routes/ → middleware/         │
│  Zustand auth store          │ ─────► │  → controllers/ → services/    │
│  Axios (Bearer interceptor)  │  /api  │  → models/ (Mongoose)          │
│  Design-token UI components  │        │                                │
│  demoMatch.js (static only)  │        └───────────────┬────────────────┘
└──────────────────────────────┘                        │
   Vite dev proxy: /api → :5000                ┌─────────▼─────────┐
   Production: VITE_API_BASE_URL               │  MongoDB Atlas    │
                                               │  users, matches,  │
                                               │  balls, preds,    │
                                               │  chat messages    │
                                               └───────────────────┘
```

- `server/app.js` builds the Express application only; `server/server.js` owns the Node
  `http.Server`, database connection and graceful shutdown. The exported `server` instance is the
  attachment point for the future `ws` WebSocket server.
- In development, Vite proxies `/api` to `http://localhost:5000`, so the browser only talks to one
  origin. `CLIENT_URL` (comma-separated) governs CORS when the frontend is hosted separately.
- Every future feature module follows the same layering as auth:
  `routes/` (wiring) → `middleware/` (auth, validation) → `controllers/` (HTTP mapping) →
  `services/` (business logic) → `models/` (persistence).

## 2. Backend foundation

| Concern              | Where                              | Notes                                                                    |
| -------------------- | ---------------------------------- | ------------------------------------------------------------------------ |
| Environment          | `config/env.js`                    | Zod-validated; production requires `MONGODB_URI` + `JWT_SECRET` (≥32); simulator interval is 1–3000 ms and disabled in tests |
| Database             | `config/db.js`                     | MongoDB URI when set; transaction-capable in-memory replica set fallback |
| Security headers     | `app.js` (`helmet`)                | `x-powered-by` disabled                                                   |
| CORS                 | `app.js` (`cors`)                  | Allowed origins from `CLIENT_URL`, `Authorization` header allowed          |
| Body handling        | `app.js` (`express.json`)          | 10 kb limit; malformed JSON → `400 INVALID_JSON`                          |
| Unknown routes       | `middleware/error.js` (`notFound`) | Structured `404 NOT_FOUND`                                                |
| Errors               | `middleware/error.js`              | Maps HttpError, Mongoose validation/cast, duplicate key, body-parser      |
| Validation           | `middleware/validate.js` + Zod     | Field-level `details[]` in error responses                                |
| Graceful shutdown    | `server.js`                        | SIGINT/SIGTERM → stop accepting, drain simulator, disconnect DB (10 s force-exit guard) |

### Error contract

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Please check the highlighted fields and try again.",
  "details": [{ "field": "email", "message": "Enter a valid email address." }] } }
```

Unexpected 5xx errors are logged server-side and returned as a generic message; stack traces never
reach clients.

## 3. Data model

All models live in `server/models/` and use `timestamps: true`.

### Conventions

- **Match cycle (`cycle`)**: starts at 1 and increments each time the simulator restarts the demo
  match. `Ball.seq` keeps increasing across cycles; `Match.lastSeq` caches the highest
  issued sequence.
- **Over numbering**: `over` is 1-based as shown on a scorecard; `deliveryInOver` is the 1-based position
  within the over and includes illegal deliveries, while `Match.legalBalls` counts legal balls only.
- **Public match id**: the demo match uses `matchId: "demo"`; APIs and the future WebSocket refer
  to it by this value, not by Mongo `_id`.

### User

`name`, `email` (unique, lowercase, trimmed), `passwordHash` (`select: false`), `role`
(`fan | admin`, default `fan`), timestamps. `toJSON` strips `passwordHash`; `toPublicProfile()`
returns `{ id, name, email, role }` — the only user shape ever sent to clients.

### Match

`matchId` (unique; `demo` is reserved for the automatic match), `cycle`, `teams` (exactly two:
`id`, `name`, `shortName`, `players[]` with stable `id`, `name`, `role`, optional batting order and
bowling style), `format`, `status` (`upcoming | live | completed`), `innings`, `battingTeam`,
`bowlingTeam`, `runs`, `wickets`, `legalBalls`, current-over `deliveryAttempts`, `lastSeq`,
`maxOvers`, `striker`, `nonStriker`, `bowler`, `freeHit`, `target`, current-innings `playerStats`,
`inningsHistory` (including each completed innings' player-stat snapshot) and `result`. Integer
score and configuration values are validated as safe integers. Indexes: `matchId` unique, `status`.
`deliveryAttempts` is the current over's attempt count and resets at over completion; it is separate
from innings-wide `legalBalls`.

### Ball

`matchId` (public match identifier), `seq`, `cycle`, `innings`, `over`, `deliveryInOver`,
`batRuns`, `extras`, `extraType` (`wide | no-ball | bye | leg-bye`), `totalRuns`, `isWicket`,
`dismissalType`, `isLegal`, `batter {id,name}`, `bowler {id,name}`,
`scoreAfter { runs, wickets, legalBalls }`, nullable `commentary`, timestamps. Supported outcomes,
extras arithmetic, legality and wicket/dismissal consistency are validated.

Indexes:
- `{ matchId: 1, seq: 1 }` **unique** — one delivery per sequence; also serves
  `GET /api/matches/:id/balls?since=sequence` (`seq: { $gt: since }`).
- `{ matchId: 1, cycle: 1, innings: 1, over: 1, seq: 1 }` — per-over delivery listings.

### Demo teams

`server/data/demoTeams.js` contains two fictional, API-independent teams. Each has 11 stable player
identifiers, a batting order and bowling-style metadata.

### Match validators and configuration

`validators/match.validator.js` validates normalized public match IDs and non-negative integer
`since` query values. `SIMULATOR_ENABLED`, `SIMULATOR_INTERVAL_MS` (default 2500) and
`DEMO_MAX_OVERS` (default 5) are parsed in `config/env.js`; test mode always disables simulation.
The automatic simulator is implemented by the service described below; match routes and WebSockets
remain future work.

### Cricket rules engine

`engines/cricket.engine.js` exports `applyDelivery(matchState, deliveryOutcome)`. It accepts a plain
Match-shaped state and an outcome, and returns `{ event, state, transition }` without mutating the
input. The event follows the Ball field contract and captures `scoreAfter` before an innings reset.
Transition flags are `overCompleted`, `inningsCompleted`, `inningsChanged` and `matchCompleted`.
`utils/cricket.utils.js` contains pure overs, run-rate, player-selection and run-credit helpers.

The engine supports batting runs 0/1/2/3/4/6, six legal balls per over, wide/no-ball legality,
penalty-excluded strike rotation, no consecutive overs by one bowler, free-hit state, and
bowled/caught/LBW/stumped/hit-wicket dismissals. It handles two innings, configured over limits,
successful chases, ties and failed chases. Run-outs, DLS, super overs and mixed-category extras are
outside this deliberately limited rules subset. The engine is pure: it does not persist, schedule,
or broadcast deliveries. `formatOvers` derives displayed overs from integer legal balls; run rate is
`runs * 6 / legalBalls` and is zero before the first legal delivery.

### Match service and automatic simulator

`services/match.service.js` exports idempotent demo initialization, match listing/lookup, untruncated
ordered ball replay, transactional `processDelivery`, completed-cycle restart and transaction
capability verification. For each delivery, one MongoDB transaction reads Match and the highest
committed Ball sequence, applies `applyDelivery`, inserts the Ball and compare-and-set updates Match
using the previous `lastSeq`. The unique `{ matchId, seq }` index and bounded transient/duplicate
conflict retries protect concurrent callers. An aborted transaction leaves neither write committed;
ambiguous commit outcomes are checked against persisted event/state before returning.

`services/simulator.service.js` exports weighted `generateDeliveryOutcome` and an injectable
`createSimulator` loop. One tick finishes before another is scheduled; the interval is capped at
3000 ms. `server.js` starts it only after connecting to a transaction-capable MongoDB and drains it
before disconnecting. A completed cycle resets current innings state, increments `cycle`, preserves
`lastSeq` and leaves historical Ball documents intact. The backend currently supports one
simulator-owning instance; there is no distributed lease or worker coordination. Automated tests
disable the default simulator; transaction integration uses an in-memory replica set.

### Prediction

`user` (ref), `match` (ref), `cycle`, `innings`, `over`, `predictedBucket`, `actualBucket`
(`0-5 | 6-10 | 11+`), `points` (>= 0), `status` (`pending | scored`), `submittedAt`, `scoredAt`.

Indexes:
- `{ user: 1, match: 1, cycle: 1, innings: 1, over: 1 }` **unique** — one prediction per user,
  match cycle, innings and over. Different users, overs or cycles are allowed.
- `{ match: 1, cycle: 1, innings: 1, over: 1 }` — find all predictions awaiting scoring.
- `{ match: 1, cycle: 1, points: -1 }` — leaderboard aggregation.

### ChatMessage

`match` (ref), `user` (ref), `text` (trimmed, 1–280 chars), `moderationStatus`
(`pending | approved | flagged | blocked`), timestamps.
Index: `{ match: 1, createdAt: 1, _id: 1 }` for chronological retrieval.

Models have no scoring hooks or external side effects. Cricket scoring is isolated in the pure
rules engine; simulation, persistence orchestration and moderation remain in their future modules.

## 4. Authentication & authorization

```
POST /api/auth/signup ─► validateBody(signupSchema) ─► auth.controller
     └─► auth.service.registerFan
           ├─ email normalized to lowercase, duplicate check (+ unique index race guard)
           ├─ bcrypt.hash(password, 10)
           ├─ User.create({ role: 'fan' })        ← role can never come from the request
           └─ signToken → { sub, role } HS256, expiresIn = JWT_EXPIRES_IN

POST /api/auth/login ─► validateBody(loginSchema) ─► auth.service.loginUser
     ├─ find by normalized email, .select('+passwordHash')
     ├─ bcrypt.compare → generic 401 INVALID_CREDENTIALS when either step fails
     ├─ optional expectedRole check → 403 ROLE_NOT_ALLOWED (after password verified)
     └─ { token, user }

GET /api/auth/me ─► authenticate ─► { user }

authenticate  : "Bearer <jwt>" → jwt.verify(HS256) → User.findById(sub) → req.user (fresh role/state)
authorize(...roles) : checks req.user.role server-side → 403 FORBIDDEN
```

- **JWT**: HS256 pinned for sign and verify; payload is `{ sub, role }` plus `iat`/`exp`. Deleting
  an account or changing a role invalidates access immediately because the user is loaded from the
  database on every authenticated request.
- **Refresh**: the token's lifetime is `JWT_EXPIRES_IN` (default 7d). There is no refresh token in
  this phase; the API interceptor clears the local session on `401` and `ProtectedRoute` redirects
  to `/login`.
- **Administrators**: only `server/scripts/create-admin.js` can create them, and it refuses to
  overwrite an existing account. The admin login screen calls the same `/api/auth/login` with
  `expectedRole: "admin"`; the server checks the verified role, so a fan's valid credentials still
  return `403`. The frontend never decides authorization: the dashboard's admin section and nav
  item render from `user.role` for UX only — future admin endpoints must use `authorize('admin')`.
- **Sanitization**: `passwordHash` is `select: false`, `toJSON` strips it, and every response uses
  `toPublicProfile()` (no hash, no `__v`).
- **Client session**: Zustand keeps `{ token, user, status }`; token/user mirror into
  `localStorage` (`krikbuzz.token`, `krikbuzz.user`). On load, `restoreSession()` calls
  `/api/auth/me` before protected routes render. `services/api.js` is the single choke point for
  adding the Bearer header and reacting to `401` (auth form attempts excluded so form errors don't
  trigger a global logout).
- **Storage trade-off**: `localStorage` is XSS-readable. It is a practical, portable choice for a
  token-based SPA + separate API and is documented in the README; production hardening should move
  to httpOnly `Secure` `SameSite` cookies plus CSRF protection.

## 5. Future API compatibility

Mandatory contracts are preserved by the current layering; nothing is stubbed or faked.

| Planned contract                                   | Fits into                                                        |
| -------------------------------------------------- | ---------------------------------------------------------------- |
| `GET /api/matches`                                 | new `routes/match.routes.js` mounted on `apiRouter`               |
| `GET /api/matches/:id/balls?since=sequence`        | `Ball` index `{ matchId, seq }`; returns deliveries with `seq > since` |
| `POST /api/matches/:id/predictions`                | `authenticate`; unique prediction index enforces one per over; server-side lock by over state; exact 10/3/0 points |
| `GET /api/matches/:id/leaderboard`                 | aggregation on `Prediction` index `{ match, cycle, points: -1 }`  |
| `POST /api/matches/:id/chat`                       | `authenticate`; `ChatMessage` 280-char limit + chronological index; moderation status |
| `POST /api/matches/:id/ask`                        | reads structured match data to answer; refuses unsupported data   |
| `POST /api/matches/:id/simulate`                   | admin-only (`authorize('admin')`); drives Match/Ball state        |
| `GET /ws?matchId=demo&since=sequence`              | `ws` server attached to exported `http.Server` in `server.js`; events `{ type: 'ball', seq, ... }`; `seq` strictly increasing across cycles; ≥1 ball every 3 s; continuous loop with new `cycle` |

Shared conventions already in place: public match id `demo`, match `cycle`, monotonic `Ball.seq`
across cycles, and the `type: "ball"` + integer `seq` event shape for future pushes.

## 6. Frontend architecture

```
main.jsx → BrowserRouter → App.jsx
App.jsx: restoreSession() once; routes:
  /login, /signup, /admin/login → AuthPage(mode) → AuthLayout + AuthForm
  /dashboard → ProtectedRoute → DashboardPage → DashboardLayout
```

- **AuthPage / AuthForm**: one component for three modes (`fan-login`, `fan-signup`,
  `admin-login`). Client validation mirrors the server's Zod rules for instant feedback; the server
  stays authoritative and its field errors are mapped back inline. Loading state disables inputs,
  server errors render an alert banner, password fields have accessible visibility toggles.
- **AuthLayout**: desktop split screen (stadium photograph + brand story + compact match preview /
  form), single column with compact branding on mobile. The stadium image is decorative (`alt=""`).
- **Zustand store** (`stores/authStore.js`): `signup`, `login`, `logout`, `restoreSession`,
  `applySession`; status is one of `restoring | authenticated | anonymous`. `ProtectedRoute` renders
  a session loader while restoring, then redirects unauthenticated users to `/login` remembering
  the intended path.
- **Axios** (`services/api.js`): base URL `VITE_API_BASE_URL || '/api'`, 15 s timeout, request
  interceptor adds `Authorization: Bearer <token>`, response interceptor calls the unauthorized
  handler on non-auth `401`s.
- **DashboardPage** composes feature components only; it owns interaction state (active tab,
  collapsed) and section navigation:
  - Layout: CSS grid ≥1024px with explicit placements — status bar full width; left column
    (65fr) = Scoreboard, PlayerStats/Scorecard, CommentaryFeed, PredictionCard; right column
    (35fr) = sticky InteractionPanel spanning those rows, then MiniLeaderboard. `<1024px` becomes a
    flex column reordered with utilities: sticky MobileScoreBar → MatchStatusBar → PredictionCard →
    Scoreboard → PlayerStats → InteractionPanel → CommentaryFeed → MiniLeaderboard → AdminControls.
  - Navigation: buttons call `scrollToSection(id)` (respects `prefers-reduced-motion`); Fan Chat /
    Ask items open the interaction panel on the matching tab and expand it; MobileNavigation
    mirrors primary actions with a fixed bottom bar and `padding-bottom` reserved on `<main>`.
  - The interaction panel is wrapped in a stretched grid item so the inner `sticky` element stays
    constrained to its column and never overlaps the sections below.
- **Component inventory**: `Navbar`, `MobileNavigation`, `AuthForm`, `ProtectedRoute`,
  `MatchStatusBar`, `MobileScoreBar`, `Scoreboard`, `PlayerStats`, `CurrentOver`, `CommentaryFeed`,
  `InteractionPanel`, `FanChat`, `AskMatch`, `PredictionCard`, `MiniLeaderboard`, `StatusBadge`,
  plus small shared pieces (`Logo`, `TeamBadge`, `SectionCard`, `AdminControls`).
- **Demo data boundary**: every dashboard preview reads from `src/data/demoMatch.js`. Components
  take data via imports today; when APIs land, pass the same shapes as props/store state from a
  `matches` store/WebSocket hook. No visual component calls a fake API or simulates a successful
  mutation: chat, Ask, prediction submit and "View Full Commentary" explicitly state that nothing
  was submitted/implemented.

## 7. Design system implementation

`src/index.css` defines tokens with Tailwind v4 `@theme` (`background`, `surface`, `surface-2`,
`line`, `primary`, `foreground`, `muted`, `warning`, `danger`) plus reusable component classes
(`.card`, `.card-header`, `.btn`, `.field`, `.field-label`, `.eyebrow`, `.surface-tile`). Fonts are
self-hosted through `@fontsource-variable/inter` and `@fontsource-variable/manrope`; headings use
`font-display` (Manrope), body uses Inter. Focus-visible outlines, reduced-motion overrides,
`aria-invalid` field styling and 44px touch targets are part of the base layer. Only the supplied
palette tokens are used; `line` is a derived border tint between `surface` and `surface-2`.

## 8. Testing strategy

- Vitest + Supertest run against the Express app without starting a listening server.
- Each test file starts its own `mongodb-memory-server` and calls `Model.init()` so unique indexes
  are actually built before duplicate-key assertions. Tests never read `MONGODB_URI`.
- Suites: `health.test.js` (exact health payload, security headers, 404, malformed JSON),
  `auth.test.js` (signup/login/me, validation matrix, duplicate email, role-gated login, JWT
  failures including expiry, fan/admin middleware, password-hash exclusion),
  `models.test.js` (unique email, Match team rules/defaults/validation and innings scorecard
  snapshots, Ball unique sequence + after-sequence query + indexes/outcome validation, Prediction
  unique window + buckets + defaults + indexes, ChatMessage length/trimming + chronological index),
  `live-match-foundation.test.js` (configuration, demo data and validators),
  `integration/match.service.test.js` (transactions, rollback, concurrency, restart/cycle behavior
  and complete ordered replay), `unit/simulator.test.js` (weights, timer and lifecycle), and
  `tests/unit/cricket.engine.test.js` (scoring, extras, statistics, rotation, wickets, innings/results,
  invalid input and immutability).
- Frontend verification: `npm run build`, plus manual/responsive browser checks at 360, 390, 768
  and 1440 px for auth screens, dashboard layout, sticky behaviour and all interactive feedback
  states.

## 9. Deployment notes

- **Client**: static Vite build (`client/dist`). Set `VITE_API_BASE_URL` to the deployed API URL
  including `/api`, and add the client origin to the server's `CLIENT_URL`.
- **Server**: any Node host. Set `NODE_ENV=production`, `MONGODB_URI` (Atlas, with network access
  for the host, configured as a replica set or sharded cluster for transactions), a 32+ character
  `JWT_SECRET`, `JWT_EXPIRES_IN` and `CLIENT_URL`. Respect the
  platform `PORT`. `mongodb-memory-server` is never used in production (the server fails fast).
- Create the competition administrator against the production database with
  `npm run create-admin` and `ADMIN_*` variables.
- Atlas should restrict access via IP allowlist/database user with least privilege; TLS is
  required by the Atlas connection string.

## 10. Key decisions & trade-offs

| Decision                                                   | Why                                                                                 |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Separate `app.js` and `server.js`, export `http.Server`    | Testable app without ports; WebSocket server can attach to the same server later     |
| Hand-rolled `authenticate`/`authorize` middleware          | Minimal, explicit, easy to explain; avoids auth frameworks not requested             |
| JWT in `localStorage`                                      | Simple across the Vite SPA and separate API during foundation phase; documented risk |
| Zod schemas in `validators/` + shared `validateBody`       | Server-authoritative validation with field errors the UI already understands         |
| Dev in-memory MongoDB fallback                             | Keeps the foundation runnable without Atlas credentials; production fails closed     |
| Static `demoMatch.js` with explicit labels                 | Honest preview content; typed shapes make swapping to API/WS data a component-level change |
| Single dashboard page with section anchors                 | Matches this phase's scope; routes can be split when feature modules are built       |
| Explicit grid placement + mobile `order-*`                 | 65/35 desktop and mobile priority ordering without duplicating markup                |
