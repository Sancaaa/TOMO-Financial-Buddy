# Backend

FastAPI app: REST API, Telegram bot, daily scheduler, receipt OCR, and it
serves the built web app. Python 3.12.

```
app/
  main.py        startup (migrations, seed, security check, scheduler), routers, SPA
  api/           thin endpoints — auth, ownership checks, schemas in/out
  services/      the rules: parser, categorizer, ledger, budget, summary, recurring, alerts, digest, ocr, receipts, storage
  bot/           Telegram dispatcher, reply formatting, HTTP client
  models/        SQLAlchemy tables
  schemas/       Pydantic request / response shapes
  core/          settings, DB engine + session, migration runner, security, clock
  scheduler.py   the daily job
  seed.py        first user + default categories and account
scripts/telegram_admin.py   register / inspect / delete the webhook
migrations/                  numbered SQL files (0001_init.sql = whole schema), applied at startup
tests/                      pytest; every test gets a fresh database built from migrations/
```

- How to run it and the tests: [../docs/deploy.md](../docs/deploy.md)
- Endpoints and bot commands: [../docs/api.md](../docs/api.md)
- How it fits together: [../docs/architecture.md](../docs/architecture.md)
