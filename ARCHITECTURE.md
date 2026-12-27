# Krikbuzz Live architecture

## 1. System overview

A single backend owns the rolling five-over demo match by default. MongoDB is the source of truth for match state, committed deliveries and fan activity. WebSockets fan out committed events and recover from the same persisted history. REST supplies snapshots, authenticated commands and bounded history views. The [README](README.md#api-contract) documents the public interface.

## 2. System architecture

```mermaid
flowchart LR
    Browser["Fan or administrator browser"]
    Vercel["Vercel · React SPA"]
    Express["Render · Express REST and native WebSocket"]
    Services["Authentication and match services"]
    Simulator["Single simulator and match write queue"]
    Worker["Asynchronous commentary worker"]
    Mongo["MongoDB Atlas"]
    AI["OpenAI moderation · Gemini / optional Groq"]

    Vercel -->|HTTPS app assets| Browser
    Browser -->|HTTPS REST| Express
    Browser -->|WSS upgrade and replay cursor| Express
    Express -->|WSS replay and live events| Browser
    Express --> Services
    Services --> Simulator
    Services --> Mongo
    Simulator --> Mongo
    Worker --> Mongo
    Services --> AI
    Worker --> AI
    Worker -->|Persisted commentary update| Express
```

## 3. Runtime responsibilities

| Component | Responsibility |
| --- | --- |
| React shell | Routes and protected dashboard. One `useMatchSync` instance subscribes to the active match. Zustand stores the authoritative match view and tab-local session. Axios adds the tab's Bearer token on each protected request. |
| Express and `ws` | Express orders CORS, readiness, JSON bounds, routes, request validation and errors. Native `ws` shares the HTTP listener, validates upgrades and maintains match-scoped socket sets. |
| Server startup | Connects to MongoDB, checks transaction support, initializes the demo and recovers pending predictions before starting the delivery loop. Readiness reflects driver connection state and shutdown. Graceful shutdown stops new work, drains workers and closes the sockets and database. |
| Simulator and match service | Schedule weighted outcomes, run pure cricket transitions with persisted state, commit deliveries and roll over completed cycles. |
| AI and archival workers | Run outside the live delivery transaction. Commentary finalizes leased jobs. Archive preparation compresses and checks older completed-cycle deliveries. |
| MongoDB | Persists state used by REST, replay, prediction recovery and Ask. Long-lived deployment requires a replica set or sharded cluster. |

## 4. Repository structure

| Path | Contents |
| --- | --- |
| `client/src/{components,pages,layouts}` | Routes and views for scoreboard, scorecards, predictions, chat, Ask and admin controls |
| `client/src/{hooks,stores,services}` | Active-match synchronization, view and voice hooks, Zustand state, Axios and API clients |
| `server/{routes,controllers,middleware,validators}` | HTTP contracts, authorization and validation |
| `server/{engines,services,models}` | Pure cricket transition, transactions, providers, workers and Mongoose schemas |
| `server/{config,scripts,tests}`, `client/tests` | Environment and database policy, admin and benchmark commands, test suites |

## 5. Data model

| Model | Fields and relationships | Indexes and lifecycle |
| --- | --- | --- |
| User | Normalized email, name, role, bcrypt password hash and timestamps. Safe API projection. | Unique email. Hash excluded from ordinary reads and public output. |
| Match | Public `matchId`, cycle, cycle start sequence, last sequence, score and legal balls, delivery attempts, teams and rosters, current players, free hit, target, player statistics, bounded innings history, result and persisted manual pause. | Unique public `matchId`. Demo rollover reuses the document and preserves `lastSeq`. Innings snapshots are embedded and bounded. |
| Ball | Public `matchId` string, sequence, cycle, innings, over, delivery attempt, batter and bowler display data, outcome, score after delivery, commentary and internal lease metadata. | Unique `(matchId, seq)`. Compound innings/over replay index and partial commentary job index. Eligible rows can move to cold chunks. |
| Prediction | ObjectId references to User and Match, cycle, innings, over, predicted and actual buckets, total, points and status. | Unique `(user, match, cycle, innings, over)`. Match/over and match/points indexes support recovery and ranking. Pending entries become settled or void. |
| ChatMessage | ObjectId references to Match and User, text, moderation status and timestamps. | Match/time and match/approved/time indexes support ordered, cursor-based history. Approved messages are persisted before broadcast. |
| BallArchive | Public match ID, cycle, first/last sequence, gzip payload, record count, checksum, schema version and sizes. | Unique deterministic document ID and match/bound indexes. Current chunks are contiguous. No TTL. |

Ball and BallArchive associate with Match through the public match ID. Match embeds squads and innings snapshots. Prediction and ChatMessage use MongoDB references. Ask conversation references, rate limits, provider counters and socket registries are process memory. There is no conversation collection.

```mermaid
erDiagram
    USER ||--o{ PREDICTION : submits
    USER ||--o{ CHAT_MESSAGE : posts
    MATCH ||--o{ PREDICTION : receives
    MATCH ||--o{ CHAT_MESSAGE : hosts
    MATCH ||--o{ BALL : records
    MATCH ||--o{ BALL_ARCHIVE : retains
```

## 6. Simulation and scoring

The simulator initializes `demo` idempotently with two fictional squads. An automatic tick or administrator's one-delivery action uses the same outcome and persistence path. The pure engine counts six legal balls per over, keeps wides and no-balls outside that count, handles free hits and strike/bowler rotation, and closes innings on the applicable overs, wickets or chase limit. It returns the Ball event, next state and transition flags. `scoreAfter` describes the delivery before any innings reset. The displayed over and run rate derive from legal balls. Unsupported playing rules include DLS, run-outs and super overs.

```mermaid
flowchart TD
    Tick["Automatic tick or authorized manual delivery"]
    Queue["Per-match write queue"]
    Tx["Transaction · read Match and latest hot/cold sequence"]
    Engine["Apply pure cricket transition"]
    Ball["Insert Ball with template commentary"]
    Match["Update Match score, state and cursor"]
    Settle["Settle eligible pending predictions"]
    Commit["Commit transaction"]
    Broadcast["Publish ball and applicable update markers"]
    Commentary["Claim committed pending Ball outside transaction"]
    Provider["Verify provider wording or keep template"]
    Notify["Persist and broadcast commentary update"]

    Tick --> Queue --> Tx --> Engine --> Ball --> Settle --> Match --> Commit
    Commit --> Broadcast
    Commit -. asynchronous .-> Commentary --> Provider --> Notify
```

## 7. WebSocket delivery and recovery

The public upgrade validates path, match, allowed browser origin and cursor. The server captures a persisted high-water mark and buffers matching live events during bounded replay. It sends persisted balls in sequence, deduplicates buffered overlap, then sends a `sync` frame and continues live delivery. It disconnects on unrecoverable sequence gaps, slow-client backpressure or stale heartbeats. Public REST snapshots and hot/cold replay provide the bootstrap boundary. Older commentary uses a separately paginated REST endpoint.

```mermaid
sequenceDiagram
    participant C as Browser match store
    participant W as Render WebSocket hub
    participant D as MongoDB hot and cold history
    Note over C: Highest applied ball cursor N
    W--xC: Connection interrupted
    C->>W: Reconnect with since=N
    W->>D: Read high-water mark and ordered replay pages
    Note over W: Buffer new committed events for this match
    D-->>W: Persisted deliveries after N
    W-->>C: Ordered replay and buffered continuation
    Note over C: Apply next sequences and deduplicate overlap
    W-->>C: sync frame with current cursor and prediction window
    W-->>C: Continue live ball events
```

Chat, leaderboard, commentary and prediction-window frames stay outside the ball sequence. The client fetches leaderboard state after reconnect or an update marker. Commentary updates target a committed `ballSeq` and can be recovered from persisted history.

## 8. Predictions

Fans submit a bucket for one over through the authenticated REST route. A Match write inside the transaction serializes against delivery processing and checks the cycle and attempt count. A unique index prevents a second entry in the same scope. The delivery transaction locks the window on the first attempt and settles pending records when an over or innings ends. Actual runs include extras and any completed shortened over. Startup recovery reads older balls or archives when pending results need them. It settles records with recoverable totals or voids closed records with insufficient evidence. Conditional updates on pending status prevent double awards.

The public leaderboard aggregates points across demo cycles. Ties sort by points, correct count, prediction count, case-insensitive fan name and user ID in that order.

## 9. Authentication and authorization

Public signup assigns `fan`. Login verifies bcrypt credentials and can assert an expected role. The SPA keeps its JWT and user in tab-local `sessionStorage`. Every protected server request verifies the token and reloads the account so role changes or deletion take effect. Fan predictions and administrator control routes enforce their roles on the server. Administrator controls are also gated by runtime configuration. Persistent administrator provisioning is backend-only through `server/scripts/create-admin.js`. The temporary development database seeds local demo accounts on startup.

## 10. Fan Chat moderation

The route validates text and the match, then applies a per-account in-process sliding window of five validated attempts per ten seconds. OpenAI is the primary moderator. A configured Gemini or Groq structured classifier can cover an unavailable primary when enabled. A rejection ends the request. An unreliable moderation decision fails closed. Only approved messages are stored and broadcast. Client history and socket items are deduplicated by message ID, and reconnect fetches recent history through the last REST watermark within a bounded recovery window.

## 11. Commentary pipeline

Every ball has a deterministic template when committed. The optional worker claims up to eight deliveries, collects for up to 20 seconds, uses 30-second leases and allows at most two claim attempts per Ball. Jobs at least 60 seconds old fall back. Providers can select only exact approved wording tied to the supplied delivery IDs. The worker confirms terminal persistence before emitting a commentary update. Provider errors, quotas and invalid responses leave template text available.

Shared and per-purpose request caps, generation token reservations and concurrency gates limit dispatch. Commentary requires configured TPM and leaves a configurable share of capacity for Ask. Gemini's local daily budget resets at Pacific midnight. OpenAI and Groq use rolling 24-hour local counters. Quota counters reset on process restart and provider-side enforcement still applies.

## 12. Grounded Ask the Match

The authenticated route validates a 160-character question and applies five validated attempts per minute per account. The service rejects sensitive input and unsafe requests, resolves a local statistical plan where possible, and can ask Gemini or Groq for a strictly validated plan after approval. During a moderation outage only supported, safe local questions can return facts. Statistical operations resolve against the stored roster, snapshot and bounded hot/cold reads.

The server computes values and accepts generated wording only when it exactly matches an approved rendering. It checks snapshot freshness before accepting AI wording and preserves source labels. Conversation IDs are scoped to account, match and cycle. A bounded map keeps the last five resolved reference entries for up to 20 minutes of inactivity. A restart or expired context can require a new question.

## 13. Voice interaction

```mermaid
flowchart LR
    Typed["Typed question"] --> Draft["Existing editable draft"]
    Speech["User starts browser recognition"] --> Draft
    Draft -->|Explicit Send| Ask["Existing authenticated Ask endpoint"]
    Ask --> Safety["Validation, rate limit and safety checks"]
    Safety --> Facts["Fetch and calculate stored match facts"]
    Facts --> Answer["Verified wording or factual fallback"]
    Answer --> UI["Render text and source label"]
    UI -->|User selects speaker| Read["Optional browser speech synthesis"]
```

The frontend detects unprefixed or prefixed recognition independently of synthesis. It starts a single English recognition session on demand, limits listening to 12 seconds, ignores stale callbacks and preserves existing draft text within the input limit. It stops recognition and playback on clear, view changes or scope teardown. Playback reads the rendered answer directly. Browsers may use their own remote recognition services. Krikbuzz has no application audio endpoint or audio storage.

## 14. Transaction consistency and concurrency

- Delivery, prediction and cycle changes share a process-local FIFO per match. It admits up to 256 operations and rejects overload. The delivery transaction writes Ball and Match together, advances `lastSeq` and settles applicable predictions. A compare-and-set check and a unique sequence index reinforce monotonic updates.
- Transient failures end the transaction session before retry. Uncertain commits have bounded commit retries and recovery checks tied to the inserted document ID or persisted cycle boundary. Post-commit broadcasts use the confirmed result.
- The simulator shares its scheduling queue with manual actions. Pause drains work and persists the manual state. Resume clears that state and continues from the current record. Deployment uses one simulator owner because a local queue cannot coordinate another instance.
- AI operations and gzip preparation run outside the match queue. Archive insertion and deletion use a separate transaction over eligible completed-cycle records.

## 15. Storage and archival

Archival is opt-in. It selects older completed demo-cycle Ball rows after the configured hot retention period, default 24 hours. Active commentary leases defer migration. Old pending or expired jobs can archive with terminal template wording. Gzip preparation checks a bounded round trip, then a short majority-write transaction verifies the exact source and inserted payload before deleting the selected rows.

Current chunks hold up to 200 deliveries. The archive document cap is 512 KiB and the raw decode cap is 1 MiB. The replay reader merges hot and cold ranges from a read snapshot, including overlapping legacy chunks. There is no automatic history expiry. The administrative storage endpoint reports approximate logical BSON and index sizes and can sample existing records without changing them.

## 16. Deployment and environment isolation

Vercel serves the SPA and rewrites direct frontend routes to it. Render serves the Express API, WebSockets and worker loops. Browser HTTPS and WSS use the public Render API origin, while Vite proxies both locally. The root environment template documents production variables and development defaults. Atlas production selects `test` and persistent local development selects `krikbuzz-local`. Startup validates the URI database name and the connected database name. The temporary development/test replica set is separate from Atlas.

## 17. Failure handling and operational limits

Readiness returns `503 BACKEND_UNAVAILABLE` when the process is draining or its database connection is unavailable. The backend restores persisted manual pause state after restart. Reconnection uses bounded backoff and cursor replay, and slow peers are removed. Provider timeouts, limits and outages degrade to template commentary, grounded Ask fallback where safe, or failed-closed chat. If the Render service uses the Free tier, idle spin-down can interrupt simulation and delay the first request. Published timing is local benchmark evidence. Hosted cadence and sustained production capacity require measurement. [Render Free availability](https://render.com/docs/free)

## 18. Technical trade-offs

| Decision | Reason | Trade-off | Future alternative |
| --- | --- | --- | --- |
| MongoDB with transactions | Co-locates embedded match state and supports durable delivery, prediction and archive changes | Requires a replica set and careful consistency and indexing | Relational schema and transactional event table |
| Native WebSocket | Match-scoped push with a small event contract | Application owns reconnect, replay and backpressure | Managed fan-out or a WebSocket gateway |
| Process-local FIFO | Serializes contention around one match with low operational overhead | One simulator owner and one queue per process | Distributed lease with fencing and a durable event boundary |
| Persisted sequence replay | Recovers from disconnects and missed transient frames | Catch-up reads and decode work rise with gaps | Snapshot cache and durable partitioned event log |
| Asynchronous AI | Keeps provider latency outside scoring | Wording can arrive late or remain template-based | Independently scaled workers with dedicated budgets |
| Multiple generation providers | Optional fallback when capacity or reliability changes | Quotas and structured-output capabilities differ | Dedicated workload routing and shared accounting |
| Bounded commentary batches | Amortizes provider requests | Adds wait time and coverage depends on capacity | Adaptive queue and higher provisioned throughput |
| Verified gzip archival | Reduces hot storage while retaining replay | Cold reads add decoding and snapshot cost | Object storage with indexed chunks and verified migrations |
| Browser-native voice | Reuses UI and existing Ask submission | Browser and permissions govern support | Optional consent-based audio processing service |
| Vercel and Render | Separate static delivery from the stateful backend | Hosting constraints and deploy overlap must be managed | Dedicated always-on backend and independent gateway |
| Separate database targets | Protects production from local simulation and development changes | Capacity is still shared within the cluster | Separate Atlas clusters or accounts |

## 19. Proposed scaling to 100,000 fans

The first likely bottleneck is the single backend's socket fan-out and network egress, especially during reconnect bursts. Socket buffers and per-connection memory grow with peers. Replay competes for MongoDB reads, archive decoding and bandwidth. Prediction windows concentrate writes on one Match row. Fan Chat introduces authenticated write load and provider moderation limits. Commentary cost follows match deliveries, while Ask and moderation demand grow with users.

A larger deployment could split stateless API instances, WebSocket gateways and background workers. A fenced simulator leader would publish committed events to an ordered durable log. Redis Pub/Sub or a comparable broker could distribute live notifications to gateways while persisted sequence history remains the recovery source. Shared rate limiting, bounded replay, caching current scoreboards and leaderboard reads, and separating hot queries from archival work would reduce load on MongoDB. Measure socket memory, egress, reconnect amplification, transaction contention and provider queue time under progressively larger tests before choosing capacity. The current implementation and local 50-client evidence provide a baseline for that work.
