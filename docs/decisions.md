# Decisions

Every non-trivial design decision, numbered and never deleted. When a decision
is replaced, its title gets `· replaced by D-xx` and the new entry links back.

How to read the title line: `### D-xx — what · status · date`.

- **Status:** `accepted` (decided; [roadmap.md](roadmap.md) says whether it is
  built yet), `proposed` (written down, not yet approved), `replaced by D-xx`
  (no longer the decision; if the replacement is not built yet, the old one
  still describes the code until then).
- **`reconstructed`** means the decision was read back out of existing code
  during the 2026-11-28 documentation pass; it was not written down when it
  was made. The date is the first commit that shows it.
- **Markers in "Why":**
  - *(confirmed)* — the owner stated this reason.
  - *(old docs)* — the reason was written in the earlier Indonesian docs
    (`ARCHITECTURE.md`, `DESIGN.md`, July 2026) but was not reconfirmed.
  - *(inferred)* — reasoned from the code; the owner has not confirmed it.

Decisions D-01 to D-24 describe the system as it is in the code today.
D-25 to D-35 were proposed on 2026-11-28 at the owner's request ("present what
you think is best for the current use case and scope"). The owner accepted
all of them the same day, with two revisions: BIGINT money (D-25) and
Tailscale instead of WireGuard (D-33). They are built in milestone M11 (D-33
and D-35 in M12); until then the replaced decisions still describe the code.

---

## Reconstructed decisions (the system as it is)

### D-01 — Money as `NUMERIC(14,2)` decimals, IDR implied · replaced by D-25 · reconstructed · 2026-07-05

**What.** Every amount (`transactions.amount`, `accounts.balance`,
`categories.monthly_budget`, `budgets.amount`, goals, recurring) is a
`NUMERIC(14,2)` column, read and written as Python `Decimal`. There is no
currency column; everything is assumed to be Indonesian rupiah (IDR). No
float is used for amounts in the database or the backend maths.

Rounding rules as they are today (there is no single rule):

| Where | What happens |
|---|---|
| Postgres storage | A value with more than 2 decimals is rounded to 2 on insert (Postgres rounds ties away from zero). Values above 999,999,999,999.99 raise a database error → HTTP 500. |
| SQLite (tests only) | SQLite has no decimal type; SQLAlchemy converts through `float` (and warns about it). |
| API input | Pydantic `Decimal`, `gt=0` for transaction / recurring / goal-target amounts. No upper bound, no limit on decimal places. Budgets and account balances accept any value, including negative. |
| Web input | Amount fields strip every non-digit, so the web only ever sends whole rupiah (as a JSON number). |
| Quick-add parser | With a suffix the separator is a decimal point (`1,5jt` = 1,500,000); without a suffix `.` and `,` are thousands separators (`15.000` = 15,000). Fractions survive: `1,2345k` = 1,234.5. |
| OCR | Gemini's JSON number becomes `Decimal(str(value))`; no rounding, sign not checked. |
| Backend display (bot, digests, alerts) | `int(Decimal)` — truncates toward zero (Rp1.234,9 shows as Rp1.234). |
| Web display | `Math.round(Number(x))` — rounds half up; `rupiahShort` shows `Rp1,5jt` / `Rp15rb`. |
| Percentages | Budget and goal `pct` use `Decimal.to_integral_value()` (round half to even). The bot's `/budget` total and the weekly digest use `int()` (truncate). Budget status (ok/warn/over) is derived from the rounded `pct`. |
| Divisions | Safe-to-spend, average per day and projections keep full `Decimal` precision until display. |
| CSV export | `str(Decimal)`, e.g. `15000.00`. |

**Why.** The owner does not remember *(confirmed: "I forget, we need to
revise that")*. Likely: `Decimal` avoids float rounding errors, and two
places were kept "just in case" *(inferred)*.

**Rejected.** Floats *(inferred: rounding errors)*. Nothing else recorded.

**Consequence.** Fractional rupiah can exist although nobody uses sen; three
different display roundings; tests run money through floats; very large
amounts crash with a 500 instead of a 422. Replaced by D-25 (accepted 2026-11-28, not built yet).

### D-02 — Account balance stored on the row, adjusted on every write · replaced by D-26 · reconstructed · 2026-07-11

**What.** `accounts.balance` is a stored number. Every code path that creates,
edits or deletes a transaction calls `ledger.apply_balance(tx, sign=±1)`:
expense subtracts, income adds, a transfer subtracts from `account_id` and
adds to `dest_account_id`. An edit reverses the old effect and applies the
new one. Since 2026-07-18 `opening_balance` plus `POST /accounts/reconcile`
can recompute the balance from all transactions and fix drift.

**Why.** Not remembered *(confirmed)*. Likely: reading a balance is one row
instead of a sum *(inferred)*.

**Rejected.** Not recorded.

**Consequence.** Every write path must remember `apply_balance` (the bot,
the web, recurring, goals each do it themselves). The update is
read-modify-write without a row lock, so two writes at the same moment can
lose one. A goal's `saved_amount` is a second, separate counter that does not
follow edits or deletes of its transfer. Deleting an account leaves its
transactions with `account_id = NULL`; they then count in analytics but in
no balance. Replaced by D-26 (accepted 2026-11-28, not built yet).

### D-03 — No history: edits overwrite, deletes are hard deletes · replaced by D-27 · reconstructed · 2026-07-05

**What.** `PATCH /transactions/{id}` overwrites fields in place. Delete (web,
bot 🗑, `/undo`) removes the row. No old value is kept anywhere. What *is*
kept: `raw_input` (the original quick-add text) and `receipts.ocr_raw` (the
raw OCR output).

**Why.** Not remembered *(confirmed)*. `raw_input` is kept "so data can be
re-parsed when the parser improves" *(old docs)*.

**Rejected.** Not recorded.

**Consequence.** A wrong edit or an accidental `/undo` cannot be undone; there
is no audit of who changed what (now that family members share the server,
see D-18). Replaced by D-27 (accepted 2026-11-28, built in M11).

### D-04 — One modular monolith: API, bot, scheduler and the web app in one process · accepted · reconstructed · 2026-07-11

**What.** A single FastAPI application (`backend/app/main.py`) contains the REST
API, the Telegram webhook, the daily scheduler, and serves the built PWA from
the same origin (`SPAStaticFiles`, falling back to `index.html`). Code is
split by folder, not by service: `api/` (HTTP), `services/` (logic),
`bot/` (Telegram), `models/`, `schemas/`, `core/`.

**Why.** "Single-user; microservices only add complexity without benefit"
and "one origin, so no separate web server" *(old docs)*.

**Rejected.** Microservices; a separate web server for the SPA *(old docs)*.

**Consequence.** One container to run. The process must run as a **single
worker**: the scheduler and the login rate limit live in memory, so two
workers would send every digest twice and halve the rate limit.

### D-05 — Python 3.12 + FastAPI with synchronous endpoints · accepted · reconstructed · 2026-07-05

**What.** Backend in Python with FastAPI and Pydantic v2. Every endpoint is a
plain `def` (FastAPI runs them in a thread pool), not `async def`.

**Why.** "Fast to write, async suits the Telegram webhook, best OCR/data
ecosystem" *(old docs)*. The async argument does not hold in the code — nothing
is async *(inferred)*.

**Rejected.** Not recorded.

**Consequence.** Simple blocking code everywhere (DB, Gemini, Telegram calls).
A slow Gemini call holds one thread-pool slot for its duration; fine for a
family-sized load. See D-34 for the proposal to keep this stack.

### D-06 — PostgreSQL in Docker; SQLite only in tests · replaced by D-28 · reconstructed · 2026-07-05

**What.** Production uses `postgres:16-alpine` with a named Docker volume
`pgdata`. The test suite runs on a temporary SQLite file
(`backend/tests/_test.db`). JSON columns are `JSONB` on Postgres and generic
`JSON` on SQLite.

**Why.** "Reliable; JSONB for raw OCR data; window functions for analytics"
*(old docs)*. The code uses neither JSONB operators nor window functions
*(inferred)*.

**Rejected.** Not recorded.

**Consequence.** Tests do not exercise the production database: the
Postgres-only `schema_sync` and Postgres decimal behaviour are never tested.
A second container to run and back up. Replaced by D-28 (accepted 2026-11-28, not built yet).

### D-07 — Schema from `create_all` plus startup `ALTER`s, no migration tool · replaced by D-29 · reconstructed · 2026-07-11

**What.** At startup `Base.metadata.create_all` creates missing tables, then
`core/schema_sync.py` runs a list of `ALTER TABLE … ADD COLUMN IF NOT EXISTS`
and backfills (Postgres only). The multi-user change (D-18) was done this
way: add `user_id`, backfill to the first user, then `SET NOT NULL` — each in
its own transaction, and failures are silently skipped.

**Why.** "A stopgap until Alembic is introduced" *(old docs, in the code
comment)*.

**Rejected.** Alembic, postponed *(old docs)*.

**Consequence.** No record of which schema version a database is on; no way
to rename or drop a column; a failing statement is swallowed. Replaced by D-29 (accepted 2026-11-28, not built yet).

### D-08 — SQLAlchemy 2.0 ORM for data access · accepted · reconstructed · 2026-07-05

**What.** Models in `app/models/` (typed `Mapped[...]` columns); queries are
written with `select()` in services and endpoints. `Transaction` eagerly joins
its category and accounts (`lazy="joined"`).

**Why.** Not recorded *(inferred: standard pairing with FastAPI, and it lets
the same models run on Postgres and SQLite)*.

**Rejected.** Not recorded.

**Consequence.** One dependency to learn; SQL is generated, so the exact query
is not visible in the code.

### D-09 — Auth: JWT bearer token, 30 days, kept in `localStorage` · replaced by D-30 · reconstructed · 2026-07-05

**What.** `POST /auth/login` checks the bcrypt hash and returns an HS256 JWT
(`python-jose`) whose subject is the user id, valid 30 days. The web stores
it in `localStorage` and sends `Authorization: Bearer …`; a 401 clears it.
Passwords are hashed with `bcrypt` directly. Login failures are rate-limited
in memory: 5 failures per username in 5 minutes → 429.

**Why.** "Personal device, so no frequent re-login" *(old docs)*. `bcrypt`
directly instead of `passlib` because passlib is incompatible with bcrypt 4.x
*(old notes)*.

**Rejected.** passlib *(old notes)*.

**Consequence.** A token cannot be revoked: changing or resetting a password
leaves old tokens valid for up to 30 days. Any XSS can read the token.
Because the token is a header, not a cookie, cross-site request forgery does
not apply today. `python-jose` is barely maintained and has known
vulnerabilities, two of them without a fix (gap S12). Replaced by D-30
(accepted 2026-11-28, not built yet).

### D-10 — Telegram bot as a webhook with a hand-written HTTP client · accepted · reconstructed · 2026-07-11

**What.** Telegram calls `POST /telegram/webhook`; the endpoint checks the
`X-Telegram-Bot-Api-Secret-Token` header (only if a secret is configured) and
hands the raw update to `bot/dispatcher.handle_update(update, db, client)`.
`bot/telegram_client.py` is ~60 lines over `httpx`. The client is passed in,
so tests use a fake. The endpoint always answers `{"ok": true}`, even after
an internal error.

**Why.** "Webhook uses fewer resources than polling; same process as the
backend" *(old docs)*. Always answering 200 "so Telegram does not retry
forever" *(code comment)*. The old docs name `python-telegram-bot`; it was
never used *(inferred: a thin client was enough)*.

**Rejected.** Polling *(old docs)*; `python-telegram-bot` (dropped, reason
not recorded).

**Consequence.** Needs a public HTTPS URL. `httpx` is imported but not listed
in `requirements.txt` (it arrives through `google-genai`). If the webhook
secret is empty, the endpoint accepts anyone's updates (known gap S1).

### D-11 — Quick-add: free text, saved immediately, corrected afterwards · accepted · reconstructed · 2026-07-11

**What.** `services/parser.py` turns Indonesian text (`makan 15k`,
`kemarin nasi padang 25.000`, `dapet 50k dari nyokap`, `tgl 2 bayar kos 800rb`)
into amount, type, description and date with regular expressions. The
largest number with a suffix wins. Income is detected by keywords. The bot
and `POST /transactions/quick` save the transaction at once to the user's
first account; the bot replies with ✏️ Category / 🗑 Delete buttons.

**Why.** "Recording must be faster than being lazy"; "a correction is one
tap" *(old docs)*.

**Rejected.** Asking for confirmation before saving *(inferred)*.

**Consequence.** A misread amount is stored until the user notices. The
original text is kept in `raw_input`.

### D-12 — Categorizer: learned keywords, then built-in keywords, then a fallback · accepted · reconstructed · 2026-07-11

**What.** `services/categorizer.py` tokenizes the description. First it
looks up the user's `keyword_rules` (the category with the most summed
`hits` wins). Then a built-in Indonesian keyword list, then `Lainnya`
(expense) or `Kiriman` (income). Correcting a category, in the bot or (since
2026-07-22) in the web, adds or increments a rule for every token.

**Why.** "Correct once → the next guess is right" *(old docs, FR-1.3)*.

**Rejected.** An ML model or an LLM call per transaction *(inferred: cost and
latency)*.

**Consequence.** Rules only grow; a token that once meant one category keeps
voting for it. Built-in keywords are tied to the default category names.

### D-13 — Receipt OCR through Gemini Vision returning JSON · accepted · reconstructed · 2026-07-11

**What.** `services/ocr.py` sends the photo and a fixed prompt to Google
Gemini (`google-genai`, model from `OCR_MODEL`, default `gemini-flash-latest`)
and asks for JSON `{merchant, date, total, items, category_hint,
is_receipt, confidence}`. The raw answer is stored in `receipts.ocr_raw`. The
network call sits in `_call_vision` so tests can fake it. In the **bot** the
result is saved as a transaction at once (source `ocr`, with correction
buttons); on the **web** `POST /transactions/ocr` returns a draft that the user
confirms with `POST /transactions`.

**Why.** "Indonesian receipts are messy; Tesseract needs fragile parsing; an
LLM returns structured data in one call" *(old docs)*. Gemini "because the
owner's student account only had Gemini; free tier is enough" *(old notes)*.
The `-latest` alias "so the code survives model retirement" *(code comment)*.
Why the bot saves at once but the web shows a draft: not remembered
*(confirmed)*.

**Rejected.** Tesseract *(old docs)*.

**Consequence.** Receipt photos leave the server and go to Google (accepted
in the old requirements, NFR-8). OCR needs network access and an API key.
Bot and web behave differently; D-31 (accepted 2026-11-28) keeps that on purpose.

### D-14 — Receipt photos in a local folder (Docker volume) · accepted · reconstructed · 2026-07-11

**What.** `services/storage.py` writes each photo as `<uuid>.<ext>` into
`RECEIPTS_DIR` (`/data/receipts`, volume `receipts`). The extension comes
from the client's content type. `GET /receipts/{id}/image` serves it to its
owner.

**Why.** "Single user; S3/MinIO is overkill" *(old docs)*.

**Rejected.** S3 / MinIO *(old docs)*.

**Consequence.** Files must be backed up together with the database (no
backup exists; S3 gap). Deleting a receipt or a user leaves the file on disk.

### D-15 — Budget model: category defaults, total budget, per-month overrides, custom cycle · accepted · reconstructed · 2026-07-13

**What.**
- A category's default monthly budget is `categories.monthly_budget`.
- The `budgets` table holds the total budget (`category_id NULL`) and
  overrides for one period (`period = 'YYYY-MM'`).
- If no explicit total exists, the total is the sum of category budgets and
  only spending in budgeted categories counts against it.
- Rollover adds last period's positive leftover.
- Safe-to-spend = (total − spent − recurring expenses still due this period)
  ÷ days left.
- A user can start the cycle on day 1–28 (`users.settings.cycle_start_day`);
  a period is labelled with the month it starts in.
- Analytics (`/analytics/*`, the bot's `/hariini`, `/minggu`, `/bulan`) always
  use calendar months.

**Why.** Requirements FR-5.1–5.9 *(old docs)*. Analytics stay on calendar
months "by design" (AUDIT.md); the reason is not remembered *(confirmed)*.

**Rejected.** Not recorded.

**Consequence.** With a custom cycle, "this month" means two different date
ranges on the same dashboard. The calendar-month rule for analytics is
replaced by D-32 (accepted 2026-11-28); the rest of this decision stands.

### D-16 — In-process scheduler (APScheduler), one daily job · accepted · reconstructed · 2026-07-13

**What.** `app/scheduler.py` starts a `BackgroundScheduler` in the API process
with one cron job at `DIGEST_HOUR` local time. It:
- creates due recurring transactions, catching up at most 12 missed months;
- sends each linked user yesterday's digest and new budget alerts (80% /
  100%, once per threshold per period);
- on Mondays, sends a weekly insight;
- at the start of each cycle, sends a review of the previous period.

**Why.** Not recorded *(inferred: no extra process or cron to manage)*.

**Rejected.** Not recorded.

**Consequence.** Single worker only (D-04). If the process is down at that
hour, that day's digest is skipped; recurring catches up the next day.

### D-17 — Web: React + Vite PWA, hand-drawn SVG charts · accepted · reconstructed · 2026-07-11

**What.** React 18 + TypeScript + Vite, `vite-plugin-pwa` for the manifest
and service worker, TanStack Query for server state, react-router for
routes. Charts (donut, bars, heatmap) are hand-written SVG; no chart or CSS
library. The API is called with relative paths (same origin, D-04).

**Why.** "Build once, runs on desktop and installs on Android" *(old docs)*.
Charts by hand "without a chart library" *(old docs)*.

**Rejected.** A native Android app; a chart library *(old docs)*.

**Consequence.** Small bundle and full control of the look; every chart
feature (tooltips, axes) is written by hand.

### D-18 — Multi-user, scoped per row, with an admin role · accepted · reconstructed · 2026-07-19

**What.** Every data table has `user_id` (on delete: cascade). Every query
filters by the current user; endpoints that accept an `account_id` or
`category_id` check that it belongs to the caller. `users.is_admin` unlocks
`/admin/users` (create, reset password, change admin flag, unlink Telegram,
delete). New users get the default categories and a "Cash" account. The
first user becomes admin.

**Why.** The app is used by the owner and family *(confirmed)*. This replaces
the earlier "multi-user is out of scope" *(old docs)*.

**Rejected.** Separate deployments per person *(inferred)*.

**Consequence.** Every new query and endpoint must scope by `user_id`; a
missing check leaks data between family members (see gap S4).

### D-19 — Android app is a WebView wrapper around the web UI · accepted · reconstructed · 2026-07-19

**What.** `android/` is a Kotlin app with one `WebView` that loads
`https://tomo.sanca.site` (hard-coded), shows a local error page when
offline, adds pull-to-refresh, and injects CSS/JS so it feels native (no
zoom, no tap highlight). Links to other hosts open in the browser.

**Why.** The APK is "just the wrapper of the web UI" *(confirmed)*. Why a
wrapper rather than installing the PWA: *(inferred, owner to confirm)* — an
app icon and a full-screen app for family members without explaining PWA
install.

**Rejected.** A native app *(old docs: "no plans for a native app")*.

**Consequence.** It only works while production is up (it is down today). It
has no `onShowFileChooser`, so the receipt upload button probably does
nothing inside the app *(inferred, owner to confirm)*. Build output and an
APK are committed to git (gap O2).

### D-20 — Public access through Cloudflare Tunnel · replaced by D-33 · reconstructed · 2026-07-13

**What.** The API binds to `127.0.0.1:8737` only; `cloudflared` on the server
connects out to Cloudflare, which provides the domain and HTTPS for both the
web app and the webhook. This replaced Caddy.

**Why.** The owner had no VPS, so a tunnel from the on-premise server was the
only way in *(confirmed)*. "No inbound port opened" *(old docs)*.

**Rejected.** Caddy on the server *(old docs)*.

**Consequence.** Cloudflare terminates TLS and can see all traffic, including
financial data. The owner now has a VPS. Replaced by D-33 (accepted 2026-11-28, not built yet).

### D-21 — Deploy: push to `main` → self-hosted runner tests and redeploys · accepted · reconstructed · 2026-07-20

**What.** `.github/workflows/deploy.yml` runs on a self-hosted runner on the
server: create a venv in `~/project/TOMO-Financial-Buddy/backend`, install
requirements, run `pytest`, then `deploy.sh` (`git pull`, `docker compose
down`, `docker compose up -d --build`).

**Why.** Not recorded *(inferred: deploy without SSH by hand)*.

**Rejected.** Building an image in GitHub Actions and pulling it *(old docs
mention it as an option)*.

**Consequence.** Every push to `main` takes production down for the length
of a rebuild. Tests run on the host's Python, not in the image. No backup is
taken before the startup schema changes run.

### D-22 — Warm editorial visual identity, "two layers" · accepted · reconstructed · 2026-07-19

**What.** Warm-only palette (cream, tomato, leaf, brown ink; no blue),
Playfair Display for headings and big numbers, DM Sans for text, a grain
overlay, decorative tomatoes, a tilted "polaroid" card for special moments,
a desktop layout with a sidebar. Personality lives in the "chrome" (login,
headers, nav, empty states); data surfaces (lists, numbers, charts, forms)
stay calm and legible. See `docs/design.md`.

**Why.** The first version felt like a generic SaaS template; the owner's
reference page (`refWeb/`, "Tomato Love Market") set the direction
*(old docs)*.

**Rejected.** "Clean beige + a little blue" (version one) *(old docs)*.

**Consequence.** Fonts load from Google Fonts at runtime. No dark mode yet.

### D-23 — Language: Indonesian UI, English docs and new code comments · accepted · 2026-11-28

**What.** Everything a user reads (web, bot, CSV headers) stays Indonesian.
Documentation and new code comments are English. Existing Indonesian code
comments stay until the code around them changes.

**Why.** The users are Indonesian; the docs are meant to be read and
explained in English *(confirmed)*.

**Rejected.** Translating existing comments in one sweep (churn without
behaviour change).

**Consequence.** For a while, files mix Indonesian and English comments.

### D-24 — Documentation lives in git · accepted · 2026-11-28

**What.** `docs/` is no longer in `.gitignore`. The earlier Indonesian docs
(ARCHITECTURE, REQUIREMENTS, AUDIT, DESIGN, `stitch/DESIGN-DIRECTION.md`)
were folded into the English set and removed.

**Why.** Docs that are not versioned cannot be reviewed or linked *(confirmed:
"yes push docs")*.

**Rejected.** Keeping docs local only.

**Consequence.** An API change must update `docs/api.md` in the same commit
(CLAUDE.md).

---

## Decisions of 2026-11-28 (the revision)

Context: production is down and holds no real data *(confirmed)*. That makes
now the cheapest moment to change the schema, the database and the money
format — there is nothing to migrate.

### D-25 — Money as whole rupiah in integers · accepted · 2026-11-28

**What.** Store every amount as a whole number of rupiah in a 64-bit
integer: `BIGINT` in the migrations (SQLite gives any `…INT…` column
8-byte integer storage, up to 9,223,372,036,854,775,807) and `BigInteger` in
the SQLAlchemy models. One currency, IDR, with no currency column.

Rounding happens once, at the boundary:
- the parser and OCR round half up to whole rupiah (`1,2345k` → 1,235);
- the API accepts integers only, `1 ≤ amount ≤ 10^15` (Rp1 quadrillion), and
  rejects anything else with 422. Budgets and opening balances use the same
  bound, and opening balances may be negative (an overdrawn account).

The cap is set by the browser, not the database. JavaScript numbers hold
integers exactly only up to 2^53 − 1 ≈ 9.007 × 10^15, and the web reads
amounts from JSON as numbers. With a per-amount cap of 10^15, any total of up
to nine maximum-size amounts is still exact in the browser; in Python and
SQLite totals are exact up to the 64-bit limit.

Inside the system nothing is rounded again, except divisions:
- safe-to-spend, average per day and projections are **rounded down** to
  whole rupiah, so the app never promises more than there is;
- percentages use one helper that rounds down;
- budget status compares `spent >= budget` exactly instead of reading a
  rounded percentage.

Display uses one formatter per side (Python and TypeScript, same output).

**Why.** The owner wants integers, and big ones, so large amounts fit
*(confirmed: "use integer, big in fact, to store big amount of money")*.
Rupiah has no coins below Rp1 in practice. Integers make every sum exact on
every database (D-28), remove three different roundings, and make the tests
and production behave the same.

**Rejected.**
- Keep `NUMERIC(14,2)`: exact on Postgres, but not on SQLite, and it allows
  fractions nobody uses.
- Integer *sen* (×100): ISO 4217 gives IDR two decimals, but no Indonesian
  price uses them; every value would carry two dead zeros.
- A currency column: no foreign currency is in scope; adding one later is a
  single migration.
- Floats: rounding errors.

**Consequence.** All schemas, the parser, OCR, budget maths (every division
floors explicitly), the formatters and the tests change. Raising the cap above
2^53 would require sending amounts to the browser as strings. A future
foreign-currency need is a new decision. Replaces D-01. Accepted by the owner
on 2026-11-28 with the BIGINT revision.

### D-26 — Compute balances from transactions; store no balance · accepted · 2026-11-28

**What.** `accounts` keeps `opening_balance` only. A balance is
`opening_balance + Σ income − Σ expense − Σ transfers out + Σ transfers in`,
computed by one SQL query per request. Editing an account's balance in
"Kelola" sets the opening balance so the result equals the typed number. A
goal linked to an account shows that account's balance as progress; a goal
without an account keeps its manual counter. `apply_balance` and
`/accounts/reconcile` go away.

**Why.** A stored total can drift (lost updates, a forgotten
`apply_balance`); a computed one cannot. At family scale (thousands of rows)
the sum costs nothing.

**Rejected.** Keep the stored balance and add row locks (still one place to
forget per write path); a nightly reconcile (hides bugs instead of removing
them).

**Consequence.** Balance reads cost a query; one index on
`(user_id, account_id)` keeps it fast. The balance of a deleted account's
transactions is simply gone with the account. Replaces D-02. Built in M11:
migration `0002_computed_balances.sql` and `services/ledger.py::account_balances`.

### D-27 — Keep the old value: a revisions table on edit and delete · accepted · 2026-11-28

**What.** Before a transaction is updated or deleted (web, bot ✏️/🗑, `/undo`),
write the old row as JSON into `transaction_revisions(id, transaction_id,
user_id, action, old_row, changed_at, source)`. Deletes stay real deletes. No
UI at first; restoring is a manual SQL step documented in `docs/deploy.md`.

**Why.** Recovering from a wrong edit or `/undo` matters in a finance app with
several users, and one append-only table is the smallest way to get it.

**Rejected.** Soft delete with `deleted_at` (every query must remember the
filter, and forgetting it shows deleted money); full event sourcing (far more
than needed).

**Consequence.** One extra insert per edit/delete; the table grows forever
(small rows). Replaces D-03. Built in M11: migration
`0003_transaction_revisions.sql`, `services/revisions.py::record_revision`, called
before the change in `PATCH` and `DELETE /transactions/{id}`, the bot's `sc:` and
`del:` callbacks and `/undo`. Details D-27 leaves open are in D-38.

### D-28 — SQLite as the only database, in production and tests · accepted · 2026-11-28

**What.** One file (`/data/tomo.db`) opened with `journal_mode=WAL`,
`foreign_keys=ON` and `busy_timeout=5000`. The Postgres container goes away.
Tests run on the same engine.

**Why.** A handful of users on one server is well inside SQLite's comfort
zone. It removes a container, makes tests match production, and makes a
backup a single file copy (D-35). Requires integer money (D-25), which is the
right call anyway.

**Rejected.** Keep Postgres: works, but costs a second container, a separate
backup tool, and tests that differ from production; its strengths
(concurrent writers, many connections) are not needed here.

**Consequence.** One writer at a time (fine for this load). Still one API
process only (already required by D-04). `JSONB` becomes JSON text and
`ILIKE` becomes `LIKE`.

No data is migrated. The local `backend/dev.db`, the old production Postgres
volume `pgdata` and any test databases are discarded. The owner has kept what
they want and will re-enter it by hand once deployment is robust (after M12)
*(confirmed: "throw everything")*. Receipt photos that belong to discarded rows
are discarded with them. Replaces D-06.

### D-29 — Numbered SQL migration files, applied at startup · accepted · 2026-11-28

**What.** `backend/migrations/0001_init.sql`, `0002_….sql`, … A ~30-line
runner using the standard library applies the files that are not yet in
`schema_migrations`, each in its own transaction, in order. Migration `0001`
is a fresh schema for the whole app (nothing is carried over, see D-28). Each
test gets a fresh database built by running the same migrations (no
`create_all`). SQLAlchemy models stay as the mapping layer.

**Why.** A visible, ordered history of the schema that any SQL reader can
follow; no new dependency.

**Rejected.** Alembic (a new dependency with its own concepts to learn, for
a schema this small); keep `create_all` + `schema_sync` (cannot rename/drop,
swallows errors).

**Consequence.** Models and SQL must be kept in step by hand. The test suite
catches a mismatch because it runs on migrated databases. Replaces D-07.

### D-30 — Server-side sessions in an HttpOnly cookie, plus an Origin check · accepted · 2026-11-28

**What.** Login creates a random 32-byte token. Its SHA-256 hash is stored in
`sessions(token_hash, user_id, created_at, expires_at)`, and the token is sent
as cookie `tomo_session` (`HttpOnly; Secure; SameSite=Lax; Path=/`, 30 days).
Logout, a password change and an admin reset delete the user's sessions.

A small middleware rejects `POST/PUT/PATCH/DELETE` whose `Origin` header is
not an allowed origin:
- the allowed origin comes from a new setting, `PUBLIC_ORIGIN`
  (`https://tomo.sanca.site` in production);
- in development, `http://localhost:<port>` and `http://127.0.0.1:<port>`
  are also allowed;
- `/telegram/webhook` is exempt; it is authenticated by its secret instead.

The CORS middleware and the `CORS_ORIGINS` setting are removed, because the
web app is always same-origin. A new `POST /auth/logout` deletes the current
session and clears the cookie. The cookie keeps `Secure` in development too,
since browsers allow secure cookies on `localhost` / `127.0.0.1`.

`python-jose` is removed; the token check is `secrets` + `hashlib`. The web
stops touching tokens.

**Why.** Sessions can be revoked, and JavaScript cannot read the cookie,
which closes the XSS-steals-token path. It also drops a poorly maintained
dependency.

**Rejected.** Keep the JWT in `localStorage` (no revocation; readable by any
script); JWT in a cookie (still no revocation, and the extra dependency).

**Consequence.** One indexed lookup per request. Cookies bring cross-site
request forgery back, hence the Origin check, which becomes a rule in
`CLAUDE.md`. The Android WebView keeps first-party cookies by default.
Replaces D-09.

### D-31 — OCR: the bot keeps saving at once, the web keeps the draft · accepted · 2026-11-28

**What.** Keep today's behaviour on purpose:
- the bot saves the OCR result immediately, with ✏️ / 🗑 buttons, like a
  typed quick-add;
- the web shows the draft in a form, because the user is already looking at
  one.

Add the missing guard: an OCR total must be a positive integer within bounds
(D-25), otherwise it is treated as "not readable".

**Why.** In chat, every extra tap is friction (D-11); in a form, reviewing is
free.

**Rejected.** A confirmation button in the bot (one more step, every time);
auto-save on the web (hides the extracted items the form shows).

**Consequence.** Two behaviours to document (done in `docs/architecture.md`).
Settles the open question in D-13.

### D-32 — One definition of "period" everywhere: the budget cycle · accepted · 2026-11-28

**What.** Every "this month" in the product means the user's budget cycle:
- dashboard, analytics (summary, comparison, heatmap, top merchants, trend
  points), the bot's `/bulan`, the CSV export filter;
- `/hariini` and `/minggu` stay day-based;
- with the default cycle (day 1) nothing changes.

The heatmap shows real dates, because a cycle can cross two calendar months.

**Why.** Two different "this month" totals on one screen are confusing, and
one concept is simpler to explain to family members.

**Rejected.** Keep analytics on calendar months (two numbers that disagree);
add a toggle (more UI for an edge case).

**Consequence.** A period label (`2026-07`) means "the cycle that starts in
July". The shared bounds function lives in one place. Replaces the calendar
rule in D-15.

### D-33 — Hosting: Caddy on the VPS, Tailscale to the on-premise server · accepted · 2026-11-28

**What.**
- The VPS runs Caddy (automatic HTTPS for `tomo.sanca.site`) and joins a
  Tailscale network (tailnet).
- The on-premise server runs the app, holds the data, and joins the same
  tailnet. The app listens on the server's Tailscale address only, never on
  a public or LAN interface.
- Caddy reverse-proxies to that address.
- No public port is open at home.

**Why.** The reason for the Cloudflare Tunnel (no VPS) is gone *(confirmed)*.
Caddy on the VPS *(confirmed)*: TLS then ends on a machine the owner controls
instead of Cloudflare, and Caddy gets and renews certificates with a
three-line config. Tailscale for the link *(confirmed choice; reason
inferred)*: it handles keys and NAT traversal, so neither machine needs
hand-written tunnel config, and it works through a home router without port
forwarding.

**Rejected.**
- Plain WireGuard (the original proposal): no third party, but keys,
  addresses and peers are configured by hand *(owner chose Tailscale)*.
- nginx + certbot: the same result with more configuration.
- Keep Cloudflare Tunnel: works without a VPS, but Cloudflare sees all
  traffic.
- Run everything on the VPS: the simplest topology, but the financial data
  leaves home, and the VPS disk encryption is unknown *(confirmed: unknown)*.
  It is still the fallback if the home server is unreliable.

**Consequence.**
- Two machines and a tunnel to keep up. If the home server or its link is
  down, the app is down.
- The VPS sees plaintext traffic after TLS.
- Tailscale's coordination service becomes a dependency. Traffic stays
  end-to-end encrypted (WireGuard underneath), but Tailscale distributes the
  keys, and the owner's Tailscale account controls who can join the tailnet.
  Enable two-factor login on it, and use an ACL that lets the VPS reach only
  the app's port.

Replaces D-20. Accepted by the owner on 2026-11-28 with the Tailscale
revision.

### D-34 — Keep Python, FastAPI, SQLAlchemy and React; no rewrite · accepted · 2026-11-28

**What.** The stack change is limited to D-25–D-30. The language, the web
framework, the ORM and the frontend stay.

**Why.** ~6,500 lines of backend and 115 passing tests work. None of the
known gaps comes from the language or the frameworks; they come from the
data model, auth and operations. A rewrite would stop all progress for weeks
and would re-create the same bugs in a new form.

**Rejected.** A rewrite in another language or framework, e.g. Go with its
standard library (could be smaller and faster, but the cost is the entire
backend for no user-visible gain).

**Consequence.** The Python dependencies stay (minus `python-jose` and
`psycopg` after D-28/D-30, plus `httpx` declared explicitly).

### D-35 — Nightly backup off the machine, with a monthly restore drill · accepted · 2026-11-28

**What.**
- Every night, the daily job (or a host cron, whichever the owner prefers)
  writes a consistent copy of the database with Python's built-in
  `sqlite3.Connection.backup`, and a tar of `RECEIPTS_DIR`.
- Both go to `/data/backups/`, and are copied to the VPS or Google Drive
  (`rclone`).
- Keep 14 daily and 6 monthly copies.
- Deploy takes a backup before it restarts the app.
- Once a month the owner restores into a scratch directory and compares the
  dashboard totals. The steps are in `docs/deploy.md`.

**Why.** Today there is no backup at all *(confirmed)*, and a backup that was
never restored is not a backup.

**Rejected.** `pg_dump` (not needed after D-28); disk snapshots only (lives on
the same machine).

**Consequence.** The VPS or Drive holds a full copy of the financial data;
the copy should be encrypted in transit and at rest (rclone `crypt` or a
Tailscale-only destination).

### D-36 — SQLite details: UTC datetimes, never-reused ids, integer-only input · accepted · 2026-11-28

Three small choices made while building D-25, D-28 and D-29 that those entries
do not cover. Accepted by the owner on 2026-11-28, including the consequence
that the CSV export shows UTC timestamps.

**What.**
- **Datetimes are stored in UTC and read back timezone-aware**, through one
  SQLAlchemy `TypeDecorator` (`UtcDateTime`, `backend/app/core/database.py`)
  used by every `DateTime` column. A naive value is taken as UTC.
- **Primary keys are `INTEGER PRIMARY KEY AUTOINCREMENT`**, so the id of a
  deleted row is never given to a new row.
- **Request amounts use Pydantic `strict` integers**: `1.5`, `"15000"` and
  `true` are rejected with 422 (also `1.0`, which lax mode would accept).

**Why.**
- SQLite has no timezone-aware type. SQLAlchemy's `DateTime` would keep the
  wall-clock digits of whatever zone the value had (WIB for `now_local()`, UTC
  for column defaults) and return a naive value, which the code then treats as
  UTC or as the server's zone; days, month boundaries and the date shown by the
  bot would be off by hours *(inferred from reading the code; not seen failing)*.
  Postgres hid this because it has `timestamptz`.
- Telegram buttons carry a transaction id (`del:<id>`). Without AUTOINCREMENT a
  stale button could point at a different, newer transaction that reused the
  id *(inferred)*.
- D-25 says "the API accepts integers only"; strict mode is the direct way to
  say so, and it keeps a client bug from silently changing an amount.

**Rejected.**
- Keep the stock `DateTime` and fix each use: many places, easy to miss one.
- Store local time: wrong the moment the offset (`TZ_OFFSET_HOURS`) changes.
- Plain `INTEGER PRIMARY KEY`: slightly smaller, but ids can be reused.

**Consequence.** `occurred_at` and every other timestamp come out as UTC
(`…+00:00`) in the API and CSV; the web already converts for display. Month
and day boundaries are still computed in the local offset and converted to UTC
when compared. A new migration that adds a datetime column must use the
`DATETIME` type and the `UtcDateTime` model type together.

### D-37 — Details of computed balances: migration, goal contributions, nested accounts · accepted · 2026-11-28

Choices made while building D-26 that it does not spell out. Accepted by the
owner on 2026-11-28.

**What.**
- **Migration `0002`** sets each account's new `opening_balance` to
  `balance − (effect of its transactions)`, so every balance the app showed
  before the migration is shown after it. (Where `opening_balance` was NULL and
  nothing drifted, that equals 0 plus whatever was typed when the account was
  made.) The column is replaced (rename, add, fill, drop) instead of rebuilding
  the table.
- **Contributing to a goal that has a savings account requires
  `from_account_id`** (422 "Pilih akun sumber…" otherwise). The only effect is
  the transfer; the goal's counter is not touched. A goal without an account
  keeps the counter and rejects `from_account_id`, as before.
- **The account inside a transaction response has no balance** (`AccountBrief`:
  id, name, type); only `/accounts` and `/accounts/net-worth` return balances.

**Why.**
- Dropping a balance that was visible to the user is a silent loss of money
  information; D-28 discards old *data*, not the owner's current numbers on a
  database that already ran `0001` *(inferred)*.
- With a computed balance, a goal without a source has no money to move, and
  also no counter to bump; refusing is simpler than inventing a second state.
- Computing a balance for every nested account of every transaction row would
  add a query per page for a number the screens never show there.

**Rejected.** Setting NULL → 0 literally (loses displayed balances); letting a
linked goal's contribution without a source bump the counter (the counter would
be ignored and the call would do nothing visible); balances in `TransactionOut`.

**Consequence.** `AccountOut` and `AccountBrief` are two shapes. The web type
`Transaction.account` is `AccountBrief`.

### D-38 — Details of transaction revisions: what is recorded, and what is not · proposed · 2026-11-28

Choices made while building D-27 that it does not spell out. Not yet approved by
the owner; the reasons are *(inferred)*.

**What.**
- **`old_row` holds every column of the transaction** (`id`, `user_id`,
  `amount`, `type`, `category_id`, `account_id`, `dest_account_id`,
  `receipt_id`, `description`, `occurred_at`, `source`, `raw_input`,
  `created_at`), read from the table definition, so a column added later is
  kept without editing the code. Datetimes are UTC ISO-8601 text with six
  decimals (`2026-03-05T10:00:00.000000+00:00`), amounts are integers.
- **`revision.source` says who made the change** (`web` or `telegram`). The
  transaction's own `source` (how it was created, including `ocr` and
  `recurring`) stays inside `old_row`.
- **An edit that changes no value writes no revision**: a `PATCH` whose fields
  all equal the stored ones, or a bot category button for the category the
  transaction already has. Times are compared as instants, so the same moment in
  another time zone is "no change".
- **Only the transaction's own edit and delete paths record.** A transaction
  that changes because its account, category or receipt was deleted (the foreign
  key sets the column to NULL) writes no revision, and neither do creates.
- **The restore SQL puts `NULL` where a referenced account, category or receipt
  no longer exists**, instead of failing on the foreign key.

**Why.**
- Walking the columns keeps the revision complete by construction; a hand-written
  list is easy to forget when the table grows *(inferred)*.
- Two different meanings of "source" in one word would make a restore query
  ambiguous; the actor is what D-27's "who changed what" needs *(inferred)*.
- A revision identical to the current row says nothing and only grows the table
  *(inferred)*.
- D-27 names the edit and delete paths of a transaction; recording deletions of
  accounts and categories would need to copy every affected row first, a much
  larger change for a rarer event *(inferred)*.
- A restore that stops on a deleted category is a restore the owner cannot finish
  without more SQL; `NULL` is the same state those foreign keys already give
  (`ON DELETE SET NULL`) *(inferred)*.

**Rejected.**
- A fixed list of columns in `record_revision`: silent gaps after a future migration.
- Always writing a revision on `PATCH`, even with no change: noise.
- Recording the account/category/receipt side effects: see above; written down as
  a limit in the "History" answer of `architecture.md` and in gap M6.
- A database trigger instead of a function call: the source (`web`/`telegram`)
  would not be known to it, and the logic would hide in SQL.

**Consequence.** Deleting an account or category can still change old
transactions with no trace. If that matters later, it is a new decision.
