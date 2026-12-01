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
(accepted 2026-11-28, built in M11).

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
  *(The last rule is replaced by D-32: analytics, `/bulan`, history and export
  now use the cycle too. `/hariini` and `/minggu` stay day-based.)*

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

### D-22 — Warm editorial visual identity, "two layers" · replaced by D-41 · reconstructed · 2026-07-19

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

### D-38 — Details of transaction revisions: what is recorded, and what is not · accepted · 2026-11-29

Choices made while building D-27 that it does not spell out. Approved by the owner on
2026-11-29; the reasons are still *(inferred)*.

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

### D-39 — Details of cookie sessions · accepted · 2026-11-29

Choices made while building D-30 that it does not spell out. Approved by the owner on
2026-11-29; the reasons are still *(inferred)*.

**What.**
- **`POST /auth/login` answers 204 with no body.** The only result is the
  `Set-Cookie`; the response never contains the token.
- **Cookie `tomo_session`**: `HttpOnly; Secure; SameSite=Lax; Path=/`,
  `Max-Age` 30 days. Logout clears it with the same attributes.
- **The expiry is fixed at 30 days from login, not extended by use.**
  `SESSION_LIFETIME` is a constant in `services/sessions.py`, not a setting.
- **The token hash is the primary key** of `sessions` (`token_hash TEXT`), with
  an index on `user_id`. Only the SHA-256 hash is stored.
- **Expired rows are deleted when met** (a request with an expired cookie) **and
  at that user's next login.** There is no background job.
- **A password change keeps the current session and deletes the user's other
  sessions.** An **admin reset deletes all** of the target's sessions.
  Deleting a user removes them through the foreign key's `ON DELETE CASCADE`.
- **Origin check**: `localhost` / `127.0.0.1` (plain `http`, any port) are
  allowed **only when `PUBLIC_ORIGIN` is empty**. A **missing** or `null`
  `Origin` is rejected on `POST/PUT/PATCH/DELETE`. `GET` is not checked.
  A trailing `/` on the setting is ignored.
- **`POST /auth/logout` requires a valid session** (401 otherwise), like every
  endpoint except the public ones; the public-route list in `CLAUDE.md` is
  unchanged.
- **No startup guard for `PUBLIC_ORIGIN`.** Forgetting it makes every write from
  the real site fail with 403. The JWT startup guard is removed (there is no
  secret any more); the default-password warning stays.
- **The web asks `/auth/me` at start** to learn whether a session exists (the
  cookie is unreadable to script), shows nothing meanwhile, and on a 401 or
  logout clears its user and its query cache.

**Why.**
- 204: a body would invite clients to keep something in it; D-30's point is that
  script never touches the credential *(inferred)*.
- `Secure` also in development: browsers accept it on `localhost` and
  `127.0.0.1`, and one set of flags means development behaves like production
  (D-30).
- Fixed expiry: simpler, nothing is written on each request, and a stolen cookie
  has a known last day. The cost is a login every 30 days, which D-09 already
  accepted *(inferred)*.
- Hash as key: the only lookup is by token, so no second index and no surrogate
  id is needed *(inferred)*. SHA-256 is enough, not bcrypt, because the token is
  256 random bits and cannot be guessed *(inferred)*.
- Cleaning on use and on login keeps the table small at family scale without a
  scheduler job *(inferred)*.
- A password change usually follows a doubt about other devices, but the person
  doing it is at this one and should not be thrown out; an admin reset is done
  by someone else for a user who may have lost control of the account, so
  everything goes *(inferred)*.
- Localhost only in development: in production a page served from another local
  port would otherwise pass the check *(inferred)*. A missing Origin is refused
  because browsers always send it on these methods, so a missing one is not a
  browser acting for a logged-in user *(inferred)*.
- Logout needing a session: a cookie-less logout has nothing to revoke, and a 401
  tells the web it is already logged out *(inferred)*.
- No guard: the failure is loud (403 on the first write) and safe (nothing is
  allowed by mistake), unlike the old default JWT secret, which failed silently
  open *(inferred)*.

**Rejected.**
- Returning the token in the body as well: undoes D-30.
- A sliding expiry: a write on every request for little gain.
- Keeping all sessions on a password change: a stolen session would survive the
  very action meant to end it.
- Revoking all sessions on a password change: logs the person out of the device
  they are using.
- A cleanup job: another moving part for a table that stays small.
- Allowing `localhost` in production too: see above.
- Failing startup when `PUBLIC_ORIGIN` is empty: it would break local
  development and tests, which is exactly where it is meant to be empty.

**Consequence.** `POST /auth/login` changes shape (204, cookie), so anything
that read `access_token` breaks; the web is updated in the same change. Scripts
that call write endpoints must send an `Origin` header. An existing production
`.env` needs `PUBLIC_ORIGIN=https://tomo.sanca.site`. A cookie over plain
`http://` outside localhost is dropped by browsers (gap S14), and the Android
WebView may need `CookieManager.flush()` (gap S13).

### D-40 — Details of the one period · accepted · 2026-11-29

Choices made while building D-32 that it does not spell out. Approved by the owner on
2026-11-29; every reason is still *(inferred)*.

**What.**
- **One module, `backend/app/services/period.py`**, plain functions:
  `current_period(day)`, `prev_period(period)`, `period_bounds(period, day)`
  (start and end, both inclusive, local time), `cycle_length(period, day)` and
  the constant `PERIOD_PATTERN`. It does not import `budget.py`; the cycle day is
  passed in. `budget.py` keeps `cycle_start_day` (it reads the user's settings)
  and gains `resolve_period(db, user_id, month)`, which returns the label and the
  day. The old private copies in `budget.py`, `summary.py` and the two
  `_month_range` functions in `api/` are gone.
- **The default is the cycle that holds today** whenever `month` or `period` is
  omitted, in every endpoint and in `/bulan`. It is never the calendar month.
- **The history filter `GET /transactions?month=` and the CSV export use the same
  window**, so a drill-down from a chart lists exactly the transactions the chart
  counted.
- **Service functions in `summary.py` take `(period, day)`**; `period_summary`
  keeps plain `(start, end)` because `/hariini` and `/minggu` use it for days.
- **Responses carry the real dates.** Summary, comparison, heatmap, top merchants
  and each trend point add `start` and `end` (local dates `YYYY-MM-DD`, `end` is
  the last day included); comparison also adds `prev_start` and `prev_end`.
  `GET /budgets/cycle` returns `{cycle_start_day, current_period, start, end}`.
- **The heatmap is `days: [{date, total}]`**, one entry per day of the cycle, in
  order, plus `first_weekday` (Monday = 0) of `start`. `days_in_month` and
  `days[].day` are removed.
- **The trend is N cycles ending at the selected one** (or the current one), each
  point labelled with the cycle's own label and dates.
- **Labels.** The web prints "Nov 2026" when the cycle day is 1 (today's text),
  and "5 Okt – 4 Nov 2026" otherwise, built from the response's `start` and `end`;
  both years show when the cycle crosses New Year. The bot's `/bulan` title does
  the same ("Bulan ini" for day 1, with the dates otherwise).
- **Validation is a regular expression at the edge**: `^\d{4}-(0[1-9]|1[0-2])$`
  on every `month` and `period` query parameter (`PeriodQuery` in `api/deps.py`)
  and on the `period` of `PUT /budgets`. A bad label is FastAPI's 422. The
  hand-written parsing is removed.
- **`/bulan` covers the whole cycle**, not "up to today", like the web.

**Why.**
- A module of functions is the smallest place that both `budget.py` and
  `summary.py` can import without a cycle; a class or a service object would add
  nothing *(inferred)*.
- A default of "the calendar month" would bring back the two-numbers-on-one-screen
  problem D-32 exists to remove *(inferred)*.
- Drill-down from a chart to history only makes sense if both use one window
  *(inferred)*.
- The browser must not do date maths; with `start` and `end` in the response it
  only prints them, and `current_period` from the server removes the last place
  where the web guessed "now" with the browser's clock and zone *(inferred)*.
- With a cycle that crosses months a bare day number (the old heatmap) is
  ambiguous, so each cell carries its date *(inferred)*.
- The pattern makes bad input impossible further in, and also turns the old
  `GET /budgets?period=abc` 500 into a 422 *(inferred)*.
- The bot already counts a future-dated row (for example a recurring one) in the
  budget; stopping at today would make `/bulan` disagree with the web *(inferred)*.

**Rejected.**
- Keeping `/analytics` on calendar months with a toggle (see D-32).
- Having the web compute the label and dates from the cycle day: date maths in
  two languages.
- A `Period` class holding label, day and bounds: one more type to learn for four
  small functions.
- Putting `resolve_period` in `period.py`: it needs the database, and the module
  stays free of it.

**Consequence.** A client that read `days_in_month` or `days[].day` from the
heatmap must change. Per-period budget overrides and sent alerts keep their label
when the cycle day changes (gap M11). The month picker still names calendar months
(gap M12).

### D-41 — UI redesign from DESIGN.md: tokens, shell, Kelola split · accepted · 2026-11-29

**What.**
- [`redesignUI/DESIGN.md`](design-spec.md) (moved to `docs/design-spec.md` on 2026-11-29, gap U4) is the visual source of truth
  for the web. It replaces D-22 (grain, Playfair Display, tilted card, floating
  tomatoes). Milestone M13 carries the work, in the order of its section 0.
- Colours, radii, shadows, spacing and motion are CSS variables in one file,
  `web/src/tokens.css`, so "no hex outside the token file" can be checked with
  a grep. `styles.css` only uses them.
- Display font is Fraunces (`SOFT 100`), UI font DM Sans, money always
  `lining-nums tabular-nums`.
- The mascot is the supplied logo (`web/public/brand/`), never redrawn.
- Navigation has three modes: floating pill under 768 px, a 72 px icon rail from
  768 px, a 220 px sidebar from 1280 px. Every page shares one container and one
  content width.
- "Kelola" is split: `/rencana` (budget, cycle, recurring, saving goals) and
  `/pengaturan` (categories, accounts, Telegram, link to user admin). Routes
  `/tambah` becomes `/catat`; the old `/tambah` and `/kelola` redirect.
- Four token values differ from DESIGN.md as first written, because the
  contrast of the originals is under 4.5:1 (measured, WCAG relative luminance):
  | Token | Was | Now | Why |
  |---|---|---|---|
  | `--tomato-700` (new, text on cream / on `--tomato-100`) | — | `#B2352B` | `--tomato-600` is 4.23:1 on `--bg` and 3.84:1 on `--tomato-100` |
  | `--text-3` | `#7F6858` | `#72594A` | 4.46:1 on `--bg`, 4.20:1 on `--surface-sunken` |
  | `--leaf-700` | `#2E7D4F` | `#27704A` | 4.31:1 on `--bg` |
  | active sidebar item | `--tomato-600` text | `--tomato-700` text | 3.84:1 on `--tomato-100` |
  The logo's own colours were also read from its SVG: `--tomato-500 #DF4E42`,
  `--leaf-500 #43B074`, `--blush-400 #F36B57`. DESIGN.md was edited to match.
- The grain overlay is removed: DESIGN.md allows one faint background glow and
  nothing else.
- While pages migrate, `tokens.css` keeps a block of the old variable names
  pointing at the new tokens. It is temporary; its removal list is in the file
  and in the Stage 4 item of the roadmap.

**Why.** The owner supplied DESIGN.md and the logo and asked for the redesign
*(confirmed)*. The one-file token rule follows DESIGN.md section 0.3 and 15.
Fraunces is DESIGN.md's choice; it may revert to Playfair after Beranda is
tried, per its section 7. Closing the gap between mascot and logo is DESIGN.md
section 9. Deleting the grain follows DESIGN.md section 13 *(inferred: it does
not name grain, only "one faint glow")*.

**Rejected.**
- Keeping every token in `styles.css`: the section 15 grep would have to skip
  half of one file.
- Renaming every old variable at once (80+ places, pages not yet redesigned):
  the temporary alias block gets the same result with a small diff.
- Putting Rencana and Pengaturan behind aliases of Kelola: the nav would look
  finished while two menus open the same page.
- Redesigning the moved Kelola sections in Stage 1: DESIGN.md forbids touching
  other pages before Beranda is approved.

**Consequence.** Until Stage 4, buttons, cards, rows, charts, Login and the
page headers still use the old component styles, in the new palette, so some
DESIGN.md prohibitions (gradient buttons, tilted card, all-caps eyebrows) are
still visible. Fraunces is loaded without italics, so the italic word on the
login title is a synthesised slant until Login is redesigned. PWA icons stay
SVG plus one PNG tile; proper 192 / 512 PNG icons need an image tool (see
"After the MVP"). `docs/api.md` does not change.

### D-42 — Preview endpoint for the Catat Cepat chips · accepted · 2026-11-29

**What.** `POST /transactions/quick/preview` takes `{"text"}` and returns what
`POST /transactions/quick` would save (amount, type, description, date, guessed
category, account), or `{"readable": false}`. It saves and learns nothing. Both
endpoints call one private function (`_resolve_quick` in `api/transactions.py`),
so the guess and the saved row cannot drift. The web asks for a preview shortly
after the user pauses typing and shows the answer as editable-looking chips.

**Why.** DESIGN.md section 8 wants chips while typing. The parser and the
categorizer exist only in the backend, and `CLAUDE.md` keeps business rules in
one place *(confirmed: the owner chose this option over the alternatives on
2026-11-29)*. Unreadable text returns 200 because it is the normal state of a
half-typed box *(inferred)*; POST keeps the text out of URLs, which the access
log records (architecture.md, Privacy) *(inferred)*.

**Rejected.**
- Chips only after Enter: no API change, but half of DESIGN.md section 8.
- Parsing in TypeScript: two copies of "15k", "1,5jt", "kemarin", "tgl 2" that
  would drift; against `CLAUDE.md`.
- `GET` with the text in the query string: the text lands in access logs.
- Returning 422 for unreadable text: every keystroke before the number would
  be an error in the browser console.

**Consequence.** M13 is no longer "no API change"; `docs/api.md` has the row.
The text is bounded to 255 characters here, while `POST /transactions/quick`
still has no bound (gap M4). A busy typist makes a request per pause (the web
waits 300 ms and drops stale answers); the endpoint reads the database but
writes nothing.

### D-43 — Confirm and undo for destructive actions; shared toast; panel and layout rules for the other pages · accepted · 2026-11-29

**What.**
- Every destructive action in the web asks first with a `ConfirmSheet` (delete a
  transaction from the edit sheet, a category, an account, a recurring item, a goal, a
  user; unlink Telegram). The browser's `confirm()`, `prompt()` and `alert()` are gone
  (the admin password reset is now a sheet).
- Deleting a transaction (edit sheet or swipe row) shows a toast with "Urungkan" for 5
  seconds. Undo **posts the same row again** (`POST /transactions` with the same amount,
  type, category, account, destination account, description, date and source). There is no
  restore endpoint and none is added.
- The toast moved from a local component to `ToastProvider` in `Layout` and `useToast()`, so
  any screen can use it (Catat Cepat, the Catat form, receipts, transfers, user admin).
- Riwayat gets a side panel (the filters on tablet and desktop, a card above the list on
  mobile). Pages without a panel use its area for a second column (`.cols`), with the same
  left edge.
- Category choice in forms is a tile grid (`CategoryPicker`) in the Catat form and the edit
  sheet; the dropdown remains for accounts.

**Why.** DESIGN.md section 11: "all destructive actions need confirmation, and deleting a
transaction can be undone" *(confirmed: DESIGN.md is the owner's document)*. Re-posting
instead of a new endpoint keeps the API unchanged *(inferred)*.

**Rejected.**
- A real restore endpoint (`POST /transactions/{id}/restore` from `transaction_revisions`):
  exact (same id, receipt link, raw text), but a new endpoint, tests and docs for a 5-second
  feature; the revision table already holds the exact version for a manual restore
  (deploy.md).
- Soft delete (a `deleted_at` column): touches every query and every total.
- Confirming without undo, or undo without confirming, for transactions: DESIGN.md asks for
  both.

**Consequence.** An undone transaction has a new id and creation time, and loses its
receipt link (an OCR transaction keeps `source: ocr` but not the photo) and its raw text.
Undo of the other deletions does not exist; they are confirmed only. `useDeleteTx`
(`lib/useDeleteTx.ts`) is the one place for this.

### D-44 — Device roles: mobile for recording and light insight, desktop for planning and analysis · accepted · 2026-11-29

**What.** The web keeps one design system, one API and one set of numbers, but
its pages have two depths:
- **Mobile** (< 768 px) is for recording, checking where you stand, correcting,
  and a few insight sentences. Its bottom bar is Beranda, Riwayat, Catat, Akun,
  **Insight** (the light analysis page); Rencana is reached from Beranda and the
  top bar, as a light page.
- **Desktop** (≥ 1280 px) is the planning and analysis workspace: Riwayat,
  Rencana and Analitik become full-width "work" pages with tabs (budget table,
  forecast, period close, category × period matrix, drill-down).
- Mobile shows a subset of desktop. A desktop-only block appears on mobile as one
  line, "Lengkapnya di layar lebar"; nothing is blocked. Tablets get the desktop
  version with fewer columns.

The pages, the mobile priorities and the definitions are in
[pages.md](pages.md); the requirements are FR-7 and the rows added on
2026-11-29 in [requirements.md](requirements.md).

**Why.** "On mobile what matters is quick access, tracking, maybe light
analytics for insight. On desktop it is the opposite: planning and analytics
will be serious, so heavier" *(confirmed: the owner, 2026-11-29)*. Recording
already happens mostly in the bot and on the phone; budgeting from history and
reading tables need width and a mouse *(inferred)*.

**Rejected.**
- The same page at every width, only reflowed (today's approach): a budget
  table or a 12-period matrix squeezed onto a phone is unusable, and simplifying
  it for the phone leaves the desktop thin.
- Separate mobile and desktop apps or APIs: two sets of numbers that could
  disagree; against "one rule, one place".
- Hiding desktop pages on mobile entirely: a user away from the desktop could not
  even check a goal or change one limit.

**Consequence.** Every page spec carries a Desktop and a Mobile part. The shell
gets two page types (*ringkas* and *kerja*, pages.md 8.5) and new components
(table, tabs, toolbar, insight card, low-data state). `docs/design-spec.md`
sections 4, 5, 8, 11 and 15 must be updated when the first rebuild milestone
starts (D-41). Nothing is built yet; [roadmap.md](roadmap.md) has no active
milestone.

### D-45 — Upgrade FastAPI 0.115.6 → 0.165.0 (starlette 1.10.0) · accepted · 2026-11-29

**What.** `backend/requirements.txt` pins `fastapi==0.165.0`; pip resolves
starlette 1.10.0 with it and installs two new transitive packages,
`annotated-doc` 0.0.7 and `opentelemetry-api` 1.45.2. The only code change is
the renamed status constant `HTTP_422_UNPROCESSABLE_ENTITY` →
`HTTP_422_UNPROCESSABLE_CONTENT` (starlette 1.x deprecates the old name; the
code is still 422). No API behaviour changed.

**Why.** Seven starlette advisories (gap S12) were checked against the code on
2026-11-29: none exposed data, but three allowed a denial of service without
logging in (multipart rollover on `POST /transactions/ocr`, `Range` parsing on
the static files, unbounded urlencoded forms on `POST /auth/login`), and one
made the Origin check's webhook exemption fragile. All are fixed from
starlette 1.3.1, which needs this FastAPI. The owner chose the upgrade over
narrowing them at the proxy *(confirmed: the owner, 2026-11-29)*.

**Rejected.**
- Mitigate only in Caddy (body size limit, drop the `Range` header) and read
  the path from `request.scope` in `check_origin`: smaller, but the advisories
  stay and every later upgrade gets bigger.
- Pin starlette alone: FastAPI 0.115 does not allow starlette 1.x.

**Consequence.** `pip-audit -r backend/requirements.txt` reports no known
vulnerabilities (2026-11-29). 303 tests pass. The test run shows one
deprecation from starlette's `TestClient` ("install httpx2 instead"); moving to
`httpx2` would be a new test dependency and needs its own approval (gap O3:
`httpx` is not pinned). `opentelemetry-api` is only installed, nothing in TOMO
uses it. Next upgrades start from this baseline.

### D-46 — M15 shell: page types, one period in the URL, chart palette without web sums · accepted · 2026-11-29

**What.**
- The 1440 px centred box is gone; the sidebar sits at the window's left edge.
  Routes are *ringkas* (`/`, `/catat`, `/akun`, `/pengaturan`, `/admin`: 880 /
  1200 px as before) or *kerja* (`/riwayat`, `/rencana`, `/analitik`: up to
  `--kerja-max` 1440 px), chosen by a route list in `Layout.tsx` like
  `PANEL_ROUTES`; CSS sets the widths. Every page keeps the same left edge.
- One period for Beranda, Riwayat, Akun, Rencana and Analitik: `?periode=YYYY-MM`
  read by `usePeriod()` (`lib/period.ts`), default the server's `current_period`,
  carried by the navigation links, changed with ‹ › in `PeriodNav`. The per-page
  month inputs and the old `?month=` parameter are gone; there is no period after
  today's.
- Numbers use one text system (label, value in three sizes, at most one caption)
  and a 12-column card grid (S / M / L, one height per row).
- Charts use 8 categorical tokens `--chart-1…8` plus `--chart-other`; a donut
  shows the top five and one grey "Lainnya" with names beside the slices. The
  "Lainnya" row shows a **count of categories, not an amount**, and the donut
  tooltip and the subscriptions card no longer show numbers computed in the
  browser.

**Why.** The owner's review of M13 (pages.md F1–F4, F8, F13) and the design
decisions agreed on 2026-11-29 (pages.md 10.1) *(confirmed)*; D1 answered by the
owner: "the writing" meant the text layout *(confirmed)*. The count instead of
an amount follows `CLAUDE.md`: the web does no money maths beyond formatting
*(confirmed rule)*.

**Rejected.**
- One width for every page (as in M13): too narrow for the tables of later
  milestones, too wide for Beranda.
- Keeping a period per page: moving from Beranda to Riwayat lost the period
  (F13, pages.md 2.5).
- Summing "Lainnya" in the browser: a second place for money maths. The server
  can return it when the analytics endpoints change (M19).

**Consequence.** Riwayat has no "all periods" view until the date range of M16
(gap U5). The palette passes the dataviz validator for adjacent slices but not
for all pairs, so it is not for scatter plots or maps; gold is below 3:1 against
the surface and relies on the written names. Gap M10 (total-budget percentage in
the browser) now has one more user, `ContextStrip`.

### D-47 — M16: default account, filters and totals on the server, bulk and batch all or nothing · accepted · 2026-11-29

**What.**
- The **default account** for quick add is `users.settings["default_account_id"]`,
  read through one service function used by web quick add, the bot and every other
  path that used to take "the first account". A missing or foreign id falls back to
  the first account (today's behaviour). Set with `PUT /accounts/default`.
- A transaction has a **note** (`transactions.note`, migration 0005), separate from
  the one-line description.
- `GET /transactions` filters by several categories and accounts, a date range,
  an amount range, source and sort, and returns **`total_in`, `total_out`, `net`
  for the whole filter**, summed in SQL. An account filter matches both sides of
  a transfer. A period (`month`) and a range (`from` / `to`) are exclusive; with
  neither, the list is all time. The CSV export uses the same filter function.
- `POST /transactions/bulk` (change category, change account, delete) and
  `POST /transactions/batch` (save many) are **all or nothing**: one foreign id or
  one bad item and nothing is written. Each changed or deleted row gets its own
  revision (D-27).
- Undo of a bulk delete posts the rows back through `/transactions/batch` (new
  ids, as the single undo already does); undo of a bulk change calls `bulk` again,
  once per old value.

**Why.** The owner wants per-account analysis (M17), which is only right when every
row is on the right account; "always the first account" put GoPay spending on the
cash account *(confirmed: FR-6.8, pages.md 3.4)*. Totals on the server follow
`CLAUDE.md`: the web does no money maths *(confirmed rule)*. All or nothing,
because a half-applied change to 30 rows cannot be explained or undone
*(inferred)*.

**Rejected.**
- A `users.default_account_id` column with a foreign key: needs a migration and a
  rebuild of `users` for the `ON DELETE SET NULL`; the settings JSON plus a
  fallback gives the same behaviour *(inferred)*.
- Totals of the loaded page summed in the browser: wrong as soon as there is a
  "Muat lebih", and money maths in the web.
- Skipping the rows that fail in a bulk change: the toast could not say what
  happened, and undo would have to know which rows were skipped.
- A restore endpoint for undo: one more write path; re-posting is what the single
  undo already does.

**Consequence.** Undo of a bulk delete gives the rows new ids, so their old
revisions stay under the old ids. The settings JSON can hold an id of an account
that was deleted; the fallback hides it, nothing cleans it up. Gap U5 is closed:
Riwayat can show all time again.

### D-48 — M17: archive instead of delete, adjustments as one-sided transfers, per-account numbers on the server · accepted · 2026-11-30

**What.**
- An account is **archived** (`accounts.archived_at`, migration 0006) instead of
  deleted: it leaves `GET /accounts` and the pickers, keeps its rows and history,
  and still counts in the net worth. `DELETE` is allowed only for an account with
  no transactions (409 otherwise). The default account skips archived accounts.
- A **balance adjustment** is a transfer with one side empty and
  `source = "adjustment"`: up = money arriving from outside, down = money leaving
  to outside. `POST /accounts/{id}/adjust`, and `PATCH /accounts/{id}` with a
  `balance`, both record such a row; the opening balance no longer moves silently.
  Adjustment rows can be deleted but not edited.
- `GET /accounts/overview` and `GET /accounts/{id}/pattern` return every number of
  pages.md section 4 (in, out, net, share, burn, "habis dalam", trend, saldo per
  day, weekday, day of cycle, top categories, small expenses) computed in
  `services/`. Expenses without an account are returned as `unassigned`, so the
  per-account spending adds up to the period total.
- "Change against the usual" on the account cards waits for M19.

**Why.** Deleting an account set its rows' `account_id` to NULL, which broke the
per-account totals the owner asked for *(confirmed: pages.md 3.5, FR-6.6)*.
Editing a balance moved the opening balance with no trace *(confirmed: FR-6.7)*.
A one-sided transfer reuses the ledger as it is, and every income and expense sum
already leaves transfers out, so an adjustment cannot leak into spending, budgets
or analytics *(inferred)*. The usual (pages.md 5.1) is needed by Beranda, Akun and
Analitik; building it once in M19 avoids two versions *(inferred)*.

**Rejected.**
- An income or expense row with category "Penyesuaian" (as pages.md 3.5 first
  said): every sum in budgets, analytics, digests and alerts would need an
  exception, and one forgotten place gives wrong numbers.
- A new transaction type `adjustment`: a signed amount, or a direction column,
  and a change to the ledger and to every `type` check.
- Blocking new rows on an archived account in the API: undo of a bulk delete
  (D-47) would fail for rows of an account archived in between.

**Consequence.** A transfer with an empty side now means either an adjustment or
a row of an account deleted before M17; `source` tells them apart. The web shows
adjustment rows as "Penyesuaian saldo", not as a transfer between two accounts.

### D-49 — M18: the usual built once, "fixed" = recurring rows, plan numbers on the server · accepted · 2026-11-30

**What.**
- **The usual** (pages.md 5.1) lives in one module, `services/usual.py`: the
  average of the last 3 complete periods before the given one, skipping periods
  before the user's first row, rounded down, with the number of periods used. The
  budget workspace, expected income, the forecast and the emergency fund use it;
  M19 reuses it for comparisons.
- **"Fixed" spending** = rows created from recurring items (`source = "recurring"`);
  every other expense is flexible. There is no "tetap" switch per category.
- **Expected income** is a default plus per-period overrides in
  `users.settings`; unset, it is the usual income. "Belum dialokasikan" =
  expected income − total plan − the goals' need for the period, computed by the
  server.
- "Isi dari rata-rata" and "Salin dari periode lalu" are one server call
  (`POST /budgets/fill`), all or nothing, writing defaults ("seterusnya") or
  overrides ("hanya periode ini") through the existing `set_budget` (D-15).
- The period close is a view (`GET /plan/close`): nothing is stored or locked.

**Why.** The owner answered D7 on 2026-11-30: recurring rows only *(confirmed)*.
The workspace, the forecast and the analysis of M19 all need the same average; two
versions would disagree *(inferred)*. Filling and copying on the server keeps the
web free of money maths and makes "fill all" one change that either happens or
not *(confirmed rule, CLAUDE.md)*.

**Rejected.**
- Building the usual in M19 as D-48 planned: the workspace column and the forecast
  of M18 need it now.
- A per-category "tetap" switch (D7 option B): a new column and setting for a
  distinction the recurring items already make.
- Filling the plan from the browser with one `PUT /budgets` per category: many
  requests, half-done on an error, and the average computed where it should not be.

**Consequence.** Spending the owner pays by hand every month (rent paid manually,
for example) counts as flexible in the forecast unless it is set up as a recurring
item. D-48's "the usual waits for M19" no longer holds; the Akun cards still get
"change against the usual" in M19.

### D-50 — M19: same-day comparison cutoff, D6 unusual/rising thresholds, one insight service · accepted · 2026-11-30

**What.**
- **Same-day comparison cutoff** (`services/usual.py::same_day_cutoff`): when the
  requested period is still running (before its final local day), every comparison
  baseline (`prev`, `avg3`, `avg6`, `last_year`) and the Akun cards' usual delta
  cap each past period at the same elapsed day of the cycle. On or after the final
  day of a cycle, whole periods are compared.
- **Unusual and rising thresholds (D6, confirmed 2026-11-30):**
  - unusual transaction: expense ≥ 3× the exact integer median of its category over
    the last 3 complete periods **and** ≥ Rp100.000 (at most 5 listed; ratio returned
    as integer tenths, e.g. `35` = `3,5×`, no float);
  - rising category: spending to the same day of the cycle ≥ +30% **and** ≥ +Rp100.000
    above the usual to the same day.
- **Savings rate** = `percent(income - expense, income)` when `income > 0`, else
  `null`. A negative net floors the magnitude and keeps the minus sign (same rule
  as `services/money.py::percent`, D-25).
- **One insight service** (`services/insights.py::build_insights`): produces
  factual, non-judgemental Indonesian sentences ordered by priority (warnings →
  unusual → rising → upcoming bills → good news) with a link target and highlight
  token. Consumed by `GET /analytics/insights` (Beranda top 3, Analitik top 8,
  Mobile Insight all), `GET /plan/close` (`highlights`, top 3) and
  `services/digest.py::build_weekly_insight` (Telegram Monday recap).
- **Calendar reference levels** (pages.md 8.4): computed on the server against
  daily budget allowance (or usual daily spend, with relative fallback when neither
  exists), returning `thresholds` and per-day `level` (0–4) so the web does zero
  money maths.

**Why.** Comparing an unfinished month against full past months always reads "down"
*(confirmed: pages.md 5.1)*. The owner confirmed the default D6 thresholds on
2026-11-30 *(confirmed)*. Sharing one insight service guarantees the web, period
close and Telegram bot never disagree *(confirmed: pages.md 5.6)*.

**Rejected.**
- Composing insight sentences or calendar levels in the browser: breaks `CLAUDE.md`
  (all business rules and money maths live in `backend/app/services/`).
- Separate bot insight logic: drifts from Beranda and Analitik.
- Floating-point ratio for unusual transactions: D-25 forbids floats for money
  ratios; integer tenths (`ratio_tenths`) keep formatting exact.

**Consequence.** No schema migration is required for M19. Seasonal markers on the
Tahunan chart (Lebaran 2024–2030, Tahun ajaran baru in Jul, Libur akhir tahun in
Des) live in a small static map in `services/analytics.py` and need one line per
year after 2030.

### D-51 — M20: notifications in SQLite, CSP + hardening defaults · accepted · 2026-11-30

**What.**
- **Notifications** (`notifications` table, migration `0009`): written synchronously in the
  existing event paths (`services/alerts.py`, `services/recurring.py`, `scheduler.py`,
  `bot/dispatcher.py`, `api/goals.py`), served by `GET /notifications` and `POST /notifications/read`,
  rendered in the existing `Sheet` component from a bell icon with an unread badge.
- **Sessions & devices**: `sessions.user_agent` (migration `0009`) records the browser string on
  login; `GET /auth/sessions` lists active sessions without exposing token hashes; `POST /auth/logout-all`
  revokes all other sessions while keeping the current device signed in.
- **Hardening (S5, S7–S11, M4, O2–O4, U1)**:
  - CSP (`default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`,
    Google Fonts allowed) + `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` in
    `main.py` middleware; `/docs`, `/redoc`, `/openapi.json` disabled whenever `PUBLIC_ORIGIN` is set.
  - Non-root `tomo` user in `backend/Dockerfile`; receipt photos deleted from disk when a user is deleted.
  - CSV cells starting with `=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'` (`api/export.py`);
    `GET /export/all` downloads the caller's full JSON data.
  - OCR uploads streamed in 64 KB chunks up to `ocr_max_image_mb` and validated by image magic bytes.
  - Android WebView checks exact `https` + `host == "tomo.sanca.site"`.

**Why.** Closes the remaining production hardening gaps (S5, S7–S11, M4, O2–O4, U1) and finishes
the final planned milestone (pages.md section 11) with minimal new surface area and zero new
dependencies *(confirmed: pages.md 3.8, 3.9, 9, 11)*.

**Rejected.**
- WebSockets or SSE push for notifications: overkill for a family finance app whose events are
  mostly daily/periodic; standard React Query polling/refetch is enough *(inferred)*.
- Separate popover library for the desktop bell: reusing `Sheet` keeps code small and consistent.

**Consequence.** In local development with `PUBLIC_ORIGIN` unset, `/docs` stays open; setting
`PUBLIC_ORIGIN` in production closes `/docs` automatically. Build outputs already tracked in git
(`android/.gradle/`, `graphify-out/`, etc.) are ignored in `.gitignore` and need one `git rm -r --cached`
run by the owner.

### D-52 — Telegram bot daily-driver overhaul: accounts, transfers, in-place edits, split-bill receipts, category remaining budget · accepted · 2026-12-01

**What.**
- **Role focus**: Telegram is strictly for fast recording and recaps. Setup commands (`/siklus` and `/budget <cat> <amount>`) are removed from the bot and stay in web Rencana; `/budget` remains read-only and `/saldo` is added.
- **Accounts, transfers & multi-line**: text input detects active user accounts (plus `cash`/`tunai`/`card`/`qris` aliases), supports account-to-account transfers (`tf`, `topup`, `tarik tunai`, `setor tunai`), and records multi-line messages in one bubble. Every non-transfer confirmation shows the account and offers an inline `💳 Akun` button alongside `✏️ Kategori` and `🗑 Hapus` (with `← Kembali` in pickers).
- **In-place edit & receipt replies** (migration `0010_telegram_message_ids.sql`): `transactions` stores nullable `telegram_message_id` and `bot_message_id`. Editing a Telegram chat message updates/syncs the linked transaction(s) in place with `transaction_revisions` and edits the bot's confirmation bubble instead of creating duplicates. Replying to a receipt confirmation bubble updates that receipt in place.
- **Receipt split bill without item-row bloat**: 1 receipt still creates 1 transaction (avoiding tax/discount/rounding drift across split rows). Captions and replies support split instructions (e.g. `aku ayam + es teh`, `bagi 2`) evaluated from Gemini Vision or stored `receipt.ocr_raw`, plus optional explicit rounding (`buletin 55k` / `55k`). Rounding is never automatic unless explicitly requested.
- **Category remaining budget & real-time alerts**: replaces "Aman jajan Rp.../hari" in Telegram replies, `/budget`, `/bulan`, and morning digest with per-category remaining budget (and total remaining). Budget 80%/100% alerts fire immediately on bot expense creation/edit instead of waiting for the 08:00 job, and the morning scheduler combines all sections into one message (skipping zero-activity mornings with no recurring runs).

**Why.** Daily comfort audit comparing TOMO with Discantus showed Telegram had high friction (could not pick accounts or record transfers, `edited_message` duplicated rows, `"fee"` triggered income, alerts arrived the next morning, and "Aman jajan" felt abstract compared to the category's remaining budget) *(confirmed by owner, 2026-12-01)*.

**Rejected.**
- Splitting every receipt into one `transactions` row per line item (`transaction_items` table): Indonesian receipts carry PB1, service charges, vouchers, and rounding that break per-item sums and clutter Riwayat; storing item summaries in `transaction.note` + raw JSON in `receipts.ocr_raw` gives split-bill accuracy with zero schema bloat *(confirmed by owner)*.
- Auto-rounding split-bill shares to thousands: only round when the user explicitly writes a target amount in the caption or follow-up reply *(confirmed by owner)*.

**Consequence.** One small additive migration (`0010_telegram_message_ids.sql`, two nullable integer columns + indexes). Web endpoints and tests keep their exact contracts while automatically benefiting from the improved parser and categorizer vocabulary.

### D-53 — Web Catat & Akun daily-driver overhaul: unified Cepat + transfer fees, Soft Studio wallet cards, historical period balance, DM Sans money · accepted · 2026-12-01

**What.**
- **Catat**:
  - Four tabs (`Cepat · Form · Struk · Transfer`). `Cepat` unifies single-line and multi-line input in one textarea with compact, non-scrolling editable cards and per-row kebab menus.
  - Text parser (`services/parser.py`) detects transfers (`tf`, `transfer`, `pindah`, `pindahin`, `topup`, `tarik/setor tunai`) plus optional transfer fees (`admin`/`biaya`/`fee` extra on source vs `potong`/`dipotong`/`potongan` deducted from destination). `POST /transactions/transfer` accepts `fee` and `fee_deducted`, writing both the transfer and a linked `"Biaya transfer …"` expense in one commit. Unknown account names in transfer text return a clear `error` in `QuickPreview` instead of silently falling back to an expense.
  - Secondary fields in `Form` / `Struk` / `Transfer` fold behind toggles; the OCR `yakin XX%` confidence badge is removed.
- **Akun (`/akun`)**:
  - Flat 3-type account model stays (`cash`, `bank`, `ewallet`; e.g., Bank Jago pockets are separate flat `bank` accounts).
  - Always live: `/akun` drops both `ContextStrip` and the shared `?periode=` picker (removed from `PERIOD_ROUTES`), opening directly onto a horizontal drag-to-swipe two-tone wallet-card carousel (`Dompet & rekening`) with an empty dashed `+ Tambah akun` card (cocoa hover) on the far right.
  - Each wallet card's header takes its stable `accountSlots` colour from the **Soft Studio** palette (`--chart-1..8`), matching its slice/segment in the charts below. Default account (`default_account_id`) is shown with a star-only badge (`★`) and set from the seamless card/detail kebab (`Jadikan akun utama`, removed from `Pengaturan`). `Hapus akun` is only rendered when the server reports `can_delete: true` (0 transactions on either side).
  - Neutral analytics below the carousel: **`Porsi per akun`** (Donut with `Saldo · Keluar · Masuk` toggle, thin radial separators, live hover center readout) and **`Tren 6 bulan`** (flat stacked bars with `Keluar · Masuk` toggle, thin horizontal separators, Y-axis scale, top-of-bar labels, hover readout). All shares and totals stay server-computed (`balance_share_pct`, `income_share_pct`, `positive_balance_total`, `trend[].income`).
- **Detail Akun (`/akun/:id`)**:
  - Header puts a 44px back button (`←`) directly left of the account name and docks the period picker right beside the notification bell.
  - Historical balance fix: for past periods (`end.date() < today`), `account_overview` and `account_pattern` compute balances using `ledger.account_balances(..., before=end + 1µs)` so later months never leak into earlier periods. `GET /accounts/{id}/pattern` returns `period_balance`, `income`, `expense`, and `can_delete` while keeping `account.balance` live for `Sesuaikan saldo`.
  - Tabs are **`Analisis`** (left, default) and **`Mutasi`** (right, pure transaction list). `Analisis` keeps 3 immediately readable charts: **`Kategori`** (Donut, with `Lainnya` in navbar cocoa `--accent-600`), **`Mingguan`** (clear day-range labels `1–7`, `8–14`, …), and full-width **`Tren 6 bulan`**. Both flow bar charts colour `Masuk` green (`--leaf-500`) and `Keluar` tomato red (`--tomato-500`). The `Saldo` line chart and micro-pattern charts (`Per hari dalam seminggu`, `Per hari siklus`, `Pengeluaran kecil`) are removed from account detail.
- **Typography & palette**:
  - All monetary balances (`stat-value`, `stat-value.hero`, wallet cards, donut center) use **`DM Sans` bold tabular** (`var(--ff-sans)`, `lining-nums tabular-nums`) instead of Fraunces serif; Fraunces stays on page headings (`H1`).
  - `--chart-1..8` updated to the warm-muted **Soft Studio** palette, and `--chart-other` / `--cat-lainnya-*` use navbar/Catat cocoa (`--accent-600` / `--accent-100`).

**Why.** Continuing the Discantus-inspired daily comfort pass *(confirmed by owner, 2026-12-01)*: Catat needed transfer + admin fee support without extra tabs; `/akun` cards felt noisy in a vertical grid with period/global balance confusion; the old rainbow chart palette clashed with TOMO's cream canvas; and the per-account `Saldo` line chart and micro-pattern charts added clutter rather than clear insight.

**Rejected.**
- Nested sub-accounts / pockets schema: adds hierarchy complexity across every picker, transfer, and ledger query for a case flat accounts already cover cleanly *(confirmed: Opsi 1A)*.
- Keeping `ContextStrip` and period picker on `/akun`: global totals duplicate the wallet cards, and browsing past months belongs inside `/akun/:id` *(confirmed)*.
- Keeping the per-account `Saldo` line chart: flat lines with sudden drops looked confusing without full opening-balance history *(confirmed)*.

**Consequence.** No schema migration required. `GET /accounts/overview` and `GET /accounts/{id}/pattern` gain additive fields (`can_delete`, `period_balance`, `income`, `expense`, `income_share_pct`, `balance_share_pct`, `positive_balance_total`, `trend[].income`), all backwards-compatible.

### D-54 — Default category "Lainnya" & Riwayat daily-driver overhaul · accepted · 2026-12-01

**What.**
- **Default category `"Lainnya"`**:
  - `DEFAULT_CATEGORIES` (`backend/app/seed.py`) gains `("Lainnya", "income", "dots")` alongside expense `"Lainnya"`, and migration `0011_income_lainnya_category.sql` backfills it idempotently for existing users.
  - `services/transactions.py::default_category` resolves `null`/omitted `category_id` on `expense` and `income` to the user's `"Lainnya"` category of that type in `POST /transactions`, `POST /transactions/batch`, and `PATCH /transactions/{id}` (without teaching `keyword_rules` on fallback). `categorizer.py` also falls back to income `"Lainnya"` before `"Kiriman"`.
- **Transfer destination editing**: `TransactionUpdate` (`PATCH /transactions/{id}`) accepts `dest_account_id`, validated for ownership, non-equality with `account_id`, and transfer-only usage.
- **Riwayat page (`/riwayat`)**:
  - Drops `ContextStrip` (avoiding conflicting totals alongside `ResultStrip`, matching `/akun`) and docks `PeriodNav` right beside `Export CSV` and the bell.
  - Drops the permanently-reserved empty 320px right panel (`Layout.tsx` `PANEL_ROUTES = ["/"]`) and removes the noisy `Sumber` column and filter from the UI.
  - Clear three-tier hierarchy: Page header → clean 4-cell KPI `ResultStrip` with hairline dividers → unified ledger card (segmented type switch, search `/`, 4 compact filter menus `Kategori / Akun / Tanggal / Nominal`, and a clean 5-column table with natural page scroll).
  - Sticky side detail card opens beside the table only when a row is clicked (with close `×` and `Esc`), reusing `.form-compact` + compact category chips + folded `Catatan`/`Riwayat ubah` + single-row `Simpan` & `Hapus` so the full editor fits inside one desktop viewport height without scrolling.
  - Upgraded `TxTable` & `TxList`: tinted category icon pills, Soft Studio account dots, distinct `⇄` transfer styling, transfer descriptions shown, clean dates (year shown outside current year), note/receipt icons replacing mid-dot text, account badges + sort picker on mobile, `<Tomato />` empty state, and numbered page-based pagination (25 rows/page, replacing infinite "Muat lebih").
  - Polished `TxEditForm` & `BulkBar`: save toast, editable `Ke akun` on transfers, no accidental `— tanpa —` account or `"Tanpa kategori"` bulk option, and type-aware bulk category selection.

**Why.** Leaving transactions without a category produced `"—"` / `"Tanpa kategori"` drift across Riwayat and analytics, while Riwayat had redundant summary strips, a wasted 320px empty column on desktop, flat low-scannability rows, missing mobile account/sort visibility, and silent desktop edits *(confirmed by owner, 2026-12-01)*.

**Rejected.**
- Auto-creating `"Lainnya"` inside `POST /transactions` whenever missing: would silently recreate `"Lainnya"` if a user intentionally deleted it; an idempotent one-time migration + seed keeps deletion respected.
- Keeping a permanent empty 320px panel on desktop Riwayat: forced horizontal scrolling on 1280px screens even while browsing.

**Consequence.** One idempotent data migration (`0011_income_lainnya_category.sql`, adding income `"Lainnya"` for existing users) and one additive optional field `dest_account_id` on `PATCH /transactions/{id}`. Existing `POST /transactions/bulk` `category_id: null` API contract stays intact for backwards compatibility.

### D-55 — Web Rencana daily-driver overhaul: 3 focused desktop tabs, read-only mobile check, 6-column Budget · accepted · 2026-12-01

**What.**
- **Navigation & shell**: Drops `ContextStrip` from Rencana (and from Catat). Desktop reduces from 5 tabs to **3 focused tabs** (`Budget · Tagihan · Target`): `Tutup buku` becomes an on-demand sheet opened from the `Budget` toolbar (with `/rencana/tutup-buku` deep links still opening it directly), and `Perkiraan` moves out of Rencana tabs (to be folded into Analitik).
- **Budget**:
  - Cuts *Sisa aman per hari* (matching D-52 Telegram) and shows a uniform 4-cell hairline KPI bar (*Pemasukan rencana* · *Rencana keluar* · *Belum dialokasikan* · *Terpakai*). The separate lump-sum `"Ubah"` button/sheet on *Pemasukan rencana* is removed — it reads directly from the **Pemasukan** plan rows below (falling back to historical average if unset).
  - Splits the workspace cleanly with **Pemasukan** first, then **Pengeluaran**, both sharing an identical fixed 6-column `<colgroup>` so *Kategori*, *Rencana*, actuals (*Masuk* / *Terpakai*), and *Status* align vertically across both sections. Setting per-category income plans automatically drives `expected_income` (`source: "categories"`) and `unallocated` (also used in `period_close`). Toolbar labels clarify `Susun: Periode ini / Berikutnya` vs `Simpan: Tiap bulan / Bulan ini saja`.
  - *Siklus budget* compacts into a single-line footer inside the Budget card instead of a standalone card.
- **Tagihan**: Desktop 2-column split with portal-rendered kebab `⋯` (avoiding table `overflow-x` clipping). Adds `"interval"` (`interval_days` 1..365 + optional `start_date`, migration `0012_recurring_interval_days.sql`) so irregular cadences like 28-day mobile data plans step accurately (e.g., 1 Des → 29 Des → 26 Jan). `POST /recurring` and `PATCH /recurring/{id}` default omitted/`null` `category_id` to `"Lainnya"`.
- **Target**: Ordered by priority (`Tinggi` → `Sedang` → `Rendah`), stroke icons instead of emojis, uniform 2-cell *Sisa / Target–Estimasi* box per card, one primary `"Tambah tabungan"` CTA, and portal-rendered kebab `⋯`.
- **Mobile (`< 1280px`, `PlanLight`)**: Strictly **read-only** quick check (budget progress, 14-day upcoming bills, priority-sorted goal progress + *"Atur budget, tagihan, dan target lengkapnya di layar lebar."*), removing mobile edit forms and add buttons.

**Why.** Planning is a desktop job while mobile is for quick checks (D-44, confirmed by owner 2026-12-01). The previous 5-tab Rencana had redundant strips, a 9-column horizontal-scrolling Budget table, an abstract *Sisa aman per hari* metric, emoji clutter, no income category planning, and no way to schedule 28-day recurring expenses.

**Rejected.**
- Keeping mobile edit sheets for budget limits, bills, and goals: added form complexity on phone screens for a workflow the owner explicitly does on desktop *(confirmed)*.
- Dropping Rollover: needed for irregular-cadence expenses like 28-day mobile data plans *(confirmed)*.

**Consequence.** One tiny additive migration (`0012_recurring_interval_days.sql`, nullable `interval_days` column). `GET /budgets/workspace` adds backwards-compatible `income_rows` and `income_total`. Existing `/rencana/tutup-buku` notification links keep working by opening the Tutup buku sheet automatically.

### D-56 — Web Analitik & Insight overhaul: 3 focused desktop tabs, lean low-text hierarchy, consistent Donut charts · accepted · 2026-12-02

**What.**
- **Shell & filters**: Removes `ContextStrip`, the confusing `Bandingkan` comparison dropdown (defaulting silently to `avg3`), and permanent date-range inputs from Analitik. `PeriodNav` and the compact `Akun` select dock right in `PageHead` beside the bell, eliminating the extra filter bar on `Ringkasan` and `Kategori` altogether (only `Arus kas & Tahunan` renders the compact `Bulanan | Tahunan` segmented switch + inline year stepper). Strips verbose filler captions, click instructions, and redundant calendar hints for low-text scannability (`deltaShort` displays `+12%` with full wording in tooltip).
- **6 tabs → 3 focused desktop tabs** with proportional charts (`wide`/`full` viewBox + `max-height: 230px`, compact calendar cells, fixed `chartSlices` so a lone `"Lainnya"` category shows its real rupiah amount + `%` instead of `"1 kategori lain"`):
  1. **`Ringkasan` (`/analitik/ringkasan`)**: 4-cell hairline KPI bar → 2-col hero (*Masuk & keluar* proportional flow bar chart defaulting to `Minggu` with `.active` switch + *Sorotan* compact) → 2-col detail (compact *Kalender pengeluaran* + *Pengeluaran per kategori* Donut & conditional *Merchant teratas*) → conditional *Transaksi tidak biasa*.
  2. **`Kategori` (`/analitik/kategori`)**: 2 even-height Donut charts side-by-side (*Sebaran kategori* on left; *Tetap vs fleksibel* on right) → *Matriks kategori × 12 periode* (when ≥ 2 periods exist) → *Tren kategori* (`ValueBars wide` always rendered, showing a clean empty axis & period baseline when a category has no entries yet).
  3. **`Arus kas & Tahunan` (`/analitik/arus-kas`)**: `Bulanan` view shows *Arus kas* (`Bars full tone="flow"`) + *Ringkasan per periode* table. `Tahunan` view shows 4-cell yearly KPI bar → 2-col hero (*12 periode* `Bars wide` + yearly *Per kategori* Donut matching `/akun`). Drops both *Perkiraan 90 hari* (`ForecastChart`) and *Daya tahan saldo* cards from the UI.
- **Removed duplicates & redirects**: Drops the duplicate `Akun` tab (redirects `/analitik/akun` → `/akun`), folds useful `Pola` items into `Ringkasan` (dropping *Per hari dalam seminggu*, *Per hari siklus*, *Belanja kecil*, and *Langganan*; redirects `/analitik/pola` → `/analitik/ringkasan`), folds `Tahunan` into `Arus kas & Tahunan` (redirects `/analitik/tahunan` → `/analitik/arus-kas?tampilan=tahunan`), redirects `/rencana/perkiraan` → `/analitik/arus-kas`, updates `services/insights.py` forecast warning link to `/analitik/arus-kas`, and deletes unused `PlanForecast.tsx` and `ForecastChart.tsx`.
- **Mobile (`InsightLight`, `< 768px`)**: Lean read-only scroll without `ContextStrip` — 4-cell KPI bar → *Sorotan* (only when present) → *Per kategori* Donut → *Kalender pengeluaran*.

**Why.** Analitik had 6 overlapping tabs (an entire duplicate of `/akun`, repeated bar charts, 7 cluttered cards in `Pola`), double KPIs from `ContextStrip`, oversized SVG bar charts, verbose text clutter, and meaningless/questionable *Perkiraan 90 hari* (flat cliff graph) and *Daya tahan saldo* cards *(confirmed by owner, 2026-12-02)*.

**Rejected.**
- Keeping *Perkiraan 90 hari* line chart and *Daya tahan saldo* card: produced flat/cliff graphs and questionable multi-year runway figures from partial history; dedicated Account + Target handles emergency savings cleanly *(confirmed)*.
- Keeping `Bandingkan` dropdown, `Per hari dalam seminggu`, `Per hari siklus`, and `Belanja kecil`: added toolbar confusion and low-value micro-charts *(confirmed)*.

**Consequence.** No schema migration or breaking API change. Backend endpoints (`/analytics/*`, `/plan/forecast`, `/plan/emergency`) stay intact; `services/insights.py` points forecast warnings to `/analitik/arus-kas`.

### D-57 — Pengaturan overhaul & editable category color and symbol · accepted · 2026-12-02

**What.**
- **Admin placement & cleaner Pengaturan layout**: Moves admin **`Kelola user`** out of the left column card into `PageHead` `right`, directly beside the notification bell. Rebalances Pengaturan into a clean 2-column `.settings-grid`: **Kategori** (grouped into **Pengeluaran** and **Pemasukan** in a compact 2-column tile grid) on the left; **Profil & keamanan** (moving the password form into an on-demand `PasswordSheet`), **Telegram**, and **Data & ekspor** stacked on the right.
- **Editable category color & symbol**:
  - Adds nullable `color VARCHAR(24)` on `categories` (`backend/migrations/0013_category_color.sql`), exposed via `CategoryOut`, `TransactionOut.category`, and `GET /budgets/workspace` rows.
  - Stores **Soft Studio design-token keys** (`makan`, `kesehatan`, `jajan`, `transport`, `kuliah`, `income`, `kuota`, `biru`, `ungu`, `hiburan`, `kos`, `lainnya` — adding `--cat-biru-*` and `--cat-ungu-*` in `tokens.css`) instead of raw hex strings, preserving contrast guarantees and the zero-hardcoded-hex rule.
  - Expands `Icon.tsx` with 21 curated stroke symbols (`CATEGORY_ICONS`) plus `users` for admin.
  - `CategorySheet` includes a live badge preview, 12-swatch color picker, and 21-symbol picker; `categoryTone()` respects explicit saved `color` across Riwayat, Catat, Beranda, Rencana, and Pengaturan.

**Why.** The previous Pengaturan had an unbalanced 4-card left column (with permanent password inputs and a standalone admin link card) beside one undifferentiated category list, and users could not customize category colors or icons *(requested by owner, 2026-12-02)*.

**Rejected.**
- Storing arbitrary user-picked `#RRGGBB` hex colors in the database: breaks TOMO's cream-canvas visual harmony and WCAG fg/bg contrast guarantees; curated Soft Studio token keys give 12 pleasant choices with zero contrast bugs.

**Consequence.** One tiny additive migration (`0013_category_color.sql`, nullable `color` column). Existing categories (`color = NULL`) keep their exact previous automatic color mapping.

### D-58 — Web Beranda overhaul: unified header, 4-cell KPI strip, balanced 2×2 grid, no Sisa aman per hari · accepted · 2026-12-02

**What.**
- **Header & KPI consistency**: Aligns desktop Beranda with Riwayat, Rencana, Analitik, and Pengaturan using `<PageHead title="Beranda" period periodAlign="right" />`. Replaces the old serif `Saldo` card and `Sisa aman per hari` / `Perkiraan total akhir periode` card with a clean 4-cell hairline KPI strip (*Saldo total* · *Pemasukan* · *Pengeluaran* · *Selisih*, DM Sans bold tabular with compact `+12%` deltas) directly below `Catat cepat`.
- **Balanced 2×2 grid (`.home-grid`, equal heights)**:
  1. **Budget periode ini**: total `BudgetBar` + top 3 tightest budgeted categories (sorted by `pct` descending), removing *Sisa aman per hari*.
  2. **Pengeluaran per kategori**: `CategoryDonut` (clickable slices → filtered Riwayat, custom category colors/icons).
  3. **Dompet & rekening**: top 4 accounts with Soft Studio color dots + live balance, clickable to `/akun/:id`.
  4. **Target nabung**: top 3 goals sorted by priority (`sortGoalsByPriority`), clickable to `/rencana/target`.
- **Conditional `Sorotan` & tighter `HomePanel`**: Renders `Sorotan` only when actual insights exist (eliminating empty ghost cards). Trims `Terbaru` in `HomePanel` from 8 → 5 rows so the right panel matches the main column's height, and makes every `Mendatang` row clickable to `/rencana/tagihan` or `/rencana/target` with green `+Rp…` for recurring income.
- **Mobile `SummaryStrip`**: Shows DM Sans tabular `Saldo total`, `Pemasukan`, `Pengeluaran`, and optional `BudgetBar` without the *Sisa aman per hari* sentence.

**Why.** Beranda was the last screen still using pre-D-53/D-55 conventions (date-as-H1, serif saldo hero, *Sisa aman per hari*, uncolored account rows, unsorted goals, empty insight ghost card, and an overly tall 8-row right panel) *(confirmed by owner, 2026-12-02)*.

**Rejected.**
- Keeping `Sisa aman per hari` on Beranda after removing it from Telegram (D-52) and Rencana (D-55): contradicted the rest of the app and cluttered the budget card.

**Consequence.** Pure frontend refinement; no backend or schema changes required.

### D-59 — Beranda 3-column portal & 4-card layout: unified Catat Cepat (`BatchAdd`), income category chart, Budget vs Aktual, urgent red bell · accepted · 2026-12-02

**What.**
- **3-column desktop layout (`Layout.tsx`, `Dashboard.tsx`)**: Left navigation sidebar (220 px) · full-width center workspace (`minmax(0, 1fr)`) · sticky right History sidebar (316 px, `.home-rail`, purely showing the 10 latest transactions with Soft Studio account dots and click-to-edit `TxEditSheet`, rendered directly in `Dashboard.tsx` without `createPortal`). On tablet and mobile (`< 1280 px`), the history rail stacks cleanly as a card below the main grid.
- **Exactly 4 cards in 2 layers in the center workspace** (below `PageHead` and the 4-cell KPI strip):
  1. **Layer 1 left — `Catat cepat` (`BatchAdd`)**: Replaces the old single-line `QuickAdd.tsx` with the unified 1-line/multi-line `BatchAdd` engine from `/catat`, plus `Form · Struk · Transfer` shortcuts in the card header.
  2. **Layer 1 right — `Per kategori` Donut**: Toggleable `Pengeluaran | Pemasukan` (`.mini-seg`). `GET /analytics/summary` adds additive `income_per_category: list[CategorySlice]` accumulated in the existing `_window_stats` pass (zero extra SQL queries, server-computed integer percentages).
  3. **Layer 2 left — `Target tabungan`**: Horizontal sunken pill rows (icon, name, `%`, rounded progress bar, compact saved/target, chevron) with a `+ Tambah` link to `/rencana/target`.
  4. **Layer 2 right — `Budget vs Aktual`**: Single-colour semi-circle total budget gauge (`--leaf-500` < 50%, `--honey-500` 50–89%, `--tomato-500` ≥ 90%, displaying only `%` inside the arc + spent/budget below, without status-badge prose) paired with up to 4 top budgeted category lines coloured by each category's own `categoryTone()` token (showing `%` by default and revealing spent/budget amounts on hover/focus; clickable to drill down into `/riwayat`).
- **Alerts moved to urgent red bell (`NotificationBell.tsx`) & clutter cut**: Removes the yellow top alert banner, `Sorotan`, `Dompet & rekening`, `Mendatang`, and `CategoryChips` from Beranda. `NotificationBell` reads `useBudgetAlerts()` directly, turns red (`.bell-btn.urgent`) whenever active budget alerts or unread budget notifications exist, and pins active alerts at the top of the `Pemberitahuan` sheet linking to `/rencana/budget`. Deletes unused `QuickAdd.tsx`, `HomePanel.tsx`, and `CategoryChips.tsx`.

**Why.** The owner requested a crisp 3-bar layout (left nav, center 2×2 4-card portal, right pure-history rail) using the convenient `BatchAdd` engine from Catat (Cepat), removing redundant `Sorotan`/`Dompet` sections and moving urgent budget leak alerts into a red notification bell *(confirmed by owner, 2026-12-02)*.

**Rejected.**
- Keeping `createPortal` / `useLayoutPanel` in `Layout.tsx`: rendering `.home-layout-grid` directly inside `Dashboard.tsx` gives the exact full-bleed 3-column layout with zero portal/context machinery.
- Computing `income_per_category` in the browser from transaction lists: violates `CLAUDE.md` (all money aggregations live in `backend/app/services/`).

**Consequence.** One tiny backwards-compatible additive field `income_per_category` on `GET /analytics/summary` (documented in `docs/api.md`, tested in `test_m19_analytics.py`), zero schema migrations, and net deletion of three obsolete frontend components (`QuickAdd.tsx`, `HomePanel.tsx`, `CategoryChips.tsx`).








