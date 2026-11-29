# Requirements

The product requirements from the original Indonesian `REQUIREMENTS.md` (July
2026), translated, with a **Status** column checked against the code on
2026-11-28. Requirement ids are kept so older notes and commits still match.

**Users:** originally "one student who is too lazy to record details"; today
the owner and family (D-18).
**Success measure:** recording one transaction takes **< 5 seconds**, and
**≥ 90%** of daily transactions get recorded.

Status: **Built** · **Partial** (what is missing is noted) · **Not built**.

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
| FR-1.7 | Receipt photo is stored and viewable from the transaction detail | Should | Partial — stored and served by `GET /receipts/{id}/image`, but the web never shows it and `TransactionOut` has no `receipt_id` |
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
| FR-3.2 | History: infinite scroll, filters (category, account, date range), search | Must | Partial — "load more" button, filters month / category / search; no account or date-range filter in the UI |
| FR-3.3 | Edit / delete transactions, manage categories and budgets | Must | Built |
| FR-3.4 | Add form + receipt upload | Must | Built |
| FR-3.5 | PWA: installable, home-screen icon, quick-add shortcut | Must | Partial — installable; no manifest shortcut |
| FR-3.6 | Export CSV / Excel per period | Should | Partial — CSV only |
| FR-3.7 | Dark mode | Nice | Not built |
| FR-3.8 | Desktop layout: sidebar + multi-column from 1024 px; mobile keeps the bottom nav | Must | Built |
| FR-3.9 | Editorial visual identity per `docs/design.md` | Must | Built |
| FR-3.10 | Respect `prefers-reduced-motion` | Should | Built |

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

### FR-5 Budgeting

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

### FR-6 Data and accounts

| Id | Requirement | Priority | Status |
|---|---|---|---|
| FR-6.1 | Multiple accounts (cash, bank, GoPay/OVO/DANA); each transaction belongs to one | Should | Built (quick-add and the bot always use the first account) |
| FR-6.2 | Transfers between accounts, not counted as income / expense | Should | Built |
| FR-6.3 | Ready default categories (Makan, Jajan, Transport, Kuota/Pulsa, Kos, Kuliah, Hiburan, Kesehatan, Lainnya; income Kiriman, Beasiswa, Gaji/Freelance) | Must | Built |
| FR-6.4 | Automatic daily backup to the cloud | Must | **Not built** (gap S3; D-35, not scheduled) |
| FR-6.5 | All data exportable at any time | Must | Partial — transactions as CSV; accounts, budgets, goals and photos are not exportable |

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

## Out of scope (on purpose)

- Direct bank API connections.
- Investment / portfolio tracking.
- iOS app; native Android app.
- Social features, heavy gamification.
- ~~Multi-user / sharing~~ — now in scope for the owner and family (D-18).
