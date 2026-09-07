# ReachInbox — Full-Stack Email Job Scheduler

## 1. Project overview

A production-grade email scheduler service + dashboard for the ReachInbox
(Outbox Labs) hiring assignment: schedule emails via API or a Next.js
dashboard, persist them in Postgres, run them through BullMQ delayed jobs
backed by Redis, send via real Ethereal SMTP, index them into Elasticsearch,
and notify a connected Slack workspace the moment a sender's hourly limit is
hit. No cron anywhere.

```
reachinbox/
├── backend/    Express + TypeScript API, BullMQ scheduler/worker, Postgres, Redis, Elasticsearch
└── frontend/   Next.js + TypeScript + Tailwind dashboard (matches the provided Figma)
```

---

## 2. Architecture

```
 Browser (Next.js dashboard)
     │  cookie-based session
     ▼
 Express API  ──────────────►  Postgres (source of truth: EmailJob, Campaign,
     │                          Sender, User, SlackIntegration)
     │  enqueue delayed job
     ▼
 BullMQ Queue (Redis, AOF-persisted)
     │  fires at scheduledAt
     ▼
 BullMQ Worker
     ├─ atomic claim (Postgres UPDATE ... WHERE status IN (...))  ← §16
     ├─ per-sender hourly check (Redis INCR)                      ← §19
     │     ├─ over limit → RATE_LIMITED_DELAYED, Slack ping, re-enqueue next hour
     │     └─ allowed → send via Nodemailer → Ethereal SMTP        ← §10
     ├─ index outcome into Elasticsearch                          ← §21
     └─ Bull Board (/admin/queues) watches this same queue live   ← §22
```

Postgres holds the durable *state* of every email (what still needs to
happen). Redis/BullMQ is purely the *scheduling mechanism* (fires the job at
the right time). That split, plus an atomic claim at the top of the worker,
is what makes restart-persistence and no-duplicate-sends both possible at
the same time — details in §15/§16.

---

## 3. Tech stack

**Backend:** TypeScript, Express, BullMQ, Redis, PostgreSQL (Prisma ORM),
Nodemailer + Ethereal, Elasticsearch, Bull Board.
**Frontend:** Next.js (Pages Router), TypeScript, Tailwind CSS, lucide-react
icons.
**Integrations:** Google OAuth (google-auth-library), Slack OAuth v2 +
Incoming Webhooks (axios).

---

## 4. Prerequisites

- Node.js 18+
- Docker (for Postgres/Redis/Elasticsearch — see `backend/docker-compose.yml`)
- A Google OAuth client (console.cloud.google.com)
- A Slack app with Incoming Webhooks enabled (api.slack.com/apps)

---

## 5. Environment variables (`backend/.env`, copy from `.env.example`)

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `4000` | API port |
| `FRONTEND_URL` | `http://localhost:3000` | CORS origin + OAuth redirect target |
| `DATABASE_URL` | `postgresql://postgres:postgres@localhost:5432/reachinbox` | Postgres connection |
| `REDIS_URL` | `redis://localhost:6379` | BullMQ + rate-limit counters |
| `ELASTICSEARCH_URL` | `http://localhost:9200` | Search index |
| `JWT_SECRET` | — | Signs the session cookie and the Slack-OAuth `state` param |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REDIRECT_URI` | — | Google OAuth |
| `SLACK_CLIENT_ID` / `SLACK_CLIENT_SECRET` / `SLACK_REDIRECT_URI` | — | Slack OAuth |
| `MAX_EMAILS_PER_HOUR_PER_SENDER` | `200` | Hourly rate limit (§19), overridable per-campaign |
| `MIN_DELAY_BETWEEN_EMAILS_MS` | `2000` | Minimum spacing between sends (§18) |
| `WORKER_CONCURRENCY` | `5` | BullMQ worker concurrency (§17) |
| `ETHEREAL_MODE` | `dynamic` | `dynamic` = per-sender auto-created accounts; `static` = use the four vars below for every sender |
| `ETHEREAL_HOST` / `ETHEREAL_PORT` / `ETHEREAL_USER` / `ETHEREAL_PASSWORD` | empty | Only used when `ETHEREAL_MODE=static` (§10) |

`frontend/.env.local` needs just `NEXT_PUBLIC_API_URL=http://localhost:4000`.

---

## 6–9. Running it

```bash
# 1. Start Postgres, Redis (AOF-persisted), Elasticsearch
cd backend
cp .env.example .env      # fill in GOOGLE_*, SLACK_*, JWT_SECRET
docker compose up -d

# 2. Migrations
npm install
npm run prisma:migrate    # creates all tables from prisma/schema.prisma

# 3. Backend (API + in-process worker)
npm run dev                # http://localhost:4000

# 4. Frontend
cd ../frontend
cp .env.local.example .env.local
npm install
npm run dev                # http://localhost:3000
```

Visit `http://localhost:3000` → `/login` → "Continue with Google" → real
OAuth consent → `/dashboard`.

---

## 10. Ethereal configuration

Real Ethereal SMTP via Nodemailer — sending is never mocked; `sendMail()` in
`services/mailer.ts` always makes an actual `transporter.sendMail()` call
against Ethereal's servers, which return a real `messageId` and preview URL
(both persisted on the `EmailJob` row and surfaced in the detail view as
"View this send in Ethereal").

Two environment-driven modes:
- **`dynamic`** (default): the first time a `Sender` is used,
  `nodemailer.createTestAccount()` mints it its own throwaway Ethereal
  account, persisted so it's reused on every subsequent send/restart. Best
  fit for "multiple senders," since each gets an independent live inbox.
- **`static`**: set `ETHEREAL_MODE=static` plus `ETHEREAL_HOST`,
  `ETHEREAL_PORT`, `ETHEREAL_USER`, `ETHEREAL_PASSWORD` — every sender then
  shares that one fixed, bookmarkable inbox. Useful for a demo/review where
  you want a stable URL to check by hand instead of a fresh one each run.

---

## 11. Google OAuth

`routes/auth.ts`: `GET /api/auth/google` redirects to Google's real consent
screen; `GET /api/auth/google/callback` exchanges the code, verifies the ID
token via `google-auth-library`, and upserts the `User` row. A signed JWT is
set as an `httpOnly` session cookie; `GET /api/auth/me` reads it to return
name/email/avatar to the frontend (shown in the sidebar's `UserMenu`, which
also holds Logout). Errors during the callback redirect to
`/login?error=oauth_failed` rather than throwing to the browser.

---

## 12. Slack OAuth

`routes/slack.ts`: `GET /api/slack/connect` redirects to Slack's real
`oauth/v2/authorize` with `incoming-webhook,chat:write` scopes; the
logged-in user's id travels through the redirect in a short-lived signed
`state` JWT (cookies aren't reliably preserved across every browser's OAuth
redirect chain). The callback exchanges the code via `oauth.v2.access` and
persists the returned incoming-webhook URL per user in `SlackIntegration`.

---

## 13–14. Email scheduling & BullMQ delayed jobs

`POST /api/emails/schedule` validates the request (§17), creates one
`Campaign` row, then fans it out into one `EmailJob` row per recipient
(status `SCHEDULED`) plus one BullMQ **delayed job** per recipient, offset
by `delayBetweenEmailsSec`. No cron, anywhere — confirmed by grep across the
repo for `cron`, `node-cron`, `agenda`, and crontab syntax: none present.
Each job's `jobId` is the `EmailJob.id` itself, so BullMQ's own dedup-on-add
behavior makes re-adding the same job a safe no-op.

---

## 15. Restart persistence

- Redis runs with `--appendonly yes` (AOF), so delayed jobs survive a Redis
  restart, not just an app restart.
- `queue/reconcile.ts` runs once at boot and does two things:
  1. **Recovers stuck `SENDING` rows** — if the process crashed mid-send
     (claimed a row, hadn't yet recorded an outcome), and BullMQ shows no
     job for it still active/waiting/delayed, the row is reset to
     `SCHEDULED` so it gets picked back up.
  2. **Re-enqueues orphaned `SCHEDULED`/`RATE_LIMITED_DELAYED` rows** that
     have no live BullMQ job at all — the case where Redis's *data* was
     actually lost (not just the app restarting) while Postgres survived.
- Postgres is the source of truth throughout; Redis/BullMQ is disposable
  scheduling machinery that can be rebuilt from it.

**Honest edge case:** if a crash happens in the exact window after Ethereal
*accepts* a send but *before* the DB commit recording `SENT`, the boot
recovery in (1) will cause a genuine resend on restart. This is the standard
at-least-once trade-off for any system combining an external side effect
with a database write, without a two-phase commit against the mail
provider itself (which Ethereal doesn't support). It is called out here
rather than glossed over.

---

## 16. Idempotency — how duplicate sends are actually prevented

The worker does **not** use a "find → check status in JS → update → send"
pattern — that has a real race window between the read and the write. It
uses an atomic compare-and-set instead:

```ts
const claim = await prisma.emailJob.updateMany({
  where: { id: emailJobId, status: { in: ['SCHEDULED', 'RATE_LIMITED_DELAYED'] } },
  data: { status: 'SENDING' },
});
if (claim.count !== 1) return; // someone else already owns/sent/cancelled it
```

Postgres row-locks the matching row for the duration of that single
`UPDATE ... WHERE`. If two workers (e.g. a job that merely *stalled* — its
lock wasn't renewed in time — gets hastily reassigned to a second worker
while the first is still actually running) reach this line for the same
`emailJobId` at the same instant, only one `UPDATE` can possibly match;
the other gets `count: 0` and returns immediately without sending. This is
what actually stops the "TEST 21/22: multiple workers, no duplicate sends"
scenario — not BullMQ's own per-job lock, which the assignment explicitly
doesn't trust as sufficient on its own.

The same atomic pattern protects the cancel endpoint
(`DELETE /api/emails/:id` only matches `SCHEDULED`/`RATE_LIMITED_DELAYED`
rows — once the worker has claimed a row into `SENDING`, a racing cancel
request simply won't match, and the user gets a clear "already being sent"
error instead of a misleading "Cancelled" label on an email that goes out
anyway).

On send failure, the DB is only marked `FAILED` (terminal) once BullMQ has
exhausted its configured retry attempts; otherwise it's put back to
`SCHEDULED` so BullMQ's own backoff-triggered retry can pass the claim above
and genuinely resend.

---

## 17. Worker concurrency

`WORKER_CONCURRENCY` (env, default `5`) is passed straight to
`new Worker(..., { concurrency: env.WORKER_CONCURRENCY })` — never
hardcoded. Safety under concurrency is what §16 covers.

---

## 18. Minimum delay between sends

`MIN_DELAY_BETWEEN_EMAILS_MS` (env, default `2000`) is enforced via BullMQ's
own `limiter: { max: 1, duration }` option on the Worker. This is
**Redis-backed**, not an in-memory timer — BullMQ stores the limiter's
window state in Redis, so it holds even across multiple worker
*processes/instances* sharing the same queue, not just within one process.

**Verified for real**, not just claimed: I installed Redis in this sandbox
and ran `backend/scripts/demo-rate-limit.ts` against it. Six jobs were
enqueued in a tight loop with a 500ms limiter; actual output:

```
processed demo-1  (+0ms since previous)
processed demo-2  (+499ms since previous)
processed demo-3  (+502ms since previous)
processed demo-4  (+502ms since previous)
processed demo-5  (+501ms since previous)
processed demo-6  (+502ms since previous)
```

---

## 19. Hourly rate limiting

Per-sender (not just global), because the spec explicitly calls out multiple
senders. `queue/rateLimiter.ts`:

```ts
const key = `ratelimit:sender:${senderId}:${hourBucket}`;
const count = await redis.incr(key);   // atomic - safe under concurrent callers
if (count === 1) await redis.expire(key, 3600 + 60);
return count <= limit;
```

`MAX_EMAILS_PER_HOUR_PER_SENDER` (env default) or a per-campaign override
from the Compose screen's "Hourly limit" field. Redis-backed, never
in-memory, shared correctly across workers because `INCR` is atomic.

**Verified for real** in the same sandbox run, against a deliberately low
cap of 5/hour with 12 rapid attempts:

```
[#01] ALLOWED      -> would send now
[#02] ALLOWED      -> would send now
[#03] ALLOWED      -> would send now
[#04] ALLOWED      -> would send now
[#05] ALLOWED      -> would send now
[#06] RATE-LIMITED -> not dropped, rescheduled to 2026-09-04T22:00:00.000Z
[#07] RATE-LIMITED -> not dropped, rescheduled to 2026-09-04T22:00:00.000Z
... (through #12)
```

Exactly 5 allowed, the rest correctly rescheduled to the next hour boundary
— this is the actual `tryConsumeHourlySlot()` function the worker calls,
not a simulation of it.

---

## 20. Slack notification on rate limit

Real flow: dashboard → "Connect Slack" → real `oauth/v2/authorize` →
`oauth.v2.access` token exchange → `SlackIntegration` row (webhook URL) per
user → worker hits the hourly cap → real `axios.post` to that webhook URL.
Never a `console.log` standing in for it.

**Anti-spam (explicitly required):** a burst of rate-limited emails for the
same sender in the same hour must produce exactly one Slack message, not
one per email. `services/slack.ts`:

```ts
const key = `slack-rate-limit-notified:${senderId}:${hourBucket}`;
const result = await redis.set(key, '1', 'EX', 3660, 'NX');
return result === 'OK'; // true only for the first caller
```

`SET key val EX ttl NX` is a single atomic Redis command — Redis guarantees
only one concurrent caller ever gets `'OK'` back. **Verified for real** with
a standalone script hammering this exact primitive with 10 concurrent
callers for the same sender+hour:

```
10 concurrent claim attempts for the same sender+hour -> 1 winner(s) (expected: 1)
PASS
5 more attempts for the SAME window -> 0 winner(s) (expected: 0)
PASS
1 attempt for a NEW hour window -> claimed=true (expected: true)
PASS
```

If Slack isn't connected, `notifySlackRateLimitHit` looks up
`SlackIntegration` fresh from the DB on every call and simply returns if
none exists — no crash, and connecting Slack later works immediately with
no redeploy since nothing is cached at process start.

---

## 21. Elasticsearch search

`services/elastic.ts` indexes `userId`, `recipient`, `subject`, `body`,
`status`, `senderLabel`, `senderEmail`, `scheduledAt`, `sentAt` on every
status change (called from the worker after send/fail). `GET
/api/emails/search?q=...` runs a real Elasticsearch `bool` query (`term`
filter on `userId`, `match` across subject/body/recipient/sender) — not a
Postgres `LIKE` dressed up as search. The frontend's search bar in
`EmailList` calls this endpoint directly. Indexing failures are caught and
logged, never thrown — a downed Elasticsearch degrades search, it does not
corrupt `EmailJob` status or break sending.

---

## 22. Bull Board (live queue dashboard)

**URL: `http://localhost:4000/admin/queues`** — real-time waiting / delayed
/ active / completed / failed view over the exact same `emailQueue`
instance the worker consumes (`app.ts` wires `new BullMQAdapter(emailQueue)`
directly, not a second queue). Gated behind `requireAuth`, so visit it in
the same browser you're logged into the dashboard with.

---

## 23. Behavior with 1000+ scheduled emails

Each recipient gets its own delayed job offset by `delayBetweenEmailsSec`;
concurrency (§17) and the shared rate limiter (§19) naturally stagger
processing, and once the hourly cap is hit mid-batch the remainder rolls
into the next hour automatically (§16/§19) without any job being dropped.
This was verified at a small, fast-to-observe scale (§18/§19's real runs)
rather than an actual 1000-recipient Ethereal batch, per the spec's own "you
don't need to actually send thousands via Ethereal, but your logic should
handle it."

---

## 24. Assumptions, shortcuts & trade-offs

- **Figma vs. written spec on "top header":** the written spec says user
  info/avatar/logout belong in a top header; the supplied Figma puts them in
  the sidebar. Built per Figma, since visual fidelity was explicitly
  requested and the two aren't reconcilable as literally written.
- **Attachments are client-side preview only** — the Compose paperclip
  button matches the Figma but doesn't send attachments to the backend;
  that wasn't in the required-fields list (subject/body/recipients/timing),
  and faking delivery through Ethereal felt like the kind of scope creep the
  brief says to avoid.
- **Filter icon and star toggle are decorative** (labeled as such via
  tooltip/comment) — search is real (§21); starring is local component
  state with no backing "starred" concept in the schema.
- **Email/password login is UI-only** — only real Google OAuth is
  implemented server-side; submitting the password form shows an inline
  notice rather than pretending to authenticate.
- **"Delay between 2 emails" is in seconds** (the Figma shows a bare "00"
  with no unit) — maps directly to `delayBetweenEmailsSec`.
- **Sandbox limitations, stated plainly:** this repo was built and verified
  in a sandboxed container with no Docker and no reachable Postgres/
  Elasticsearch (their images/packages aren't available here). What was
  actually run in this environment:
  - `npm run typecheck` and `npm run build` on the backend, and
    `tsc --noEmit` + `next build` on the frontend — clean, repeatedly, after
    every round of changes.
  - **Redis was installed via apt inside this sandbox and actually run.**
    Against that live Redis, I executed the real production functions:
    `tryConsumeHourlySlot()` (§19) and the BullMQ worker limiter (§18) via
    `npm run demo:rate-limit`, and the atomic Slack-notification claim
    (§20) via a standalone script exercising the exact same Redis command.
    All three produced the outputs quoted above from actual runs, not
    hand-written expected output.
  - What I could **not** run here: anything requiring Postgres or
    Elasticsearch — so the full `EmailJob` lifecycle end-to-end (schedule →
    claim → send → Postgres status transition → ES indexing), the Google/
    Slack OAuth callbacks against real APIs, and the literal TEST 1–25
    checklist from the assignment have been reasoned through and code-
    reviewed carefully, including the two real bugs this pass fixed (the
    unguarded race condition, and unbounded Slack notification spam), but
    were not executed against live infrastructure by me. **Please run
    `docker compose up -d && npm run prisma:migrate && npm run dev` and
    walk through TEST 1–25 yourself before relying on this as fully
    verified end-to-end** — I'm not going to claim that part is done when it
    wasn't.
- **In-process worker:** the BullMQ worker runs in the same Node process as
  the API server by default (`index.ts` imports `queue/emailWorker` for its
  side effect). `npm run worker` exists to run it standalone for real
  horizontal scaling.
- **Admin dashboard auth:** `/admin/queues` reuses the app's own session
  cookie rather than a separate admin role — appropriate for this single-
  tenant assignment scope, worth hardening before multi-tenant use.
- **Two moderate `npm audit` advisories remain**, both transitive and
  outside our own `package.json`: a `qs`/`body-parser` DoS pinned inside
  Express 4's own dependency tree, and a `uuid` buffer-bounds issue pinned
  inside `google-auth-library`'s `gaxios`. Neither has a compatible upstream
  fix published yet within our direct dependencies' supported ranges
  (confirmed via `npm audit fix`, which declined to touch either without an
  unrelated breaking major bump of a package we don't directly control).
  `nodemailer` (6→10), `multer` (1→2), and our own `uuid` usage (replaced
  with `crypto.randomUUID()`) were all fixed.

---

## 25. Requirements checklist

| Requirement | Status | Notes |
|---|---|---|
| TypeScript / Express / BullMQ / Redis / PostgreSQL | ✅ | |
| Ethereal SMTP via Nodemailer, not mocked | ✅ | §10 |
| Persistent delayed jobs, no cron | ✅ | §13–15; grepped repo for cron/agenda/node-cron — none |
| Restart-safe scheduling | ✅ | §15 |
| No duplicate sends / atomic idempotency | ✅ | §16 — the main fix this round |
| Configurable worker concurrency | ✅ | §17 |
| Minimum delay, Redis-backed, not in-memory | ✅ | §18 — verified live |
| Configurable per-sender hourly rate limit | ✅ | §19 — verified live |
| Rate-limit rescheduling, not dropping | ✅ | §16/§19 |
| Slack OAuth, real notification | ✅ | §20 |
| One Slack notification per sender/hour | ✅ | §20 — verified live |
| Slack disconnect/reconnect handled without crash | ✅ | §20 |
| Elasticsearch indexing + real search | ✅ | §21 |
| Live Bull Board dashboard | ✅ | §22 |
| Google OAuth, real, with name/email/avatar/logout | ✅ | §11 |
| Next.js + TypeScript + Tailwind frontend | ✅ | |
| Dashboard: Scheduled/Sent, Compose, search | ✅ | |
| CSV/TXT upload, validated, count shown, invalid emails rejected | ✅ | `services/csvParser.ts`, `/schedule` validation |
| Delay + hourly-limit inputs, Send/Send Later | ✅ | |
| Loading / empty / error states throughout | ✅ | incl. distinct "failed to load" vs "genuinely empty" |
| Reusable components, typed API/props | ✅ | |
| Multiple senders, selectable + creatable in UI | ✅ | `POST /api/emails/senders` + Compose "+ Add new sender" |
| Centralized backend error handling | ✅ | `asyncHandler` + `errorHandler` — added this round |
| Input validation (emails, lengths, numeric bounds, file type) | ✅ | added this round |
| Docker Compose for Postgres/Redis/Elasticsearch, with healthchecks | ✅ | |
| README covering setup, architecture, and every mechanism above | ✅ | this document |
| No fake/mock integrations | ✅ | see §24 for the few explicitly-decorative, clearly-labeled UI bits |
| End-to-end live infra testing (TEST 1–25) | ⚠️ **Not run by me** | No Postgres/Elasticsearch available in this sandbox; Redis-backed logic was run for real (§18–20). Please run locally before relying on this as fully verified. |
