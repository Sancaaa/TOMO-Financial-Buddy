# Deploy and operations

## Where it runs today

**Production is down** (as of 2026-11-28) and holds no real data. Everything
runs **locally** on the development machine until the hosting below (D-33) is set up. The domain `tomo.sanca.site` and the Android app (which has that URL
hard-coded) do not work meanwhile.

## Run it locally

Configuration comes from environment variables; `pydantic-settings` also reads
a `.env` file **from the current directory**. The repo-root `.env` (copied
from `.env.example`, never committed) holds the secrets: initial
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
categories and a "Cash" account; only on an empty database, so after a password
change the `.env` values no longer log in, gap O13). Leave `SCHEDULER_ENABLED`
false unless you want digests sent to Telegram. Every start applies the new
`backend/migrations/*.sql` files (0005–0008 came with M16–M18) to `dev.db`.

**After a new `npm run build` the browser may still show the old app**: the PWA's
service worker serves its cached copy first. Reload twice, or in DevTools →
Application → Service workers press "Unregister" and reload.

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
list lacks `/budgets`, `/goals`, `/recurring`, `/plan`, `/export`, `/admin`, so
those screens (Rencana among them) fail in this mode; use option A for them.

### Option C — the production stack with Docker Compose

```powershell
docker compose up -d --build
```

Builds the web app into the image, starts the API, and publishes it on
`127.0.0.1:8737` only (`TOMO_BIND` changes that, see Hosting). There is no database container: the SQLite file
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

`tests/test_quick_preview.py::test_preview_matches_what_quick_add_saves` fails
when run before 07:00 WIB (gap O14); every other test must pass. Run one pytest
at a time: the tests share `backend/tests/_test.db` (gap O11).

## How production ran (until it went down)

```
GitHub push to main
   └─► .github/workflows/deploy.yml (GitHub-hosted runner, no self-hosted runner)
         job test:   pip install; pytest (backend); npm ci, typecheck, test (web)
         job deploy: (only if test passed) ssh via the VPS (jump host, secrets
                     VPS_HOST/VPS_USER/VPS_SSH_KEY) to the home server
                     (SERVER_HOST/SSH_USER/SSH_KEY) and run
                     `cd ~/TOMO-Financial-Buddy && bash deploy.sh <sha>`
         deploy.sh:  git fetch; checkout <sha>; backup if `api` is running (stops
                     the deploy if it fails); docker compose up -d --build;
                     wait up to 60 s for GET /health on 127.0.0.1:8737

Home server: docker compose (api only, SQLite in the `data` volume)
   └─► cloudflared (Cloudflare Tunnel) ──► Cloudflare edge: HTTPS for tomo.sanca.site
         (both the web app and /telegram/webhook)
```

The workflow file is already written for the D-33 layout (it needs the VPS as
jump host), but nothing has run it since production went down. The tunnel line
above is the old way in; D-33 replaces it (see below).

- Webhook registered once with
  `docker compose exec api python -m scripts.telegram_admin set https://tomo.sanca.site/telegram/webhook`.
- At startup the app applies any new `backend/migrations/*.sql` file (D-29),
  seeds the first user if the database is empty, warns if the first user still
  has the default password, and starts the scheduler.
- `PUBLIC_ORIGIN` must be `https://tomo.sanca.site` in the production `.env`
  (D-30). Without it every `POST`/`PATCH`/`DELETE` from the real site is
  answered 403 "Permintaan ditolak" — the app fails closed, not open. Leave it
  unset locally. The old `JWT_SECRET` and `CORS_ORIGINS` lines in an existing
  `.env` are ignored; delete them.
- No monitoring, no log retention beyond Docker's defaults. Disk
  encryption on the host: unknown.

## Hosting (D-33): Caddy on the VPS, Tailscale to the home server

```
Phone / browser / Telegram ──HTTPS──► VPS: Caddy (auto TLS for tomo.sanca.site)
                                         │  reverse_proxy <home-server>:8737
                                         ▼  Tailscale (one tailnet, no port forwarding)
                                      Home server: API published on its Tailscale IP only
```

The files are in the repo; the machines are **not set up yet** (nothing here has
been run end to end).

| What | Where |
|---|---|
| Caddy template | `Caddyfile` at the repo root |
| Bind address | `TOMO_BIND` in the home server's `.env`; `docker-compose.yml` publishes `${TOMO_BIND}:8737:8000` (default `127.0.0.1`) |
| Real client IP | uvicorn runs with `--proxy-headers`; `FORWARDED_ALLOW_IPS` (default `127.0.0.1`) lists who may set `X-Forwarded-For` |
| One worker | the Dockerfile has no `--workers`; keep it that way |

Setup, in this order:

1. **Tailscale account**: turn on 2FA (the tailnet is the only way to the
   data). Install Tailscale on the VPS and on the home server and log both in.
   Note the home server's Tailscale IP (`tailscale ip -4`) and MagicDNS name,
   and the VPS's Tailscale IP.
2. **ACL** (Tailscale admin console, Access controls): the VPS may reach only
   port 8737 on the home server; the home server may reach the VPS only on
   SSH (for the off-site backup). Tag the machines (`tag:vps`, `tag:home`; add
   both under `tagOwners`), then:

   ```json
   "acls": [
     {"action": "accept", "src": ["tag:vps"],  "dst": ["tag:home:8737"]},
     {"action": "accept", "src": ["tag:home"], "dst": ["tag:vps:22"]},
     {"action": "accept", "src": ["autogroup:member"], "dst": ["tag:home:22"]}
   ]
   ```

   The last line keeps your own SSH access to the home server working; adjust
   it to how you reach the machines.
3. **Home server `.env`**: add

   ```
   TOMO_BIND=100.x.y.z
   FORWARDED_ALLOW_IPS=100.a.b.c
   PUBLIC_ORIGIN=https://tomo.sanca.site
   ```

   (`100.x.y.z` = home server's Tailscale IP, `100.a.b.c` = the VPS's.) Then
   `docker compose up -d`. Check from the VPS: `curl http://<home-server>:8737/health`.
   From any other machine, even on the home LAN, the port must not answer.
4. **VPS Caddy**: install Caddy, copy `Caddyfile` to `/etc/caddy/Caddyfile`,
   replace `HOME-SERVER-MAGICDNS` with the MagicDNS name,
   `sudo systemctl reload caddy`. DNS for `tomo.sanca.site` must point at the
   VPS; ports 80 and 443 open.
5. Register the Telegram webhook again (see above) and test login from a phone.

If the home server proves unreliable, the fallback is to run the app on the VPS
itself (see D-33).

## Restore a transaction

Every edit and delete of a transaction (web, bot, `/undo`) first copies the old
row into `transaction_revisions` (D-27). There is no screen for it yet; restoring
is SQL you run by hand on the database file (`backend/dev.db` locally,
`/data/tomo.db` in production). **Stop the app first, or make a copy of the file**,
and use the `sqlite3` command line (SQLite 3.38 or newer for `json_extract`).

**1. Find the revisions of a transaction** (use the transaction id from the
CSV, the web or a Telegram button, and your own user id):

```sql
SELECT id, action, source, changed_at, old_row
FROM transaction_revisions
WHERE user_id = 1 AND transaction_id = 42
ORDER BY id;
```

`action` is `update` (the row as it was before an edit) or `delete` (the row
that was deleted). `source` is who made the change: `web` or `telegram`.
`old_row` is JSON with every column; read one value with
`json_extract(old_row, '$.amount')`.

**2. Re-insert a deleted row**, with the same id (ids are never reused,
D-36), taking the `id` of the `delete` revision from step 1 (here `7`):

```sql
INSERT INTO transactions
    (id, user_id, amount, type, category_id, account_id, dest_account_id, receipt_id,
     description, note, occurred_at, source, raw_input, created_at)
SELECT
    r.transaction_id, r.user_id,
    json_extract(r.old_row, '$.amount'),
    json_extract(r.old_row, '$.type'),
    (SELECT id FROM categories WHERE id = json_extract(r.old_row, '$.category_id')),
    (SELECT id FROM accounts   WHERE id = json_extract(r.old_row, '$.account_id')),
    (SELECT id FROM accounts   WHERE id = json_extract(r.old_row, '$.dest_account_id')),
    (SELECT id FROM receipts   WHERE id = json_extract(r.old_row, '$.receipt_id')),
    json_extract(r.old_row, '$.description'),
    json_extract(r.old_row, '$.note'),
    replace(substr(json_extract(r.old_row, '$.occurred_at'), 1, 26), 'T', ' '),
    json_extract(r.old_row, '$.source'),
    json_extract(r.old_row, '$.raw_input'),
    replace(substr(json_extract(r.old_row, '$.created_at'), 1, 26), 'T', ' ')
FROM transaction_revisions r
WHERE r.id = 7 AND r.action = 'delete';
```

The four `(SELECT id FROM …)` lines give `NULL` instead of an error when the
account, category or receipt has been deleted since. The two `replace(substr(…))`
lines turn `2026-03-05T10:00:00.000000+00:00` into `2026-03-05 10:00:00.000000`,
the text SQLite stores for a UTC `DATETIME`. The insert fails with "UNIQUE
constraint" if a transaction with that id exists again; check step 1 first.

**3. Undo an edit instead**: the same `old_row`, written back with `UPDATE`
(`id` of the `update` revision, here `7`; do the same for the other columns you
want back):

```sql
UPDATE transactions SET
    amount      = (SELECT json_extract(old_row, '$.amount') FROM transaction_revisions WHERE id = 7),
    category_id = (SELECT c.id FROM transaction_revisions r JOIN categories c
                   ON c.id = json_extract(r.old_row, '$.category_id') WHERE r.id = 7),
    description = (SELECT json_extract(old_row, '$.description') FROM transaction_revisions WHERE id = 7)
WHERE id = 42;
```

Account balances need no extra step: they are computed from the transactions
(D-26), so the restored row counts again as soon as it is inserted. The
revision rows stay; they are history, not a to-do list. (Keeping a record of
the restore itself is not done.)

## Backups and restore (D-35)

`python -m scripts.backup` (run from `backend/`) writes, into `BACKUP_DIR`
(default `/data/backups`, in the `data` volume):

- `tomo-YYYYMMDD-HHMMSS.db`: a consistent copy of the database
  (`sqlite3` online backup, safe while the app runs), checked with
  `PRAGMA integrity_check`;
- `receipts-YYYYMMDD-HHMMSS.tar.gz`: the receipt photos (an empty archive if
  there are none).

Times are UTC. Files get their final name only when complete. Rotation keeps
the newest backup of each of the last 14 days that have a backup, plus the
newest of each of the last 6 months, and deletes the rest (database and photo
archive go together). Each file written or deleted is one log line (name and
size). Any failure gives exit code 1.

**Run it locally on Windows**, from the repo root (it reads the dev database
and writes next to it; `backend/backups/` is ignored by git):

```powershell
cd backend; $env:DATABASE_URL = "sqlite:///./dev.db"; $env:RECEIPTS_DIR = "receipts"; $env:BACKUP_DIR = "backups"; .venv\Scripts\python -m scripts.backup; $LASTEXITCODE
```

Expect two "wrote ..." lines and `0`. The source is only read, so the app may
be running.

**Before every deploy**: `deploy.sh` runs the backup inside the running `api`
container before `docker compose up`. If the backup fails the deploy stops
(exit 1) and nothing is restarted. On a first deploy there is no running
service and the step is skipped with a message.

### Copy off the machine (nightly)

`backup-offsite.sh` (repo root) runs on the **home server's host**: it runs
the backup in the container, copies `/data/backups` out with
`docker compose cp` into `~/tomo-backups`, and `rsync --delete`s that folder
to the VPS over Tailscale, so the VPS keeps the same 14 + 6 set. Tailscale
encrypts the transfer; at rest the copy is only as protected as the VPS disk.
D-35 asks for encryption at rest: not done (use a VPS with disk encryption, or
add it later).

One-time setup:

1. On the VPS, make a user that may write a folder (e.g. user `tomo`, folder
   `/home/tomo/tomo-backups`). Install `rsync` on both machines.
2. On the home server, make a key only for this job and install it on the VPS:

   ```
   ssh-keygen -t ed25519 -f ~/.ssh/tomo-backup -N ""
   ssh-copy-id -i ~/.ssh/tomo-backup.pub tomo@<vps-magicdns>
   ```

   Add to `~/.ssh/config` on the home server so rsync uses that key:

   ```
   Host <vps-magicdns>
       IdentityFile ~/.ssh/tomo-backup
       IdentitiesOnly yes
   ```

3. Try it once by hand:

   ```
   OFFSITE_HOST=<vps-magicdns> OFFSITE_USER=tomo OFFSITE_DIR=/home/tomo/tomo-backups ~/TOMO-Financial-Buddy/backup-offsite.sh
   ```

4. Add it to the crontab of the user that runs Docker (`crontab -e`), every
   night at 03:10:

   ```
   10 3 * * * OFFSITE_HOST=<vps-magicdns> OFFSITE_USER=tomo OFFSITE_DIR=/home/tomo/tomo-backups /home/<user>/TOMO-Financial-Buddy/backup-offsite.sh >> /home/<user>/tomo-backup.log 2>&1
   ```

   Nothing tells you when it fails: look at `tomo-backup.log` and at the newest
   file on the VPS now and then (gap: no alert).

### Restore drill (monthly)

Restore into an **empty scratch folder**, never over the live data.

1. Copy the newest `tomo-*.db` and `receipts-*.tar.gz` (from the VPS or from
   `/data/backups`) into the scratch folder.
2. In the scratch folder, unpack the photos and name the database
   `tomo.db`:

   ```
   tar -xzf receipts-YYYYMMDD-HHMMSS.tar.gz
   ```

   This creates `receipts/`. Rename the `.db` file to `tomo.db`.
3. Start the app against it on another port (local PowerShell example;
   `C:\scratch` is the scratch folder; `SCHEDULER_ENABLED=false` so nothing is
   sent to Telegram):

   ```powershell
   $env:DATABASE_URL = "sqlite:///C:/scratch/tomo.db"; $env:RECEIPTS_DIR = "C:/scratch/receipts"; $env:STATIC_DIR = "web/dist"; $env:SCHEDULER_ENABLED = "false"; backend\.venv\Scripts\python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8738
   ```

4. Open `http://127.0.0.1:8738`, log in, and compare with the live app
   (`:8737`, or production): dashboard totals, account balances, the number of
   transactions this month, and open one receipt photo.
5. Write the date and result in the table below, then delete the scratch folder.

| Date | Backup restored | Result |
|---|---|---|
| — | — | never done |

## Deployment gaps

- Backups exist but no restore has ever been tried (S3); the off-site copy is
  not encrypted at rest and nothing alerts when a backup fails.
- Every push to `main` deploys with downtime (`compose down` first), and the
  startup schema changes run without a backup (O6, D-21).
- Tests run on the host's Python, not inside the image that ships.
- The container runs as root (S7).
- `PUBLIC_ORIGIN` must be set in the production `.env` (see above); forgetting it breaks every write from the site until it is set.
- The webhook accepts unsigned updates if the secret is missing (S1).
- Single worker is required but not enforced (the Dockerfile simply has no
  `--workers`; O5).
- No monitoring or alerting; nobody is told when production goes down.
- Disk encryption of the server unknown.
