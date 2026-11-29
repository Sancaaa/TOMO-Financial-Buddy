# Requirements

The product requirements from the original Indonesian `REQUIREMENTS.md` (July
2026), translated, with a **Status** column checked against the code on
2026-11-28. Requirement ids are kept so older notes and commits still match.

**Revised 2026-11-29** after the owner's review: tracking is good enough, but
analytics and planning were thin, and mobile and desktop have different jobs
(D-44). New rows: FR-3.11–3.14, FR-4.9–4.21, FR-5.12–5.21, FR-6.6–6.8, all of
FR-7, NFR-12. The pages and the definitions behind them are in
[pages.md](pages.md) (a proposal; none of it is scheduled until
[roadmap.md](roadmap.md) names a milestone).

**Users:** originally "one student who is too lazy to record details"; today
the owner and family (D-18).
**Success measure:** recording one transaction takes **< 5 seconds**, and
**≥ 90%** of daily transactions get recorded. From the 2026-11-29 revision
also: once a period ends, the owner can review it and set the next period's
budget on the desktop in **one sitting** (pages.md, Rencana).

**Statuses updated 2026-11-30** for M15–M18. "Built (M16)" means the code is
written and its tests pass; the owner has not checked those milestones by hand
yet ([roadmap.md](roadmap.md)).

Status: **Built** · **Partial** (what is missing is noted) · **Not built**.
**Device** says where a requirement must work: *Bot*, *Mobile* (< 768 px),
*Desktop* (≥ 1280 px), *Web* (both). Requirements written before the revision
have no Device column; they apply wherever they were built.

## Device roles (D-44)

| Channel | Job |
|---|---|
| Telegram bot | Fastest recording, alerts, digests |
| Mobile web | Record, check where you stand, correct, a few insight sentences |
| Desktop web | Planning and analysis workspace: budget table, forecast, period close, category × period tables, drill-down |

Mobile shows a subset of desktop, from the same API; nothing is blocked on
mobile (FR-7).

## Functional requirements

### FR-1 Recording transactions (highest priority)

| Id | Requirement | Priority | Status |
|---|---|---|---|
| FR-1.1 | Quick-add from free text: `makan 15k`, `gojek 24rb`, `dapet 50k dari nyokap` → full transaction (amount, category, type, date = now) | Must | Built |
| FR-1.2 | Parser understands Indonesian formats: `15k`, `15rb`, `15.000`, `1,5jt`, income keywords (`dapet`, `gaji`, `transferan`) | Must | Built |
| FR-1.3 | Auto-categorise from keywords and history; learn from corrections (correct once → next guess right) | Must | Built (bot and web) |
| FR-1.4 | Quick correction: one tap to change category / delete (inline button in Telegram, swipe on the web) | Must | Built |
| FR-1.5 | Receipt OCR: photo of a receipt (Indomaret, Alfamart, GoFood, warung) → merchant, total, date, items → draft to confirm | Must | Built (the bot saves at once, see D-13 / D-31) |
| FR-1.6 | OCR of screenshots: GoPay, OVO, DANA, m-banking → transaction | Must | Built (same prompt; accuracy not measured) |
| FR-1.7 | Receipt photo is stored and viewable from the transaction detail | Should | Built (M16) — the photo shows in Riwayat's detail panel and the edit sheet |
| FR-1.8 | Recurring transactions (rent, subscriptions) recorded every month | Should | Built |
| FR-1.9 | Easy backdating: `kemarin makan 20k`, `tgl 2 bayar kos 800rb` | Should | Built |
| FR-1.10 | Shortcuts: `kopi` → Kopi Rp18.000, Jajan | Nice | Not built |
| FR-1.11 | Voice notes → speech-to-text → parser | Nice | Not built |
| FR-1.12 | CSV import of bank / e-wallet statements | Nice | Not built |

### FR-2 Telegram bot

| Id | Requirement | Priority | Status |
|---|---|---|---|
| FR-2.1 | Any text = quick-add (no command); any photo = OCR | Must | Built |
| FR-2.2 | `/hariini`, `/minggu`, `/bulan` → instant summary | Must | Built |
| FR-2.3 | `/undo` → delete the last transaction | Must | Built |
| FR-2.4 | Daily digest at a configurable hour | Should | Built (hour set by `DIGEST_HOUR`, server-wide; it recaps yesterday) |
| FR-2.5 | Budget in chat: threshold alerts and `/budget` | Must | Built |
| FR-2.6 | Evening reminder when nothing was recorded today | Nice | Not built |
| FR-2.7 | `/cari <keyword>` | Nice | Not built |

### FR-3 Web app

| Id | Requirement | Priority | Status |
|---|---|---|---|
| FR-3.1 | Dashboard for the current month: expense / income totals, budget left, top categories | Must | Built |
| FR-3.2 | History: infinite scroll, filters (category, account, date range), search | Must | Partial — every filter (several categories and accounts, date range, amount, source, search) since M16; a "Muat lebih" button instead of infinite scroll |
| FR-3.3 | Edit / delete transactions, manage categories and budgets | Must | Built |
| FR-3.4 | Add form + receipt upload | Must | Built |
| FR-3.5 | PWA: installable, home-screen icon, quick-add shortcut | Must | Partial — installable; no manifest shortcut |
| FR-3.6 | Export CSV / Excel per period | Should | Partial — CSV only; since M16 it follows the Riwayat filter |
| FR-3.7 | Dark mode | Nice | Not built |
| FR-3.8 | Desktop layout: sidebar + multi-column from 1024 px; mobile keeps the bottom nav | Must | Built |
| FR-3.9 | Editorial visual identity per `docs/design.md` | Must | Built |
| FR-3.10 | Respect `prefers-reduced-motion` | Should | Built |

Added 2026-11-29:

| Id | Requirement | Priority | Device | Status |
|---|---|---|---|---|
| FR-3.11 | History as a table: sortable columns, filters for several categories and accounts, date range, amount range, source; totals in / out for the filter | Must | Desktop | Built (M16) |
| FR-3.12 | Select several transactions and change their category or account, or delete them, at once (with undo) | Should | Desktop | Built (M16) — at most 100 rows at once; undo of a delete gives the rows new ids (D-47) |
| FR-3.13 | Batch entry: paste several quick-add lines, check them in a table, save all | Should | Desktop | Built (M16) — up to 100 lines, desktop only |
| FR-3.14 | In-app notifications (bell): budget alerts, recurring and installments recorded, goal reached, sinking fund due, period ended | Should | Web | Not built (M20) |

### FR-4 Analytics

| Id | Requirement | Priority | Status |
|---|---|---|---|
| FR-4.1 | Donut of spending per category, month selectable | Must | Built (uncategorised spending is missing from the slices, gap M7) |
| FR-4.2 | Monthly trend 6–12 months, expense vs income | Must | Built (1–24 months) |
| FR-4.3 | Budget progress bars per category with status colours | Must | Built |
| FR-4.4 | Automatic comparison: "15% more than last month, mostly Jajan" | Should | Built |
| FR-4.5 | Calendar heatmap | Should | Built |
| FR-4.6 | Average daily spend + month-end projection | Should | Built |
| FR-4.7 | Top merchants / top items from OCR | Nice | Partial — merchants only |
| FR-4.8 | Weekly insight sent to Telegram | Nice | Built (Mondays) |

Added 2026-11-29 (definitions in [pages.md](pages.md), section 5):

| Id | Requirement | Priority | Device | Status |
|---|---|---|---|---|
| FR-4.9 | Compare against the **usual** (average of the last 3 or 6 complete periods), the previous period, or the same period last year; an unfinished period is compared to the same day of the cycle | Must | Web | Partial (M18) — the usual is computed once (`services/usual.py`, D-49) and used by Rencana; the comparisons wait for M19 |
| FR-4.10 | Net (income − expense) and **savings rate** per period, and their trend | Must | Web | Not built |
| FR-4.11 | Net worth (total saldo) over time | Should | Desktop | Not built |
| FR-4.12 | Category × period matrix (12 periods); a cell opens the filtered history | Should | Desktop | Not built |
| FR-4.13 | Trend of one chosen category over periods | Should | Desktop | Not built |
| FR-4.14 | Fixed (recurring) vs flexible spending | Should | Web | Partial (M18) — "fixed" = recurring rows (D7, D-49), used by the forecast; the view waits for M19 |
| FR-4.15 | Unusual transactions and sharply rising categories | Should | Web | Not built |
| FR-4.16 | Per-account analysis as charts and numbers: share, net, burn, trend over 6 periods, pattern (weekday, day of cycle, small expenses); no "worst account" label | Must | Web (pattern on Desktop) | Built (M17) — "change against the usual" on the cards waits for M19 (D-48) |
| FR-4.17 | Spending patterns overall: weekday, day of the cycle, small expenses | Should | Desktop | Partial (M17) — per account only; the overall view waits for M19 |
| FR-4.18 | Yearly view: twelve periods, total per category, most expensive period | Nice | Desktop | Not built |
| FR-4.19 | Free date range and a chosen comparison for every analysis | Should | Desktop | Not built |
| FR-4.20 | Trend by day / week / period / year | Should | Desktop | Not built (periods only) |
| FR-4.21 | Insight sentences from one service, used by Beranda, Analitik, mobile Insight and the bot's weekly insight; each links to its drill-down | Must | Web, Bot | Not built (FR-4.4 and FR-4.8 are separate texts today) |

### FR-5 Budgeting and planning

| Id | Requirement | Priority | Status |
|---|---|---|---|
| FR-5.1 | Monthly budget per category + total (e.g. Makan Rp900rb, total Rp2jt) | Must | Built |
| FR-5.2 | Budgets repeat monthly; override one month without changing the default | Must | Built |
| FR-5.3 | Real-time progress: spent / left / percent; green < 70%, yellow 70–99%, red ≥ 100% | Must | Built |
| FR-5.4 | Safe-to-spend per day, on the dashboard and in every bot quick-add reply | Must | Built (also reserves upcoming recurring bills) |
| FR-5.5 | Telegram alert at 80% and 100%, once per threshold per month | Must | Built |
| FR-5.6 | Custom budget cycle (e.g. from the 5th to the 4th) | Should | Built |
| FR-5.7 | Projection: "at this pace Makan runs out on the 24th" + month-end estimate | Should | Built |
| FR-5.8 | End-of-period review to Telegram | Should | Built |
| FR-5.9 | Optional rollover per category | Nice | Built |
| FR-5.10 | Saving goal: target amount + date, progress | Nice | Built — progress comes from contributions, not from income − expense as first written |
| FR-5.11 | Manage budgets from Telegram: `/budget`, `/budget makan 900rb` | Should | Built |

Added 2026-11-29 (definitions in [pages.md](pages.md), section 6):

| Id | Requirement | Priority | Device | Status |
|---|---|---|---|---|
| FR-5.12 | Budget workspace: one table of every category with usual, previous period, spent, plan (edited in the cell), left, status, rollover; "fill from average", "copy previous period", "from now on / this period only" | Must | Desktop | Built (M18) |
| FR-5.13 | Expected income per period and the amount not yet allocated | Should | Desktop | Built (M18) — unset, the expected income is the usual income |
| FR-5.14 | Recurring items weekly, monthly or yearly | Should | Web | Built (M18) |
| FR-5.15 | Installments: a recurring expense with an end; shows "3 of 12" and the amount still to pay | Should | Web | Built (M18) — stops after the last payment; the bell telling so waits for M20 |
| FR-5.16 | Sinking funds (Lebaran, school fees, insurance): a kind of goal with a date; need per period; optionally held back from the safe amount per day | Should | Web | Built (M18) — the "Pakai dana Lebaran?" question waits for the bell (M20) |
| FR-5.17 | Goals show what is left, the need per period and an estimated date; goals have a priority and an icon | Must | Web | Built (M18) — the pace counts only periods the goal existed in |
| FR-5.18 | Saldo forecast for 90 days from recurring items and the usual flexible spending, with the first day below zero | Should | Desktop (one sentence on Mobile) | Built (M18) |
| FR-5.19 | Emergency fund: how many months of usual spending the saldo covers | Nice | Desktop | Built (M18) — all active accounts count; marking savings accounts is not built |
| FR-5.20 | Period close on the web: plan vs actual, then build the next period's budget | Should | Desktop (three sentences on Mobile) | Partial (M18) — plan vs actual, income, goals and "Susun periode berikutnya"; the three highlights wait for M19, the reminder for M20 |
| FR-5.21 | Bill calendar for the next 30 days (recurring items and installments) | Should | Desktop (next 7 days on Mobile) | Built (M18) |

### FR-6 Data and accounts

| Id | Requirement | Priority | Status |
|---|---|---|---|
| FR-6.1 | Multiple accounts (cash, bank, GoPay/OVO/DANA); each transaction belongs to one | Should | Built — since M16 quick add and the bot use the default account (FR-6.8) |
| FR-6.2 | Transfers between accounts, not counted as income / expense | Should | Built |
| FR-6.3 | Ready default categories (Makan, Jajan, Transport, Kuota/Pulsa, Kos, Kuliah, Hiburan, Kesehatan, Lainnya; income Kiriman, Beasiswa, Gaji/Freelance) | Must | Built |
| FR-6.4 | Automatic daily backup to the cloud | Must | Partial (M14): nightly backup and an off-site copy to the VPS over Tailscale; restore drill not done, no encryption at rest (gaps S3, O10) |
| FR-6.5 | All data exportable at any time | Must | Partial — transactions as CSV; accounts, budgets, goals and photos are not exportable |

Added 2026-11-29:

| Id | Requirement | Priority | Device | Status |
|---|---|---|---|---|
| FR-6.6 | Archive an account instead of deleting it; history kept, hidden from pickers | Should | Web | Built (M17) — delete only for an account without rows |
| FR-6.7 | Adjust a balance with a visible adjustment transaction | Should | Web | Built (M17) — an adjustment is a one-sided transfer, so it never counts as income or expense (D-48) |
| FR-6.8 | A default account for quick add, and the account editable in the quick-add chips | Must | Web, Bot | Built (M16) |

### FR-7 Devices (D-44)

| Id | Requirement | Priority | Status |
|---|---|---|---|
| FR-7.1 | Mobile pages by priority: P0 Catat, Beranda; P1 Riwayat, Akun; P2 Insight, Rencana (light); P3 notifications, Pengaturan | Must | Partial (M15) — the navigation follows the priorities; mobile Insight is still today's Analitik (M19) |
| FR-7.2 | Mobile bottom bar: Beranda, Riwayat, Catat (middle), Akun, Insight; Rencana from Beranda and the top bar | Must | Built (M15) |
| FR-7.3 | Mobile **Insight**: sentence cards, donut, mini trend, calendar; no matrix, no free range | Must | Not built (M19; until then Insight opens today's Analitik) |
| FR-7.4 | Mobile **Rencana ringan**: safe amount, progress per category with a one-limit edit, bills in 7 days, goal deposits, one forecast sentence | Must | Built (M18) |
| FR-7.5 | Desktop work pages (Riwayat, Rencana, Analitik) use the full width right of the sidebar, with tabs that have their own URL | Must | Partial — full-width work pages since M15, Rencana tabs with their own URL since M18; Analitik tabs wait for M19 |
| FR-7.6 | Desktop-only blocks appear on mobile as one line "Lengkapnya di layar lebar"; nothing is blocked | Must | Partial — Rencana ringan says so since M18; Analitik and Insight wait for M19 |
| FR-7.7 | Every block that needs more periods than exist shows a low-data state with a sentence, never an empty chart | Must | Partial — one low-data pattern since M15, used by Akun and Rencana; Analitik waits for M19 |
| FR-7.8 | Tablet (768–1279 px) gets the desktop version with fewer columns | Should | Not built |

## Non-functional requirements

None of these is measured today.

| Id | Requirement | Target |
|---|---|---|
| NFR-1 | Quick-add end to end (send → bot reply) | < 2 s |
| NFR-2 | Receipt OCR end to end | < 10 s |
| NFR-3 | Web dashboard load | < 2 s |
| NFR-4 | Uptime | "Good enough": a few minutes of downtime is fine; Telegram messages can be re-sent |
| NFR-5 | Total running cost (server + domain + LLM) | < Rp150,000 / month |
| NFR-6 | Runs on 1 vCPU / 1–2 GB RAM | Required |
| NFR-7 | Security | HTTPS; bot answers linked chats only; database not public; receipt photos need auth |
| NFR-8 | Privacy | Financial data only on our own server; only receipt photos go to the LLM |
| NFR-9 | Parser accuracy | > 95% amounts right; > 80% categories right after a month of use |
| NFR-10 | OCR total accuracy | > 90% (there is always a correction step) |
| NFR-11 | Maintainability | One `docker compose up -d` to deploy; update = pull + rebuild |
| NFR-12 | Analysis and planning endpoints (matrix, forecast, workspace) on two years of one user's data | < 1 s |

## Out of scope (on purpose)

- Direct bank API connections.
- Investment / portfolio tracking.
- iOS app; native Android app.
- Social features, heavy gamification.
- ~~Multi-user / sharing~~ — now in scope for the owner and family (D-18).
- A combined family view (everyone's spending together) — not now (owner,
  2026-11-29); each user keeps their own data.
- A "what if" simulator — the budget workspace lets you try numbers before
  saving.
