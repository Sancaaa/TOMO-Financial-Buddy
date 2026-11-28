# Roadmap

**Active milestone: M10 — Finish the bot parity work.**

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

## M10 — Finish the bot parity work · active

The bot learns what the web already does for budgets. The code is in the
working tree but not committed.

- [x] `/siklus` — show, set (2–28), reset (1) the cycle start day; listed in `/help`
- [x] `/budget` shows exhaustion day, reserved recurring, projection when there is no budget, unbudgeted spending
- [x] `/bulan` appends the comparison with last month and its driving category
- [x] `set_cycle_start_day` moved into `services/budget.py`, shared by the web endpoint and the bot
- [x] Tests in `backend/tests/test_budget_bot.py`
- [x] Run `pytest -q` in `backend/` — all green (owner, 2026-11-28: 115 passed; 230 warnings, all python-jose's `utcnow()` deprecation)
- [ ] Hand check below (owner)
- [ ] Commit (owner)

**Done when:** with the backend running locally and your chat linked, posting
`/siklus 5` to the local webhook (command in [deploy.md](deploy.md)) makes
"Kelola → Siklus budget" in the web show day 5, `/siklus 1` sets it back, and
`/bulan` ends with a "… dari bulan lalu" line whenever last month had spending.

---

## M11 — Foundation revision · next

Decisions accepted on 2026-11-28: D-25 (BIGINT whole rupiah), D-26, D-27,
D-28, D-29, D-30, D-31, D-32, D-34. **All existing data is discarded** (local
`dev.db`, the old Postgres volume, photos): the owner keeps their own copy and
re-enters it by hand after M12. Each item is a vertical slice that leaves the
app working, in this order (later slices build on the first).

- [ ] SQLite with WAL as the only database; fresh `0001` migration, numbered SQL migrations after it; a fresh migrated database per test (D-28, D-29)
- [ ] Whole-rupiah BIGINT everywhere, amounts 1…10^15; divisions rounded down; one formatter per side; one percentage helper; exact budget status (D-25)
- [ ] Balances computed from transactions; remove `apply_balance` and reconcile; goal progress from its account (D-26)
- [ ] `transaction_revisions` written on every edit and delete, from web and bot (D-27)
- [ ] Cookie sessions, `POST /auth/logout`, revoke on password change and admin reset, Origin check against `PUBLIC_ORIGIN` (+ localhost in dev), CORS removed; remove `python-jose`; `docs/api.md` updated (D-30)
- [ ] One period definition (the budget cycle) for dashboard, analytics, `/bulan`, export (D-32)
- [ ] OCR total rounded to whole rupiah and validated within the bounds, else "not readable" (D-25)

**Done when:** on a fresh local database you add one transaction from the web,
one from the bot and one from a receipt photo, edit one and delete one, and
then: every account balance equals your hand sum, the two old versions are
in `transaction_revisions`, the browser holds a `tomo_session` cookie and no
token in `localStorage`, and `pytest -q` passes.

## M12 — Safe to put back online · after M11

- [ ] Nightly backup of database and photos, copied off the machine; restore drill documented and done once (D-35, gap S3)
- [ ] Upgrade vulnerable dependencies, each one approved by the owner first: `python-multipart` → 0.0.31, FastAPI to a release with starlette ≥ 1.3.1, `react-router(-dom)` via `npm audit fix`; re-run `pip-audit` and `npm audit` until clean or every remaining finding is written down as not applicable (S12; python-jose and ecdsa are already removed in M11 by D-30)
- [ ] Webhook refuses every request when no secret is configured (S1)
- [ ] `/link`: longer code and an attempt limit (S2)
- [ ] Ownership checks for `receipt_id`, `parent_id`, budget `category_id` (S4)
- [ ] CSP and security headers; CORS removed or set to the real origin (S5)
- [ ] Login limit per IP and username, bounded memory (S6)
- [ ] Container runs as a non-root user; photo files deleted with their receipt / user (S7)
- [ ] CSV values escaped against formulas (S8)
- [ ] Upload size enforced while streaming (S9)
- [ ] Bounds on all amounts and strings; `period` validated (M4)
- [ ] `/docs` behind login or disabled in production (S10); Android host check by exact host (S11)
- [ ] `httpx` in `requirements.txt`; complete Vite proxy; Android build output and `graphify-out/` out of git (O2–O4)
- [ ] Caddy on the VPS + Tailscale to the home server (app listens on the Tailscale address only, ACL limits the VPS to the app port), deploy steps in `docs/deploy.md` (D-33)

**Done when:** you restore last night's backup into an empty data directory,
start the app, and the dashboard totals match the live ones; a `curl` to the
webhook without the secret header gets 403; and `https://tomo.sanca.site`
works on a phone through the VPS.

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
