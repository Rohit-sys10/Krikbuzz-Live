# Krikbuzz Live — Architecture

This document describes the implemented foundation, Module 2 and Module 2.5 architecture: request
flow, database models, authentication/authorization, transactional scoring, simulator lifecycle,
optional archival, dashboard behavior, REST contracts and the remaining WebSocket/future-feature
integration boundaries.

## 1. System overview

```
┌──────────────────────────────┐        ┌────────────────────────────────┐
│  client/  (React + Vite SPA) │        │  server/  (Express 5 ESM API)  │
│                              │        │                                │
│  React Router routes         │  HTTP  │  routes/ → middleware/         │
│  Zustand auth + match stores │ ─────► │  → controllers/ → services/    │
│  Axios (Bearer interceptor)  │  /api  │  → models/ (Mongoose)          │
│  Design-token dashboard UI   │        │                                │
│  match API + sync hook       │        └───────────────┬────────────────┘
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
- Match and future feature modules follow the same layering as auth:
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
| Validation           | `middleware/validate.js` + Zod     | Body/params/query validation; field-level `details[]`                      |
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
`inningsHistory` (including each completed innings' player-stat snapshot, bounded to four entries)
and `result`. Integer score and configuration values are validated as safe integers. Index: unique
`matchId`; the unused standalone `status` index was removed after checking the current match queries.
`deliveryAttempts` is the current over's attempt count and resets at over completion; it is separate
from innings-wide `legalBalls`.

### Ball

`matchId` (public match identifier), `seq`, `cycle`, `innings`, `over`, `deliveryInOver`,
`batRuns`, `extras`, `extraType` (`wide | no-ball | bye | leg-bye`), `totalRuns`, `isWicket`,
`dismissalType`, `isLegal`, `batter {id,name}`, `bowler {id,name}`,
`scoreAfter { runs, wickets, legalBalls }`, commentary text, source and status, and timestamps.
Legacy commentary states remain readable. Archive eligibility protects processing records with an
active lease. Age-eligible pending or expired jobs can move as terminal template fallback.

Indexes:
- `{ matchId: 1, seq: 1 }` **unique** — one delivery per sequence; also serves
  `GET /api/matches/:id/balls?since=sequence` (`seq: { $gt: since }`).
- `{ matchId: 1, cycle: 1, innings: 1, over: 1, seq: 1 }` — per-over delivery listings.

### BallArchive

Version 2 chunks store match and cycle, contiguous sequence bounds, record count, gzipped binary,
SHA-256 checksum, raw JSON size, and original logical BSON size. The deterministic ID uses match
and first sequence. Each chunk holds at most 200 events with a 512 KiB BSON cap and a 1 MiB decode
cap. Version 1 ranges can be sparse or overlap. Match-and-bound indexes let snapshot readers merge
every range that can contribute to a page. Archival is disabled by default and has no TTL.

### Demo teams

`server/data/demoTeams.js` contains two fictional, API-independent teams. Each has 11 stable player
identifiers, a batting order and bowling-style metadata.

### Match validators and configuration

`validators/match.validator.js` validates normalized public match IDs, `since`, bounded history
cursors, and viewer IDs. `SIMULATOR_ENABLED`, `SIMULATOR_INTERVAL_MS` (default 2500),
`SIMULATOR_MANUAL_CONTROLS`, `SIMULATOR_START_PAUSED`, `SIMULATOR_IDLE_PAUSE`,
`BALL_ARCHIVE_ENABLED` (default false), `BALL_RETENTION_HOURS` (default 24) and
`BALL_ARCHIVE_INTERVAL_MS` are validated in `config/env.js`. Production/competition mode forces the
simulator on by default and disables idle pause. Administrative controls require production opt-in,
and an explicitly persisted manual pause survives startup. Test mode disables automatic simulation.
The match REST routes are described in section 5. The attached native `ws` transport publishes
committed live ball events and replays historical deliveries using the persisted sequence cursor.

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
ordered ball replay, bounded older-history paging, transactional `processDelivery`, completed-cycle
restart and transaction capability verification. For each delivery, one MongoDB transaction reads
Match plus the highest sequence across live Ball and BallArchive records, applies `applyDelivery`,
inserts the Ball and compare-and-set updates Match using the previous `lastSeq`. The unique
`{ matchId, seq }` index and bounded transient/duplicate conflict retries protect concurrent callers.
An aborted transaction leaves neither write committed; ambiguous commit outcomes are checked against
persisted event/state before returning.

`services/simulator.service.js` exports weighted `generateDeliveryOutcome`, an injectable
`createSimulator` loop, idempotent `pause`, `resume`, `status`, viewer lease registration and
`simulateOnce`. Automatic ticks and administrator-triggered deliveries share a per-process queue,
load current state before generating outcomes, and persist through `processDelivery`. Pause cancels
scheduled work and lets in-flight transactions settle; resume never changes match state. Runtime keeps idle pause disabled. In production, automatic simulation is forced on and manual
pause/resume/delivery controls are disabled. The interval default remains 2500 ms and its
maximum is 3000 ms. Graceful shutdown drains in-flight simulation and archival work before closing
the database. The backend supports one simulator-owning instance; there is no distributed lease.

`services/ballArchive.service.js` selects records older than `BALL_RETENTION_HOURS` only from
completed demo cycles. Async gzip round-trip verification runs before finalization and outside
match locks. A short majority-write transaction rechecks the exact hot records, verifies inserted
archive bytes and metadata, and deletes only those source records. A concurrent commentary claim
or result changes the checked source or conflicts with deletion, so an outdated candidate cannot
replace it. REST and WebSocket readers merge hot and cold data in a read-only snapshot. The
untruncated REST since response retains its original shape.

`GET /matches/:id/storage` is an on-demand administrator report using logical BSON and index sizes,
plus a gzip benchmark over existing Ball documents. The benchmark reads a bounded sample and does not
modify it. The report projects per-GiB ball-only capacity from measured logical BSON plus index
bytes. On an isolated 240-delivery fixture, hot BSON and indexes used 134,924 bytes. Four cold
chunks used 22,413 bytes including archive indexes, or 38,797 bytes including the empty hot
collection’s retained indexes. The gzip payloads occupied 8,889 bytes from 131,172 JSON bytes.
The standalone Match status index was removed from the model declaration because current
queries do not filter by status; no index-drop migration is run automatically against existing data.

### Module 6 reliability boundaries

A delivery commits template commentary and its durable state in the same transaction as the Ball.
With commentary enabled the state is pending, and otherwise it is terminal template fallback.
One worker scan owns up to eight deliveries. Claims expire after 30 seconds and carry a bounded
attempt count. The worker collects for up to 20 seconds before dispatch/fallback and skips provider
work on deliveries at least 60 seconds old. Exceptions leave recoverable work under a lease.
Confirmed terminal writes publish `commentary` with `matchId`, `cycle` and `ballSeq`. The client also
accepts a `commentary-batch` envelope with `matchId`, optional shared `cycle` and `updates`. These
updates affect commentary only. Reconnect reconciles pending visible records through bounded REST
pages. A superseded bootstrap aborts its requests and cannot replace the active socket.

Adaptive dispatch uses simulator cadence, rolling request/token availability, remaining Gemini
daily quota through Pacific midnight and conservative Groq daily pacing. Shared and per-purpose
caps apply at each HTTP dispatch. Generation-provider requests reserve a Q&A share even without
TPM; commentary requires configured TPM. Local token reservations estimate UTF-8 payload and
output headroom. A provider can select only provided lines for provided delivery IDs. Ask accepts
only an exact server-generated answer choice. Provider diagnostics contain provider, purpose,
failure code and HTTP status, and omit response bodies and credentials. Q&A recomputes from
stored facts per request.

Prediction submission, delivery and cycle rollover share one per-match FIFO. Transient failures
retry boundedly, with session cleanup before restarting the transaction. Uncertain commit recovery
checks the inserted ID for a delivery or prediction and the majority-visible cycle/start-sequence
state for rollover. Provider calls and archive compression run outside that FIFO. Replay
decompression can hold a read-only snapshot, and unbounded legacy REST replay and startup recovery
of old pending predictions may cost more as history grows. WebSocket replay and expanded history
use bounded pages.

The [Module 6.4 isolated benchmark](./README.md#module-64-isolated-benchmark) recorded 59.06 bytes
per archived delivery including indexes and a 10 ms loopback publish-to-receive maximum during
slow AI and a 429. Production capacity depends on the confirmed database cap, retained history
and growth of predictions, chat and users. The release topology requires one simulator-owning
backend, transaction-capable MongoDB, configured quotas for AI use and deployment-side validation
of the public HTTPS/WSS path.

### Prediction

`user` (ref), `match` (ref), `cycle`, `innings`, `over`, `predictedBucket`, `actualRuns`,
`actualBucket` (`0-5 | 6-10 | 11+`), `points` (>= 0), `status`
(`pending | settled | void`, with legacy `scored` records accepted), `submittedAt`, `scoredAt`.

Indexes:
- `{ user: 1, match: 1, cycle: 1, innings: 1, over: 1 }` **unique** — one prediction per user,
  match cycle, innings and over. Different users, overs or cycles are allowed.
- `{ match: 1, cycle: 1, innings: 1, over: 1 }` — find predictions for an over and pending recovery.
- `{ match: 1, cycle: 1, points: -1 }` — match-prefixed leaderboard aggregation.

The API accepts only `0-5`, `6-10` and `11+`. Over 1 is eligible at match/innings initialization;
the first over of a later innings becomes eligible immediately after the innings transition. The
server derives the eligible over from persisted `legalBalls` and locks it when `deliveryAttempts`
becomes nonzero, including a wide or no-ball. Submission transactionally writes the Match document
to serialize with delivery transactions. The unique index includes cycle and innings so retained
demo-cycle records do not block later submissions.

Settlement runs in the authoritative delivery transaction only at over or innings completion. It
sums persisted `Ball.totalRuns`, so wides and no-balls count toward the over while remaining illegal
deliveries. Six legal deliveries complete an ordinary over; a valid innings-ending partial over is
settled against its final total. Exact, adjacent and non-adjacent buckets score 10, 3 and 0 points.
Settlement updates only pending records, making retries idempotent; startup recovery settles
recoverable completed overs and voids incomplete records without a final result.

The leaderboard endpoint aggregates settled (and legacy scored) predictions across every cycle,
projects only fan ID/name, and breaks ties by total points, correct count, prediction count,
case-insensitive name, then user ID. Delivery processing broadcasts only a small leaderboard marker
after a settlement; it does not calculate rankings or run a leaderboard query per ball. Clients
retrieve authoritative rankings from REST on a marker or reconnect.

### ChatMessage

`match` (ref), `user` (ref), `text` (trimmed, 1–280 chars), `moderationStatus`
(`pending | approved | flagged | blocked`), timestamps.
Index: `{ match: 1, createdAt: 1, _id: 1 }` for chronological retrieval.

Models have no scoring hooks or external side effects. Cricket scoring is isolated in the pure
rules engine; the match service owns transactional persistence and the simulator owns delivery
scheduling. Moderation remains future work.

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
  return `403`. The frontend never decides authorization: admin-only controls render from
  `user.role` for UX only, while `POST /api/matches/:id/simulate` enforces
  `authenticate` then `authorize('admin')`.
- **Sanitization**: `passwordHash` is `select: false`, `toJSON` strips it, and authentication
  responses use `toPublicProfile()` (no hash, no `__v`). Match controllers separately whitelist
  scoreboard and event fields, including only public team/player display fields (`id`, `name`,
  `shortName`, `battingOrder`) and excluding MongoDB internals and other squad metadata.
- **Client session**: Zustand keeps `{ token, user, status }` in tab-local `sessionStorage`
  (`krikbuzz.token`, `krikbuzz.user`). On load, `restoreSession()` calls `/api/auth/me` before
  protected routes render. `services/api.js` reads the current tab token for each request and only
  clears that tab on a matching `401`; authentication form attempts do not trigger global logout.
- **Storage trade-off**: `sessionStorage` is XSS-readable. Production hardening should move to
  httpOnly `Secure` `SameSite` cookies plus CSRF protection.

## 5. Match REST contracts and future API compatibility

The match endpoints use `routes/match.routes.js` → request validation/auth middleware →
`controllers/match.controller.js` → existing match/simulator services. They do not duplicate
scoring logic or access models directly from route handlers.

| Contract                                            | Status / behavior |
| --------------------------------------------------- | ----------------- |
| `GET /api/matches`                                  | Implemented; returns `{ matches: [...] }` scoreboard projections, including teams with sanitized player display rosters, innings, score, overs, run rate, current players, cycle and `lastSeq`. |
| `GET /api/matches/:id/balls?since=sequence`         | Implemented; validates a non-negative safe integer (`0` by default), returns exact `{ balls: [...] }` with `seq > since` ascending and untruncated; unknown match → `404`. |
| `GET /api/matches/:id/balls/history?before=&limit=` | Implemented; bounded older-history page `{ balls, hasMore }`; reads live and archived records in sequence order. |
| `POST /api/matches/:id/viewers`                    | Implemented; public stable viewer heartbeat for development idle-pause tracking; production is a no-op. |
| `GET /api/matches/:id/simulator`                   | Implemented; administrator-only simulator status. |
| `POST /api/matches/:id/simulator/pause` / `resume` | Administrator-only controls. Production requires explicit opt-in. Manual pause persists on the demo Match. |
| `GET /api/matches/:id/storage`                     | Implemented; administrator-only on-demand database/ball storage and bounded gzip report. |
| `POST /api/matches/:id/simulate`                   | Administrator-only. One generated delivery through the serialized simulator and transactional match service while automatic simulation is stopped. |
| `POST /api/matches/:id/predictions`                 | Fan Bearer auth. Body `{ cycle?, innings, over, bucket }`. A supplied cycle must match the persisted window within the submission transaction. |
| `GET /api/matches/:id/predictions`                  | Implemented; fan Bearer auth; returns only the caller's persisted predictions. |
| `GET /api/matches/:id/leaderboard`                  | Implemented; public all-cycle aggregate with deterministic ties and privacy-safe fan projection. |
| `POST /api/matches/:id/chat`                        | Bearer auth and trimmed `{ text }` up to 280 characters. Approved messages persist before broadcast and return `201 { message }`. Returns `422` for rejection, `503` without a reliable decision and `429` with `Retry-After` beyond five validated account attempts per rolling ten seconds. |
| `GET /api/matches/:id/chat`                         | Public approved match history across cycles, newest first. Returns `{ messages, nextCursor }`, with optional `before` and `limit` (20 default, 50 maximum). |
| `POST /api/matches/:id/ask` | Bearer auth. Strict body `{ question, conversationId? }` with 1 to 160 characters and an optional server-issued UUID. Returns `{ answer, status, snapshot?, conversationId? }`. Five validated attempts per rolling minute with `Retry-After`. |
| `GET /ws?matchId=demo&since=sequence`               | Implemented; attached native `ws` transport publishes committed ball events, replays archived/live balls after the cursor in bounded batches, and merges/deduplicates buffered live events using the sequence high-watermark. |

All successful response projections omit MongoDB `_id`/`__v` and unrelated database fields. Match
snapshots include only the team/player fields needed to identify scorecard rows; no role or bowling
metadata is exposed. `GET /api/matches/:id/balls` returns an empty list when nothing follows the
cursor; history remains replayable across innings, process restarts, cycles and opt-in archival.
`Ball.seq` is strictly increasing across cycles, so the existing replay endpoint supplies the
cursor-based synchronization primitive. WebSocket `ball` events retain strictly increasing
sequences; `prediction-window`, `leaderboard` and simulator events are sequence-free and are never
applied as ball events. Reconnect sync includes the current prediction window; leaderboard state is
reloaded from REST.

Match-scoped `chat` events carry the approved persisted message and its server-assigned identity and
timestamp. They are sequence-free. Chat moderation is awaited on the submission path independently
of simulation and ball persistence. The backend sends only validated chat text to moderation, keeps
classifier instructions in the system message, and requires a single structured verdict from the
optional classifier. Missing, uncertain and malformed decisions fail closed. The credential guard
blocks configured secret values and recognizable formats in text. Arbitrary secrets in free text
may evade pattern detection.

Ask the Match tries local statistical intent recognition first. For other phrasing, approved
questions go through a strict JSON-schema Gemini/Groq planner using the existing Q&A budget.
The backend validates up to four typed operations, public roster identities and bounded
parameters. The planner receives the question, public player names and IDs, innings/over bounds
and resolved conversation references. Provider output carries no executable operations.

`askStatistics.js` reads persisted innings and player aggregates or bounded hot/cold deliveries
fenced by `lastSeq`. Delivery-based totals require complete evidence for their scope. Previous-cycle
final-over queries use at most 100 deliveries before the recorded start boundary. A 256-entry
in-process cache stores deterministic facts keyed by match, cycle, innings, sequence and operation.
The service rechecks the snapshot after formatting and recomputes facts if the match advanced.
Only exact server-authored answer candidates qualify as verified AI wording.

The optional conversation UUID is scoped to the authenticated user, match and cycle. Up to 512
conversations each keep five turns of resolved player and over references, with a 20-minute
inactivity lifetime and no persistence. Clients submit the UUID alone as context. Responses use
`verified`, `fallback`, `clarify`, `unsupported`, `unavailable` or `reset` status and a sequence
snapshot when available. Provider moderation, planning and formatting share a nine-second
deadline. If moderation is unavailable, local fallback is limited to statistical vocabulary and
public roster names. Ask allows up to 16 in-flight requests per API process and one per account and match.
Optional statistical history reads check cancellation and set MongoDB query time bounds; they
take no match-write queue slot. Rate limiting, generation reservation and provider backoff reuse
the existing services. The client retains at most five display exchanges in the Ask panel.

## 6. Frontend architecture

```
main.jsx → BrowserRouter → App.jsx
App.jsx: restoreSession() once + one app-level useMatchSync()
  /matches/:matchId → set active match ID → redirect to /dashboard
  /login, /signup, /admin/login → AuthPage(mode) → AuthLayout + AuthForm
  /dashboard → ProtectedRoute → DashboardPage → DashboardLayout + live match sections
```

- **AuthPage / AuthForm**: one component for three modes (`fan-login`, `fan-signup`,
  `admin-login`). Client validation mirrors the server's Zod rules for instant feedback; the server
  stays authoritative and its field errors are mapped back inline. Loading state disables inputs,
  server errors render an alert banner, password fields have accessible visibility toggles.
- **AuthLayout**: desktop split screen (stadium photograph + brand story + synchronized compact
  match snapshot / form), single column with compact branding on mobile. The stadium image is
  decorative (`alt=""`); no scores are substituted when synchronization fails.
- **Zustand store** (`stores/authStore.js`): `signup`, `login`, `logout`, `restoreSession`,
  `applySession`; status is one of `restoring | authenticated | anonymous`. `ProtectedRoute` renders
  a session loader while restoring, then redirects unauthenticated users to `/login` remembering
  the intended path.
- **Axios** (`services/api.js`): base URL `VITE_API_BASE_URL || '/api'`, 15 s timeout, request
  interceptor adds `Authorization: Bearer <token>`, response interceptor calls the unauthorized
  handler on non-auth `401`s.
- **Shared match API** (`services/matchApi.js`) uses the single Axios client in `services/api.js`
  for match snapshots, sequence replay and administrator-triggered simulation; base URL and Bearer
  handling are not duplicated.
- **Synchronization** (`hooks/useMatchSync.js`) is mounted once at the app root, so route changes
  cannot create separate dashboard and match-page subscriptions or polling intervals. It bootstraps
  a snapshot through REST, loads a bounded recent history window, then opens one native WebSocket
  at `since=lastAppliedSeq`. The WebSocket replays missed/archived balls and emits a sync-ready
  event after ordered catch-up. Capped exponential backoff, browser online/offline events and
  REST recovery replace the former 2.5-second polling loop.
- **Authoritative store** (`stores/matchStore.js`) owns active match ID, current snapshot, ordered
  recent balls (maximum 60), on-demand older pages, simulator status, last applied sequence and
  sync/loading/error state, plus the authoritative prediction window and feature refresh revisions.
  Events are deduplicated by `matchId + seq`; snapshots older by
  `(cycle, lastSeq)` are rejected. Sequence numbers remain monotonic across innings, cycles and page
  navigation. A stale snapshot remains visible after request failure with an explicit reconnecting
  state; no fixture score is used.
- **Match view adapter** (`utils/matchView.js`) maps the public API shape to existing dashboard
  presentation: current teams/players, scorecard rows, configured over length, chase values,
  previous innings and current-over deliveries. It does not own scoring transitions or mutate match
  state. The original dashboard components consume the shared store through `hooks/useMatchView.js`.
- **Match centre** (`DashboardPage.jsx`, `Scoreboard`, `PlayerStats`, `CurrentOver`,
  `CommentaryFeed`, `MobileScoreBar`, `MatchStatusBar`) now all render the same API-backed state.
  The former separate `MatchPage`/`LiveScoreboard`/`BallFeed` implementation and static
  `demoMatch.js` fixture were removed. The dashboard retains its original layout and navigation.
- **Commentary** (`components/CommentaryFeed.jsx`) defaults to persisted deliveries in the current
  and immediately preceding over of the current innings/cycle, groups by persisted over identifiers,
  and shows newest overs first while preserving delivery order within an over. One-based labels use
  persisted `over.deliveryInOver`; the scoreboard continues to derive standard over notation and
  run rates from legal-ball counts. Full commentary uses bounded older-history requests only when
  expanded, with a 240-delivery older-history cap and 60 recent deliveries. Pending and template
  summaries have distinct presentation from persisted AI-selected wording.
- **Admin controls** (`components/AdminControls.jsx`) use the shared Axios client for simulator
  status, opt-in pause/resume and controlled delivery. WebSocket status events update the match
  store. Backend role checks and the configured capability govern command availability.
- **Prediction UI** (`components/PredictionCard.jsx`) fetches authenticated predictions using the
  active tab's session, submits only for the server-provided window, and restores pending/settled/
  void results after refresh or WebSocket reconnect. `MiniLeaderboard` fetches public rankings and
  refreshes after leaderboard markers. Request generations prevent stale responses from replacing
  newer feature state; no additional socket or polling loop is created.
- **DashboardPage** composes feature components and owns only interaction state (active tab,
  collapsed) and section navigation:
  - Layout: a two-column CSS grid ≥1024px pairs Scoreboard with PredictionCard, PlayerStats with
    MiniLeaderboard, and CommentaryFeed with Match Interaction. Cards stretch to align
    row boundaries. `<1024px` uses one column with natural independent card heights and mobile
    stacking: MobileScoreBar → MatchStatusBar → Scoreboard → PredictionCard → PlayerStats →
    Leaderboard → CommentaryFeed → Match Interaction → AdminControls.
  - Navigation: buttons call `scrollToSection(id)` (respects `prefers-reduced-motion`); Fan Chat /
    Ask items open the interaction panel on the matching tab and expand it; MobileNavigation
    mirrors primary actions with a fixed bottom bar and `padding-bottom` reserved on `<main>`.
- **Match interaction** uses the shared socket and approved REST history for Fan Chat. The store
  deduplicates POST, WebSocket and history messages by persisted ID, with bounded REST catch-up
  on reconnect. React renders sender names and message text as text. Ask the Match uses the existing
  interaction panel and tab-local authenticated API client.
- **Component inventory**: `Navbar`, `MobileNavigation`, `AuthForm`, `ProtectedRoute`,
  `MatchStatusBar`, `MobileScoreBar`, `Scoreboard`, `PlayerStats`, `CurrentOver`, `CommentaryFeed`,
  `InteractionPanel`, `FanChat`, `AskMatch`, `PredictionCard`, `MiniLeaderboard`, `StatusBadge`,
  plus small shared pieces (`Logo`, `TeamBadge`, `SectionCard`, `AdminControls`).
- **WebSocket event boundary**: `useMatchSync` maintains one match-scoped native connection.
  `matchStore.applyLiveBallEvent` processes only `type: "ball"` messages; prediction-window and
  leaderboard markers trigger feature refreshes without touching ball sequence state. Full
  historical replay remains on the backend, while the UI bounds rendered events.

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
  and complete ordered replay), `integration/matches.test.js` (public match snapshots, replay
  validation, admin authorization, persistence/score consistency and cycle continuity),
  `unit/simulator.test.js` (weights, timer/lifecycle and manual/automatic serialization), and
  `tests/unit/cricket.engine.test.js` (scoring, extras, statistics, rotation, wickets, innings/results,
  invalid input and immutability), plus `unit/dashboard.matchView.test.js` (over filtering, grouping
  and presentation labels).
- Frontend verification: `npm run build`, plus the Module 2.5 browser smoke at 1440px desktop and
  390px mobile for paired card alignment, horizontal overflow, expandable commentary and simulator
  controls. The client runs Vitest via `npm test`. Neither package defines lint or type-check scripts.

## 9. Deployment notes

- **Client**: static Vite build (`client/dist`). Set `VITE_API_BASE_URL` to the deployed API URL
  including `/api`, and add the client origin to the server's `CLIENT_URL`. The frontend connects
  directly to the backend WebSocket at `/ws` over WSS. The Vercel project root is `client`; its
  `vercel.json` serves the SPA for direct navigation. The build fixes React's runtime to production
  and defers the protected dashboard chunk until authentication.
- **Server**: any Node host. Set `NODE_ENV=production`, `MONGODB_URI` (Atlas, with network access
  for the host, configured as a replica set or sharded cluster for transactions), a 32+ character
  `JWT_SECRET`, `JWT_EXPIRES_IN` and `CLIENT_URL`. Respect the
  platform `PORT`, with production binding to `0.0.0.0`. Install with `npm ci --omit=dev` and start
  with `npm start`. The isolated MongoDB dependency is development-only. On shutdown the server
  stops scheduling simulator and AI/archive work before draining HTTP and WebSocket connections.
  See the README for build, health check and provisioning commands.
- Create the competition administrator against the production database with
  `npm run create-admin` and `ADMIN_*` variables.
- Atlas should restrict access via IP allowlist/database user with least privilege; TLS is
  required by the Atlas connection string.

## 10. Key decisions & trade-offs

| Decision                                                   | Why                                                                                 |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Separate `app.js` and `server.js`, export `http.Server`    | Testable app without ports; Native WebSocket transport shares the HTTP server     |
| Hand-rolled `authenticate`/`authorize` middleware          | Minimal, explicit, easy to explain; avoids auth frameworks not requested             |
| JWT in tab-local `sessionStorage`                                      | Isolates concurrent fan/admin tabs; tokens are readable by scripts in the tab |
| Zod schemas in `validators/` + shared body/params/query validation | Server-authoritative validation with field errors the UI already understands |
| Dev in-memory MongoDB fallback                             | Keeps the foundation runnable without Atlas credentials; production fails closed     |
| One app-level match store and synchronizer | Keeps dashboard, auth snapshot and `/matches/:matchId` navigation on one authoritative API state |
| Single dashboard page with section anchors                 | Matches this phase's scope; routes can be split when feature modules are built       |
| Explicit grid placement + mobile `order-*`                 | 65/35 desktop and mobile priority ordering without duplicating markup                |
