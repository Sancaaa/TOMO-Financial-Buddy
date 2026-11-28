# Backend

FastAPI app: REST API, Telegram bot, daily scheduler, receipt OCR, and it
serves the built web app. Python 3.12.

```
app/
  main.py        startup (tables, schema_sync, seed, security check, scheduler), routers, SPA
  api/           thin endpoints — auth, ownership checks, schemas in/out
  services/      the rules: parser, categorizer, ledger, budget, summary, recurring, alerts, digest, ocr, receipts, storage
  bot/           Telegram dispatcher, reply formatting, HTTP client
  models/        SQLAlchemy tables
  schemas/       Pydantic request / response shapes
  core/          settings, DB session, security, clock, schema_sync
  scheduler.py   the daily job
  seed.py        first user + default categories and account
scripts/telegram_admin.py   register / inspect / delete the webhook
tests/                      pytest on a temporary SQLite database
```

- How to run it and the tests: [../docs/deploy.md](../docs/deploy.md)
- Endpoints and bot commands: [../docs/api.md](../docs/api.md)
- How it fits together: [../docs/architecture.md](../docs/architecture.md)
