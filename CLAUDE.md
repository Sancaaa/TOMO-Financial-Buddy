# Rules for AI assistants in this repo

TOMO is a family finance tracker: Python 3.12 / FastAPI / SQLAlchemy backend
(`backend/`), React + TypeScript + Vite PWA (`web/`), Kotlin WebView wrapper
(`android/`). Start with [README.md](README.md), then
[docs/roadmap.md](docs/roadmap.md) and [docs/architecture.md](docs/architecture.md).

The owner builds this partly to learn. Every change must be explainable.

## Scope

- Work only on the **active milestone** named at the top of
  [docs/roadmap.md](docs/roadmap.md). No features "while we're at it".
- Found a problem outside the task? Do not fix it. Add it to "Known gaps" in
  [docs/architecture.md](docs/architecture.md) and mention it.
- The owner runs build, test and git commands. Do not commit, push or deploy.
  Say which commands to run and what to look for.

## Dependencies and structure

- Standard library first (`sqlite3`, `secrets`, `hashlib`, `csv`, `decimal`,
  `dataclasses`, `datetime`; in the browser `fetch`, Pointer Events, SVG).
- A new dependency (pip or npm) needs the owner's approval **and** a
  [docs/decisions.md](docs/decisions.md) entry before it is added.
- Keep the existing shape: `api/` (thin endpoints) → `services/` (logic) →
  SQLAlchemy models. Do not add:
  - base classes, `Protocol`s or interfaces with a single implementation;
  - repository / DAO / "manager" layers;
  - `TypeVar` / generic machinery;
  - dependency-injection containers (FastAPI `Depends` for the session and
    the current user is enough);
  - an event bus or signals;
  - a `utils/` or `helpers/` package, or any new package,

  unless there is a real need **now**, explained to the owner first.
- Business rules live in one place, in `backend/app/services/`; the bot and
  the web call them. The web does no money maths beyond formatting.

## Security (never traded away for simplicity)

- **Shell:** never build a command from a string. If a subprocess is ever
  needed, pass a list (`subprocess.run(["cmd", arg], check=True)`), never
  `shell=True`. In shell scripts, quote every variable.
- **Authentication:** every endpoint requires `get_current_user` (put it on the
  router: `dependencies=[Depends(get_current_user)]`). The only public routes
  are:
  - `GET /health`;
  - `POST /auth/login`;
  - `POST /telegram/webhook` (authenticated by its secret header instead);
  - the static web files;
  - FastAPI's `/docs` and `/openapi.json` (gap S10).

  Admin endpoints use `get_admin_user`.
- **Ownership:** every query filters by `user_id`. Every id taken from a
  request (`account_id`, `category_id`, `receipt_id`, `parent_id`, …) is
  checked to belong to the caller before use.
- **Origin check:** every state-changing browser request (`POST`, `PUT`,
  `PATCH`, `DELETE`) must pass the `Origin` check. It is implemented once, as
  the middleware `check_origin` in `backend/app/main.py` (the rule itself is
  `origin_allowed` in `core/security.py`), against `PUBLIC_ORIGIN` (D-30). Only
  `/telegram/webhook` is exempt. Never remove it, never add another exemption,
  and never send a session cookie without it.
- **Input:** validate at the Pydantic schema, with bounds: `gt`, `le`,
  `max_length`, `pattern`.
- **Secrets:** never in code, logs or git. Never log amounts, descriptions,
  tokens or passwords.

## Money

- Never use `float` for money.
- Until M11 lands, amounts are `Decimal` / `NUMERIC(14,2)` (D-01).
- From M11 (D-25), amounts are whole rupiah in `BIGINT`, `1 … 10^15`:
  - rounding happens only at input (half up);
  - every division rounds down.

  Never send an amount above 2^53 − 1 to the web as a JSON number.
- Do not add another rounding rule.
- A change to totals, balances, budgets or rounding needs a test
  (see [docs/principles.md](docs/principles.md), "Testing").

## Docs travel with the code

- An API change (endpoint, request, response, error, bot command) updates
  [docs/api.md](docs/api.md) **in the same commit**.
- A non-trivial design decision gets a [docs/decisions.md](docs/decisions.md)
  entry (What / Why / Rejected / Consequence) **and** a short explanation to
  the owner in the reply. Never invent a reason: mark unconfirmed reasons
  "(inferred)".
- Ticking a roadmap item is part of the change that completes it.

## Language and comments

- Docs, commit messages and new code comments: English.
- Everything users read (web UI, bot replies, CSV headers, error `detail`):
  Indonesian, in the friendly tone of [docs/design.md](docs/design.md).
- Comments explain **why**, not what. Leave existing Indonesian comments alone
  unless you are changing that code.

## After writing code

Explain briefly, in this order:
1. the flow — what happens, from the request or message to the database and
   back;
2. the important decisions and the alternatives you did not take;
3. what the owner should run and check by hand (tests, the milestone's
   "Done when").
