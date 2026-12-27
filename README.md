# Krikbuzz Live

<img src="client/public/images/krikbuzz-logo.jpeg" alt="Krikbuzz Live logo" width="96">

**Cricket Match Centre**

Krikbuzz Live is a mobile-first match centre for simulated cricket. Follow the score ball by ball, predict the next over, compare leaderboard results, and ask questions grounded in recorded deliveries.

**[Open the live application](https://krikbuzz-live-two-sepia.vercel.app)** · [GitHub repository](https://github.com/Rohit-sys10/Krikbuzz-Live) · [Architecture](ARCHITECTURE.md)

<kbd>React 19</kbd> <kbd>Express 5</kbd> <kbd>MongoDB</kbd> <kbd>WebSocket</kbd>

## Quick Demo Access

Sign in as a fan at the live link with the intentionally public demo account.

| Email | Password |
| --- | --- |
| `user1@gmail.com` | `30303030w` |

This shared account is for exploring the product. Create your own fan account for independent prediction history. Production administrator demonstration access is available privately to authorized competition evaluators through the repository owner.

## Match centre

- **Live cricket.** Two fictional teams play a rolling demo match. The dashboard shows runs, wickets, legal-ball overs, run rate, batting and bowling figures, the current over, previous innings and results. MongoDB preserves match state and delivery sequence through innings changes, restarts and cycle rollover.
- **Real-time updates.** One native WebSocket follows the active match. The client boots from REST, applies increasing ball sequences, reconnects with a cursor and deduplicates replayed events. REST supplies snapshots, replay and bounded older commentary pages.
- **Predictions and leaderboard.** Fans choose `0-5`, `6-10` or `11+` for the next over. The first delivery attempt closes the window, including wides and no-balls. Each fan can enter once per cycle, innings and over. The final total includes extras and any innings-ending partial over. Exact, adjacent and non-adjacent buckets score **10, 3 and 0** points. The leaderboard aggregates settled predictions across cycles.
- **Fan Chat.** Signed-in users get five validated attempts per ten seconds. Approved messages are stored and broadcast. Rejected messages receive `422`. If moderation is unavailable, submission fails closed with `503`.
- **Commentary.** A template ships with each committed ball. An optional background worker sends batches of up to eight recorded deliveries to Gemini or configured Groq to select verified wording. Persisted AI wording and template fallback have distinct labels. Live scoring continues while the worker runs.
- **Ask the Match.** Ask about the score, players, overs, chase or match summary, then ask a follow-up. The server calculates facts from stored match data, scopes recent references to the account and match cycle, and returns a clarification, refusal or unavailable answer when appropriate. The dashboard identifies AI-assisted answers and recorded-data fallback.
- **Responsive interface.** Scorecards, commentary, Fan Chat and Ask the Match fit the mobile dashboard. Ask also opens in a keyboard-operable dialog. Cards surface loading, empty and error states.

## Bonus Feature — Voice Ask the Match

1. Sign in and open **Ask the Match**.
2. Select the microphone, grant access and ask “What is the current score?”
3. Review or edit the transcription, then select **Send**.
4. Select the speaker to hear the rendered answer. Select **Stop** to end playback.

The browser handles recognition and speech synthesis. Recognition is single-shot and timed, with feedback for permission and recognition errors. Where recognition is unavailable, typing still works. Playback is independently feature-detected. Switching between the card and dialog, clearing the conversation, or leaving its account or match scope ends voice activity. Voice questions reuse the existing safety, moderation and grounding flow. Krikbuzz needs no additional application AI provider and does not store microphone audio. Some browsers send audio to their own recognition service. [Browser compatibility](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition#browser_compatibility)

## Administrator Control Centre

Sign in at `/admin/login` with an administrator account and open **Administrator Controls** on the dashboard. The panel reports the simulator state and whether manual actions are available.

| Action | Effect |
| --- | --- |
| Pause simulator | Stops scheduling automatic deliveries and waits for in-flight work. A confirmed manual pause persists across backend restarts. |
| Resume simulator | Clears the manual pause and continues the current match. |
| Simulate one delivery | Commits one delivery from the existing simulator. Pause the running automatic simulator first. |

The server verifies the current account’s `admin` role for status and control routes. Missing authentication receives `401` and a fan receives `403`. Production manual controls require `SIMULATOR_MANUAL_CONTROLS=true`. On an authorized demonstration, resume automatic play after showing the one-delivery control.

Public registration always creates a fan. Use the backend CLI to provision an administrator for a persistent database. The disposable in-memory development fallback also seeds a local-only administrator. Production access is arranged privately, and production administrator credentials belong outside the repository and Git history.

### Create a development administrator

Use a persistent development replica set with `NODE_ENV=development` and a repository-root `MONGODB_URI` selecting **`krikbuzz-local`**. The CLI runs in a separate process, so an administrator created against its temporary in-memory database would disappear on exit.

From `server/` in PowerShell after installing dependencies:

```powershell
$env:ADMIN_NAME = 'Match Admin'
$env:ADMIN_EMAIL = 'admin@example.com'
$localPassword = Read-Host 'New development administrator password' -AsSecureString
try {
    $env:ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $localPassword).Password
    npm.cmd run create-admin
} finally {
    Remove-Item Env:ADMIN_NAME, Env:ADMIN_EMAIL, Env:ADMIN_PASSWORD -ErrorAction SilentlyContinue
    $localPassword.Dispose()
}
```

Use a unique password of at least eight characters with a letter and a number, up to 72 UTF-8 bytes. The command validates the inputs, hashes the password with bcrypt and refuses to overwrite an existing account. Sign in at `http://localhost:5173/admin/login`. The source entry point is [server/scripts/create-admin.js](server/scripts/create-admin.js).

## Implementation and evidence

| Scope | Implementation | Verification |
| --- | --- | --- |
| M1 · Authentication and roles | Implemented | Verified locally with auth, session and role tests. Hosted demo sign-in is an evaluator check. |
| M2 · Persistent match and simulator | Implemented | Verified locally. The hosted demo remained at sequence 7107 during an 11-second observation. |
| M3 · WebSocket fan-out and replay | Implemented | Verified locally with integration tests and an isolated 50-client benchmark. Hosted WSS replay and synchronization were observed. |
| M4 · Predictions and leaderboard | Implemented | Verified locally with locking, settlement, recovery and leaderboard tests. |
| M5 · Moderated Fan Chat | Implemented | Verified locally with mocked moderation, rate limiting, history and broadcast tests. |
| M6 · Commentary and Ask the Match | Implemented | Verified locally with isolated data and mocked providers. Live AI wording coverage depends on configured quota and availability. |
| M7 · Responsive product and engineering checks | Implemented | Verified locally with a production build and fixture-backed browser checks. |
| Bonus · Voice Ask the Match | Implemented | Verified locally with mocked speech APIs and Chrome layouts from 320 to 1440 px. Live microphone and audible playback checks are pending. |
| Redis scaling, AI innings summary, offline scorecard PWA and wicket push | Not implemented | Future work. |

See [Architecture](ARCHITECTURE.md) for component responsibilities, consistency boundaries and the proposed 100,000-fan design.

## Technology stack

| Layer | Tools |
| --- | --- |
| Frontend | React 19, Vite 7, Tailwind CSS 4, React Router 7, Zustand 5, Axios, Lucide React |
| Backend and real time | Node.js 20.19+, Express 5, Mongoose 9, MongoDB, Zod 4, JWT, bcrypt and native browser WebSocket with `ws` |
| AI and speech | OpenAI moderation, Gemini generation, optional Groq generation fallback and browser Web Speech APIs |
| Testing and hosting | Vitest 4, Supertest 7, `mongodb-memory-server`, Vercel, Render and MongoDB Atlas |

## Run locally

Install Node.js **20.19 or later** and npm. A persistent setup requires a transaction-capable MongoDB replica set or sharded cluster. Clone and create the ignored root configuration in PowerShell:

```powershell
git clone https://github.com/Rohit-sys10/Krikbuzz-Live.git
cd Krikbuzz-Live
Copy-Item .env.example .env
```

Keep `NODE_ENV=development`. Leave `MONGODB_URI` blank for a temporary transaction-capable replica set, or supply a development-only URI ending in `/krikbuzz-local`. The server initializes the demo match on startup. An in-memory database discards its data on exit.

In one terminal from the repository root:

```powershell
cd server
npm.cmd ci
npm.cmd run dev
```

In a second terminal from the repository root:

```powershell
cd client
npm.cmd ci
npm.cmd run dev
```

Open [the local app](http://localhost:5173) and register a development fan at `/signup`. Use [local API health](http://localhost:5000/api/health) to check readiness. Vite proxies `/api` and `/ws` locally. In Bash or a shell without Windows execution restrictions, use `npm` in place of `npm.cmd`.

### Environment and database isolation

[.env.example](.env.example) lists the exact keys and optional provider overrides. Existing process variables win over the root `.env`. The server then reads an optional root `.env.development.local` for values still unset. Vite uses the repository root as its environment directory. Render injects backend variables and Vercel exposes the public frontend API base at build time.

| Variables | Purpose | Where and requirement |
| --- | --- | --- |
| `NODE_ENV`, `PORT` | Runtime mode and API port | Backend. Development defaults to port 5000. Set production mode on Render. |
| `MONGODB_URI` | Connection to a transaction-capable cluster | Required in production. Optional in development. URI database names are validated. |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | Token signing and expiry | Backend. Production secret required, minimum 32 characters. Development can use an ephemeral secret. Default expiry is 7 days. |
| `CLIENT_URL` | Allowed frontend origins for CORS and WebSocket upgrades | Backend. Set the deployed HTTPS frontend origin in production. |
| `VITE_API_BASE_URL`, `API_PROXY_TARGET` | Browser REST and derived WebSocket address, plus Vite development proxy target | HTTPS API base required for Vercel builds. Local defaults are same-origin `/api` and a proxy to port 5000. |
| `SIMULATOR_ENABLED`, `SIMULATOR_INTERVAL_MS`, `DEMO_MAX_OVERS` | Development scheduling, delivery interval and match length | Backend. Production schedules automatically. Default interval is 2500 ms, maximum 3000 ms. |
| `SIMULATOR_MANUAL_CONTROLS`, `SIMULATOR_START_PAUSED` | Admin-control opt-in and development start state | Backend. Manual controls default on in development and off in production. Runtime idle pause is disabled. |
| `BALL_ARCHIVE_ENABLED`, `BALL_RETENTION_HOURS`, `BALL_ARCHIVE_INTERVAL_MS` | Completed-cycle archival | Optional backend configuration. Disabled by default, with 24 hours of hot retention when enabled. |
| `OPENAI_MODERATION_API_KEY`, `OPENAI_MODERATION_MODEL`, `AI_MODERATION_FALLBACK` | Moderation and optional Gemini or Groq classifier | Backend only. A configured moderation provider is required for sending chat. |
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `GROQ_API_KEY`, `GROQ_MODEL` | Generation and optional fallback | Backend only. Configure a provider's required model and budget values together. |
| `AI_TIMEOUT_MS`, `AI_BALL_COMMENTARY_ENABLED`, `AI_COMMENTARY_QA_RESERVE_PERCENT` | Bounded provider requests, optional commentary and reserved Ask budget | Backend only. See the template for provider RPM, RPD, TPM, concurrency and per-purpose overrides. |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | One-time CLI inputs | Required only for administrator provisioning. Supply them in the CLI process environment. |

The intended Atlas deployment keeps **`krikbuzz-local`** and production **`test`** in separate databases in the same cluster. Storage capacity is shared. Two simulator owners targeting the same database could advance the same demo independently because the write queue is local to one backend process. Keep secrets in the backend environment. Variables with a `VITE_` prefix are public.

## API contract

Protected routes take `Authorization: Bearer <token>`. Errors use `{ error: { code, message, details? } }`. An unready backend can return `503 BACKEND_UNAVAILABLE` for any API route.

| Method and path | Access | Input and response |
| --- | --- | --- |
| `GET /api/health` | Public | `200 {"status":"ok"}` when ready. |
| `POST /api/auth/signup` | Public | `{ name, email, password }` → `201 { token, user }` with role `fan`. Validation `400`, duplicate email `409`. |
| `POST /api/auth/login` | Public | `{ email, password, expectedRole? }` → `200 { token, user }`. Invalid credentials `401`, role mismatch `403`. |
| `GET /api/matches` | Public | `200 { matches }` with public scoreboard, team display rosters and sequence cursor. |
| `GET /api/matches/:id/balls?since=<seq>` | Public | Exclusive non-negative integer cursor, default 0. `200 { balls }` in ascending sequence, including archived events. Invalid cursor `400`, unknown match `404`. |
| `POST /api/matches/:id/predictions` | Fan | `{ innings, over, bucket, cycle? }` → `201 { prediction }`. Buckets `0-5`, `6-10`, `11+`. `409` for duplicate, closed or stale windows. |
| `GET /api/matches/:id/leaderboard` | Public | `200 { matchId, leaderboard }`. Safe fan fields and aggregate points, correct and total counts across cycles. |
| `POST /api/matches/:id/chat` | Signed in | `{ text }` with 1–280 characters → `201 { message }`. Rejected `422`, limited `429`, moderation unavailable `503`. |
| `POST /api/matches/:id/ask` | Signed in | `{ question, conversationId? }` with 1–160 characters and optional UUID → `200 { answer, status, snapshot?, conversationId? }`. The top-level `answer` contains the text. Rejected `422`, limited `429`. |
| `POST /api/matches/:id/simulate` | Admin | No body → `200 { event, scoreboard, transition }`. Controls disabled `403`, simulator running or command conflict `409`, missing match `404`. |

Supporting routes include `GET /api/auth/me`, `GET /api/matches/:id/predictions`, public chat history and ball history, and administrator simulator status, pause, resume, storage and commentary worker status. The simulator routes use `GET /api/matches/:id/simulator` and `POST /api/matches/:id/simulator/{pause,resume}`, returning `{ simulator }`.

The public WebSocket connects to `/ws?matchId=<id>&since=<seq>`. Ball frames include `type: "ball"` and a strictly increasing integer `seq` for a match, including across demo cycles. After ordered replay, a `sync` frame supplies the current cursor. Chat, commentary, leaderboard and prediction-window updates have their own frame types and do not advance the ball cursor. The production client uses secure WebSocket directly against the API origin.

## Testing and performance

| Directory | Command | Latest result |
| --- | --- | --- |
| `server/` | `npm test` | 247 passed across 17 files |
| `client/` | `npm test` | 81 passed across 10 files |
| `client/` | `npm run build` | Passed |

The server suites cover authentication, persistence, replay, prediction settlement, moderation, grounded answers and archival with isolated MongoDB and mocked providers. The frontend tests cover session isolation, match synchronization, browser speech mocks and the Ask flow.

The earlier Module 7.4.4 loopback benchmark recorded **50 synchronized clients**, **670 of 670 live receipts within one second**, and **30 recovered deliveries** across 10 reconnects. The maximum paced publication gap was 2,541 ms. Reproduce the workload from `server/` with `npm run test:ws-load`. This run measured local transport and an isolated database. Production capacity and provider coverage require separate evidence.

## Engineering Challenges

| Problem | Cause and implemented solution | Remaining trade-off |
| --- | --- | --- |
| Clients can miss deliveries | Connections are intermittent. The client stores the highest applied sequence and merges ordered persisted replay with live delivery. Vite forwards local upgrades while production uses secure WebSocket and origin checks. | Large reconnect bursts add database reads and outbound traffic. |
| Predictions and deliveries race | Both change over eligibility. A bounded per-match FIFO and a transactional Match write serialize submission against deliveries. Uncertain commits are checked against the attempt's document ID. | One simulator-owning process is supported. |
| Local simulation can interfere with production | Two processes could target the same public match. Startup validates database names, and deployments use separate data. | Both databases share the cluster’s storage allowance. |
| AI latency and quotas vary | Each ball commits template wording first. Bounded background batches, provider caps and verified fallback protect the delivery path. | AI wording coverage depends on actual quota and provider health. |
| Delivery history grows continuously | Completed-cycle events move to verified gzip archives when enabled. Replay merges hot and cold events. | Older history requires decompression and cold data still consumes storage. |
| Browser voice support varies | A scoped controller fills the existing draft and handles cancel, permission and playback events. | Recognition quality and availability depend on the device and browser. |

## AI Usage Log

| Development phase | AI tool | Contribution | Human review |
| --- | --- | --- | --- |
| Planning and design review | ChatGPT | Architecture discussions, troubleshooting and product reviews | Owner to confirm specific review actions |
| Initial frontend | v0 | Initial interface foundation | Owner to confirm specific review actions |
| Earlier implementation | GitHub Copilot | Development assistance reported by the owner | Owner to confirm scope and review |
| Later implementation, tests, UI and documentation | Codex | Module changes, debugging, focused regressions and documentation | Automated verification is recorded above. Owner to confirm manual review scope. |

The repository owner remains responsible for understanding, reviewing and testing the submitted code. In the product, OpenAI moderates fan input with an optional configured classifier fallback. Gemini and optional Groq can select commentary and answer wording from verified options or assist in planning bounded statistical questions. The server validates structured responses, computes numbers from stored match facts and retains safe fallback text when provider output or availability fails validation. Regression tests exercise these paths with mocks. Voice uses browser speech services.

## Deployment and submission checklist

The React app is hosted by Vercel with project root `client`, command `npm run build` and output `dist`. Render runs `npm start` from `server`, and MongoDB Atlas stores match data. On deployment, keep one simulator-owning backend and confirm the revision, HTTPS origin and exact database targets. [Backend health](https://krikbuzz-live-ey9w.onrender.com/api/health)

The release check returned HTTP 200 from Vercel and Render health. A hosted WSS connection replayed delivery 7107 and synchronized. The cursor stayed at 7107 for the rest of the 11-second observation. GitHub’s unauthenticated repository API returned 404 for the supplied repository path, so public access and the repository creation date still need confirmation.

- Confirm repository visibility and creation date against the original brief unlock time. Confirm README, Architecture and the environment template are included, and review the repository and reachable history for credentials.
- In an incognito window, open the production link, check the deployed revision, fan demo sign-in, the mobile layout and the backend health endpoint.
- Observe consecutive automatic deliveries. Check the WebSocket reconnects and replays missed balls. Demo a prediction before the first attempt of an over, then confirm settlement and the leaderboard.
- Check real AI wording and fallback labels, chat moderation and a grounded Ask follow-up. Run the voice steps with a physical microphone on the live link and verify play and stop. Arrange any production write tests with the owner.
- Arrange private administrator access for authorized evaluators. Use authorized controls only and confirm automatic simulation resumes after the demonstration.
- Confirm the production database target and Vercel/Render revisions in the deployment consoles. Keep the live link available through the competition’s January 31 deadline. Render Free services can sleep and delay first access if the project uses that tier. [Render Free availability](https://render.com/docs/free)

Current limits include fictional match data, one simulator-owning backend, process-local throttling and conversation context, provider quotas, shared Atlas capacity and browser-specific voice support. Distributed fan-out, AI innings summaries, offline scorecards and wicket notifications are future work.
