# Principles

How we build TOMO. The goal is software that is **used** (by the owner and
family, every day) and **understood** (every part can be explained). When two
rules conflict, the one higher in this file wins — except security, which is
never traded away.

## Building

- **YAGNI — you aren't gonna need it.** Build for the problem in front of us,
  not for a future that may not come. No setting, table, endpoint or
  abstraction "for later".
- **KISS — keep it simple.** The simplest thing that works and can be
  explained in two sentences. Plain functions before classes, one module
  before a package.
- **Rule of three.** Duplicate once, duplicate twice; abstract on the third
  copy, when the shape of the shared part is clear.
- **Standard library first.** Python's `sqlite3`, `secrets`, `hashlib`,
  `csv`, `datetime`, `decimal`, `dataclasses`; the browser's `fetch` and
  Pointer Events. A new dependency needs the owner's approval and an entry in
  [decisions.md](decisions.md).
- **Boring technology.** Prefer tools that are old, documented and widely
  understood over new and clever ones.
- **Make it work → make it right → make it fast.** In that order. Measure
  before optimising; at family scale almost nothing needs it.
- **Security is not covered by YAGNI.** Authentication on every endpoint,
  ownership checks, input bounds, secrets out of git, backups — these are
  built now, even when "nobody would do that".
- **One rule, one place.** Parsing, categorising, money maths and period
  boundaries live in `backend/app/services/`; the bot and the web call them,
  they do not re-implement them.

## Things to avoid

- Layers for their own sake (handler → service → repository → DAO), interfaces
  or base classes with one implementation, dependency-injection containers,
  event buses, plugin systems.
- A `utils/` or `helpers/` package; put a function next to the code that uses
  it, or in the service it belongs to.
- Generic "manager" classes, metaclasses, decorators that hide control flow.
- Building shell commands from strings. If a command is ever needed, pass the
  arguments as a list (`subprocess.run([...], check=True)`), never `shell=True`.
- Floats for money; rounding in more than one place (see D-01 / D-25).
- Catching every exception except at a job or request boundary, and then
  always `log.exception(...)`.
- Logging amounts, descriptions, tokens or passwords.
- Fixing unrelated things "while we're at it" — write them in the known gaps
  instead.

## Code style

**Python (backend)**
- PEP 8, type hints on every function signature, `X | None` instead of
  `Optional[X]`.
- Endpoints are plain `def` (synchronous); they stay thin: parse input, check
  ownership, call a service, return a schema.
- Request/response shapes are Pydantic models in `schemas/`; validate bounds
  there (`Field(gt=0, le=…)`, `max_length`).
- Database access with SQLAlchemy 2.0 `select()`; parameters only, never
  string-built SQL.
- Service results are `@dataclass`es; services take a `Session` and a
  `user_id` explicitly.
- Names say what a thing is (`spent_by_category`, not `data`). Small
  functions; early returns.
- Comments explain **why**, not what. New comments in English (D-23).

**TypeScript (web)**
- Function components and hooks; server state through TanStack Query hooks in
  `src/lib/queries.ts`; no global state library.
- All API calls go through `src/lib/api.ts` with relative paths.
- Styling only through the tokens and classes in `src/styles.css`; no inline
  colours, no CSS framework.
- `npm run typecheck` must be clean.

## Testing

Test only logic that is **easy to get wrong and costly when wrong**. No
coverage target. Tools: `pytest` with FastAPI's `TestClient` (backend), Vitest
(web, pure logic only). Every backend test starts on a fresh SQLite database
built by running `backend/migrations/` (D-28, D-29), the same files production uses. Screens and gestures are checked by hand, end to end,
following each milestone's "Done when".

Calculations that must have tests, and where they stand today:

| Calculation | Tested today? | Where |
|---|---|---|
| Period totals and trend (income / expense, transfers excluded) | Yes | `test_analytics.py`, `test_api.py::test_month_window_consistent_history_vs_analytics` |
| Period bounds (budget cycle) used everywhere (D-32): `period_bounds` / `current_period` / `prev_period` with day 1 and day 5, year wrap, today before the cycle day; one set of expenses either side of the boundary lands in the same cycle in analytics, history, CSV export, comparison, trend, heatmap, top merchants, budget overview and `/bulan`; bad label is 422 | Yes | `test_period.py`, `test_budget.py`, `test_analytics.py`, `test_api.py::test_month_window_consistent_history_vs_analytics`; web `format.test.ts` (period label) |
| Account balances, computed from transactions (create / edit / delete, transfers, balance re-baseline, deleted account, bot undo, recurring, goals linked to an account, migration 0002) | Yes | `test_api.py`, `test_phase6.py`, `test_ocr_account.py`, `test_bot.py`, `test_recurring.py`, `test_migrations.py` |
| Budgets: effective budget, derived total, status (exact at 70% / 100%), rollover, overrides, safe-to-spend rounded down with reserved recurring, projections, custom cycle bounds | Yes | `test_budget.py`, `test_phase6.py` |
| Budget alerts fire once per threshold | Yes | `test_budget.py` |
| Quick-add amount parsing (suffixes, separators, `kg`, backdating, half-up rounding, bounds) | Yes | `test_parser.py` |
| Saving goal contributions and withdrawals | Yes | `test_phase6.py` |
| Recurring catch-up | Yes | `test_recurring.py` |
| User isolation | Yes | `test_multiuser.py` |
| Rounding and bounds: whole rupiah, half-up input, floor on division and percentages, API rejects 0 / above 10^15 / non-integers, OCR total checked | Yes | `test_money.py`, `test_parser.py`, `test_api.py`, `test_ocr.py`, `test_receipts_api.py`, `test_bot.py`, `test_budget.py`; web `format.test.ts` |
| Sessions and Origin check (D-30): cookie flags, only the hash stored, expiry, logout, revoke on password change / admin reset / user delete, 403 for a missing, `null` or foreign Origin, webhook exempt, no CORS headers | Yes | `test_sessions.py` |
| **Currency conversion** | Not applicable — single currency, none exists |
| **Import deduplication** | Not applicable — no import exists; required before any import is built |
| Migrations: applied once, atomic, models match the SQL, SQLite pragmas | Yes | `test_migrations.py` |
| Transaction revisions (D-27): old row kept on web edit / delete and on bot `sc:`, `del:`, `/undo`; none for a no-op edit or a rejected one; survives the delete, goes with its user, rolls back with a failed change; the documented restore SQL works | Yes | `test_revisions.py`, `test_bot.py` |
| **Concurrent balance updates** | **No** (gap M1) |

Run them:

```powershell
cd backend; .venv\Scripts\python -m pytest -q
```

```powershell
cd web; npm run test; npm run typecheck
```

## Git

- `main` always builds and its tests pass — every push to `main` deploys
  (D-21).
- One commit = one change: a feature slice, a fix, or a docs update — not a
  mix.
- Short, imperative English messages: `Add /siklus command to the bot`,
  `Fix CSV formula escaping`. A body only when the why is not obvious.
- An API change updates `docs/api.md` in the same commit; a design decision
  adds a `docs/decisions.md` entry in the same commit.
- Never commit `.env`, databases, receipt photos, build output.
