# 🍅 TOMO — a finance buddy

TOMO (友, Japanese for "friend") is a personal finance tracker for a family. It
is built so that **recording a purchase is faster than being too lazy to**:
type `makan 15k` to a Telegram bot, or send a photo of the receipt, and it is
recorded and categorised. A web app (also installable on Android) turns that
into budgets, a daily safe-to-spend and simple insights.

The app talks to people in Indonesian; the code and docs are in English.

## Two goals

1. **Used** — the owner and family record their money with it every day.
2. **Understood** — every part and every decision can be explained. That is
   why the docs record *why*, not only *what* ([decisions](docs/decisions.md)),
   and why the stack stays small and boring ([principles](docs/principles.md)).

## How it works

```
 Telegram bot ─┐
 Web app (PWA) ┼──HTTPS──► one FastAPI process ──► SQLite file (WAL)
 Android app ──┘           ├ REST API + bot logic   └► receipt photos (folder)
 (web wrapper)             ├ daily job (digests, recurring, alerts)
                           └ serves the web app     ──► Gemini (reads receipt photos)
```

All the logic lives in the backend; the bot, the web app and the Android
wrapper are thin clients. Details: [architecture](docs/architecture.md).

## Where each device fits

| Channel | Job |
|---|---|
| **Telegram bot** | The fastest way to record; alerts and digests |
| **Mobile** (phone browser, PWA, Android app) | Record, see where you stand, correct, a few insight sentences |
| **Desktop** (wide browser) | Plan and analyse: budgets, forecasts, period close, tables and drill-down |

The same data and the same server behind all three; the phone shows a lighter
version of the desktop pages, never different numbers (decision D-44).

## Features

What is **built today**. The web is one responsive app, so "Web" means phone
and desktop alike for now.

| Feature | Where | What it does |
|---|---|---|
| Quick-add | Bot, web | `makan 15k`, `kemarin gojek 24rb`, `dapet 50k dari nyokap` → a categorised transaction |
| Learning categories | Bot, web | Correct a category once and similar entries follow |
| Receipt OCR | Bot, web | Photo of a receipt or e-wallet screenshot → transaction (bot) or draft (web) |
| Budgets | Bot, web | Per category and total, monthly overrides, rollover, custom cycle start day |
| Safe-to-spend | Bot, web | "Aman jajan Rp38.000/hari" — what is left per day after upcoming bills |
| Alerts and digests | Bot | Yesterday's recap every morning, 80% / 100% budget alerts, weekly insight, period review |
| Analytics | Web | Category donut, trend, month comparison with the driving category, calendar heatmap, top merchants |
| Accounts | Web | Cash, bank, e-wallet; transfers between them; net worth |
| Recurring | Web | Rent and subscriptions recorded on their day every month |
| Saving goals | Web | Targets with progress, optionally moving real money to a savings account |
| Export | Web | CSV of transactions |
| Family accounts | Web | Each person has their own data; an admin manages users |

**Planned, not built** (proposal in [pages](docs/pages.md), not scheduled):

| Feature | Where | What it will do |
|---|---|---|
| Accounts page | Mobile, desktop | Charts of where the money goes per account, and each account's pattern |
| Insight | Mobile | A few plain sentences: what is above usual, what is unusual, what is due |
| Analysis workspace | Desktop | Compare with the usual, savings rate, net worth over time, category × period table, fixed vs flexible, patterns, a yearly view |
| Planning workspace | Desktop | Budget table filled from your averages, expected income, installments, sinking funds (Lebaran, school fees), a 90-day saldo forecast, period close |
| History table | Desktop | Many filters, totals, change many rows at once, paste many entries at once |

Status of every requirement: [requirements](docs/requirements.md). What is
built, active and next: [roadmap](docs/roadmap.md).

## Documentation

| Document | Read it for |
|---|---|
| [docs/roadmap.md](docs/roadmap.md) | The active milestone, what came before, ideas for later |
| [docs/architecture.md](docs/architecture.md) | Components, flows, data model, security, **known gaps** |
| [docs/api.md](docs/api.md) | Every endpoint and bot command |
| [docs/decisions.md](docs/decisions.md) | Why things are the way they are (D-01 …), and open proposals |
| [docs/principles.md](docs/principles.md) | How we build: YAGNI, stdlib first, testing, git |
| [docs/design.md](docs/design.md) | Colours, type, layout, components |
| [docs/design-spec.md](docs/design-spec.md) | The intended design (the former `redesignUI/DESIGN.md`); wins over design.md |
| [docs/deploy.md](docs/deploy.md) | Running locally, how production ran, backups |
| [docs/requirements.md](docs/requirements.md) | Product requirements and their status |
| [docs/pages.md](docs/pages.md) | Proposal for the rebuild: every page on mobile and desktop, analysis and planning definitions |
| [CLAUDE.md](CLAUDE.md) | Rules for AI assistants working in this repo |

## Run it for development

You need Python 3.12 and Node 20. From the repo root, after copying
`.env.example` to `.env` and filling in the secrets:

```powershell
cd backend; python -m venv .venv; .venv\Scripts\python -m pip install -r requirements.txt pytest httpx; cd ..
```

```powershell
cd web; npm install; npm run build; cd ..
```

```powershell
$env:DATABASE_URL = "sqlite:///./backend/dev.db"; $env:RECEIPTS_DIR = "backend/receipts"; $env:STATIC_DIR = "web/dist"; $env:SCHEDULER_ENABLED = "false"; backend\.venv\Scripts\python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8737
```

Then open `http://127.0.0.1:8737`. Other ways to run it (web dev server,
Docker Compose, testing the bot locally) and the test commands are in
[docs/deploy.md](docs/deploy.md).

## Repository layout

```
backend/   FastAPI app (api/, services/, bot/, models/, schemas/, core/), tests/, scripts/
web/       React + Vite PWA
android/   Kotlin WebView wrapper around the web app
docs/      Everything in the table above
refWeb/    The visual reference page the design started from
stitch/    UI screenshots (not committed) and notes
```
