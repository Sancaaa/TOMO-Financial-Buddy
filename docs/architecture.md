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
  Android WebView┘          (Caddy on a VPS +    ┌───────────────────────────────┐
                             Tailscale, D-33)    │ api container (one process)   │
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
| Services | `backend/app/services/` | Parsing quick-add text, categorising, login sessions (`sessions`), account balances (`ledger`), the history filter, totals and bulk changes (`transactions`), per-account numbers and adjustments (`accounts`), budgets and safe-to-spend (`budget`), the usual (`usual`), the plan workspace and period close (`planning`), goals (`goals`), the forecast and emergency fund (`forecast`), M19 analytics (`analytics`: comparisons, matrix, cashflow, patterns, year, heatmap levels), unified insight sentences (`insights`), analytics sums (`summary`), the recurring schedule and runs, digests and alerts, OCR orchestration, file storage | HTTP, Telegram formatting |
| Bot | `backend/app/bot/` | Turning a Telegram update into an action for the linked user, replies, inline buttons, `/link` | Transport retries (Telegram does that), anything not tied to a chat |
| Scheduler | `backend/app/scheduler.py` | One daily job: recurring transactions, digests, budget alerts, weekly insight, period review | Precise timing; running on more than one process |
| Models / schemas | `backend/app/models/`, `schemas/` | Table mapping (SQLAlchemy) and request/response shapes (Pydantic) | Validation of ownership |
| Core | `backend/app/core/` | Settings from env, DB engine and session (SQLite pragmas, UTC datetime type), the migration runner, password hashing, the Origin check function, local clock | — |
| Web PWA | `web/` | Every screen: Beranda, Riwayat (table, filters, bulk changes), Catat (quick / form / receipt / transfer / many), Akun and the account page, Rencana (five tabs on desktop, one light page on the phone), Analitik, Pengaturan, Kelola user; offline shell via service worker | Any calculation beyond formatting and simple grouping: every sum, average, share and forecast comes from the API |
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

### Period — one definition of "this month" (D-32, D-40)

```
GET /analytics/summary?month=2026-10   (any endpoint with month / period; omitted = today's cycle)
  FastAPI Query(pattern)  ─► 422 unless YYYY-MM with month 01–12
  resolve_period          ─► label (month, or current_period(day)) + the user's cycle_start_day
  services/period.py      ─► period_bounds(label, day): start 05 Oct 00:00 … end 04 Nov 23:59:59.999999 (local)
  query                   ─► WHERE user_id = ? AND occurred_at BETWEEN start AND end
  response                ─► totals + start / end as local dates ("2026-10-05", "2026-11-04")
Web: GET /budgets/cycle ─► current_period + dates ─► every screen starts from it
     label = "Okt 2026" when the cycle day is 1, else "5 Okt – 4 Nov 2026" (from the response's dates)
Day 1 gives the calendar month, so nothing changes for a default user.
```

The same `period_bounds` serves budgets and alerts, the digest and period
review, analytics (summary, trend, comparison, heatmap, top merchants), the
history filter `?month=`, the CSV export and the bot's `/bulan`. `/hariini`
and `/minggu` stay day-based. The trend is N cycles ending at the selected one.
The heatmap lists every day of the cycle with its real date, because a cycle
can cross two calendar months.

### Riwayat: filter, totals and changing many rows (M16, D-47)

```
GET /transactions?category_id=3&category_id=5&from=2026-11-01&to=2026-11-15&sort=amount_desc
  tx_filter (api)        ─► TxFilter; month and from/to together → 422; neither → all time
  services/transactions  ─► build_where: user_id, dates (local days), ids, amount, source, q in
                            description or note; account_id matches either side of a transfer
                         ─► totals(): COUNT + SUM(income) + SUM(expense) in SQL over the whole filter
  response               ─► one page of rows + total_in, total_out, net (the web never sums)
GET /export takes the same filter, so the CSV is what the screen shows.

POST /transactions/bulk {ids, action}
  every id the caller's? ─► no: 404, nothing changes
  a row that refuses (transfer for set_category, adjustment, account = dest)? ─► 422, nothing changes
  per changed row: record_revision ─► change or delete ─► ONE commit ─► then the categorizer learns
Undo: a delete posts the copies back through POST /transactions/batch (new ids);
      a change calls bulk again, once per old value.
```

### Accounts: archive and adjustment (M17, D-48)

```
PATCH /accounts/{id} {archived: true} ─► archived_at = now ─► gone from GET /accounts and the pickers,
                                         still in net worth, the overview (when it has rows) and history
DELETE /accounts/{id}                 ─► any row on either side? 409 "Arsipkan saja ya." : delete
POST /accounts/{id}/adjust {balance}  ─► diff = target − computed balance (0 → 422)
                                      ─► transfer row: up = (NULL → account), down = (account → NULL),
                                         source adjustment, "Penyesuaian saldo"; not editable later
GET /accounts/overview?month=         ─► one pass over the period's rows: in / out per account,
                                         "Tanpa akun" apart, so Σ accounts + unassigned = total_out
```

### Rencana: the usual, the workspace and the forecast (M18, D-49)

```
services/usual.py      complete_periods_before(period): up to 3 finished cycles, never the running
                       one, none before the user's first row ─► usual = Σ ÷ periods used (rounded down)
GET /budgets/workspace ─► per expense category: usual, previous, spent, plan (plan_for_category:
                          override, else default, + rollover), base, default, left, status
                       ─► expected income (setting, else usual income) − total plan − goals' need
                          = belum dialokasikan
POST /budgets/fill     ─► usual or previous plan ─► set_budget per category ─► ONE commit
GET /plan/forecast     ─► today's saldo of active accounts; each day: + recurring income,
                          − recurring expenses (occurrences()), − flexible per day
                          (non-recurring expense of the used periods ÷ their days, D7)
                       ─► first day below zero, next income
safe-to-spend          ─► budget left − bills still due this period − unpaid need of goals that
                          reserve (reserved_goals) ─► ÷ days left
```

### Daily job (at `DIGEST_HOUR` local time)

```
scheduler ─► run_due_recurring(today)   for ALL users: insert tx per due date (weekly / monthly / yearly,
                                        ≤12 catch-up), move next_run, stop an installment after its last payment
          ─► for each user with a linked chat:
               build_daily_digest (yesterday + this period + safe-to-spend)
               check_budget_alerts (80%/100%, once per threshold/period, recorded in budget_alerts)
               Monday: build_weekly_insight
               first day of cycle: build_period_review(previous period)
          ─► send each message; a failure is logged and the next user continues
```

### Linking a Telegram chat to a user

```
Web "Tautkan Telegram" ─► POST /auth/telegram/link-code ─► 10 chars (no look-alikes), 15 min, stored in users.settings
User sends "/link K7MP2XQ9RT" (or opens the t.me deep link → "/start …")
dispatcher ─► 5 bad codes from this chat in 15 min? refuse without checking (S2)
           ─► scan users for that code ─► not expired? ─► unbind the chat from any other user
           ─► users.telegram_chat_id = chat ─► clear the code ─► "✅ Terhubung sebagai …"
```

### Login (web)

```
POST /auth/login (form) ─► Origin middleware: allowed origin? else 403
                        ─► ≥5 failures for this username, or ≥20 from this IP, in 5 min? 429 (S6)
                        ─► bcrypt check ─► random token; SHA-256 hash stored in `sessions` (+30 days)
                        ─► 204 + Set-Cookie tomo_session (HttpOnly, Secure, SameSite=Lax)
every request: cookie ─► hash ─► `sessions` row, not expired? ─► load user ─► else 401
               (the web then drops its user and its query cache and shows the login screen)
web start:     GET /auth/me ─► 200 = logged in, 401 = show the login screen
POST /auth/logout ─► delete the session row, clear the cookie
change password   ─► delete the user's other sessions;  admin reset ─► delete all of them
```

Every `POST/PUT/PATCH/DELETE` first passes the middleware in `main.py`: its
`Origin` header must equal `PUBLIC_ORIGIN` (localhost only when that is empty),
or the answer is 403 (D-30, D-39). The Telegram webhook is exempt; its secret
header authenticates it.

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
| `users` | `username` (unique), `password_hash` (bcrypt), `is_admin`, `telegram_chat_id` (partial unique index: unique when set), `settings` (JSON: `cycle_start_day`, `link_code`, `link_expires`, `default_account_id` (D-47), `expected_income`, `expected_income_periods` (D-49)) | First user is admin |
| `accounts` | `name`, `type` (`cash`/`bank`/`ewallet`), `opening_balance` (`BIGINT NOT NULL DEFAULT 0`), `archived_at` (0006) | There is **no balance column**: it is computed per request (D-26). Archived accounts leave the pickers and keep their rows (D-48) |
| `categories` | `name`, `icon`, `color` (0013), `type` (`expense`/`income`), `monthly_budget`, `budget_rollover`, `parent_id` | `color` stores a Soft Studio token key (D-57); `parent_id` exists but nothing uses it |
| `transactions` | `amount` (1…10^15), `type` (`expense`/`income`/`transfer`), `category_id`, `account_id`, `dest_account_id` (transfer target), `receipt_id`, `description`, `note` (0005), `occurred_at` (tz-aware), `source` (`web`/`telegram`/`ocr`/`recurring`/`import`/`adjustment`), `raw_input`, `created_at` | FKs to category/accounts/receipt are `SET NULL` on delete. A transfer with one side empty and `source = adjustment` is a balance adjustment (D-48) |
| `budgets` | `category_id` (NULL = total), `period` (NULL = recurring default, `YYYY-MM` = override), `amount` | Category defaults live in `categories.monthly_budget` |
| `budget_alerts` | `category_id` (NULL = total), `period`, `threshold` (80/100), `sent_at` | Prevents sending the same alert twice |
| `recurring_txs` | `amount`, `type`, `category_id`, `account_id`, `description`, `frequency`, `weekday`, `month`, `day_of_month` (1–28), `interval_days` (1–365, 0012), `ends_after`, `end_date`, `runs_done`, `active`, `next_run`, `last_run` | Weekly / monthly / yearly / custom N-day interval (`interval`, e.g. 28 days); an installment has an end and stops itself (0007, 0012) |
| `saving_goals` | `name`, `target_amount`, `saved_amount` (its own counter), `target_date`, `account_id` | With an account, contributions create real transfers; `kind`, `priority`, `icon`, `reserve_in_safe` (0008) |
| `goal_deposits` | `user_id`, `goal_id`, `amount` (signed), `occurred_at`, `transaction_id` (no FK) | History of contributions; pace and "deposited this period" come from it (0008) |
| `transaction_revisions` | `transaction_id` (**no FK**: the transaction may be deleted), `user_id`, `action` (`update`/`delete`), `old_row` (JSON: every column of the transaction as it was, datetimes as ISO UTC text), `changed_at` (UTC), `source` (`web`/`telegram`: who made the change) | Append-only, written by `services/revisions.py::record_revision` in the same commit as the change (D-27, migration `0003`). Index on (`user_id`, `transaction_id`). Deleted with its user |
| `sessions` | `token_hash` (primary key: SHA-256 of the cookie token, never the token), `user_id`, `created_at`, `expires_at` (UTC, fixed 30 days) | Written by `services/sessions.py` (D-30, D-39, migration `0004`). Index on `user_id`. Expired rows are deleted when met and at that user's next login. Deleted with its user |
| `keyword_rules` | `keyword`, `category_id`, `hits` | Unique on (`keyword`, `category_id`) |
| `receipts` | `file_path`, `ocr_status` (`pending`/`done`/`failed`), `merchant`, `total`, `occurred_at`, `ocr_raw` (JSON) | The photo itself is a file |

Answers to the usual questions:

- **Transfers between accounts** are one `transactions` row with
  `type = transfer`, `account_id` = source and `dest_account_id` = target. They
  are excluded from income/expense totals, budgets and analytics. A **balance
  adjustment** is the same row with one side empty (`source = adjustment`): it
  moves the balance and, being a transfer, never counts as income or expense
  (D-48).
- **Balances** are computed, never stored: `opening_balance + Σ income − Σ expense
  − Σ transfers out + Σ transfers in`, one query in `services/ledger.py` (D-26).
  Since M17, "Sesuaikan saldo" (and a `balance` in `PATCH /accounts`) records a
  visible adjustment row instead of moving `opening_balance` (D-48). A goal linked
  to an account shows that account's balance.
- **History**: edits overwrite and deletes are real deletes, but the old row is
  first copied into `transaction_revisions` (D-27, D-38), from the web and the bot.
  Creates write nothing. Riwayat shows them ("Lihat perubahan", M16); restoring
  is still manual SQL.
  Not covered: a transaction changed *indirectly* when its account, category or
  receipt is deleted (the foreign key sets the column to NULL, no revision).
- **Import** (CSV / bank statements): not built. There is therefore no
  duplicate-import question yet; whoever builds it must decide dedup
  ([roadmap.md](roadmap.md), "After the MVP").
- **Deleting** a category leaves its transactions uncategorised; an account
  can only be deleted while it has no transactions (409 otherwise; archive it
  instead, D-48); deleting a user deletes all their rows (but not their photo
  files).
- **Time**: stored timezone-aware. "Today", month bounds and backdating use a
  fixed offset `TZ_OFFSET_HOURS` (code default +7 WIB, `.env.example` +8 WITA).

## Permissions

| Who | Can |
|---|---|
| Anonymous | `GET /health`, `POST /auth/login`, `POST /telegram/webhook` (guarded by the secret header; refused with 403 when no secret is configured, S1), static web files, FastAPI's `/docs` and `/openapi.json` |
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
- **Backups**: none exist, and no restore has ever been tested (D-35, not built; see "Planned and not done" below).

## Security

| Threat | Countermeasure | Status |
|---|---|---|
| Someone reads traffic | HTTPS terminated at Cloudflare; API bound to `127.0.0.1` | In place (Cloudflare can read it — D-20) |
| Database reached from outside | No database server: a file in the `data` volume, no network port | In place |
| Password guessing | bcrypt; 5 failures / 5 min per username → 429 | Partial — in memory, per username only, reset on restart (**gap S6**) |
| Default password | Warning at startup if the first user still has password `changeme` (there is no signing secret any more) | In place |
| Stolen session token | `HttpOnly` cookie (script cannot read it), only its hash in the database, revoked on logout, password change and admin reset, expires after 30 days | Partial — no CSP, so an injected script can still act as the user (**gap S5**) |
| Cross-site request forgery | `SameSite=Lax` cookie plus an `Origin` check on every `POST/PUT/PATCH/DELETE` (middleware in `main.py`); no CORS | In place (D-30, D-39) |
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
is added. An item marked *(fixed in M11)* is done; the rest are still open.
Open items are **not scheduled** unless [roadmap.md](roadmap.md) says so (the
former milestone M12 was closed unbuilt, see "Planned and not done" below).

### Security

1. **S1 — Webhook fails open.** *(Fixed in M14, not yet checked by the owner: no secret → 403 for every request, constant-time compare, startup warning.)* If `TELEGRAM_WEBHOOK_SECRET` is empty (the
   `.env.example` default), anyone who knows or guesses a linked chat id can
   post forged updates and add, change or delete that user's transactions and
   budgets. `api/telegram.py`. It is set locally; it should be required.
2. **S2 — `/link` code can be brute-forced.** *(Fixed in M14, not yet checked by the owner: 10 characters from a 31-symbol alphabet, 5 failures per chat per 15 min.)* Six hex characters (16.7 M
   values), valid 15 minutes, unlimited attempts from any chat; success binds
   the attacker's chat to the victim's account. `bot/dispatcher.py::_handle_link`.
3. **S3 — No backups, no restore ever tested.** *(Partly fixed in M14: `scripts.backup`, rotation, a backup before every deploy, an off-site script; the restore drill has not been done and the off-site copy is not encrypted at rest.)* A deploy runs `compose down`
   and then the startup migrations with no backup first.
4. **S4 — Unchecked references.** *(Fixed in M14, not yet checked by the owner: 422 for a foreign `receipt_id`, `parent_id` or budget `category_id`; see S15 for what is left.)* `POST /transactions` accepts any
   `receipt_id`; linking another user's receipt shows its merchant in your
   `/analytics/top-merchants`. `categories.parent_id` is not checked either.
   `PUT /budgets` with a `period` stores a row for any `category_id` (harmless,
   but unchecked).
5. **S12 — Dependencies with known vulnerabilities.** From the owner's
   `pip-audit -r requirements.txt` and `npm audit --omit=dev` runs on
   2026-11-28 (34 Python findings counting duplicates, 2 npm):

   | Package | Version | Advisories | Fix |
   |---|---|---|---|
   | `python-jose` | 3.3.0 | PYSEC-2024-232, -233 (fixed in 3.4.0); PYSEC-2025-185, PYSEC-2026-4298 (no fix) | Removed from `requirements.txt` in M11 (D-30) |
   | `ecdsa` (via python-jose) | 0.19.2 | PYSEC-2026-1325 (no fix) | Gone with python-jose (an old venv may still hold it) |
   | `python-multipart` (direct, pinned) | 0.0.20 | PYSEC-2026-1852, -3036, -3037, -3038, -3039, -3040 | **Upgraded to 0.0.31 in M14** (owner approved 2026-11-29; 303 tests pass) |
   | `starlette` (pinned by `fastapi` 0.115.6) | 0.41.3 | PYSEC-2026-1941, -1942, -161, -2280, -2281, -248, -249 | **Fixed in M14: FastAPI 0.165.0, starlette 1.10.0** (owner approved 2026-11-29, D-45); `pip-audit` clean |
   | `react-router` / `react-router-dom` | 6.x | GHSA-wrjc-x8rr-h8h6 (open redirect via a backslash in `<Link>` / `useNavigate`); GHSA-337j-9hxr-rhxg (SSR hydration; TOMO has no SSR, likely not applicable) | **Not fixed in M14.** The advisory range is 6.0.0 – 7.17.0, so the latest 6.x (6.30.6) is still flagged and `npm audit fix` cannot clear it; only a react-router 7 migration does (owner's decision). Likely not reachable today *(inferred, 2026-11-29)*: every `navigate()` / `<Navigate>` / `<Link>` target in `web/src` is a hard-coded internal path, none comes from the URL or user input; and there is no SSR. Re-check when a "back to where you came from" redirect is added (pages.md 3.1) |

   **starlette, checked against the code on 2026-11-29** (pip-audit descriptions; *inferred*,
   not exploited):

   | Advisory | What it is | In TOMO |
   |---|---|---|
   | PYSEC-2026-1941 (CVE-2025-54121) | A large multipart upload is rolled to disk on the event loop, which blocks it | **Reachable without login**: FastAPI parses the body of `POST /transactions/ocr` before `get_current_user` runs, and a non-browser client can send any `Origin`. Denial of service only |
   | PYSEC-2026-1942 (CVE-2025-62727) | Quadratic `Range` header parsing in `FileResponse` | **Reachable without login** through the static web files (`SPAStaticFiles`); receipt images need a login. Denial of service only |
   | PYSEC-2026-249 (CVE-2026-54283) | Form-field limits ignored for `application/x-www-form-urlencoded` | **Reachable without login**: `POST /auth/login` is a urlencoded form. Denial of service only (memory) |
   | PYSEC-2026-161 (CVE-2026-48710) | `request.url` rebuilt from an unvalidated `Host` header | `check_origin` exempts the webhook by `request.url.path`, so a forged Host could skip the Origin check. **Not exploitable today**: the Origin check only stops CSRF from a browser, which cannot set Host, and Caddy only serves `Host: tomo.sanca.site`. Fragile; reading the path from `request.scope` would remove it |
   | PYSEC-2026-248 (CVE-2026-54282) | `request.url.hostname` controllable by the path | Not applicable: nothing reads `request.url.hostname` or `netloc` |
   | PYSEC-2026-2280 (CVE-2026-48817) | `HTTPEndpoint` dispatches unknown methods by `getattr` | Not applicable: no `HTTPEndpoint` classes |
   | PYSEC-2026-2281 (CVE-2026-48818) | `StaticFiles` on Windows follows UNC paths (SMB, leaks NTLM) | Not applicable in production (Linux container). Local Windows runs listen on 127.0.0.1 only |

   **All fixed by the upgrade to starlette 1.10.0 (D-45).** No advisory gave access to data;
   three allowed an unauthenticated denial of service. The fix was starlette ≥ 1.3.1, which today resolves to **FastAPI 0.115.6 → 0.165.0** and
   starlette 1.10.0, plus two new transitive packages (`annotated-doc`,
   `opentelemetry-api`) (pip dry run, 2026-11-29). Without the upgrade, the three can be
   narrowed at the proxy: a request body limit in Caddy (`request_body max_size`, just above
   `OCR_MAX_IMAGE_MB`) and dropping the `Range` header (nothing in TOMO needs partial
   responses).

   The audits list versions; whether each other advisory is reachable in TOMO was not
   checked. Upgrading is the owner's call. The 230 `DeprecationWarning`s in
   the test run came from python-jose's `datetime.utcnow()` and are gone with it.
6. **S5 — Token handling.** *(Mostly fixed in M11: the session is an
   `HttpOnly` cookie, revoked on logout, password change and admin reset, no
   CORS, Origin check, D-30.)* Still open: no Content-Security-Policy and no
   other security headers, so an injected script can still make requests as the
   logged-in user (not scheduled).
7. **S6 — Weak login rate limit.** *(Fixed in M14, not yet checked by the owner: per username and per client IP, bounded memory; still in memory, so a restart clears it.)* In memory, per username only, unbounded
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
    `raw_input` unbounded *(`source` fixed in M16: one of five values, D-47)*; negative budgets and balances accepted; OCR total not checked
    for sign. *(`GET /budgets?period=abc` → 500 is fixed: a bad period label is a 422, D-40.)*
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
    follow the cycle; analytics and `/bulan` follow the calendar. *(Fixed in M11:
    one definition, the budget cycle, in `services/period.py`, D-32, D-40.)*
21. **M9 — Android receipt upload** probably does nothing (no file chooser in
    the WebView) *(inferred, owner to confirm)*.

### Repository and operations

22. **O1 — No migration tool** (D-07). *(Fixed in M11: numbered SQL files and a runner, D-29.)*
23. **O2 — Build output in git**: `android/.gradle/`, `android/app/build/`
    (including an APK), `android/local.properties`, `graphify-out/`.
24. **O3 — Undeclared dependency**: `httpx` is imported but not in
    `requirements.txt`.
25. **O4 — Vite dev proxy incomplete**: `/budgets`, `/goals`, `/recurring`,
    `/plan` (since M18), `/export`, `/admin` and `/telegram` are not proxied, so
    those screens fail under `npm run dev`.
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
31. **S13 — Android may lose the session on a process kill.**
    `MainActivity.kt` never calls `CookieManager.flush()`; Android writes
    cookies to disk on its own schedule, so a login made just before the app is
    killed may need to be repeated *(inferred, not tested on a device)*. First-party
    cookies themselves are accepted by default; nothing was changed.
32. **S14 — The `Secure` cookie needs HTTPS or localhost.** Login does not work
    over plain `http://` on a LAN address (for example a phone testing against
    `http://192.168.x.x:8737`): the browser drops the cookie. Use `localhost`,
    `127.0.0.1` or the HTTPS site.
33. **M11 — Changing the cycle day does not move stored labels.** A per-period
    budget override (`budgets.period`) and a sent alert (`budget_alerts.period`)
    are keyed by the label `YYYY-MM`. After the cycle day changes, that label
    means other dates, so an old override or "already sent" mark now applies to
    a different window. Found while building D-32; not fixed.
34. **M12 — The month picker names calendar months.** Analytics and Riwayat use
    `<input type="month">`, which shows "Oktober 2026" for the label `2026-10`
    even when that cycle runs 5 Okt – 4 Nov. Riwayat prints the real dates under
    the picker; Analytics prints them in the card title. A picker that lists
    cycles would need its own component. Also, the digest and period review
    still call a cycle by its start month ("Review Oktober 2026").

35. **U1 — Bot replies still say "Kelola".** The page was split into Rencana
    and Pengaturan in M13 Stage 1, but `bot/dispatcher.py` still tells the user
    "Buka aplikasi web → Kelola → Tautkan Telegram" (line 71) and "Cek daftar di
    menu Kelola" (line 243). Telegram linking is now under **Pengaturan**,
    categories under **Pengaturan**. Found while building Stage 1; not changed
    because it is bot copy and `CLAUDE.md` keeps the task to the web shell.
36. **U2 — A hint describes a removed feature.** *(Fixed in M13 Stage 4: the hint is gone.)*
    The Akun card said "Cocokkan saldo" recalculates the balance from the history;
    the reconcile feature was removed in M11 (D-26).
37. **U3 — PWA icons.** The manifest has one 600 px PNG tile and the logo SVG; no
    192 / 512 PNG and no maskable icon, so Android may fall back to a generic
    install icon *(inferred, not tested on a device)*. Needs an image tool.
38. **U4 — The design source of truth is not in git.** *(Fixed 2026-11-29: moved to `docs/design-spec.md`, owner's choice. Not `docs/DESIGN.md`: on Windows that is the same file as `docs/design.md`.)* `redesignUI/DESIGN.md` is the
    intended design (D-41) and `docs/design.md` points to it, but `.gitignore` line 34
    (`redesignUI/*`) excludes the whole folder, so the file has no history and is not in
    a fresh clone. Found on 2026-11-29 while revising pages.md; not changed. Either move
    DESIGN.md into `docs/` or un-ignore that one file.
39. **S15 — Category parent cycles.** M14 rejects a category as its own parent, but not
    a longer cycle (A → B → A). Nothing reads `parent_id` today, so it is harmless until
    sub-categories are used. Found while building S4; not fixed.
40. **O9 — Backups fail silently.** Neither `scripts.backup` in cron nor
    `backup-offsite.sh` tells anyone when it fails; the owner has to read the log or look
    at the newest file on the VPS (deploy.md). Found while building D-35.
41. **O10 — Off-site backups are not encrypted at rest** on the VPS, although D-35 asks
    for it; only the transfer is (Tailscale). Found while building D-35; not decided.
42. **O11 — Tests cannot run in parallel.** Every test uses the same file
    `backend/tests/_test.db`, so two `pytest` runs at once fail with a PermissionError
    on Windows. Found during M14; not fixed.
43. **O12 — `_assert_owned` is shared across API modules by a private import.**
    `api/categories.py` and `api/budgets.py` import it from `api/transactions.py`, and
    `api/recurring.py` has its own copy. By the rule of three it now belongs in one
    place; left as is in M14 to keep the change small.
44. **U5 — Riwayat has no "all periods" any more.** *(Fixed in M16: Riwayat has "Semua waktu" and a free range, `?semua=1` / `?dari=&sampai=`, and the CSV export follows the filter, D-47.)* Since M15 the shared period
    (`?periode=`) always holds one cycle, so Riwayat's search and its CSV export cover one
    period; the old empty month input meant "everything". `GET /export` without `month`
    still exports everything, but no screen calls it. A date range in Riwayat (M16) and
    the full export in Pengaturan (M20) bring it back. Found in M15.
45. **O13 — The local `dev.db` login is not the `.env` one.** The first user is seeded
    from `INITIAL_USERNAME` / `INITIAL_PASSWORD` only when the database is empty, so after
    a password change the `.env` values no longer log in. Expected behaviour, but
    surprising when testing; found in M15.
46. **O14 — Quick preview times are local, saved times UTC.** *(Fixed 2026-12-01: `_preview()` normalises `occurred_at` to UTC to match D-36.)* `POST /transactions/quick/preview`
    returned `occurred_at` with the local offset while saved rows came back in UTC, causing
    `test_preview_matches_what_quick_add_saves` to fail before 07:00 WIB. Found in M17.
47. **U6 — Adjustment rows outside the web.** *(Bot part fixed 2026-12-01, D-52: `pc`/`sc`/`pa`/`sa` callbacks refuse transfer and adjustment rows.)* Goals and
    recurring items may point at an archived account, and their pickers must hide archived
    accounts in the web; the goal card in `Plan.tsx` looks up its savings account in the
    active list only, so a goal tied to an archived account loses it. Found in M17.
48. **U7 — Swipe buttons show through on desktop.** `SwipeRow` keeps its edit / delete
    buttons under every row, and their edges show as thin lines beside the amounts in the
    day-grouped list on wide screens (seen on the account page). Found in M17.
49. **U8 — The bot does not explain the goal reserve.** *(Closed 2026-12-01, D-52: `/budget` shows both `reserved_recurring` and `reserved_goals`, and bot replies switched from safe-to-spend to per-category remaining budget.)* Since M18 sisa aman holds back the
    unpaid need of goals with `reserve_in_safe` (`reserved_goals`); the bot's safe-to-spend
    reply only mentions upcoming bills, so its amount drops without a reason given. Found in M18.
50. **U9 — Some 422 messages start with "Value error,".** Validators on the recurring and goal
    create schemas raise inside Pydantic, which prefixes its own English text to the
    Indonesian message; the PATCH paths give clean messages. Found in M18.
51. **U10 — Money moved into a goal's account by hand counts as saved but not as a deposit.**
    A goal tied to an account follows that account's balance, so a transfer that bypasses
    "Tambah tabungan" raises its progress but not its pace or its deposit history. Found in M18.

### Planned and not done (formerly milestone M12)

[M12 — "Safe to put back online"](roadmap.md) was closed by the owner on
2026-11-29 to make room for the UI redesign (M13). **None of these was built.**
They are listed here, unticked and unscheduled, so they are not lost. The
ids point to the entries above and to [decisions.md](decisions.md).

- Nightly backup of the database and photos, copied off the machine, restore
  drill documented and done once (D-35, S3)
- Upgrade vulnerable dependencies, each approved by the owner first:
  `python-multipart` → 0.0.31, FastAPI to a release with starlette ≥ 1.3.1,
  `react-router(-dom)` via `npm audit fix`; re-run `pip-audit` and `npm audit`
  until clean or every remaining finding is written down as not applicable (S12)
- Webhook refuses every request when no secret is configured (S1)
- `/link`: longer code and an attempt limit (S2)
- Ownership checks for `receipt_id`, `parent_id`, budget `category_id` (S4)
- CSP and security headers (S5)
- Login limit per IP and username, bounded memory (S6)
- Container as a non-root user; photo files deleted with their receipt / user (S7)
- CSV values escaped against formulas (S8)
- Upload size enforced while streaming (S9)
- Bounds on all strings; `period` validated (M4, the string part)
- `/docs` behind login or disabled in production (S10); Android host check by exact host (S11)
- `httpx` in `requirements.txt`; complete Vite proxy; Android build output and
  `graphify-out/` out of git (O2–O4)
- Caddy on the VPS + Tailscale to the home server, deploy steps in
  [deploy.md](deploy.md) (D-33)

When picked up again, the old "done when" was: restore last night's backup into
an empty data directory, start the app, and the dashboard totals match the live
ones; a `curl` to the webhook without the secret header gets 403; and
`https://tomo.sanca.site` works on a phone through the VPS.
