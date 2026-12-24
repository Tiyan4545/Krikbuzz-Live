# Krikbuzz Live

**By Tiya Nathwani**

Real-time mobile-first cricket match centre built with **Next.js (App Router)**, **Tailwind CSS**, **PostgreSQL + Prisma ORM**, **native `ws` WebSockets**, **Redis Pub/Sub**, and **NVIDIA NIM (Nemotron)** AI.

---

## Features & Checklist Coverage

### Mandatory Core Requirements
- **M1 Auth & Roles**: Email/password signup & login with `scrypt` salted hashes and HS256 Bearer JWTs (`jose`). Public signup strictly enforces `fan`; server-side `requireAdmin` enforces `admin` on `POST /api/matches/:id/simulate`.
- **M2 Live Feed & Scorecard**: Every ball stored with a strictly increasing `seq` per match; scoreboard calculates runs, wickets, legal-ball overs (`wide` & `noball` excluded from ball count), run rate, target, required run rate, batter/bowler tables, and fall of wickets.
- **M3 Realtime & Replay**: Native WebSocket hub at `/ws?matchId=<id>&since=<seq>` fans out every delivery to all connected clients in `< 1s` and replays missed balls in ascending `seq` order on reconnect.
- **M4 Predictions & Leaderboard**: Fans predict the next over's runs bucket (`0-5`, `6-10`, `11+`) before the over starts. DB unique constraint prevents duplicate picks; predictions lock as soon as the first ball of the over is bowled; scored automatically on over completion (`10` pts exact, `3` pts adjacent bucket, `0` otherwise).
- **M5 Fan Chat**: Real-time match chat backed by Redis sliding-window rate limiting (`5` messages per `10` seconds → HTTP `429`) and NVIDIA Safety Guard + rule-based moderation (blocks abuse with HTTP `422`).
- **M6 Grounded AI**:
  - **Ball Commentary**: 1-line commentary generated asynchronously via NVIDIA Nemotron (`nvidia/nemotron-3.5-lightning-30b-a3b`) strictly from delivery JSON, updating over WebSocket without ever blocking the `< 1s` live feed.
  - **Ask the Match**: Grounded Q&A (`POST /api/matches/:id/ask`) backed by deterministic match stats and numeric verification guardrails so the AI never invents statistics and explicitly refuses unanswerable questions.
- **M7 Product Quality**: Daylight-readable editorial cricket UI, mobile-first segmented tabs, desktop 2-column broadcast desk, skeleton loaders, offline/reconnecting states, `aria-live` score announcements, native `<dialog>` auth modal, and keyboard arrow navigation.

### Good to Have
- **G1 Multi-Instance WS Scaling**: Redis Pub/Sub (`krikbuzz:match:<id>`) + distributed simulator leader lock (`sim:lock:demo`) + `docker-compose.yml` running 2 WebSocket instances behind Nginx.
- **G2 AI Innings Summary**: Automatically generates and broadcasts a 3-highlight grounded summary via `nvidia/nemotron-3.5-lightning-30b-a3b` when an innings ends.

### Bonus & Extras
- **Push Notifications for Wickets**: VAPID Web Push subscription (`POST /api/push/subscribe`) + Service Worker (`public/sw.js`) notifications on wickets.
- **Offline Scorecard PWA**: `manifest.webmanifest` + Service Worker caching + `localStorage` scorecard/ball snapshot so the match centre opens offline and resyncs via `since=<lastSeq>` on reconnect.
- **Voice "Ask the Match"**: Browser `SpeechRecognition` voice query input + optional `SpeechSynthesis` answer playback.
- **Real-World Cricket Scores (`CricketData.org`)**: Dedicated `Real World Scores` tab powered by `/api/real-matches` (`currentMatches`) and `/api/real-matches/:id` (`match_scorecard` with `match_info` fallback), cached in Redis for 20 minutes to stay comfortably inside the 100 hits/day free quota while keeping `demo` always live.

---

## Required API & WebSocket Contract

| Endpoint | Method | Description |
|---|---|---|
| `/api/health` | `GET` | Returns `{ "status": "ok" }` |
| `/api/auth/signup` | `POST` | `{ email, password, name }` → `{ token, user }` (`role: "fan"`) |
| `/api/auth/login` | `POST` | `{ email, password }` → `{ token, user }` |
| `/api/matches` | `GET` | Lists matches including always-live `demo` with live scorecard |
| `/api/matches/:id/balls?since=<seq>` | `GET` | Returns `{ balls: [...] }` for `seq > since` |
| `/ws?matchId=<id>&since=<seq>` | `WS` | Replays missed balls then streams `{ type: "ball", seq, ... }` |
| `/api/matches/:id/predictions` | `POST` | `{ innings, over, bucket }` (`0-5`, `6-10`, `11+`) |
| `/api/matches/:id/leaderboard` | `GET` | Ranked prediction points leaderboard |
| `/api/matches/:id/chat` | `POST` | `{ text }` (rate limit 5/10s, AI moderation `422`) |
| `/api/matches/:id/ask` | `POST` | `{ question }` → `{ answer }` |
| `/api/matches/:id/simulate` | `POST` | Admin-only delivery emitter |
| `/api/real-matches` | `GET` | Redis-cached real live/recent matches from CricketData.org |
| `/api/real-matches/:id` | `GET` | Redis-cached detailed scorecard (`match_scorecard` / `match_info`) |

---

## Architecture Walkthrough Notes

### 1. How a reconnecting fan gets missed balls (gap-free, ordered, deduplicated)
1. Client tracks `lastSeq` locally (persisted across offline states). On reconnect, it connects to `/ws?matchId=<id>&since=<lastSeq>`.
2. On the server (`src/lib/ws-hub.ts`), the socket is registered in the match's live buffer (`replaying = true`) and subscribed to Redis Pub/Sub **before** querying PostgreSQL for `seq > since`.
3. All missed balls from PostgreSQL are sent in ascending `seq` order, updating `client.lastSentSeq`.
4. Live events buffered during the DB replay are flushed only if `event.seq > client.lastSentSeq`, guaranteeing zero missed balls and zero duplicates even if a delivery occurs mid-reconnect.

### 2. How AI is prevented from inventing stats
- `buildMatchFactsheet()` (`src/lib/cricket.ts`) computes exact totals, batter/bowler figures, extras, and fall of wickets deterministically from PostgreSQL `balls`.
- The LLM (`src/lib/ai.ts`) receives only this JSON factsheet with `temperature: 0.1` and strict refusal instructions.
- `verifyAnswerAgainstFactsheet()` extracts every numeric token from the generated answer and verifies each against the factsheet + question; any ungrounded number triggers an automatic fallback to a deterministic factsheet answer or explicit refusal.

### 3. What breaks first at 100,000 fans
1. **Single-node WebSocket fan-out & event-loop JSON serialization**: Broadcasting `JSON.stringify(payload)` 100,000 times on one Node event loop saturates CPU/memory and OS file descriptors. **Fix**: Pre-serialize once per ball, scale horizontally across stateless WS pods via Redis Pub/Sub (as implemented for G1), and shard by `matchId`.
2. **Reconnect thundering herd on PostgreSQL**: If 100k fans drop and reconnect simultaneously, `SELECT * FROM balls WHERE seq > $1` hits Postgres hard. **Fix**: Serve recent balls (`last ~100`) from an in-memory/Redis sorted-set cache (`ZRANGEBYSCORE`), add jittered exponential reconnect backoff on clients, and route reads to Postgres read replicas.

---

## Local Setup & Testing

```bash
cp .env.example .env
# Add your DATABASE_URL, JWT_SECRET, and NVIDIA_API_KEY in .env

npm install
npx prisma db push
npx prisma generate
npm run dev
```

Run the test suite (unit tests, full contract + 50-client `<1s` WS test, and 2-instance Redis Pub/Sub scaling test):

```bash
npm run build
npm test
```

Run the 2-instance Nginx + Redis + Postgres cluster with Docker:

```bash
docker compose up --build
```

---

## Author

Built and maintained by **Tiya Nathwani** (`nathwanitiya@gmail.com`).
