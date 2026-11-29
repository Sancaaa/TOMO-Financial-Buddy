# Roadmap

**Active milestone: M20 — Notifications, Pengaturan and the rest of hardening** (started 2026-11-30 on the owner's "oke, lanjut"). M15–M19 are written and committed; M20 is written and waits for the owner's check; M14 is paused with its code written and its server steps open (below). The order is in [pages.md](pages.md), section 11.

Work only on the active milestone (see `CLAUDE.md`). Past milestones were
reconstructed on 2026-11-28 from the git log, the code and the earlier
Indonesian docs; each ended in something that ran end to end.

---

## Past milestones (reconstructed)

### M1 — Foundation · 2026-07-05
- [x] FastAPI app, PostgreSQL, SQLAlchemy models
- [x] JWT login, first user seeded from env
- [x] CRUD for transactions, categories, accounts; filters and paging
- [x] Account balance adjusted on create / edit / delete
- [x] Default categories (Makan, Jajan, Transport, …) and a "Cash" account
- [x] Docker Compose (api + db)

### M2 — Telegram quick-add · 2026-07-11
- [x] Webhook endpoint with secret header, thin Telegram client
- [x] Indonesian quick-add parser (`15k`, `15rb`, `1,5jt`, `15.000`, income keywords, `kemarin`, `tgl 2`)
- [x] Categorizer with built-in keywords and learning from corrections
- [x] Inline buttons: change category, delete
- [x] `/hariini`, `/minggu`, `/bulan`, `/undo`, `/help`

### M3 — Receipt OCR · 2026-07-11
- [x] Photo storage, `receipts` table with raw OCR output
- [x] Gemini Vision extraction to JSON, fakeable in tests
- [x] Bot: photo → saved transaction with buttons
- [x] Web: upload → draft → confirm

### M4 — Web PWA · 2026-07-13
- [x] Dashboard, history with filters, add (quick / form / receipt), analytics (donut, trend), manage
- [x] Installable PWA, served by FastAPI on the same origin
- [x] Hand-drawn SVG charts

### M4.5 — Warm editorial redesign and desktop layout · 2026-07-19
- [x] Warm-only palette, Playfair Display + DM Sans, grain, decorative tomatoes, polaroid cards
- [x] Desktop sidebar and two-column layout from 1024 px; mobile bottom nav
- [x] `prefers-reduced-motion` respected

### M5 — Budgeting and automation · 2026-07-13 → 07-18
- [x] Category budgets, total budget, per-month overrides
- [x] Progress with ok / warn / over, safe-to-spend, projected exhaustion day
- [x] Alerts at 80% / 100%, once per threshold and period
- [x] Recurring monthly transactions with catch-up
- [x] Daily digest (yesterday's recap), end-of-period review
- [x] `/budget` view and set from the bot; safe-to-spend in every quick-add reply
- [x] CSV export
- [x] Cloudflare Tunnel instead of Caddy; startup guard against default secrets
- [ ] Daily backup verified in Google Drive *(required by the old Phase 5 "done when"; never built — moved to M12)*

### M6 — Extras · 2026-07-18
- [x] Transfers between accounts
- [x] Budget rollover per category
- [x] Saving goals, optionally moving real money into a savings account
- [x] Balance reconciliation from transactions (`opening_balance`)

### M7 — Multi-user and Telegram linking · 2026-07-19
- [x] `user_id` on every table, backfilled to the first user
- [x] Admin role and admin page (create, reset password, admin flag, unlink, delete)
- [x] Self-service `/link <code>` from the web
- [x] Every query scoped by user; ownership checks on referenced accounts and categories

### M8 — Android wrapper and CI/CD · 2026-07-19 → 07-20
- [x] Kotlin WebView app around the web UI, offline error page, pull-to-refresh
- [x] GitHub Actions on a self-hosted runner: run tests, then `deploy.sh`

### M9 — Insight audit, waves 0–4 · 2026-07-22 → 07-23
- [x] Category corrections on the web teach the categorizer (same as the bot)
- [x] Dashboard quick-add shows the result and refreshes safe-to-spend
- [x] Safe-to-spend reserves recurring bills not yet due; unbudgeted spending shown
- [x] Average per day and projected month total even without a budget; per-category exhaustion day
- [x] Read-only budget alerts endpoint and dashboard banner
- [x] Month comparison names the driving category; clickable legends drill into history
- [x] Trend follows the selected month; SVG tooltips
- [x] Calendar heatmap, top merchants from receipts, recurring summary card
- [x] Weekly Telegram insight on Mondays
- [x] Custom budget cycle (start day 1–28), alerts / digest / review follow it
- [x] Per-month budget override in the UI; swipe-to-correct rows on the web
- [x] Vitest for web logic (format, swipe); 115 backend tests

---

## M10 — Finish the bot parity work · done 2026-11-28

The bot learns what the web already does for budgets.

- [x] `/siklus` — show, set (2–28), reset (1) the cycle start day; listed in `/help`
- [x] `/budget` shows exhaustion day, reserved recurring, projection when there is no budget, unbudgeted spending
- [x] `/bulan` appends the comparison with last month and its driving category
- [x] `set_cycle_start_day` moved into `services/budget.py`, shared by the web endpoint and the bot
- [x] Tests in `backend/tests/test_budget_bot.py`
- [x] Run `pytest -q` in `backend/` — all green (owner, 2026-11-28: 115 passed; 230 warnings, all python-jose's `utcnow()` deprecation)
- [x] Hand check below (owner, 2026-11-28)
- [x] Commit (owner, `576ca84`)

**Done when:** with the backend running locally and your chat linked, posting
`/siklus 5` to the local webhook (command in [deploy.md](deploy.md)) makes
"Kelola → Siklus budget" in the web show day 5, `/siklus 1` sets it back, and
`/bulan` ends with a "… dari bulan lalu" line whenever last month had spending.

---

## M11 — Foundation revision · done 2026-11-29

Decisions accepted on 2026-11-28: D-25 (BIGINT whole rupiah), D-26, D-27,
D-28, D-29, D-30, D-31, D-32, D-34. **All existing data is discarded** (local
`dev.db`, the old Postgres volume, photos): the owner keeps their own copy and
re-enters it by hand after M12. Each item is a vertical slice that leaves the
app working, in this order (later slices build on the first).

- [x] SQLite with WAL as the only database; fresh `0001` migration, numbered SQL migrations after it; a fresh migrated database per test (D-28, D-29)
- [x] Whole-rupiah BIGINT everywhere, amounts 1…10^15; divisions rounded down; one formatter per side; one percentage helper; exact budget status (D-25)
- [x] Balances computed from transactions; remove `apply_balance` and reconcile; goal progress from its account (D-26)
- [x] `transaction_revisions` written on every edit and delete, from web and bot (D-27)
- [x] Cookie sessions, `POST /auth/logout`, revoke on password change and admin reset, Origin check against `PUBLIC_ORIGIN` (+ localhost in dev), CORS removed; remove `python-jose`; `docs/api.md` updated (D-30)
- [x] One period definition (the budget cycle) for dashboard, analytics, `/bulan`, export (D-32, D-40)
- [x] OCR total rounded to whole rupiah and validated within the bounds, else "not readable" (D-25)
- [x] Marked complete by the owner on 2026-11-29. The "Done when" hand check below was not re-run when the milestone was closed.

**Done when:** on a fresh local database you add one transaction from the web,
one from the bot and one from a receipt photo, edit one and delete one, and
then: every account balance equals your hand sum, the two old versions are
in `transaction_revisions`, the browser holds a `tomo_session` cookie and no
token in `localStorage`, and `pytest -q` passes.

## M12 — Safe to put back online · closed 2026-11-29, not built

The owner closed this milestone on 2026-11-29 to make room for M13. **None of
its items was done**, and none is ticked. They moved to "Known gaps" in
[architecture.md](architecture.md#planned-and-not-done-formerly-milestone-m12),
unscheduled, with their ids (S1–S12, M4, O2–O4, D-33, D-35) unchanged.
Production stays down and holds no real data until they are picked up again.

---

## M13 — UI redesign (DESIGN.md) · done 2026-11-29

The visual source of truth is [`redesignUI/DESIGN.md`](design-spec.md) (now `docs/design-spec.md`)
(decision D-41). Work goes in the order of its section 0: tokens, then the app
shell, then Beranda on desktop, then Beranda on mobile, then the other pages.
No page other than Beranda is restyled before Beranda is approved.
One API addition: the Catat Cepat preview endpoint (D-42, Stage 2); nothing else changes.

- [x] **Stage 1 — tokens, app shell, navigation.** `web/src/tokens.css`, Fraunces + DM Sans, the real logo from `web/public/brand/`, sidebar / rail / floating pill, one content width for every page, Kelola split into `/rencana` and `/pengaturan` (moved as is, not redesigned). *Written 2026-11-29; ticked after the owner ran `pytest -q`, `npm run typecheck`, `npm run test` and `npm run build` with no failures (owner, 2026-11-29).*
- [x] Stage 2 — Beranda on desktop: Catat Cepat with guess chips, balance and budget cards, right panel (Terbaru, Mendatang), restyled `.btn` / `.card` / `.tx` rows. *Written 2026-11-29 (chips via `POST /transactions/quick/preview`, D-42); ticked after the owner ran `pytest -q`, `npm run typecheck`, `npm run test` and `npm run build` with no failures (owner, 2026-11-29).*
- [x] Stage 3 — Beranda on mobile: summary strip, category chips, "Mendatang" below the list. *Written 2026-11-29; ticked after the owner ran `pytest -q`, `npm run typecheck`, `npm run test` and `npm run build` with no failures (owner, 2026-11-29).*
- [x] Stage 4 — other pages: Riwayat, Catat, Rencana, Analitik, Pengaturan, Login; remove the temporary legacy token names from `tokens.css`; move `colors.ts` to the category palette of DESIGN section 6. *Written 2026-11-29 (confirm + undo for destructive actions: D-43); ticked after the owner ran `pytest -q`, `npm run typecheck`, `npm run test` and `npm run build` with no failures (owner, 2026-11-29).*
- [x] Stage 5 — acceptance checklist of DESIGN section 15, screenshots at 390 / 768 / 1280 / 1536. *Checked 2026-11-29, all nine items pass (table in [design.md](design.md#acceptance-check-designmd-section-15-stage-5)); ticked after the owner ran the backend tests, typecheck, web tests and build with no failures (owner, 2026-11-29).*

**Done when:** every item of the DESIGN.md section 15 checklist is ticked after
looking at the app in a browser at the four widths, and no hex colour is left
outside `tokens.css`.

---

## M14 — Safe to go online (minimal) · paused 2026-11-29

Paused by the owner ("leave it for now, move on") with the code, config and docs
written and committed (`f0c888e`); still open: the owner's checks, the server setup
(Caddy, Tailscale, cron), the first restore drill, and react-router (only v7 clears
its advisories). Real data stays off the server until it is finished.

The first milestone of the "online first" order (pages.md section 11, A12):
what must hold before real data goes back online. The other hardening items
(S5, S7–S11, M4, O2–O4) wait for M20. Ids point to "Known gaps" in
[architecture.md](architecture.md).

- [ ] Webhook refuses every request when no secret is configured (S1) *Written 2026-11-29; waiting for the owner's check.*
- [ ] `/link`: longer code and an attempt limit (S2) *Written 2026-11-29: 10 characters, 5 failures per chat per 15 min; waiting for the owner's check.*
- [ ] Ownership checks for `receipt_id`, `parent_id`, budget `category_id` (S4) *Written 2026-11-29 (422 for a foreign id); waiting for the owner's check.*
- [ ] Login limit per IP and username, bounded memory; the client IP is taken from Caddy's header only when the request comes from the proxy (S6) *Written 2026-11-29 (5 per username, 20 per IP, `--proxy-headers` + `FORWARDED_ALLOW_IPS`); waiting for the owner's check.*
- [ ] Nightly backup of the database and photos, rotation 14 daily + 6 monthly, a backup before every deploy, copied off the machine (D-35, S3) *Written 2026-11-29 (`scripts.backup`, `deploy.sh`, `backup-offsite.sh`); the off-site part needs the server, not run yet.*
- [ ] Restore drill done once and written in [deploy.md](deploy.md) (D-35)
- [ ] Caddy on the VPS + Tailscale to the home server; the app bound to the Tailscale address only (D-33) *Config written 2026-11-29 (`Caddyfile`, `TOMO_BIND`, deploy.md); setting up the machines is the owner's.*
- [ ] Vulnerable dependencies upgraded, **each approved by the owner first** (S12) *2026-11-29: python-multipart → 0.0.31 done (approved). react-router approved, but no 6.x release clears its advisories; only a v7 migration does (owner to decide). FastAPI 0.115.6 → 0.165.0 / starlette 1.10.0 done (approved, D-45); `pip-audit` clean. See architecture.md, S12.*
- [ ] `pytest -q`, `npm run typecheck`, `npm run test`, `npm run build` pass (owner)

**Done when:** last night's backup restored into an empty data directory
gives the same dashboard totals and balances as the live app; a `curl` to the
webhook without the secret header gets 403; `https://tomo.sanca.site` works on
a phone through the VPS; `pip-audit` and `npm audit --omit=dev` are clean or
every remaining finding is written down as not applicable.

---

## M20 — Notifications, Pengaturan and the rest of hardening · active

From [pages.md](pages.md) sections 3.8, 3.9, 9 and 11. Started 2026-11-30 on the owner's "oke, lanjut".

- [ ] Notifications (`0009_notifications_sessions.sql`, `services/notifications.py`, `GET /notifications`, `POST /notifications/read`): written on 80%/100% budget alerts, recurring runs/installment end, weekly insight, period close, Telegram link and goal achieved; bell with unread badge + sheet in the web UI (3.9)
- [ ] Pengaturan: Profil & keamanan (username, role, change password, signed-in devices via `GET /auth/sessions`, "Keluar dari semua perangkat" via `POST /auth/logout-all`), Data & versi (CSV + full JSON export `GET /export/all`) (3.8)
- [ ] CSP & security headers (`Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`) (S5) and `/docs` / `/openapi.json` disabled when `PUBLIC_ORIGIN` is set (S10)
- [ ] Non-root container user (`tomo`) in `backend/Dockerfile` and receipt photo cleanup on user delete (S7)
- [ ] CSV formula escaping (`=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'`) (S8)
- [ ] Streaming upload size limit (64 KB chunks) + image magic-byte validation on `POST /transactions/ocr` (S9)
- [ ] Missing string bounds on `TransactionCreate.raw_input`, `TransactionQuick.text`, password schemas (M4)
- [ ] Android WebView exact `https` + host check (`tomo.sanca.site`) (S11)
- [ ] `httpx` declared in `backend/requirements.txt` (O3), complete Vite dev proxy in `web/vite.config.ts` (O4), `.gitignore` updated for `android/.gradle/`, `android/app/build/`, `android/local.properties`, `graphify-out/` (O2)
- [ ] Bot copy updated from "Kelola" to "Pengaturan" (U1)
- [ ] [api.md](api.md) and [decisions.md](decisions.md) (D-51) updated; tests in `backend/tests/test_m20_hardening.py`
*All items above written on 2026-11-30 (D-51); `test_m20_hardening.py`, `test_migrations.py`, `npm run typecheck`, `npm run test` (139) and `npm run build` pass. Waiting for the owner's check before ticking.*
- [ ] `pytest -q`, `npm run typecheck`, `npm run test`, `npm run build` pass (owner)

**Done when:** a budget alert at 80% appears under the bell and in Telegram (tested); "Keluar dari semua perangkat" ends the other sessions (tested); responses carry a CSP header (tested); an exported description starting with `=` opens as text (tested).

---

## M19 — Analitik and Insight · committed (`5bf345a`), waiting for the owner's check

From [pages.md](pages.md) sections 3.2, 3.5, 3.7, 5, 6.7, 8.4 and 11. Started 2026-11-30 on the owner's confirmation (working tree also carries M18 uncommitted). D6 answered by the owner on 2026-11-30: **unusual ≥ 3× category median & ≥ Rp100 rb; rising ≥ +30% & ≥ +Rp100 rb** (D-50).

- [ ] Same-day-of-cycle comparison cutoff for unfinished periods (`services/usual.py`, 5.1); comparison modes `prev` / `avg3` / `avg6` / `last_year`, free date range (`from` / `to`) and account filter on analytics endpoints
- [ ] Savings rate and net (`services/analytics.py`, 5.2), negative savings rate pinned by test; fixed vs flexible spending (`source = recurring`, 5.4)
- [ ] Trend granularity `day` / `week` / `month` / `year` and single-category trend (`GET /analytics/trend`)
- [ ] Category × period matrix (`GET /analytics/category-matrix`): every cell equals Riwayat's total for that category and period, clickable cells open Riwayat filtered
- [ ] Cashflow and net worth over time (`GET /analytics/cashflow`, 5.3): net, savings rate and computed saldo of non-archived accounts per period
- [ ] Patterns and unusual (`GET /analytics/patterns`, 5.5): weekday, cycle day, small expenses, unusual transactions (D6), rising categories (D6), new subscriptions; calendar redesigned with server-computed absolute rupiah thresholds, today dot and clickable day sheet (8.4)
- [ ] Tahunan (`GET /analytics/year`): 12 cycles, totals, busiest period, seasonal markers (Lebaran, Tahun ajaran baru, Libur akhir tahun), yearly category breakdown
- [ ] Unified insight sentences (`services/insights.py`, `GET /analytics/insights`, 5.6) shared across Beranda (top 3), Analitik (top 8), Mobile Insight (all), Tutup buku highlights (top 3 on `GET /plan/close`) and the Telegram bot's weekly insight
- [ ] Account cards' change against the usual (`GET /accounts/overview`, deferred from M17)
- [ ] Desktop/tablet Analitik 6 tabs (`/analitik/ringkasan`, `/kategori`, `/arus-kas`, `/akun`, `/pola`, `/tahunan`) with shared toolbar; mobile Insight page (`< 768 px`) with low-data states and "Lengkapnya di layar lebar"
- [ ] [api.md](api.md), [decisions.md](decisions.md) (D-50), [architecture.md](architecture.md) and [pages.md](pages.md) updated; tests for same-day cutoff, negative savings rate, matrix = Riwayat, D6 thresholds, shared web/bot insights, ownership checks
*All items above written on 2026-11-30 (D-50): `pytest -q` 411 pass and 1 fails (gap O14, before 07:00 WIB only), `npm run typecheck`, `npm run test` (139) and `npm run build` pass. Waiting for the owner's check before ticking.*
- [ ] `pytest -q`, `npm run typecheck`, `npm run test`, `npm run build` pass (owner)

**Done when:** a matrix cell equals Riwayat's total for that category and period (tested); an unfinished period is compared at the same day of the cycle (tested); the bot's weekly insight and the web show the same sentences (tested); blocks with too few periods show the low-data state.

---

## M18 — Rencana · written 2026-11-30, waiting for the owner's check

From [pages.md](pages.md) sections 3.6, 6 and 11. Started 2026-11-30 on the owner's
"lanjut", with M15–M17 written and waiting for the owner's check. D7 answered by
the owner on 2026-11-30: **"fixed" spending = recurring rows only**. The usual
(pages.md 5.1) is built here, because the workspace, expected income and the
forecast need it; M19 reuses it. Not in M18: the bell (M20), the three highlights
of the period close (5.6, M19), marking accounts as savings for the emergency
fund (all active accounts count).

- [ ] The usual (5.1): average of the last 3 complete periods since the first row, rounded down, with the number of periods used
- [ ] Budget workspace: per expense category usual, previous period, spent, plan, left, status, rollover; "Tanpa budget" and "Dana sisihan & target" rows; this period or the next (6.1)
- [ ] "Isi dari rata-rata" (one row or all) and "Salin dari periode lalu", "seterusnya" or "hanya periode ini" (6.1)
- [ ] Expected income (default and per period; unset = the usual) and "belum dialokasikan" (6.2)
- [ ] Recurring frequency weekly / monthly / yearly and installments with an end, "ke-3 dari 12" and what is still to pay; stops after the last (6.3)
- [ ] Goals: kind (tabungan / dana sisihan), priority, icon, left, need per period, estimated date, deposit history, reserve in sisa aman (6.4)
- [ ] Forecast 90 days and emergency fund (6.5, 6.6)
- [ ] Period close view for the last finished period (6.7, without highlights)
- [ ] Rencana tabs on desktop (`/rencana/budget`, `/tagihan`, `/target`, `/perkiraan`, `/tutup-buku`); Rencana ringan on mobile
- [ ] [api.md](api.md) updated; tests for the usual, need per period, the installment end and the forecast
*All items above written on 2026-11-30 (D-49): `pytest -q` 400 pass and 1 fails (gap O14, before 07:00 WIB only), `npm run typecheck`, `npm run test` (134) and `npm run build` pass for the coordinator; checked by the coordinator in the browser at 1440 and 375 px on a scratch database (the five tabs, a cell edit and its Urungkan, Rencana ringan). Fixed on the way: a goal's pace counted periods before the goal existed; workspace rows now carry `base` and `default` so a cell opens on the typed limit and can always be undone; a category without a plan has `left` / `diff` null instead of "over by its spending"; the tab bar showed a scroll arrow. Waiting for the owner's check before ticking.*
- [ ] `pytest -q`, `npm run typecheck`, `npm run test`, `npm run build` pass (owner)

**Done when:** "Isi dari rata-rata" equals a hand-computed average; a "hanya periode
ini" edit changes only that period; an installment of 12 stops after the 12th
(tested); the forecast's first day below zero matches a hand example (tested);
the close shows the last finished period.

---

## M17 — Akun · written 2026-11-30, waiting for the owner's check

From [pages.md](pages.md) sections 3.5, 4 and 11 (A11: charts and numbers, no
"paling boncos" label). Started 2026-11-30 on the owner's "aman, lanjut", with
M16 written and waiting for its check. "Change against the usual" on the account
cards waits for M19, where the usual (pages.md 5.1) is built once for all pages.

- [ ] Archive an account instead of deleting it: history kept, gone from the pickers, still in the net worth; delete only for an account without rows (FR-6.6)
- [ ] Visible balance adjustment: "Sesuaikan saldo" records an adjustment row that moves the balance but is neither income nor expense (FR-6.7)
- [ ] `GET /accounts/overview`: per account for the period, in, out, net, share, burn, "habis dalam", 6-period trend, saldo per day; per-account spending adds up to the period total (FR-4.16)
- [ ] `GET /accounts/{id}/pattern`: per weekday, per day of the cycle, top categories, small expenses, in / out per week (FR-4.16)
- [ ] Akun page: totals, share-of-spending bars, stacked bars over 6 periods, one card per account sorted by spending (pages.md 3.5)
- [ ] Account page (`/akun/:id`): saldo line, pattern charts, its rows, actions (adjust, archive, catat, transfer, set as default)
- [ ] [api.md](api.md) updated; tests for the sums, archive and adjustment
*All items above written on 2026-11-30 (D-48): `pytest -q` 354 pass and 1 fails (gap O14, before 07:00 WIB only), `npm run typecheck`, `npm run test` (92) and `npm run build` pass for the coordinator; checked by the coordinator in the browser at 1280, 1440 and 375 px on a scratch database (overview sums, account page charts, adjustment row read-only, Riwayat "Penyesuaian" filter). Fixed on the way: the number size `.stat-value.card` collided with the `.card` box and is now `.mid`. Waiting for the owner's check before ticking.*
- [ ] `pytest -q`, `npm run typecheck`, `npm run test`, `npm run build` pass (owner)

**Done when:** the per-account spending adds up to the period total (tested); an
archived account leaves the pickers but keeps its history; an adjustment shows
as its own row and changes the balance but not the period's spending.

---

## M16 — Catat and Riwayat (data quality) · written 2026-11-30, waiting for the owner's check

From [pages.md](pages.md) sections 3.3, 3.4 and 11 (A12). It comes before the
analysis because per-account numbers are only right when every row is on the
right account; Catat banyak is also the way to re-enter old data. Started
2026-11-29 on the owner's "lanjut", with M15 written and waiting for its check.

- [ ] Default account (Pengaturan) used by web quick add **and** the bot when no account is chosen; account chip in Catat Cepat (FR-6.8)
- [ ] Note field on a transaction: Form tab, edit form, search (pages.md 3.4)
- [ ] Riwayat filters: date range, several categories and accounts, amount min–max, source, sort; no period and no range = all time (FR-3.11, closes gap U5)
- [ ] Totals for the filter: masuk, keluar, selisih, computed by the server (FR-3.11)
- [ ] Desktop table with the detail panel: edit form, receipt photo, "Lihat perubahan" (FR-1.7, D-27)
- [ ] Multi-select: change category, change account, delete; one revision per row; one toast with Urungkan (FR-3.12)
- [ ] Catat banyak (desktop): paste lines → preview table → Simpan semua, same parser as quick add (FR-3.13)
- [ ] CSV export follows the current filter
- [ ] [api.md](api.md) updated; tests for the totals, the bulk change and the batch save
*All items above written on 2026-11-30 (D-47): `pytest -q` (324), `npm run typecheck`, `npm run test` (68) and `npm run build` pass for the coordinator. The browser check was not finished (the Playwright tool hung), so nothing has been seen in a browser yet. Waiting for the owner's check before ticking.*
- [ ] `pytest -q`, `npm run typecheck`, `npm run test`, `npm run build` pass (owner)

**Done when:** a quick add with the chip set to GoPay lands on GoPay; Riwayat
filtered by two categories and a range shows totals equal to a hand sum;
changing three rows at once writes three revisions; five pasted lines become
five rows; a receipt row shows its photo.

---

## M15 — Shell and navigation · written 2026-11-29, waiting for the owner's check

From [pages.md](pages.md) section 11 (A12). UI only; no API change. D1 answered
by the owner on 2026-11-29: "the writing" meant the **text layout** (hierarchy and
placement), so the text system of pages.md 8.1 applies as written. Components
arrive with the first page that needs them (data table, tabs, toolbar are not
part of this milestone).

- [ ] Sidebar fixed to the window's left edge, full height; the centred 1440 px box goes (F4, pages.md 8.5)
- [ ] Page types *ringkas* (Beranda, Catat, Akun, Pengaturan, Kelola user) and *kerja* (Riwayat, Rencana, Analitik) with the same left edge (8.5)
- [ ] Navigation: sidebar Beranda, Riwayat, Catat, Akun, Rencana, Analitik; mobile pill Beranda, Riwayat, Catat, Akun, Insight; Rencana in the mobile top bar (2.4)
- [ ] Akun page (`/akun`): the accounts card moved out of Pengaturan, with the total saldo (3.5, first step only)
- [ ] Shared period in the URL (`?periode=`), kept between Beranda, Riwayat, Akun, Rencana, Analitik, with ‹ › in the page title (2.5)
- [ ] Compact context strip on every page except Beranda (full), Pengaturan and Kelola user (2.5)
- [ ] Text system: label, value, at most one caption; three number sizes; the Beranda budget card first (F1, 8.1)
- [ ] Card grid: 12 columns, cards S / M / L, a row shares one height (F2, 8.2)
- [ ] Chart palette: 8 distinct hues, top five + grey "Lainnya", names beside the slices (F3, 8.7)
- [ ] Low-data state: one pattern for a block that needs more periods than exist (8.9)
- [ ] `docs/design-spec.md` sections 4, 5, 8, 11 and 15 updated to match

*All items above written on 2026-11-29 (D-46); `npm run typecheck`, `npm run test` (35) and `npm run build` pass for the coordinator; browser checks at 390 / 768 / 1280 / 1536 done by the agents on a scratch database. Waiting for the owner's check before ticking.*
- [ ] `pytest -q`, `npm run typecheck`, `npm run test`, `npm run build` pass (owner)

**Done when:** at 390 / 768 / 1280 / 1536 px the sidebar touches the window's
left edge, the pill shows the five items, every page has the same left edge,
changing the period on Beranda and opening Riwayat keeps it, and the updated
design-spec.md checklist (section 15) passes.

---

## After the MVP (not scheduled)

Ideas only; none is planned. Each needs its own milestone and decisions.

- CSV import of bank / e-wallet statements — must decide duplicate detection
  before writing code (importing the same file twice must not double count)
- Split bill
- Dark mode (tokens are ready for it, see [design.md](design.md))
- Excel export
- `/cari <keyword>` search in the bot
- Evening reminder when nothing was recorded today
- Voice notes → text → quick-add
- Shortcuts / templates (`kopi` → Rp18.000 Jajan)
- More mascot poses and empty-state illustrations; PNG PWA icons (192, 512, maskable)
- Native file chooser in the Android wrapper so receipt upload works there
  (confirm the bug first, gap M9)
