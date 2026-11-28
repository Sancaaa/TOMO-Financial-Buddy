# Architecture

This describes the system **as it is in the code today** (November 2026). Where
a proposal would change something, it links to the proposed decision in
[decisions.md](decisions.md); proposals are not in the code.

## The problem

A small group of people (the owner and family) want to know where their money
goes without the chore of bookkeeping. If writing down a purchase takes longer
than five seconds, it does not get written down. So TOMO makes capture almost
free: a chat message (`makan 15k`) or a receipt photo becomes a transaction, and
a web app turns those transactions into budgets, safe-to-spend and simple
insights.

Targets from the original requirements ([requirements.md](requirements.md)):
recording a transaction in under 5 seconds, at least 90% of daily transactions
captured, running on one small server for under Rp150,000 a month.

## Overview

```
  Telegram app ──► Telegram servers ──HTTPS webhook──┐
                                                     │
  Browser / PWA ─┐                                   ▼
                 ├──HTTPS──► [public entry] ──► 127.0.0.1:8737
  Android WebView┘          (Cloudflare Tunnel   ┌───────────────────────────────┐
                             today, D-20)        │ api container (one process)   │
                                                 │  FastAPI REST  /auth /tx …    │
                                                 │  Telegram webhook + bot logic │
                                                 │  APScheduler daily job        │
                                                 │  built PWA (static files)     │
                                                 └──────┬───────────────┬────────┘
                                                        │               │
                                         /data/tomo.db (SQLite, WAL)  /data/receipts
                                         one volume: data, mounted at /data
                                                        │
                       outbound only:  Gemini API (receipt photos) · Telegram Bot API
```

One backend, three ways in. The web app, the Android wrapper and the bot are
thin clients; parsing, categorising, OCR, budgets and analytics all happen in
the backend, so there is one implementation of each rule.

## Components

| Component | Where | Responsible for | Not responsible for |
|---|---|---|---|
| REST API | `backend/app/api/` | HTTP input/output, authentication, checking that referenced rows belong to the caller, turning service results into response schemas | Business rules (they live in `services/`) |
| Services | `backend/app/services/` | Parsing quick-add text, categorising, account balances (`ledger`), budgets and safe-to-spend, analytics sums, recurring runs, digests and alerts, OCR orchestration, file storage | HTTP, Telegram formatting |
| Bot | `backend/app/bot/` | Turning a Telegram update into an action for the linked user, replies, inline buttons, `/link` | Transport retries (Telegram does that), anything not tied to a chat |
| Scheduler | `backend/app/scheduler.py` | One daily job: recurring transactions, digests, budget alerts, weekly insight, period review | Precise timing; running on more than one process |
| Models / schemas | `backend/app/models/`, `schemas/` | Table mapping (SQLAlchemy) and request/response shapes (Pydantic) | Validation of ownership |
| Core | `backend/app/core/` | Settings from env, DB engine and session (SQLite pragmas, UTC datetime type), the migration runner, password hashing and JWT, local clock | — |
| Web PWA | `web/` | Every screen: dashboard, history, add (quick / form / receipt / transfer), analytics, manage, admin; offline shell via service worker | Any calculation beyond formatting and simple grouping |
| Android | `android/` | Showing the web app full-screen with an error page and pull-to-refresh | Any feature of its own |
| Database | One SQLite file, `/data/tomo.db` (D-28) | All data except photos; schema from `backend/migrations/*.sql` (D-29) | Photos |
| Receipt storage | `/data/receipts` in the same `data` volume | Photo files | Metadata (in `receipts` table) |
| Gemini (external) | Google | Reading a receipt photo into JSON | Anything else; it never sees other data |
| Telegram (external) | Telegram | Delivering messages and updates | Authentication of our users (we map chat → user ourselves) |

## Main flows

### Quick-add from Telegram (the most frequent path)

```
User        Telegram           API /telegram/webhook        dispatcher / services           DB
 │ "makan 15k"  │                        │                            │                      │
 │─────────────►│ POST update + secret   │                            │                      │
 │              │───────────────────────►│ secret ok? (only if set)   │                      │
 │              │                        │──handle_update────────────►│ chat_id → user       │
 │              │                        │                            │─────────────────────►│
 │              │                        │                            │ parse_quick_input    │
 │              │                        │                            │ suggest_category     │
 │              │                        │                            │ insert tx (balance is computed, D-26)
 │              │                        │                            │─────────────────────►│
 │              │                        │                            │ overview() for safe-to-spend
 │              │◄──────────sendMessage("✅ Tercatat …", [✏️ Kategori][🗑 Hapus])───────────│
 │              │                        │◄── {"ok": true} (always 200) ──────────────────────│
```

Unknown chat: the bot replies with the chat id and how to link; nothing is
stored. ✏️ opens a category keyboard (`pc:<tx>`), choosing one (`sc:<tx>:<cat>`)
changes the category **and teaches the categorizer**; 🗑 (`del:<tx>`) deletes
the transaction; balances are computed, so nothing else needs fixing.

### Receipt photo — two behaviours on purpose (D-31)

```
Bot:  photo ─► getFile/download ─► save file ─► Gemini ─► receipts row (done/failed)
          done ─► build draft (category from merchant+items) ─► INSERT tx (source=ocr) ─► reply with buttons
          failed ─► "struk belum terbaca jelas" — nothing saved except the receipts row and file

Web:  POST /transactions/ocr (multipart) ─► same save + Gemini ─► returns draft, NOT saved
      user edits the form ─► POST /transactions {…, receipt_id} ─► saved
```

### Edit and delete

```
PATCH /transactions/{id}:  load (owned?) ─► any value really different?
                              yes ─► record_revision (old row, action update, source web)
                           ─► set fields ─► commit  (revision + change, one commit)
                           ─► if category changed and description: learn_from_correction
Bot ✏️ category (sc:):      same, source telegram; choosing the current category = no change, no revision
DELETE (web, bot 🗑, /undo): load (owned?) ─► record_revision (old row, action delete)
                           ─► DELETE row ─► commit  (revision + delete, one commit)
Balances are never adjusted here: GET /accounts sums the transactions (D-26).
The revision is only added to the session, never committed on its own, so a
failure or rollback leaves neither the change nor the revision (D-27).
Restoring is manual SQL: docs/deploy.md, "Restore a transaction".
```

### Daily job (at `DIGEST_HOUR` local time)

```
scheduler ─► run_due_recurring(today)   for ALL users: insert tx per due month (≤12 catch-up), move next_run
          ─► for each user with a linked chat:
               build_daily_digest (yesterday + this period + safe-to-spend)
               check_budget_alerts (80%/100%, once per threshold/period, recorded in budget_alerts)
               Monday: build_weekly_insight
               first day of cycle: build_period_review(previous period)
          ─► send each message; a failure is logged and the next user continues
```

### Linking a Telegram chat to a user

```
Web "Tautkan Telegram" ─► POST /auth/telegram/link-code ─► 6 hex chars, 15 min, stored in users.settings
User sends "/link ABC123" (or opens the t.me deep link → "/start ABC123")
dispatcher ─► scan users for that code ─► not expired? ─► unbind the chat from any other user
           ─► users.telegram_chat_id = chat ─► clear the code ─► "✅ Terhubung sebagai …"
```

### Login (web)

```
POST /auth/login (form) ─► ≥5 failures for this username in 5 min? 429
                        ─► bcrypt check ─► JWT {sub: user id, exp: +30 days} ─► localStorage
every request: Authorization: Bearer … ─► decode ─► load user ─► 401 clears the token in the web
```

## Data model

The schema is `backend/migrations/0001_init.sql` plus the later numbered files (D-29); the SQLAlchemy models in
`backend/app/models/` only map it and must be kept in step by hand (a test
compares them). All amounts are whole rupiah in `BIGINT NOT NULL` (D-25),
`1 … 10^15` for a transaction. `DATETIME` columns hold UTC (the `UtcDateTime`
type); `DATE` columns hold a local calendar date. SQLite runs with `WAL`,
`foreign_keys=ON` and `busy_timeout=5000`. All data tables have
`user_id → users.id ON DELETE CASCADE` and an index on it.

| Table | Key columns | Notes |
|---|---|---|
| `users` | `username` (unique), `password_hash` (bcrypt), `is_admin`, `telegram_chat_id` (partial unique index: unique when set), `settings` (JSON: `cycle_start_day`, `link_code`, `link_expires`) | First user is admin |
| `accounts` | `name`, `type` (`cash`/`bank`/`ewallet`), `opening_balance` (`BIGINT NOT NULL DEFAULT 0`) | There is **no balance column**: it is computed per request (D-26) |
| `categories` | `name`, `icon`, `type` (`expense`/`income`), `monthly_budget`, `budget_rollover`, `parent_id` | `parent_id` exists but nothing uses it |
| `transactions` | `amount` (1…10^15), `type` (`expense`/`income`/`transfer`), `category_id`, `account_id`, `dest_account_id` (transfer target), `receipt_id`, `description`, `occurred_at` (tz-aware), `source` (`web`/`telegram`/`ocr`/`recurring`), `raw_input`, `created_at` | FKs to category/accounts/receipt are `SET NULL` on delete |
| `budgets` | `category_id` (NULL = total), `period` (NULL = recurring default, `YYYY-MM` = override), `amount` | Category defaults live in `categories.monthly_budget` |
| `budget_alerts` | `category_id` (NULL = total), `period`, `threshold` (80/100), `sent_at` | Prevents sending the same alert twice |
| `recurring_txs` | `amount`, `type`, `category_id`, `account_id`, `description`, `day_of_month` (1–28), `active`, `next_run`, `last_run` | Monthly only |
| `saving_goals` | `name`, `target_amount`, `saved_amount` (its own counter), `target_date`, `account_id` | With an account, contributions create real transfers |
| `transaction_revisions` | `transaction_id` (**no FK**: the transaction may be deleted), `user_id`, `action` (`update`/`delete`), `old_row` (JSON: every column of the transaction as it was, datetimes as ISO UTC text), `changed_at` (UTC), `source` (`web`/`telegram`: who made the change) | Append-only, written by `services/revisions.py::record_revision` in the same commit as the change (D-27, migration `0003`). Index on (`user_id`, `transaction_id`). Deleted with its user |
| `keyword_rules` | `keyword`, `category_id`, `hits` | Unique on (`keyword`, `category_id`) |
| `receipts` | `file_path`, `ocr_status` (`pending`/`done`/`failed`), `merchant`, `total`, `occurred_at`, `ocr_raw` (JSON) | The photo itself is a file |

Answers to the usual questions:

- **Transfers between accounts** are one `transactions` row with
  `type = transfer`, `account_id` = source and `dest_account_id` = target. They
  are excluded from income/expense totals, budgets and analytics.
- **Balances** are computed, never stored: `opening_balance + Σ income − Σ expense
  − Σ transfers out + Σ transfers in`, one query in `services/ledger.py` (D-26).
  Typing a new balance in "Kelola" changes `opening_balance` so the result equals
  the number. A goal linked to an account shows that account's balance.
- **History**: edits overwrite and deletes are real deletes, but the old row is
  first copied into `transaction_revisions` (D-27, D-38), from the web and the bot.
  Creates write nothing. There is no screen for it: restoring is manual SQL.
  Not covered: a transaction changed *indirectly* when its account, category or
  receipt is deleted (the foreign key sets the column to NULL, no revision).
- **Import** (CSV / bank statements): not built. There is therefore no
  duplicate-import question yet; whoever builds it must decide dedup
  ([roadmap.md](roadmap.md), "After the MVP").
- **Deleting** a category leaves its transactions uncategorised; deleting an
  account leaves its transactions without an account (they no longer affect
  any balance); deleting a user deletes all their rows (but not their photo
  files).
- **Time**: stored timezone-aware. "Today", month bounds and backdating use a
  fixed offset `TZ_OFFSET_HOURS` (code default +7 WIB, `.env.example` +8 WITA).

## Permissions

| Who | Can |
|---|---|
| Anonymous | `GET /health`, `POST /auth/login`, `POST /telegram/webhook` (guarded by the secret header if configured), static web files, FastAPI's `/docs` and `/openapi.json` |
| Logged-in user | Everything under their own `user_id`; linking/unlinking their own Telegram chat |
| Admin (`is_admin`) | Also `/admin/users`: list, create (with defaults), reset password, grant/revoke admin, unlink Telegram, delete. Cannot delete themselves or remove the last admin |
| A Telegram chat | Acts as the user it is linked to; an unlinked chat can only use `/link` |

Ownership is enforced in each endpoint by filtering on `user_id` and by
`_assert_owned` checks for referenced accounts and categories.

## Privacy and data location

- **Database**: one SQLite file, `/data/tomo.db`, in the Docker named volume
  `data` on the host (under Docker's data directory, readable by root and the
  `docker` group). There is no database server and nothing to publish; the
  file is only reachable from inside the container or from the host's
  filesystem. Disk encryption on the host is unknown.
- **Receipt photos**: `/data/receipts` in the same volume, files named by
  random UUID. The container runs as root, so files are owned by root.
- **Third parties**: Google Gemini receives receipt photos only; Telegram
  carries bot messages (amounts and descriptions); Cloudflare terminates TLS
  for all traffic today (D-20).
- **Logs**: the code logs no amounts or descriptions on purpose; it logs
  exceptions with tracebacks (no variable values) and user ids. The uvicorn
  access log records URLs, including query strings, so a history search
  (`?q=…`) and month filters appear there.
- **Backups**: none exist, and no restore has ever been tested (D-35, built in M12).

## Security

| Threat | Countermeasure | Status |
|---|---|---|
| Someone reads traffic | HTTPS terminated at Cloudflare; API bound to `127.0.0.1` | In place (Cloudflare can read it — D-20) |
| Database reached from outside | No database server: a file in the `data` volume, no network port | In place |
| Password guessing | bcrypt; 5 failures / 5 min per username → 429 | Partial — in memory, per username only, reset on restart (**gap S6**) |
| Default secrets in production | Startup fails if `JWT_SECRET` is the default and the PWA is served; warning if the first user still has password `changeme` | In place |
| Stolen session token | 30-day JWT in `localStorage`; no revocation, no CSP | **Gap S5** |
| Cross-site request forgery | Auth is a header, not a cookie, so a foreign site cannot send it | In place today; needs an Origin check if cookies are adopted (D-30) |
| Forged Telegram updates | Secret header checked — **only when `TELEGRAM_WEBHOOK_SECRET` is set** | **Gap S1** (fails open) |
| Hijacking a user through `/link` | 6 hex-char code, 15-minute expiry, cleared after use | **Gap S2** — no attempt limit |
| Reading another user's data | `user_id` filter on every query; ownership checks on referenced accounts and categories | Mostly — `receipt_id` and `parent_id` are not checked (**gap S4**) |
| Admin abuse by a regular user | `get_admin_user` dependency on `/admin/*` | In place |
| Malicious upload | Size limit `OCR_MAX_IMAGE_MB`; random file name; extension from a whitelist else `.bin` | Partial — whole body read before the size check (**gap S9**) |
| Spreadsheet formula injection via CSV | — | **Gap S8** |
| Shell injection | No shell commands are built anywhere in the app | In place |
| SQL injection | All queries through SQLAlchemy parameters; the migration runner executes only the repository's own `.sql` files | In place |
| Container breakout impact | — runs as root | **Gap S7** |
| Data loss | — no backups | **Gap S3** |
| Secrets in git | `.env` ignored and never committed (checked in history) | In place |
| Telegram bot token leak | Only in server env; appears in outbound URLs, which are not logged at the default log level | In place |
| LLM key leak | Only in server env, never sent to clients | In place |

## Deliberately not included

From the original requirements, still true:

- Direct bank API connections (not available to individuals in Indonesia;
  workarounds are fragile and risky).
- Investment or portfolio tracking.
- An iOS app; a native Android app.
- Social features and heavy gamification.
- Microservices, a message queue, a cache server, a chart library, a CSS
  framework.

## Known gaps

Everything from the survey that still holds, ranked: security first, then
money correctness, then repository and operations. The list number is the
rank; the id (S1, M3, …) never changes, so references stay valid when an item
is added. Each one becomes a task in
a milestone ([roadmap.md](roadmap.md)). An item marked *(fixed in M11)* is done;
the rest are still open.

### Security

1. **S1 — Webhook fails open.** If `TELEGRAM_WEBHOOK_SECRET` is empty (the
   `.env.example` default), anyone who knows or guesses a linked chat id can
   post forged updates and add, change or delete that user's transactions and
   budgets. `api/telegram.py`. It is set locally; it should be required.
2. **S2 — `/link` code can be brute-forced.** Six hex characters (16.7 M
   values), valid 15 minutes, unlimited attempts from any chat; success binds
   the attacker's chat to the victim's account. `bot/dispatcher.py::_handle_link`.
3. **S3 — No backups, no restore ever tested.** A deploy runs `compose down`
   and then the startup migrations with no backup first.
4. **S4 — Unchecked references.** `POST /transactions` accepts any
   `receipt_id`; linking another user's receipt shows its merchant in your
   `/analytics/top-merchants`. `categories.parent_id` is not checked either.
   `PUT /budgets` with a `period` stores a row for any `category_id` (harmless,
   but unchecked).
5. **S12 — Dependencies with known vulnerabilities.** From the owner's
   `pip-audit -r requirements.txt` and `npm audit --omit=dev` runs on
   2026-11-28 (34 Python findings counting duplicates, 2 npm):

   | Package | Version | Advisories | Fix |
   |---|---|---|---|
   | `python-jose` | 3.3.0 | PYSEC-2024-232, -233 (fixed in 3.4.0); PYSEC-2025-185, PYSEC-2026-4298 (no fix) | Removed by D-30 in M11 |
   | `ecdsa` (via python-jose) | 0.19.2 | PYSEC-2026-1325 (no fix) | Goes away with python-jose |
   | `python-multipart` (direct, pinned) | 0.0.20 | PYSEC-2026-1852, -3036, -3037, -3038, -3039, -3040 | 0.0.31 fixes all |
   | `starlette` (pinned by `fastapi` 0.115.6) | 0.41.3 | PYSEC-2026-1941, -1942, -161, -2280, -2281, -248, -249 | starlette ≥ 1.3.1, so a FastAPI upgrade |
   | `react-router` / `react-router-dom` | 6.x | GHSA-wrjc-x8rr-h8h6 (open redirect via a backslash in `<Link>` / `useNavigate`); GHSA-337j-9hxr-rhxg (SSR hydration; TOMO has no SSR, likely not applicable) | `npm audit fix` available |

   The audits list versions; whether each advisory is reachable in TOMO was not
   checked. Upgrading is the owner's call. The test run also shows
   230 `DeprecationWarning`s, all from python-jose's `datetime.utcnow()`.
6. **S5 — Token handling.** 30-day JWT in `localStorage`, no revocation on
   password change or admin reset, no Content-Security-Policy, CORS default
   `*` with credentials (production value unknown — owner forgot).
7. **S6 — Weak login rate limit.** In memory, per username only, unbounded
   dictionary (random usernames grow it), reset by every restart.
8. **S7 — Container as root; orphaned photos.** The image has no `USER`;
   deleting a receipt or a user leaves photo files on disk.
9. **S8 — CSV formula injection.** A description starting with `=`, `+`, `-`
   or `@` runs as a formula when the export is opened in a spreadsheet.
10. **S9 — Upload read fully into memory** before the size check; content type
   trusted from the client.
11. **S10 — Public API docs.** `/docs` and `/openapi.json` are reachable
    without login (low risk; reveals the API surface).
12. **S11 — Android link check by substring.** `url.contains("tomo.sanca.site")`
    keeps `https://evil.example/?tomo.sanca.site` inside the app.

### Money and correctness

13. **M1 — Lost balance updates.** *(Fixed in M11: balances are computed, D-26.)* `apply_balance` reads, adds and writes with
    no row lock; concurrent writes (bot + web + scheduler) can lose one.
    Reconcile is the only repair.
14. **M2 — Goal counter drifts.** *(Fixed in M11: a goal with an account reads that account's balance; only account-less goals keep a counter, D-26.)* Editing or deleting a "Nabung: …" transfer
    does not change `saving_goals.saved_amount`.
15. **M3 — Inconsistent rounding** *(fixed in M11: whole rupiah, one rounding rule, D-25)* (full table in D-01): truncation in the
    backend, round-half-up on the web, half-even and truncated percentages;
    fractional rupiah possible from the parser and OCR. No test covers
    backend rounding.
16. **M4 — Missing bounds.** *(The amount part is fixed in M11: every amount is
    `1…10^15`, D-25; the rest below still holds.)* No upper limit on amounts (above 10¹² → 500);
    `source` and `raw_input` unbounded (`source` longer than 20 → 500 on
    Postgres); negative budgets and balances accepted; OCR total not checked
    for sign; `GET /budgets?period=abc` → 500.
17. **M5 — Tests never touch Postgres.** *(Fixed in M11: there is no Postgres;
    tests run on migrated SQLite databases, D-28, D-29.)* `schema_sync` and
    decimal behaviour were untested; `schema_sync` swallowed `SET NOT NULL`
    failures.
18. **M6 — No history** of edits and deletes (D-03). *(Fixed in M11: the old row
    is kept in `transaction_revisions`, D-27. Rows changed indirectly by deleting
    an account, category or receipt are not recorded, D-38.)*
19. **M7 — Donut misses uncategorised spending.** `period_summary.per_category`
    inner-joins categories, so slices do not add up to the total.
20. **M8 — Two definitions of "this month"** with a custom cycle: budgets
    follow the cycle; analytics and `/bulan` follow the calendar.
21. **M9 — Android receipt upload** probably does nothing (no file chooser in
    the WebView) *(inferred, owner to confirm)*.

### Repository and operations

22. **O1 — No migration tool** (D-07). *(Fixed in M11: numbered SQL files and a runner, D-29.)*
23. **O2 — Build output in git**: `android/.gradle/`, `android/app/build/`
    (including an APK), `android/local.properties`, `graphify-out/`.
24. **O3 — Undeclared dependency**: `httpx` is imported but not in
    `requirements.txt`.
25. **O4 — Vite dev proxy incomplete**: `/budgets`, `/goals`, `/recurring`,
    `/export`, `/admin` and `/telegram` are not proxied, so those screens fail
    under `npm run dev`.
26. **O5 — Single-worker assumption is unwritten** in the Dockerfile/compose;
    adding `--workers 2` would duplicate digests (D-04).
27. **O6 — Deploy = downtime**, tests run on the host Python instead of the
    image (D-21).
28. **O7 — Timezone default differs**: +7 in code, +8 in `.env.example`.
29. **O8 — Production is down**; the Android app has its URL hard-coded.
30. **M10 — The web computes the total-budget percentage and colour itself.**
    `Dashboard.tsx` derives `pct` and ok / warn / over from `total_spent` and
    `total_budget` with `Math.round`, so it can disagree with the server's exact
    status (D-25: `spent >= budget`, `spent * 100 >= budget * 70`). The
    per-category rows already use the server's `pct` and `status`. Fixing it
    needs a `pct` and `status` for the total in `GET /budgets`.
