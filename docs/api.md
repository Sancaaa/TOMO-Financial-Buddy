# API

Every HTTP endpoint and every Telegram message the backend handles, **as it
exists in the code**. Change this file in the same commit as any API change
(see `CLAUDE.md`). FastAPI also serves a generated reference at `/docs`.

## Conventions

- **Base URL**: same origin as the web app (`https://tomo.sanca.site` when
  production is up; `http://127.0.0.1:8737` locally).
- **Auth** (D-30): `POST /auth/login` sets the cookie `tomo_session`
  (`HttpOnly; Secure; SameSite=Lax; Path=/`, 30 days); the browser sends it
  back by itself. There is no `Authorization` header and no token in any
  response body. Every endpoint needs a valid session except the ones marked
  **public**. A missing, unknown, expired or logged-out cookie →
  `401 {"detail": "Kredensial tidak valid"}`.
- **Origin check** (D-30): every `POST`, `PUT`, `PATCH` and `DELETE` must carry
  an `Origin` header equal to `PUBLIC_ORIGIN` (`https://tomo.sanca.site` in
  production). When `PUBLIC_ORIGIN` is empty (local development),
  `http://localhost:<port>` and `http://127.0.0.1:<port>` are accepted
  instead. A missing, `null` or other origin →
  `403 {"detail": "Permintaan ditolak: asal permintaan tidak dikenal."}`
  before the endpoint runs. Browsers always send `Origin` on these methods; a
  script (`curl`) must add it. `GET` is not checked. `POST /telegram/webhook` is
  exempt (it has its own secret header). There is **no CORS**: no
  `Access-Control-*` header is ever sent, because the web app is same-origin.
- **Ownership**: a row that belongs to another user behaves exactly like a
  missing row (404 or 422 "… tidak ditemukan").
- **Money** (D-25): every amount is **whole rupiah, a JSON integer**, on input
  and on output (`"amount": 15000`, never `"15000.00"`). Input must be an
  integer: `1.5`, `"15000"` and `true` are rejected with 422. Bounds:
  - transaction, transfer and recurring `amount`; budget `amount`; category
    `monthly_budget`; goal `target_amount`: `1 … 10^15` (Rp1 quadrillion);
  - account `balance` and goal `contribute` amount: `-10^15 … 10^15`
    (a balance may be negative);
  - `0` and anything outside the range → 422.

  Divisions the server does (safe-to-spend, averages, projections, every
  percentage) are rounded **down** to whole numbers. The web client does no
  money maths beyond formatting.
- **Dates**: `occurred_at` is ISO 8601 with offset. `month` and `period`
  query parameters are `YYYY-MM` (anything else, such as `2026-13`, is a 422).
  Period boundaries use the server's local offset (`TZ_OFFSET_HOURS`).
- **Period (D-32, D-40)**: a label `YYYY-MM` means *the budget cycle that
  starts in that month*. With cycle day 5, `2026-10` is 5 Oct 00:00 to 4 Nov
  23:59:59 local. With day 1 (the default) it is the calendar month. Every
  endpoint that takes `month` or `period` (`/transactions`, `/export`,
  `/analytics/*`, `/budgets*`) uses this same window, and when it is omitted it
  means the cycle that holds today. Responses that cover a period carry
  `start` and `end`: local dates `YYYY-MM-DD`, `end` is the last day included.
- **Errors**: `{"detail": "<Indonesian message>"}`; validation errors are
  FastAPI's standard `422 {"detail": [{"loc": …, "msg": …}]}`.
- **Messages** in `detail` are user-facing Indonesian text; clients show them
  as is.

## Meta

| Method | Path | Auth | Response |
|---|---|---|---|
| GET | `/health` | public | `{"status": "ok"}` |
| GET | `/docs`, `/redoc`, `/openapi.json` | public (dev only) | FastAPI's generated docs; disabled when `PUBLIC_ORIGIN` is set (M20, S10) |
| GET | any other path | public | The PWA (`index.html` fallback) when `STATIC_DIR` is set; otherwise 404 |

## Auth — `/auth`

| Method | Path | Request | Response | Errors |
|---|---|---|---|---|
| POST | `/auth/login` (**public**) | Form fields `username`, `password` (`application/x-www-form-urlencoded`) | 204, no body; `Set-Cookie: tomo_session=…` (30 days, fixed, not extended by use) | 401 wrong credentials · 429 "Terlalu banyak percobaan gagal. Coba lagi beberapa menit." after 5 failures for that username, or 20 from that client IP, within 5 min — even with the right password (M14, S6; in memory, at most 10,000 usernames and 10,000 IPs, cleared by a restart; behind Caddy the IP comes from `X-Forwarded-For`, trusted only from `FORWARDED_ALLOW_IPS`) · 422 missing field · 403 Origin |
| POST | `/auth/logout` | — | 204; this session is deleted and the cookie cleared | 401 no valid session |
| GET | `/auth/sessions` | — | `[{"id" (12-char hash prefix),"created_at","expires_at","user_agent","current" (bool)}]` newest first, active sessions only (M20, pages.md 3.8) | 401 |
| POST | `/auth/logout-all` | — | 204; deletes every **other** session of the caller, keeping this device signed in (M20) | 401 |
| POST | `/auth/change-password` | `{"old_password", "new_password" (≥8)}` | 204; every **other** session of this user is deleted, this one stays | 400 old password wrong · 422 too short |
| GET | `/auth/me` | — | `{"id", "username", "is_admin", "telegram_chat_id", "default_account_id"}` — the web calls it on start to learn whether a session exists. `default_account_id` is the **resolved** default account (what quick add would use: the chosen one, else the first account, else `null`) (M16) | — |
| POST | `/auth/telegram/link-code` | — | `{"code": "K7MPQ2XRTA", "expires_at": ISO}` — 10 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no 0/O/1/I/L), valid 15 min, replaces any previous code (M14, S2) | — |
| POST | `/auth/telegram/unlink` | — | 204; clears this user's chat | — |

## Transactions — `/transactions`

`TransactionOut`:
```json
{"id": 1, "amount": 15000, "type": "expense", "category_id": 3, "account_id": 1,
 "description": "makan", "occurred_at": "2026-07-23T12:00:00+08:00", "source": "web",
 "created_at": "…", "dest_account_id": null, "receipt_id": null, "note": null,
 "category": {CategoryOut} | null, "account": {AccountBrief} | null, "dest_account": {AccountBrief} | null}
```
`AccountBrief` is `{"id", "name", "type"}` (no balance).
```json
```

| Method | Path | Request | Response | Errors / notes |
|---|---|---|---|---|
| GET | `/transactions` | Query (all optional, combined with AND): `month` (a cycle label, D-32) · `from` / `to` (`YYYY-MM-DD`, inclusive local days, either may be given alone) · `category_id` and `account_id` (repeatable, e.g. `?category_id=1&category_id=4`, at most 50 each; `account_id` matches the row's account **or** its destination account, so a transfer into GoPay shows under GoPay) · `type` · `source` (repeatable: `web`, `telegram`, `ocr`, `recurring`, `import`, `adjustment`) · `amount_min` / `amount_max` (1…10^15) · `q` (description **or note** contains, case-insensitive) · `sort` (`date_desc` default, `date_asc`, `amount_desc`, `amount_asc`; ties: newest first) · `limit` 1–200 (default 50), `offset` ≥0. No `month` and no `from`/`to` means all time | `{"items": [TransactionOut], "total", "limit", "offset", "total_in", "total_out", "net"}`. `total` and the three sums cover **every** row the filter matches, not just the page: `total_in` is the sum of income rows, `total_out` of expense rows, transfers are in neither, `net = total_in - total_out`. All integer rupiah | 422 bad `month` · 422 "Pilih periode atau rentang tanggal, salah satu saja" (`month` with `from`/`to`) · 422 "Tanggal awal harus sebelum tanggal akhir" · 422 `amount_min` above `amount_max`, an unknown `sort`/`source`, or more than 50 ids. The filter rules live in `services/transactions.py` and are shared with `/export` |
| POST | `/transactions` | `{"amount" (1…10^15), "type" (expense\|income\|transfer, default expense), "category_id"?, "account_id"?, "dest_account_id"?, "description"? (≤255), "note"? (≤2000), "occurred_at"? (default now), "source"? (web\|telegram\|ocr\|recurring\|import\|adjustment, default "web"), "raw_input"?, "receipt_id"?}` | 201 `TransactionOut`; an omitted or `null` `category_id` on `expense` or `income` defaults to the user's `"Lainnya"` category of that type; the account balances follow because they are computed (D-26) | 422 account / destination / category not yours · 422 "Struk tidak ditemukan" when `receipt_id` is not yours (M14, S4) · 422 unknown `source` (M16; closes gap M4) · 422 "Penyesuaian saldo harus berupa transfer dengan satu akun saja" (`source: "adjustment"` on anything but a transfer with exactly one of `account_id` / `dest_account_id`; only undo of a deleted adjustment needs it, M17) |
| POST | `/transactions/quick` | `{"text": "makan 15k", "account_id"?}` | 201 `TransactionOut`; parsed by the same parser as the bot (including transfers like `tf bca qris 200k` / `pindahin bca ke qris 200k admin 5k` / `potong 5k`), category guessed, saved to `account_id` if given, else the account named in `text`, else the default account, `source` "web" | 422 "Nominal tidak terbaca…" · 422 unknown transfer account · 422 "Akun tidak ditemukan" (`account_id` not yours) |
| POST | `/transactions/quick/preview` | `{"text" (0–255 characters), "account_id"?}` | 200 `{"readable": true, "amount", "type" (expense\|income\|transfer), "description", "occurred_at", "category": CategoryOut\|null, "account": AccountBrief\|null, "dest_account": AccountBrief\|null, "fee": int, "fee_deducted": bool, "error": str\|null}`, or `{"readable": false, …}` when no amount (or invalid transfer) can be read | **Saves nothing and teaches the categorizer nothing.** Same parser, categorizer and account choice as `POST /transactions/quick` (one shared function), so Catat Cepat previews equal what Enter saves. Unreadable text is 200, not 422. POST so text stays out of URLs and access logs (D-42) · 422 text over 255 characters · 422 "Akun tidak ditemukan" · 401 |
| POST | `/transactions/quick/preview-batch` | `{"lines": [text, …] (1–100 lines, each ≤255 characters), "account_id"?}` | 200 `{"items": [{"line", "readable", "amount", "type", "description", "occurred_at", "category", "account"}]}`, one item per line in the same order; the fields after `line` are exactly those of `quick/preview` (a blank or unreadable line is `readable: false`). Saves nothing, teaches nothing. For Catat banyak (M16) | 422 more than 100 lines or a line over 255 characters · 422 "Akun tidak ditemukan" |
| POST | `/transactions/batch` | `{"items": [same body as POST /transactions, …]}` (1–100) | 201 `[TransactionOut]` in the same order. Every item gets the same ownership checks as `POST /transactions`; one commit, so it is all or nothing (an item with `source: "adjustment"` follows the rule under `POST /transactions`). The web uses it for "Simpan semua" (items with `source: "web"` and `raw_input` = the typed line) and to undo a bulk delete by posting the deleted rows back (M16) | 422 the first failing item's error (account / destination / category / receipt not yours), nothing saved |
| POST | `/transactions/bulk` | `{"ids": [int] (1–200, unique), "action": "set_category"\|"set_account"\|"delete", "category_id"?: int\|null, "account_id"?: int}`. `set_category` needs the `category_id` key (`null` clears the category); `set_account` needs `account_id` (the source side for a transfer) | 200 `{"count": n}`, the rows that really changed or were deleted. Rows whose value would not change get no revision and are not counted. Every changed or deleted row gets one revision (`source` web, D-27), all in one database transaction: all or nothing. `set_category` teaches the categorizer per changed row with a description, like a single PATCH (M16) | 404 "Transaksi tidak ditemukan" if any id is not yours (nothing changes) · 422 "Kategori tidak ditemukan" / "Akun tidak ditemukan" · 422 "Transfer tidak punya kategori" (a transfer in a `set_category` selection) · 422 "Akun asal dan tujuan harus beda" (`set_account` would make a transfer's account equal its destination) · 422 bad body (empty or duplicate ids, missing `category_id` / `account_id`) · 422 "Penyesuaian saldo tidak bisa diubah. Hapus lalu sesuaikan lagi ya." (`set_category` / `set_account` with any adjustment row selected; `delete` is allowed, M17) |
| POST | `/transactions/transfer` | `{"amount" (1…10^15), "account_id", "dest_account_id", "fee"? (0…10^15, default 0), "fee_deducted"? (bool, default false), "description"?, "note"?, "occurred_at"?}` | 201 `TransactionOut` with `type` transfer. When `fee > 0`, records an `expense` row of `fee` on `account_id` ("Biaya transfer …") in the same commit; when `fee_deducted` is true, destination receives `amount - fee` (source still pays `amount`), otherwise source pays `amount + fee` and destination receives `amount` | 422 same account, `fee_deducted` with `fee >= amount`, or an account not yours |
| POST | `/transactions/ocr` | Multipart field `file` (image) | `{"receipt_id", "ocr_status" (done\|failed), "merchant"?, "confidence", "items": [{"name","qty" (number, may be fractional),"price" (integer rupiah or null)}], "draft"?: {"amount" (integer),"type","category_id","category_name","description","occurred_at"}}`. The OCR total is rounded half up to whole rupiah; a total that is missing or outside `1…10^15` counts as not readable (`failed`, no draft). **Nothing is saved as a transaction**; confirm with `POST /transactions` and `receipt_id`. The photo and a `receipts` row are saved either way | 413 larger than `OCR_MAX_IMAGE_MB`. A Gemini failure returns `ocr_status: "failed"` with no draft |
| GET | `/transactions/{id}` | — | `TransactionOut` | 404 |
| PATCH | `/transactions/{id}` | Any of `amount` (1…10^15), `type`, `category_id`, `account_id`, `dest_account_id`, `description`, `note` (≤2000), `occurred_at` | `TransactionOut`. Setting `category_id` to `null` on `expense` or `income` falls back to the user's `"Lainnya"` category of that type (without teaching the categorizer). If an explicit category changed and there is a description, the categorizer learns from it. The old version is kept in `transaction_revisions` (`action` update, `source` web, D-27); a PATCH that changes no value keeps nothing | 404 · 422 account/category not yours (nothing is kept) · 422 transfer with missing or identical source/destination, or `dest_account_id` on a non-transfer · 422 "Penyesuaian saldo tidak bisa diubah. Hapus lalu sesuaikan lagi ya." (the row is an adjustment, M17) |
| GET | `/transactions/{id}/revisions` | — | `[{"id", "action" (update\|delete), "changed_at", "source" (web\|telegram), "old": {"amount", "type", "category_id", "account_id", "dest_account_id", "description", "note", "occurred_at"}}]`, newest first, read from the kept old version (D-27); a key the old version lacks (e.g. `note` before 0005) is `null`. `occurred_at` is UTC ISO text. A deleted transaction's revisions are still listed (M16) | 404 "Transaksi tidak ditemukan" when it is not yours (and has no revisions of yours) |
| DELETE | `/transactions/{id}` | — | 204; row removed (its effect on balances disappears with it). The deleted row is kept in `transaction_revisions` (`action` delete, `source` web, D-27) and can be put back by hand, see [deploy.md](deploy.md) "Restore a transaction" | 404 |

## Categories — `/categories`

`CategoryOut`: `{"id", "name", "icon", "color" (token key or null, D-57), "type" (expense|income), "monthly_budget", "budget_rollover", "parent_id"}`

| Method | Path | Request | Response | Errors / notes |
|---|---|---|---|---|
| GET | `/categories` | Query `type`? | `[CategoryOut]` ordered by type, name | — |
| POST | `/categories` | `{"name" (1–60), "icon"? (≤40), "color"? (≤24, Soft Studio token key), "type"?, "monthly_budget"?, "budget_rollover"?, "parent_id"?}` | 201 `CategoryOut` | 422 "Kategori induk tidak ditemukan" when `parent_id` is not yours (M14, S4) |
| PATCH | `/categories/{id}` | Same fields, all optional | `CategoryOut` | 404 · 422 "Kategori induk tidak ditemukan" (`parent_id` not yours) · 422 "Kategori tidak bisa jadi induk dirinya sendiri". Longer cycles (A → B → A) are not checked |
| DELETE | `/categories/{id}` | — | 204. Transactions keep existing without a category; its keyword rules and budget overrides are deleted | 404 |

## Accounts — `/accounts`

`AccountOut`: `{"id", "name", "type" (cash|bank|ewallet), "balance", "archived" (bool)}`. `balance` is **computed** on every read as `opening_balance + Σ income − Σ expense − Σ transfers out + Σ transfers in` (D-26); it is never stored. `opening_balance` is not in the API. An archived account (`accounts.archived_at`, migration 0006, M17) keeps its rows and its balance counts in the net worth, but it is left out of `GET /accounts` by default, can never be the default account, and the web hides it from pickers. New rows on it are **not** blocked server-side (undoing a bulk delete must still work).

| Method | Path | Request | Response | Errors / notes |
|---|---|---|---|---|
| GET | `/accounts` | Query `include_archived`? (bool, default false) | `[AccountOut]`, active ones by name; with `include_archived=true` the archived ones follow, by name | — |
| GET | `/accounts/net-worth` | — | `{"total", "accounts": [AccountOut]}` — sum of the computed balances of **all** accounts, archived ones included (`archived: true`): the money still exists | — |
| GET | `/accounts/overview` | Query `month`? (`YYYY-MM`, default the current cycle) | `{"month", "label" ("Maret 2026"), "start", "end", "days_elapsed", "total_balance", "positive_balance_total", "total_in", "total_out", "net", "periods_with_data", "usual_periods", "accounts": [AccountOverview], "unassigned": {"income","expense"} or null}`. `AccountOverview` = `{"id","name","type","archived","can_delete","balance","income","expense","net","share_pct","income_share_pct","balance_share_pct","burn_per_day","net_burn_per_day","days_left" (int or null),"usual_expense" (int or null),"usual_delta_pct" (int or null),"trend": [{"month","label","expense","income"}] (always 6 cycles, oldest first, the last is `month`),"saldo": [int]}`. See "Overview rules" below | 422 bad `month` |
| GET | `/accounts/{id}/pattern` | Query `month`?, `small`? (1…10^15, default 25000) | `{"account": AccountOut, "can_delete", "period_balance", "income", "expense", "month","label","start","end","weekday": [7 ints, Senin…Minggu],"cycle_day": [int per day of the cycle],"top_categories": [{"category_id" (null = uncategorised),"name" ("Tanpa kategori" for null),"expense","share_pct"}] (top 5),"other_categories": {"count","expense"},"small": {"threshold","count","expense","share_pct","total_count"},"weeks": [{"start","income","expense"}],"trend": [6 × {"month","label","expense","income"}],"saldo": [int]}`. `period_balance` is the balance as of the end of a past period (live balance for the current period); `account.balance` is always live. Works for an archived account | 404 "Akun tidak ditemukan" (missing or not yours) · 422 bad `month` / `small` |
| POST | `/accounts` | `{"name" (1–60), "type"?, "balance"? (−10^15…10^15, default 0)}` | 201 `AccountOut`; `balance` becomes the account's opening balance (a start, not an adjustment) | — |
| POST | `/accounts/{id}/adjust` | `{"balance" (−10^15…10^15), "note"? (≤2000), "occurred_at"? (default now)}` | 201 `{"account": AccountOut, "transaction": TransactionOut}`. Records an **adjustment row** (below) so the computed balance equals `balance` | 404 · 422 "Saldo sudah sama, tidak ada yang disesuaikan" · 422 "Selisih saldo terlalu besar" (difference above 10^15) |
| PATCH | `/accounts/{id}` | `name`?, `type`?, `archived`? (true archives, false restores), `balance`? | `AccountOut`. `balance` now goes through the same service as `/adjust` (a visible adjustment row; `opening_balance` is no longer touched). A `balance` equal to the current one is a no-op, not an error, so a rename can carry the form's balance along | 404 |
| PUT | `/accounts/default` | `{"account_id": int}` | 204. Stored in the user's `settings`; quick add (web), the bot and OCR use it when no account is named. If that account is later deleted **or archived**, the first active account is used (M16, FR-6.8; M17) | 422 "Akun tidak ditemukan" (missing or not yours) · 422 "Akun ini sudah diarsipkan" |
| DELETE | `/accounts/{id}` | — | 204, only for an account with no transaction on either side (`account_id` or `dest_account_id`) | 404 · 409 "Akun ini masih punya transaksi. Arsipkan saja ya." (archive it instead) |

**Adjustment row (FR-6.7).** `type: "transfer"`, `source: "adjustment"`, only **one** side set: raising the balance gives `account_id: null, dest_account_id: <account>`, lowering gives `account_id: <account>, dest_account_id: null`; `amount` is the absolute difference, `description` "Penyesuaian saldo". The balance moves (the ledger already counts both sides of a transfer) but, being a transfer, it is in no income or expense sum: not in summaries, budgets, analytics, digests, Riwayat totals or the overview. It cannot be edited (see Transactions); delete it and adjust again.

**Overview rules (M17, pages.md 4, D-53).** Transfers between own accounts and adjustments are in neither `income` nor `expense`; both are rows on the account (`account_id`) in the period's cycle window (D-32). For past periods (`end < today`), balances in both `/overview` and `/pattern` (`period_balance`) are cut off at `end + 1µs` so later transactions never leak into earlier months (`account.balance` in `/pattern` stays live for adjustments). `total_in` / `total_out` are the period's whole income / expense, and **Σ account expense + `unassigned.expense` = `total_out`** (likewise for income); `unassigned` is `null` when there is nothing without an account. `positive_balance_total` sums `max(0, balance)` across listed accounts; `share_pct`, `income_share_pct`, and `balance_share_pct` are integer percentages rounded down. `can_delete` is `true` only when the account has zero transactions on either side. `days_elapsed` is the days of the cycle so far including today for the current one, the whole cycle for a past one, at least 1. `burn_per_day = expense // days_elapsed`; `net_burn_per_day = (expense − income) // days_elapsed` when expense > income, else 0; `days_left = balance // net_burn_per_day` when both are positive, else `null`. Listed: every active account, plus archived ones with any row in the period; sorted by expense (desc), then name. `saldo` is the end-of-day balance for each local day of the cycle up to today (the whole cycle for a past one, empty for a future one); transfers and adjustments move it. `periods_with_data` counts the 6 trend cycles holding any income or expense row. Pattern: `weekday` and `cycle_day` sum the account's expenses; `small.count` counts expenses **up to and including** `threshold`; `weeks` are 7-day blocks from the cycle start (the last one may be shorter); `trend` carries both `expense` and `income` per cycle; `top_categories` and `share_pct` are of this account's expense.

## Receipts — `/receipts`

| Method | Path | Response | Errors |
|---|---|---|---|
| GET | `/receipts/{id}` | `{"id", "ocr_status", "merchant", "total", "occurred_at", "created_at"}` | 404 |
| GET | `/receipts/{id}/image` | The photo file | 404 (also when the file is missing) |

## Analytics — `/analytics`

Endpoints accept `month` (`YYYY-MM`; default: the cycle that holds today) and cover
that **budget cycle** (D-32, see Period above). Where supported (M19), a free local date
range `from` / `to` (`YYYY-MM-DD`, mutually exclusive with `month` → 422) and repeatable
`account_id` (every id checked to belong to the caller → 422) narrow the window. Only
`expense` and `income` count; transfers and adjustments never do. Every response carries
`start` and `end` of the window.

| Method | Path | Extra query | Response |
|---|---|---|---|
| GET | `/analytics/summary` | `from`?, `to`?, `account_id`? (repeatable), `compare`? (`prev`\|`avg3`\|`avg6`\|`last_year`, default `avg3`) | `{"month","start","end","total_expense","total_income","net","savings_rate" (percent or null when income=0),"count","fixed_expense" (`source="recurring"`),"flexible_expense","fixed_pct","flexible_pct","compare_mode","baseline_periods","same_day_cutoff" (elapsed cycle day when unfinished, else null),"baseline_expense","baseline_income","baseline_net","baseline_savings_rate","expense_delta_pct","income_delta_pct","per_category": [{"category_id","name","total","share_pct","baseline","delta_pct"}],"income_per_category": [{"category_id","name","total","share_pct","baseline","delta_pct"}]}`. Unfinished periods compare against past periods capped at the same day of the cycle (pages.md 5.1) |
| GET | `/analytics/trend` | `months` 1–24 (default 6), `by`? (`day`\|`week`\|`month`\|`year`, default `month`), `from`?, `to`?, `account_id`?, `category_id`? | `{"points": [{"month","label","start","end","expense","income"}]}`, oldest first. Foreign `account_id` or `category_id` → 422 |
| GET | `/analytics/comparison` | — | `{"month","prev_month","start","end","prev_start","prev_end","total_expense","prev_total_expense","pct" (whole percent, rounded down, or null if the previous cycle was 0),"up","driver_category","driver_delta"}` |
| GET | `/analytics/heatmap` | `from`?, `to`?, `account_id`? | `{"month","start","end","first_weekday" (0=Mon, of `start`),"reference_daily","reference_source" (`budget`\|`usual`\|`none`),"thresholds": [half, ref, 1.5x],"days": [{"date" (`YYYY-MM-DD`),"total","level" (0–4)}]}` — absolute rupiah levels computed on the server (pages.md 8.4) |
| GET | `/analytics/top-merchants` | `from`?, `to`?, `account_id`? | `{"month","start","end","merchants": [{"merchant","total","count"}]}` — top 8, from transactions linked to a receipt |
| GET | `/analytics/category-matrix` | `periods` 2–24 (default 12), `month`?, `account_id`? | `{"periods": [{"month","label","start","end"}],"periods_with_data","thresholds": [t1,t2,t3],"rows": [{"category_id","name","total","cells": [{"month","amount","level"}]}],"totals": [{"month","total"}]}` — M19, pages.md 3.7; every cell equals `GET /transactions` `total_out` for that category and period |
| GET | `/analytics/cashflow` | `periods` 2–24 (default 12), `month`?, `account_id`? | `{"periods_with_data","points": [{"month","label","start","end","income","expense","net","savings_rate","net_worth"}]}` — M19, pages.md 5.2–5.3; `net_worth` is the computed saldo of non-archived accounts (or selected `account_id`s) at the end of each period |
| GET | `/analytics/patterns` | `from`?, `to`?, `account_id`?, `small`? (1…10^15, default 25000) | `{"month","start","end","weekday": [7 ints],"cycle_day": [ints],"small": {"threshold","count","expense","share_pct","total_count"},"unusual": [{"transaction_id","occurred_at","description","category_id","category_name","account_name","amount","category_median","ratio_tenths"}],"unusual_periods_used","rising_categories": [{"category_id","name","spent","usual","delta","pct"}],"new_subscriptions": [{"id","description","amount","frequency"}],"active_subscriptions_count"}` — M19, pages.md 5.5, D-50 (unusual: ≥3× median & ≥Rp100 rb, max 5; rising: ≥+30% & ≥+Rp100 rb to same day) |
| GET | `/analytics/year` | `year`? (2000–2100, default current period's year), `account_id`? | `{"year","start","end","periods_with_data","total_income","total_expense","net","savings_rate","busiest_period": {"month","label","expense"} or null,"months": [12 × {"month","label","start","end","income","expense","net","season_note"}],"per_category": [{"category_id","name","total","share_pct"}]}` — M19, pages.md 3.7 |
| GET | `/analytics/insights` | `month`?, `limit`? (1–20) | `{"period","periods_used","items": [{"kind" (`warning`\|`unusual`\|`rising`\|`bill`\|`good`),"text","highlight","target","icon"}]}` — M19, pages.md 5.6. One service shared by Beranda (`limit=3`), Analitik (`limit=8`), Mobile Insight (all), `GET /plan/close` (`highlights`, top 3) and the Telegram weekly insight |

## Budgets — `/budgets`

`period` is `YYYY-MM` (the month the cycle starts in); default is the current
cycle. An invalid `period` string (query or `PUT /budgets` body) is a 422.

| Method | Path | Request | Response | Notes |
|---|---|---|---|---|
| GET | `/budgets` | Query `period`? | `BudgetOverview`: `{"period","total_budget","total_budget_explicit","total_spent","total_remaining","safe_to_spend","days_left","day_today","days_in_month" (cycle length),"exhaust_day","unbudgeted_spent","reserved_recurring","reserved_goals","avg_daily_spend","projected_month_total","categories": [{"category_id","name","budget","spent","remaining","pct","status" (ok\|warn\|over),"exhaust_day"}]}` | Status from exact integer comparisons: `spent >= budget` over; `spent * 100 >= budget * 70` warn; else ok. `pct`, `safe_to_spend`, `avg_daily_spend` and `projected_month_total` are rounded down |
| GET | `/budgets/safe-to-spend` | Query `period`? | `{"period","total_budget","total_spent","safe_to_spend","days_left","exhaust_day","reserved_recurring","reserved_goals","projected_month_total"}` | `reserved_goals` (M18): for every goal with `reserve_in_safe`, `max(0, need_per_period − deposited_this_period)`, summed; held back from `safe_to_spend` exactly like `reserved_recurring`. A weekly or yearly bill counts every time it falls in the rest of the period |
| GET | `/budgets/alerts` | Query `period`? | `{"alerts": ["🍅 Budget Makan sudah 85% …"]}` | Read-only: does not mark alerts as sent |
| PUT | `/budgets` | `{"category_id"? (null = total), "amount"? (1…10^15; null = remove), "period"? (`YYYY-MM`, null = recurring default)}` | 204 · 422 "Kategori tidak ditemukan" when `category_id` is not yours, with or without `period` (M14, S4; it used to be silently ignored) | Category + no period → sets the category's `monthly_budget`. Otherwise inserts, updates or deletes the `budgets` row |
| GET | `/budgets/cycle` | — | `{"cycle_start_day" (1 = calendar month),"current_period" (label of the cycle that holds today),"start","end" (local dates of that cycle)}` | The web takes "this month" from here |
| PUT | `/budgets/cycle` | `{"cycle_start_day": 1–28}` | 204 | 1 removes the setting |
| GET | `/budgets/workspace` | Query `period`? | `{"period","label","start","end","next_period","expected_income","expected_income_source" (categories\|period\|default\|usual\|none),"total_plan","goals_need" (sum of `need` of `goals`),"goals": [{"goal_id","name","kind","need","deposited"}],"unallocated" (expected_income − total_plan − goals_need, may be negative),"safe_per_day" (null unless the period is the running one),"usual_periods" (how many periods the usual averaged, 0–3),"rows": [{"category_id","name","icon","usual","previous","spent","plan","plan_source" (override\|default\|none),"base" (the limit without rollover, null without a plan),"default" (the category default, also under an override),"rollover","rollover_amount","left" (plan − spent, may be negative; null without a plan),"status" (ok\|warn\|over\|none)}],"income_rows": [{"category_id","name","icon","received","plan","plan_source","base","default"}],"income_total": {"plan","received"},"unbudgeted": {"spent"},"total": {"usual","previous","spent","plan","left"}}` | M18 + D-55, pages.md 6.1. `rows` = expense categories; `income_rows` = income categories (when `income_total.plan > 0`, `expected_income` uses it with `expected_income_source: "categories"`). `plan` is the effective budget plus rollover (the same number as `GET /budgets`); `status` uses the exact rule above, `none` without a plan. `total` is the sum of expense rows (`total.left` sums rows that have a plan); `unbudgeted.spent` is spending in categories without a plan plus uncategorised spending. Any period can be read |
| PUT | `/budgets/expected-income` | `{"amount": 0…10^15 or null, "period"? (YYYY-MM)}` (`amount` is required, null removes) | 204 | Stored in `users.settings`. With `period` it is that period's override, without it the default for every period. Unset: the workspace uses the usual income (`source` `usual`), or 0 / `none` with no complete period |
| POST | `/budgets/fill` | `{"period" (YYYY-MM), "source": "usual"\|"previous", "scope": "forever"\|"period", "category_ids"? (1…200 ids; omitted = every expense category)}` | `{"count" (rows written),"period"}` · 422 "Kategori tidak ditemukan" (an id is not your expense category; nothing is written) · 422 "Belum ada periode lengkap untuk dihitung rata-ratanya" (`usual` with no complete period) | "Isi dari rata-rata" / "Salin dari periode lalu". `usual` = average of the last 3 complete periods before `period`, rounded down (pages.md 5.1); `previous` = the previous period's own plan (override, else default, **without** its rollover part). `forever` writes the category default, `period` an override for `period` only. A category whose value is 0 or missing is skipped, not set to 0. All or nothing, one commit |

`PUT /budgets` for one cell: with `period` it changes only that period ("hanya periode ini"); without it, the category default ("seterusnya"), which every period without an override follows.

## Plan — `/plan`

| Method | Path | Request | Response | Notes |
|---|---|---|---|---|
| GET | `/plan/close` | Query `period`? (default: the last finished period) | `{"period","label","start","end","income": {"expected","expected_source" (categories\|period\|default\|usual\|none),"actual"},"expense": {"plan","actual"},"rows": [{"category_id","name","plan" (null without a plan),"actual","diff" (plan − actual; null without a plan)}],"unbudgeted_actual","goals": [{"goal_id","name","kind","need","deposited"}],"highlights": [up to 3 InsightItem]}` · 422 "Periode ini belum selesai" | M18 + M19 highlights + D-55, pages.md 6.7. A view: nothing is stored or locked. `income.expected` uses the sum of income category plans (`categories`) when set, else falls back to `expected_income`. `rows` = expense categories with a plan or spending; `expense.plan` is their plans (rollover included), `expense.actual` all expenses of the period; `unbudgeted_actual` = spending without a plan, uncategorised included. `goals`: `need` is what the goal asks of one period **today** (the saved amount of that time is not stored, so it is not rebuilt), `deposited` the net deposits recorded inside the period; goals with neither are left out. `highlights` comes from `services/insights.py` (up to 3 items for that finished period) |
| GET | `/plan/forecast` | Query `days` (1–180, default 90) | `{"start_balance","flexible_per_day","periods_used","has_recurring_income","past": [{"date","balance"}] (30 days up to today, end-of-day saldo),"points": [{"date","balance","events": [{"description","amount","type"}]}] (tomorrow … +days),"first_below_zero" (date or null),"next_income" (date or null)}` | 422 `days` out of range. M18, pages.md 6.5. `start_balance` = saldo of the non-archived accounts at the end of today. Each day: + recurring income, − recurring expenses and installments (the same schedule as `/recurring/upcoming`), − `flexible_per_day`. `flexible_per_day` = expenses with `source != "recurring"` over the last 3 complete periods ÷ their total days, rounded down (0 with `periods_used` 0). Budgets are ignored on purpose. A recurring payment due today or overdue lands on the first day |
| GET | `/plan/emergency` | — | `{"balance" (non-archived accounts),"usual_monthly_expense","periods_used","months_tenths"}` | M18, pages.md 6.6. `months_tenths` = `balance × 10 ÷ usual_monthly_expense` rounded down (23 = "2,3 bulan"); null when the usual expense is 0 or the balance is not positive |

## Recurring — `/recurring`

`RecurringOut`: `{"id","amount","type" (expense|income),"category_id","account_id","description","frequency" (weekly|monthly|yearly|interval),"weekday" (0 = Senin … 6 = Minggu, weekly only, else null),"month" (1–12, yearly only, else null),"day_of_month" (1–28; monthly and yearly),"interval_days" (1–365, interval only, else null),"ends_after","end_date","active","next_run","last_run","runs_done","is_installment" (ends_after or end_date set),"payments_total","payments_left","remaining_amount"}`.
An installment is a recurring item with an end. `payments_total` is `ends_after`, or (with `end_date`) the number of payments from the first to the end date, counted by the server; `payments_left` = total − `runs_done`; `remaining_amount` = amount × `payments_left`. All three are null for an item that never ends. The daily job turns an installment off (`active` false) after its last payment.

| Method | Path | Request | Response | Errors / notes |
|---|---|---|---|---|
| GET | `/recurring` | — | `[RecurringOut]` by day | — |
| GET | `/recurring/upcoming` | Query `days` (1–120, default 30) | `[{"date","recurring_id","description","amount","type","category_id","account_id","installment" ("ke-3 dari 12" or null)}]` sorted by date, from today (local) to today + `days` | The bill calendar. A weekly item appears on every date. 422 `days` out of range |
| POST | `/recurring` | `{"amount" (1…10^15), "type"?, "category_id"?, "account_id"?, "description"?, "frequency"? (weekly\|monthly\|yearly\|interval, default monthly), "weekday"? (required for weekly), "month"? (required for yearly), "interval_days"? (1–365, required for interval), "start_date"? (anchor date for interval), "day_of_month"? (1–28, default 1), "ends_after"? (1–600), "end_date"?}` | 201; omitted/`null` `category_id` defaults to `"Lainnya"` of that type; `next_run` is the first date on or after today that fits (for `interval`, steps in exact `interval_days` hops from `start_date`) | 422 account/category not yours · 422 weekly without `weekday`, yearly without `month`, interval without `interval_days`, `ends_after` and `end_date` together ("Pilih salah satu…"), `end_date` before the first payment |
| PATCH | `/recurring/{id}` | Any field above plus `active` | `RecurringOut`; clearing `category_id` to `null` falls back to `"Lainnya"`; changing the day of a monthly item recomputes `next_run` from `last_run`, changing the frequency, weekday or month restarts from today | 404 · 422 as above, checked on the merged result (a PATCH may send one field); `ends_after` not above `runs_done` |
| DELETE | `/recurring/{id}` | — | 204; past transactions stay | 404 |

## Saving goals — `/goals`

`GoalOut`: `{"id","name","target_amount","saved_amount","target_date","account_id","pct","achieved","kind" (tabungan|sisihan),"priority" (1 tinggi, 2 sedang, 3 rendah),"icon","reserve_in_safe","remaining","periods_left","need_per_period","pace","eta_period","eta_label","deposited_this_period"}`.
With an `account_id`, `saved_amount` is that account's computed balance and `pct` /
`achieved` follow it; without one, `saved_amount` is the manual counter (D-26).
Server-side numbers (M18, pages.md 6.4), all whole rupiah, divisions rounded down:

- `remaining` = max(0, target − saved).
- `periods_left` = budget cycles from the running one through the one that holds `target_date`, both counted; 1 when the date is in the running cycle or past; null without a date.
- `need_per_period` = `remaining` ÷ `periods_left`, except it is `remaining` itself when `periods_left` is 1 (so the target is reached); null without a date.
- `pace` = net deposits of the goal over the last 3 complete periods **in which the goal existed** (a period counts when it ends after the goal was created) ÷ the number of those periods; null when there is none or the result is not above 0.
- `eta_period` (`YYYY-MM`) and `eta_label` ("Maret 2027") = the first period k ≥ 1 (the running period is k = 1) where `saved + k × pace >= target`; the running period when the goal is already reached; null without a pace (or when it is more than 100 years away).
- `deposited_this_period` = net deposits in the running period.

| Method | Path | Request | Response | Errors / notes |
|---|---|---|---|---|
| GET | `/goals` | — | `[GoalOut]` oldest first | — |
| POST | `/goals` | `{"name" (1–80), "target_amount" (1…10^15), "saved_amount"? (0…10^15), "target_date"?, "account_id"?, "kind"? (default tabungan), "priority"? (1–3, default 2), "icon"? (max 16 chars), "reserve_in_safe"? (default: true for sisihan, false for tabungan)}` | 201 `GoalOut` | 404 account not yours |
| PATCH | `/goals/{id}` | `name`?, `target_amount`?, `target_date`?, `account_id`?, `kind`?, `priority`?, `icon`?, `reserve_in_safe`? | `GoalOut` | 404 · 422 a required field set to null |
| GET | `/goals/{id}/deposits` | — | `[{"id","amount" (negative = withdrawal),"occurred_at","transaction_id" (the transfer, or null)}]` newest first | 404 not yours. Starts empty for goals that existed before M18 (no backfill) |
| POST | `/goals/{id}/contribute` | `{"amount" (−10^15…10^15; negative = withdraw, capped at what is saved), "from_account_id"?}` | `GoalOut`. **Goal with a savings account:** `from_account_id` is required, a transfer "Nabung: <goal>" is created (negative amount moves money back to the source) and nothing else changes; withdrawals are capped at the account's balance. **Goal without an account:** only the counter changes. Either way a history row is recorded with the amount actually applied (after the cap; nothing is recorded for 0) | 422 "Pilih akun sumber…" (goal has an account, no `from_account_id`) · 422 goal has no savings account (but `from_account_id` sent) · 422 source = savings account · 404 |
| DELETE | `/goals/{id}` | — | 204; transfers already made stay, the history goes with the goal | 404 |

## Notifications — `/notifications`

| Method | Path | Request | Response | Notes |
|---|---|---|---|---|
| GET | `/notifications` | Query `limit` 1–100 (default 50) | `{"unread": int, "items": [{"id","kind","title","target","read_at","created_at"}]}` newest first | M20, pages.md 3.9. Written where budget alerts, recurring runs, weekly insight, period close, Telegram link and goal completion already run |
| POST | `/notifications/read` | `{"ids"? (≤200; omitted = mark all unread read)}` | 204 | Scoped to the caller's own notifications |

## Export

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/export` | The same filters as `GET /transactions` (`month`, `from`, `to`, `category_id`, `account_id`, `type`, `source`, `amount_min`, `amount_max`, `q`) except `limit`, `offset` and `sort`; omit all for everything | `text/csv`, oldest first, attachment `tomo-<month>.csv`, `tomo-<from>_<to>.csv` (a missing end stays empty) or `tomo-semua.csv`. Columns: `tanggal, tipe, kategori, akun, deskripsi, catatan, jumlah, sumber`; `jumlah` is a plain integer. Text cells starting with `=`, `+`, `-`, `@`, `\t` or `\r` are prefixed with `'` against spreadsheet formula injection (M20, S8). 422 same as the list |
| GET | `/export/all` | — | `application/json`, attachment `tomo-data.json`: caller's own accounts, categories, budgets, recurring items, goals and transactions (M20, pages.md 3.8) |

## Admin — `/admin/users` (admin only; others get 403)

`AdminUserOut`: `{"id","username","is_admin","telegram_linked","tx_count"}`

| Method | Path | Request | Response | Errors |
|---|---|---|---|---|
| GET | `/admin/users` | — | `[AdminUserOut]` | — |
| POST | `/admin/users` | `{"username" (1–50), "password" (≥8), "is_admin"?}` | 201; the user gets the default categories and a "Cash" account | 409 username taken |
| PATCH | `/admin/users/{id}` | `{"password"? (≥8), "is_admin"?, "unlink_telegram"?}` | `AdminUserOut`; a new `password` deletes **all** of that user's sessions (they must log in again) | 404 · 422 would remove the last admin |
| DELETE | `/admin/users/{id}` | — | 204; all their data, sessions included, is deleted (photo files stay on disk) | 404 · 422 deleting yourself or the last admin |

## Telegram webhook

| Method | Path | Auth | Request | Response |
|---|---|---|---|---|
| POST | `/telegram/webhook` | **public**; header `X-Telegram-Bot-Api-Secret-Token` must equal `TELEGRAM_WEBHOOK_SECRET` (constant-time compare). **With no secret configured every request is refused** (M14, S1); startup logs a warning when a bot token is set without a secret | A Telegram `Update` object | `{"ok": true}` (200) always, even if handling failed (logged); 403 (empty body) on a missing or wrong header, or when no secret is configured |

Register it with `python -m scripts.telegram_admin set https://<domain>/telegram/webhook`
(also `info`, `commands`, `delete`). `set` and `commands` register the daily command menu via `setMyCommands`.

### Messages the bot understands

The chat must be linked to a user (`users.telegram_chat_id`). An unlinked chat
gets its chat id and linking instructions, and only `/link` works.

| Input | Effect | Reply |
|---|---|---|
| Plain text (`kopi fore 28k qris`, `kemarin gojek 24rb`, `+50k reimburse bca`) | Quick-add: detect active account (or default account), parse amount/date/type (`+` forces income), guess category, save (`source` telegram) with `telegram_message_id`, check real-time budget alerts (80%/100%) | "✅ Tercatat …" with account, category remaining budget line (no safe-to-spend), real-time alerts if crossed, small-amount hint (< Rp100), and buttons ✏️ Kategori / 💳 Akun / 🗑 Hapus |
| Transfer text (`tf bca qris 200k`, `topup qris 100k dari bca`, `tarik tunai 300k bca`, `setor tunai 500k bca`) | Account-to-account transfer (`type` transfer, `source` telegram). Unknown account name returns an error listing active accounts instead of recording an expense | "✅ Transfer tercatat 🔄 …" with button 🗑 Hapus |
| Multi-line text (2+ valid lines) | Save every parsed expense/income/transfer line under the same `telegram_message_id`, check real-time budget alerts | Single summary bubble with category remaining budget lines and button 🗑 Hapus semua |
| Edited message (`edited_message`) | Look up existing rows by `(user_id, telegram_message_id)`. Updates/inserts/deletes lines in place with revisions (`source` telegram) and edits the original bot confirmation bubble (`bot_message_id`). Never creates duplicates for unknown/deleted messages | Original bot bubble edited to "✏️ Diperbarui …" |
| Photo or image document (JPG/PNG/WebP, ≤ `OCR_MAX_IMAGE_MB`) | Download, OCR via Gemini; saves 1 transaction (`source` ocr) with item summary in `note`. Optional caption sets account, date, split-bill items (`aku ayam + es teh`, `bagi 2` → exact share, never auto-rounded), or explicit rounding (`buletin 55k` → forces exact Rp55.000) | Edits the "📸 Membaca struk…" bubble into confirmation with buttons ✏️ Kategori / 💳 Akun / 🗑 Hapus |
| Reply to a receipt confirmation bubble | Applies follow-up account, date, split-bill (`resolve_split_from_raw` from stored `receipt.ocr_raw`), or explicit rounding (`buletin 55k` / `55k`) in place with a revision | Edits the receipt confirmation bubble to "✏️ Diperbarui (dari struk) …" |
| Non-image document | — | Asks to send it as a photo or JPG/PNG/WebP image |
| `/start`, `/help` | — | Help text |
| `/start <code>`, `/link <code>` | Link this chat to the user who created the code (unlinks it from anyone else) | "✅ Terhubung sebagai …", or expired / invalid. Case-insensitive; spaces and hyphens ignored. After 5 invalid or expired codes from one chat within 15 min: "Terlalu banyak percobaan. Coba lagi 15 menit lagi ya." without checking the code (M14, S2; in memory, at most 10,000 chats) |
| `/hariini` | Today's summary + up to 15 today's transactions (with account) + top categories | Totals, transaction list, and per-category breakdown |
| `/minggu` | Last 7 days summary + % comparison vs previous 7 days | Totals, top categories, comparison |
| `/bulan` | Summary for the current budget cycle (D-32), comparison vs previous cycle with driving category, and total budget remaining | Totals, top categories, comparison, remaining total budget |
| `/budget` | Read-only budget overview for the current cycle: total remaining, exhaustion day, reserved recurring & goals, per-category remaining/over, projection when there is no budget. Arguments redirect to web Rencana | Multi-line overview |
| `/saldo` | Computed balance of every active account plus total net balance | List of active accounts and total |
| `/siklus` | Removed from bot (managed in web Rencana) | Redirect message to web Rencana |
| `/undo` | Delete the user's most recently created transaction (any source). The deleted row is kept in `transaction_revisions` (`action` delete, `source` telegram, D-27) | "↩️ Dihapus: …" (with account) |
| Other `/…` | — | "Perintah tidak dikenal" |

Inline-button callbacks (`callback_data`):

| Data | Effect |
|---|---|
| `pc:<tx_id>` | Show a keyboard of categories of the same type + `← Kembali` (blocked for transfer/adjustment) |
| `sc:<tx_id>:<category_id>` | Change the category, teach the categorizer, check real-time alerts, and re-render full confirmation. Keeps old version in `transaction_revisions` (`action` update, `source` telegram, D-27) |
| `pa:<tx_id>` | Show a keyboard of active accounts + `← Kembali` (blocked for transfer/adjustment) |
| `sa:<tx_id>:<account_id>` | Change the account on the transaction and re-render full confirmation. Keeps old version in `transaction_revisions` |
| `bk:<tx_id>` | Return from category/account picker to the full confirmation message without changing the transaction |
| `del:<tx_id>` | Delete the transaction. The deleted row is kept in `transaction_revisions` (`action` delete, `source` telegram, D-27) |
| `delm:<source_msg_id>` | Delete all transactions created from a multi-line message (`telegram_message_id`), recording one revision per row |

A callback from an unlinked chat, or for a transaction, category or account that is not
the user's, is answered with "Tidak diizinkan" / "Data tidak ada" / "Akun tidak ada".

### Messages the scheduler sends

Daily at `DIGEST_HOUR` local time, to every linked user, combined into **at most one** morning message:
yesterday's summary with top items (skipped when yesterday had 0 transactions and no recurring ran today),
current cycle budget remaining, any recurring transactions created automatically today, any un-notified
80%/100% budget alerts, Monday weekly insight, and cycle-start period review.
