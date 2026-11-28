# Deploy and operations

## Where it runs today

**Production is down** (as of 2026-11-28) and holds no real data. Everything
runs **locally** on the development machine until milestone M12 brings it back
online. The domain `tomo.sanca.site` and the Android app (which has that URL
hard-coded) do not work meanwhile.

## Run it locally

Configuration comes from environment variables; `pydantic-settings` also reads
a `.env` file **from the current directory**. The repo-root `.env` (copied
from `.env.example`, never committed) holds the secrets: JWT secret, initial
user, Telegram token, chat id and webhook secret, Gemini key.

### Option A — backend on a local SQLite file with the built web app (fastest, no Docker)

Run from the repo root so the root `.env` is read. The overrides point the
database and photo folder at local paths (both are ignored by git). The default
`DATABASE_URL` is `sqlite:////data/tomo.db`, the path inside the container, so
outside Docker you must override it as below. If you still have the old
`backend\dev.db` from before M11, delete it first: its tables were made by the
Postgres-era code and the new migration will not touch them (D-28).

```powershell
cd web; npm install; npm run build; cd ..
```

```powershell
$env:DATABASE_URL = "sqlite:///./backend/dev.db"; $env:RECEIPTS_DIR = "backend/receipts"; $env:STATIC_DIR = "web/dist"; $env:SCHEDULER_ENABLED = "false"; backend\.venv\Scripts\python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8737
```

Open `http://127.0.0.1:8737` and log in with `INITIAL_USERNAME` /
`INITIAL_PASSWORD` from `.env` (the first start creates that user, default
categories and a "Cash" account). Leave `SCHEDULER_ENABLED`
false unless you want digests sent to Telegram.

First-time Python setup, if `backend\.venv` does not exist:

```powershell
cd backend; python -m venv .venv; .venv\Scripts\python -m pip install -r requirements.txt pytest httpx
```

### Option B — web dev server with hot reload

Start the backend as in option A but without `STATIC_DIR`, then:

```powershell
cd web; npm run dev
```

Vite serves `http://localhost:5173` and proxies API paths to
`VITE_API_TARGET` (default `http://localhost:8737`). **Known gap O4:** the proxy
list lacks `/budgets`, `/goals`, `/recurring`, `/export`, `/admin`, so those
screens fail in this mode; use option A for them.

### Option C — the production stack with Docker Compose

```powershell
docker compose up -d --build
```

Builds the web app into the image, starts the API, and publishes it on
`127.0.0.1:8737` only. There is no database container: the SQLite file
`/data/tomo.db` and the receipt photos (`/data/receipts`) live together in the
named volume `data`. `compose` sets `DATABASE_URL` itself, so the `.env` value
(if any) does not apply inside the container. After M11 the old `pgdata` and
`receipts` volumes are no longer used; remove them yourself with
`docker volume rm` once you are sure nothing in them is needed (D-28 discards
that data).

### Exercising the bot locally

Telegram cannot reach a laptop, so post an update to the local webhook
yourself; the bot's reply still goes to your real Telegram chat (the token is
in `.env`). Replace `<secret>` with `TELEGRAM_WEBHOOK_SECRET` and `<chat_id>`
with your linked chat id:

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8737/telegram/webhook -ContentType "application/json" -Headers @{ "X-Telegram-Bot-Api-Secret-Token" = "<secret>" } -Body '{"update_id":1,"message":{"message_id":1,"chat":{"id":<chat_id>},"text":"/siklus 5"}}'
```

The response is always `{"ok": true}`; look at Telegram for the reply. To
link a fresh local database to your chat: in the web go to Kelola → Tautkan
Telegram, then post `"text":"/link <code>"` the same way.

### Tests

```powershell
cd backend; .venv\Scripts\python -m pytest -q
```

```powershell
cd web; npm run test; npm run typecheck
```

## How production ran (until it went down)

```
GitHub push to main
   └─► self-hosted runner on the home server (~/project/TOMO-Financial-Buddy)
         1. python3 -m venv venv; pip install -r requirements.txt pytest; pytest
         2. deploy.sh: git pull → docker compose down → docker compose up -d --build

Home server: docker compose (api only, SQLite in the `data` volume), API on 127.0.0.1:8737
   └─► cloudflared (Cloudflare Tunnel) ──► Cloudflare edge: HTTPS for tomo.sanca.site
         (both the web app and /telegram/webhook)
```

- Webhook registered once with
  `docker compose exec api python -m scripts.telegram_admin set https://tomo.sanca.site/telegram/webhook`.
- At startup the app applies any new `backend/migrations/*.sql` file (D-29),
  seeds the first user if the database is empty, refuses to start if
  `JWT_SECRET` is the default while serving the web app, and starts the
  scheduler.
- No backups, no monitoring, no log retention beyond Docker's defaults. Disk
  encryption on the host: unknown.

## Planned (D-33, accepted; built in milestone M12)

```
Phone / browser / Telegram ──HTTPS──► VPS: Caddy (auto TLS for tomo.sanca.site)
                                         │  reverse_proxy <home-server>:8737   (Tailscale address)
                                         ▼  Tailscale (both machines in one tailnet, no port forwarding)
                                      Home server: app bound to its Tailscale address only, data on disk
```

A Caddyfile for this is three lines (`<home-server>` is the server's
Tailscale IP `100.x.y.z` or its MagicDNS name):

```
tomo.sanca.site {
    reverse_proxy <home-server>:8737
}
```

Nothing is set up yet. Open points: the exact Tailscale names, the ACL that
lets the VPS reach only port 8737, and whether the GitHub runner stays on the
home server. If the home server proves unreliable, the fallback is to run the
app on the VPS itself (see D-33).

## Backups and restore

**There are none today**, and no restore has ever been tested (gap S3).
Proposal D-35 (milestone M12): nightly consistent copy of the database plus a
tar of the photos, copied off the machine and encrypted, 14 daily + 6 monthly,
a backup before every deploy, and a monthly restore drill:

1. Copy last night's backup and photos into an empty scratch directory.
2. Start the app against it (option A, with `DATABASE_URL` and
   `RECEIPTS_DIR` pointing there, on another port).
3. Compare the dashboard totals and account balances with the live app.
4. Write the date and result in this file.

| Date | Backup restored | Result |
|---|---|---|
| — | — | never done |

## Deployment gaps

- No backups or restore drill (S3).
- Every push to `main` deploys with downtime (`compose down` first), and the
  startup schema changes run without a backup (O6, D-21).
- Tests run on the host's Python, not inside the image that ships.
- The container runs as root (S7).
- `CORS_ORIGINS` value in production unknown; default is `*` (S5).
- The webhook accepts unsigned updates if the secret is missing (S1).
- Single worker is required but not enforced or written in the Dockerfile
  (O5).
- No monitoring or alerting; nobody is told when production goes down.
- Disk encryption of the server unknown.
