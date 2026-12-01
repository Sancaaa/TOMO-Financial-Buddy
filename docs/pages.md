# Pages, actions and flows — proposal for the rebuild

**Status: proposal, 2026-11-29, revised the same day after the owner's second review**
(analytics and planning too thin; mobile and desktop have different jobs). Nothing here is
built. Points the owner agreed to are listed in section 10.1; open questions in 10.2.
Labels in quotes are the Indonesian text users will see. ★ in a table marks something that
needs new backend work.

## 1. What the owner said, and what we do about it

| # | Owner's remark | Our reading | Fix |
|---|---|---|---|
| F1 | "The font is fine, but the writing looks terrible" | Not the typeface: the *text layout*. In the Budget card a big number appears with no label, then a tiny caption under it ("Perkiraan total akhir bulan, dari rata-rata …") that reads as if it came from nowhere. Mixed sizes, no consistent label / value / caption order. *(open D1)* | Text system in 8.1: every number has a label above and at most one caption below; three number sizes; no loose small text. |
| F2 | "The cards: unclear how big they are, text appears suddenly" | Cards in a row have different heights (`align-items: start`), so the grid looks ragged, and card content grows or shrinks with data. | Card grid with fixed sizes in 8.2. |
| F3 | "Chart colours look alike" | Lainnya, Transport and Kos are three browns; Makan and Kesehatan are two reds. The tile palette was reused as a chart palette. | Chart system in 8.7: 8 distinct hues, top five + grey "Lainnya", names beside slices. |
| F4 | "The navbar is in the middle" | On a wide screen the whole app (sidebar included) sits in a 1440 px box centred on the page. | Sidebar fixed to the window's left edge (8.5). |
| F5 | "What do 'Sedikit / Banyak' mean?" | Total rupiah spent that day relative to the most expensive day of the period. One 89 rb day turns red; says nothing in rupiah. | Calendar redesign in 8.4. |
| F6 | "The red 'clicked' state, is it a modal or the button?" | Today (the ring) that is also the highest level (red); not clickable, but looks selected. | Today = a dot; selected = tomato outline, and clickable (8.4). |
| F7 | "Add the reference revisions" | The comparison list from the earlier answer. | Folded into the page specs (marked **ref**). |
| F8 | "Accounts must be in the main sidebar" | Accounts are a card inside Pengaturan today. | New primary page **Akun** (3.5). |
| F9 | "Which account is the biggest drain? What is the pattern?" | A new analysis per account. The owner later chose charts over a verdict: "enough as graphs, more analytical" (D2, agreed). | Section 4: per-account charts and numbers, no "paling boncos" label. |
| F10 | "We rebuild everything so it can really be used in production" | Product (this document) plus production hardening (section 9). | Milestones in section 11: online first (A12). |
| F11 | "Tracking is good enough, but analytics is lacking" | Every analysis today looks at **one period, one step back**: donut, in/out trend, comparison with the previous period, calendar, average per day, top merchants. It answers "how much and where", never "am I doing better", "what is rising", "what is unusual". | Analitik becomes a workspace on desktop (3.7) with the definitions of section 5; a light **Insight** page on mobile. |
| F12 | "Planning is lacking too" | Planning only looks **one period ahead**: monthly budgets, cycle, monthly recurring items, goals without a reached date. No yearly or seasonal costs, no forecast, no way to build a budget from history, no review of plan against actual. | Rencana becomes a workspace on desktop (3.6) with the definitions of section 6; a light version on mobile. |
| F13 | "On mobile what matters is quick access, tracking, maybe light analytics for insight. On desktop it is the opposite: planning and analytics will be serious, so heavier" | Two device roles on one design system and one API. | Section 2; every page spec in section 3 has a **Desktop** and a **Mobile** part. |

## 2. Devices and navigation

### 2.1 Roles

| Channel | Job | Not its job |
|---|---|---|
| **Telegram bot** | Fastest recording (`makan 15k`, receipt photo), alerts, digests | Browsing, planning |
| **Mobile web** (< 768 px, PWA, Android wrapper) | Record, check where you stand, correct, a few insight sentences | Building a budget, deep analysis |
| **Desktop web** (≥ 1280 px) | Plan and analyse: budget workspace, forecasts, period close, category × period tables, drill-down | — (it can do everything mobile does) |
| Tablet (768–1279 px) | Gets the desktop version with fewer columns (for example 6 periods in a matrix instead of 12) | — |

Rules:

- **One API, one set of numbers.** Mobile shows a subset of what desktop shows; it never
  computes something desktop does not.
- **Nothing is blocked on mobile.** A desktop-only block appears on mobile as one neutral
  line, "Lengkapnya di layar lebar", never as an error or a locked screen.
- Desktop has nothing a phone needs every day: recording, the safe amount per day, the
  latest rows and correcting them all work on mobile.

### 2.2 Mobile pages by priority

| Priority | Page | Where | What it shows, top to bottom |
|---|---|---|---|
| **P0** | **Catat** | Middle of the pill; PWA shortcut | Cepat tab open at once, then Struk, Form, Transfer. No batch entry |
| **P0** | **Beranda** | Pill | Catat Cepat → sisa aman per hari → total budget bar → 1–3 insight cards → Terbaru (5 rows) → Mendatang |
| **P1** | **Riwayat** | Pill | Result strip → search + type switch + sort picker → list grouped by day (with category & account), swipe to correct; other filters in a sheet; numbered pagination (25/page). No table, no multi-select |
| **P1** | **Akun** | Pill | Saldo per account + share-of-spending bars; account detail short (saldo, top categories, rows); the pattern charts folded |
| **P2** | **Insight** (Analitik, light) | Pill | Sentence cards (vs usual, rising category, unusual transaction) → donut of this period → 6-period mini trend → calendar |
| **P2** | **Rencana ringan** | Budget card on Beranda, top bar | Read-only check view (D-55): budget progress (total + budgeted categories) → upcoming bills (14 days) → priority-ordered goal progress → "Atur budget, tagihan, dan target lengkapnya di layar lebar." |
| **P3** | Pemberitahuan | Bell in the top bar | Sheet with the list |
| **P3** | Pengaturan, Kelola user | Gear in the top bar | Same as desktop, one column |

### 2.3 Desktop-only blocks

Budget workspace table, 90-day forecast chart, full period close, category × period matrix,
the Tahunan tab, custom ranges and free comparison, multi-select in Riwayat, batch entry in
Catat. Each has a mobile summary (a sentence or a short list) plus the "Lengkapnya di layar
lebar" line.

### 2.4 Navigation per width

| Width | Navigation |
|---|---|
| ≥ 1280 | Sidebar 220 px, fixed to the window's left edge, full height: Beranda, Riwayat, Catat, Akun, Rencana, Analitik; bottom: Pengaturan, Keluar. A small **saldo total** under the logo (ref). The bell sits at the right of every page header. |
| 768–1279 | 72 px icon rail, same order. No saldo in the rail; it is in the context strip. |
| < 768 | Top bar: logo, bell, gear. Floating pill: **Beranda, Riwayat, Catat (middle), Akun, Insight** (agreed, replaces the old D4 question). Rencana opens from the budget and goal cards on Beranda and from a top-bar link. |

### 2.5 Global elements

- **Context strip** under the page title: "Saldo total" (red when negative), "Pemasukan" (green), "Pengeluaran", a thin budget bar, and one friendly sentence (with soft warning banner when saldo < 0). Full on Beranda, compact on Analitik, hidden on Catat, Riwayat (D-54), Akun (D-53), Rencana (D-55), Pengaturan and Kelola user.
- **One shared period** (the budget cycle, D-32) in the URL (`?periode=2026-11`), kept when
  moving between Beranda, Riwayat, Rencana and Analitik. `/akun` is always live; period
  browsing for an account lives inside `/akun/:id` (period picker docked right beside the bell).
  Analitik and Riwayat on desktop also accept a free range (`?dari=2026-08-01&sampai=2026-11-27`);
  the period control then shows the range and a "Kembali ke periode" link.
- **Toast** for "Tercatat / Dihapus / Diubah", with "Urungkan" where it makes sense.
- **Confirm sheet** for every destructive action.
- **Bell** with a badge for unread items.
- **Keyboard on desktop** *(optional, cheap)*: `N` opens Catat Cepat, `/` focuses search,
  `←` / `→` move the period.

## 3. Pages

For each page: purpose, **Desktop**, **Mobile**, actions, flow, empty / low-data states, and
the API (**exists** / **new** ★). Desktop layouts use the 12-column grid of 8.2: **S** = 3
columns, **M** = 6, **L** = 12. Page types (*ringkas* / *kerja*) are defined in 8.5.

### 3.1 Login

- **On it:** one large mascot, "Tomo di sini", username, password, "Masuk". Same on every
  width.
- **Flow:** Enter → cookie session → Beranda (or the page they came from). Wrong password:
  "Username atau password belum cocok", fields stay filled. Too many tries: "Terlalu sering
  mencoba. Tunggu sebentar" (gap S6). Expired session: "Sesi habis, masuk lagi", not a
  silent redirect.
- **API:** exists.

### 3.2 Beranda — "where do I stand now" (ringkas, updated D-58)

**Desktop**

| Row | Content |
|---|---|
| Header | `Beranda` on the left; `PeriodNav` (`‹ Des 2026 ›`) and notification bell on the right (matching every other page) |
| 1 | **Catat Cepat** with editable chips: amount, category, day, account |
| 2 | 4-cell hairline KPI strip (`.rstrip.plan-kpi`): *Saldo total* · *Pemasukan* (compact Δ) · *Pengeluaran* (compact Δ) · *Selisih* |
| 3 (2×2 grid) | **Budget periode ini** (total + top 3 tightest budgeted categories; no *Sisa aman per hari*) · **Pengeluaran per kategori** (`CategoryDonut` with custom colors/icons) |
| 4 (2×2 grid) | **Dompet & rekening** (top 4 accounts with Soft Studio dots + live balance, clickable to `/akun/:id`) · **Target nabung** (top 3 priority-ordered goals, clickable to `/rencana/target`) |
| 5 (conditional) | **Sorotan**: up to 3 insight cards (5.6), rendered **only when insights exist** (no empty ghost card) |
| Right panel | **Terbaru** (5 latest transactions, clickable to edit) and **Mendatang** (up to 5 soonest active recurring items + dated goals, clickable to Rencana) |

**Mobile (`< 768px`):** compact `SummaryStrip` (`PeriodNav`, DM Sans tabular `Saldo total`, `Pemasukan`, `Pengeluaran`, optional `BudgetBar` — no *Sisa aman per hari*) → `Catat Cepat` → `Kategori` chips (custom colors/icons) → conditional `Sorotan` → `Terbaru` & `Mendatang`.

- **Actions:** record; click any card/row/slice to open its detail page (Budget → Rencana, slice →
  filtered Riwayat, account → `/akun/:id`, goal → `/rencana/target`, Mendatang → Tagihan/Target,
  Terbaru row → edit sheet); undo from the toast.
- **Flow:** open app → see where you stand in 3 seconds → type "makan 15k" → Enter → toast
  "Tercatat" → numbers update in place.
- **Empty:** first run shows the welcome card (one mascot, "Atur sekarang"). Negative saldo offers
  a quick `"Catat pemasukan"` action inside the Saldo KPI cell. Empty cards stay concise without
  giant ghost illustrations.
- **API:** `GET /analytics/summary`, `GET /budgets`, `GET /accounts/net-worth`, `GET /goals`,
  `GET /transactions?limit=5`, `GET /recurring`, `GET /analytics/insights?limit=3`.

### 3.3 Riwayat — find and tidy up (kerja)

No `ContextStrip` (avoids conflicting with filtered totals, D-54). Period picker docks on the
right beside `Export CSV` and the notification bell.

**Desktop**

- **Result strip:** one calm KPI card (`Pemasukan`, `Pengeluaran`, `Selisih`, and subordinate
  `Transaksi` count) separated by hairline dividers, summed by the server over the full filter.
- **Unified ledger card** (toolbar docked directly above the 5-column table):
  - **Toolbar:** segmented type switch (*Semua · Keluar · Masuk · Transfer*), search box
    (shortcut `/`), and four dropdown menus: **Kategori** (grouped Pengeluaran / Pemasukan),
    **Akun** (active + archived, with Soft Studio colour dots), **Tanggal** (*Periode ini /
    Semua waktu* + date range), and **Nominal** (min–max). *Sumber* is omitted from UI to
    reduce noise. Active filters render as removable chips.
  - **5-column data table** (natural page scroll, no nested vertical box): date (showing year
    only outside the current year) · title (with small note and receipt icons, preserving
    transfer descriptions) · category pill with tinted icon swatch · account with Soft Studio
    dot · right-aligned tabular amount (transfers styled distinctly with `⇄`). Sortable by date
    and amount; footer shows range (`"Menampilkan 1–25 dari 142 transaksi"`) with numbered
    page-based pagination (25 rows per page).
  - **Multi-select (`BulkBar`):** checkboxes (max 100), inline action bar *"N dipilih"* with
    *Ubah kategori* (grouped/filtered by selected types, no "Tanpa kategori", disabled when a
    transfer is selected), *Ubah akun* (active accounts with colour dots), and *Hapus* (confirm
    + batch undo toast).
- **Sticky detail sidebar card:** opens beside the table only when a row is clicked (so the
  table uses full width while browsing), with close `×` and `Esc`. Uses `.form-compact` +
  compact category chips + folded `Catatan` / `Riwayat ubah` + single-row `Simpan` & `Hapus`
  actions so the entire editor fits inside one desktop viewport without scrolling. Supports
  editing `Dari akun` and `Ke akun` on transfers, shows a save toast, and renders the receipt
  photo when present.

**Mobile:** search + `Filter` sheet button at the top; scrollable type chips + **sort picker**
(*Terbaru / Terlama / Nominal terbesar / Nominal terkecil*) below; day-grouped list showing
category and account badge per row (plus transfer description and note/receipt icons); swipe to
edit / delete; tap opens the bottom edit sheet.

- **Empty:** `<Tomato />` mascot + neutral sentence + *"Hapus filter"* (when filtered) or
  *"Catat yang pertama"* (when empty).
- **API:** `GET /transactions`, `PATCH /transactions/{id}` (now supports `dest_account_id` and
  defaults null expense/income categories to `"Lainnya"`), `GET /transactions/{id}/revisions`,
  `POST /transactions/bulk`, `GET /export`.

### 3.4 Catat — record (ringkas)

**Desktop:** left, the four tabs **Cepat**, **Form**, **Struk**, **Transfer**; right, "Baru
saja dicatat".

- **Cepat:** unified single-line and multi-line input (`makan 15k`, `kemarin gojek 24rb`,
  `transfer bni ke gopay 200k admin 5k`). Supports expenses, income, and account-to-account
  transfers with optional admin fees (`admin`/`biaya`/`fee` extra on source vs
  `potong`/`dipotong` deducted from destination). Preview renders compact non-scrolling
  editable cards (with a per-row kebab `⋯` for extra fields like date/note and live balance
  effect on transfers). Unspecified accounts fall back to the **default account**★ (set from
  Akun).
- **Form:** type, amount, compact category chips, account, description; optional fields (date,
  note, "Ulangi" recurring switch) fold behind a clean toggle. Prefilled from elsewhere:
  `/catat?kategori=…&akun=…`.
- **Struk:** photo and draft side by side, without the confidence percentage badge; optional
  date/note folded. Unreadable: say so and offer the Form tab.
- **Transfer:** from, to, amount, optional `Biaya admin` + `Potong dari nominal` toggle with
  live source/destination balance preview, optional note.

**Mobile:** the same four tabs, Cepat open first.

- **Flow:** any tab → Simpan → toast "Tercatat" + "Urungkan" → the form clears, focus on the
  first field.
- **API:** `POST /transactions/quick`, `quick/preview`, `quick/preview-batch`, `batch`,
  `transfer` (with `fee` & `fee_deducted`), `ocr`.

### 3.5 Akun — accounts (ringkas)

Always live (no `ContextStrip` and no period picker on `/akun`; updated in D-53):

- **Top — `Dompet & rekening` (horizontal drag-to-swipe carousel):**
  - Two-tone wallet cards (~300×184px): coloured header matching the account's stable Soft
    Studio chart slot (`--chart-1..8`) with account name, star-only `★` badge for the default
    account, and seamless borderless kebab `⋯` (popover rendered `fixed` outside the scroll
    box). Cream body shows account type (`Cash` / `Bank` / `E-wallet`), current balance in
    `DM Sans` bold tabular (red if negative), and current-period `Masuk` / `Keluar`.
  - Dashed **`+ Tambah akun`** card at the far right of the carousel (cocoa hover matching the
    navbar); desktop shows subtle `‹ ›` scroll buttons when overflowing plus click-and-hold
    swipe.
  - Kebab actions: *Sesuaikan saldo*, *Catat di akun ini*, *Transfer*, *Jadikan akun utama*,
    *Ubah nama / jenis*, *Arsipkan*, and *Hapus akun* (shown **only** when `can_delete` is
    true, i.e., 0 transactions).
- **Analytics row (M + M):**
  - **`Porsi per akun`**: Donut chart with thin radial separators, live hover center readout,
    and a **`Saldo · Keluar · Masuk`** toggle (default `Saldo`). Clicking a slice or legend row
    opens that account.
  - **`Tren 6 bulan`**: Flat stacked bar chart with thin horizontal separators, Y-axis scale
    (`max / half / 0`), top-of-bar totals, hover readout, and a **`Keluar · Masuk`** toggle.
- **Bottom:** collapsible **Arsip** list with "Aktifkan lagi".

**Account detail page (`/akun/:id`)★:**
- **Header:** large 44px `←` back button directly left of the account name; period picker
  docked right beside the notification bell. Summary card shows current balance (or
  `Saldo akhir <Periode>` for past periods using `period_balance`, plus live-balance note when
  different), period `Masuk` and `Keluar`, star badge if default, 3 primary actions
  (`Catat`, `Transfer`, `Sesuaikan saldo`), and seamless kebab (including `Jadikan akun utama`
  and conditional `Hapus akun`).
- **Two tabs:** **`Analisis`** (left, **default**) and **`Mutasi`** (right, pure transaction
  list with "Lihat semua di Riwayat").
- **`Analisis` (3 clean charts):**
  1. **`Kategori`** (M, Donut chart; `Lainnya` / `Tanpa kategori` in navbar cocoa; click opens
     filtered Riwayat).
  2. **`Mingguan`** (M, green `Masuk` & tomato-red `Keluar` flow bars with clear day-range
     labels `1–7`, `8–14`, …, Y-axis scale, bar values, hover readout).
  3. **`Tren 6 bulan`** (L, full-width green `Masuk` & tomato-red `Keluar` flow bars).

- **Empty:** "Tambah akun pertamamu" with Cash, Bank, E-wallet as buttons.
- **API:** `GET /accounts/overview`, `GET /accounts/{id}/pattern?month=`, `POST /accounts`,
  `PATCH /accounts/{id}`, `POST /accounts/{id}/adjust`, `PUT /accounts/default`,
  `DELETE /accounts/{id}` (see [api.md](api.md)).

### 3.6 Rencana — plan (kerja on desktop, updated D-55)

No `ContextStrip`. Period picker docks right beside the bell on `Budget`.

**Desktop: three tabs**, each with its own URL (`/rencana/budget`, `/rencana/tagihan`,
`/rencana/target`). `Tutup buku` opens on demand as a sheet from `Budget` (and `/rencana/tutup-buku`
opens it directly). `Perkiraan` was retired from the UI (D-56; `/rencana/perkiraan` redirects to
`/analitik/arus-kas`).

| Tab | Content |
|---|---|
| **Budget** (workspace, 6.1) | 4-cell hairline KPI bar: *Pemasukan rencana* (driven directly from the **Pemasukan** table below, no separate edit button) · *Rencana keluar* · *Belum dialokasikan* · *Terpakai* (*Sisa aman per hari* removed). Unified workspace card: clearly labelled toolbar (*Susun: Periode ini / Berikutnya*, *Simpan: Tiap bulan / Bulan ini saja*, *Isi rata-rata*, *Salin lalu*, *Tutup buku* sheet) above two vertically aligned 6-column tables sharing identical column widths: **Pemasukan** first (*Kategori* · *Rencana* · *Masuk* · — · *Status* · —), then **Pengeluaran** (*Kategori* + subtle `Rata-rata Rp...` caption · *Rencana* · *Terpakai* · *Sisa* · *Status* · *Rollover* switch), plus compact one-line *Siklus budget* control at the bottom |
| **Tagihan** | 2-column split: left = recurring & installment table (*Deskripsi*, *Nominal*, *Jadwal* supporting weekly / monthly / yearly / **custom N-day interval** e.g. 28 days, *Berikutnya*, *Akun* with Soft Studio dot, *Status*, portal-rendered kebab `⋯` for *Ubah / Jeda / Hapus*) with `"Tambah tagihan"` in the card header (category defaults to `"Lainnya"`); right = sticky *30 hari ke depan* upcoming bill schedule |
| **Target** | Priority-sorted grid of clean goal cards (`Tinggi` → `Sedang` → `Rendah`), stroke icons (no emoji), ring progress, *Terkumpul / Target*, uniform 2-cell *Sisa / Target–Estimasi* box, primary `"Tambah tabungan"` button, and portal-rendered kebab `⋯` (*Riwayat setoran / Tarik / Ubah / Hapus*) |

**Mobile (`< 1280px`, Rencana ringan):** strictly **read-only** quick check (no edit forms, add
buttons, or cycle picker): budget progress (total + budgeted categories) → upcoming bills in the
next 14 days → priority-ordered goal progress → neutral note *"Atur budget, tagihan, dan target
lengkapnya di layar lebar."*

- **Flow (desktop):** a period ends → bell "Periode Nov selesai, yuk tutup buku" → Tutup buku
  → reads plan vs actual → "Susun periode berikutnya" → Budget tab, next period → "Isi dari
  rata-rata" → adjusts two cells → "Belum dialokasikan" reaches zero → toast "Budget
  Desember tersimpan".
- **Flow (mobile):** Beranda → Rencana ringan (read-only) → checks budget bars, upcoming 14-day
  bills, and priority-ordered goals at a glance; switches to desktop to edit plans.
- **Low data:** "Isi dari rata-rata" needs one complete period; the forecast needs recurring
  income to be meaningful ("Tambahkan gaji sebagai pemasukan berulang supaya perkiraannya
  lebih tepat").
- **API:** budgets, cycle, recurring, goals exist. **New★:** `GET /budgets/workspace?period=`
  (rows with usual, previous, spent, plan), expected income per user (and per-period
  override), recurring `frequency` and end (`ends_after` or `end_date`), goal `kind`,
  `priority`, `icon`, `reserve_in_safe`, and server-side `remaining`, `need_per_period`,
  `eta`; `GET /goals/{id}/deposits`; `GET /plan/forecast?days=90`;
  `GET /plan/close?period=`. *Built in M18 as `GET /budgets/workspace`, `PUT /budgets/expected-income`, `POST /budgets/fill`, `GET /recurring/upcoming`, `GET /goals/{id}/deposits`, `GET /plan/forecast`, `GET /plan/emergency`, `GET /plan/close` (D-49).* Names are candidates; they are fixed in `docs/api.md` when
  built.

### 3.7 Analitik (desktop) and Insight (mobile) — analysis (kerja on desktop, updated D-56)

No `ContextStrip` on either breakpoint. `PeriodNav` docks right beside the bell (hidden only in
the `Tahunan` view).

**Desktop / tablet (`>= 768px`): three focused tabs**, each with its own URL
(`/analitik/ringkasan`, `/analitik/kategori`, `/analitik/arus-kas`). Legacy URLs redirect cleanly
(`/analitik/akun` → `/akun`, `/analitik/pola` → `/analitik/ringkasan`,
`/analitik/tahunan` → `/analitik/arus-kas?tampilan=tahunan`). The `Akun` filter docks directly in
the header beside `PeriodNav` and the bell (no `Bandingkan` dropdown, no date-range toolbar, and
no extra filter row on `Ringkasan` or `Kategori`; `Arus kas & Tahunan` has only the compact
`Bulanan | Tahunan` switch and inline year stepper). Copy stays deliberately minimal: compact
`+12%` deltas (full wording in hover tooltip), no filler captions or instructional hints.
Definitions in section 5.

| Tab | Content |
|---|---|
| **Ringkasan** | **Tier 1:** 4-cell hairline KPI bar (*Pemasukan · Pengeluaran · Selisih · Tabungan* with compact deltas). **Tier 2 (Hero 2-col):** *Masuk & keluar* proportional flow bar chart (`wide`, default *Minggu*, switchable *Hari · Minggu · Bulan*) beside *Sorotan* (`InsightList`, compact). **Tier 3 (2-col):** compact *Kalender pengeluaran* (`Heatmap`) beside *Pengeluaran per kategori* (`CategoryDonut` + `Detail` link to `Kategori`) and conditional *Merchant teratas*; conditional *Transaksi tidak biasa* below only when present |
| **Kategori** | **Tier 1 (2 even-height Donut charts):** left = *Sebaran kategori* (`CategoryDonut`); right = *Tetap vs fleksibel* (`CategoryDonut`). **Tier 2:** *Matriks kategori × 12 periode* (6 on tablet; shown once ≥ 2 periods exist). **Tier 3:** *Tren kategori* (`ValueBars wide` — always rendered with axis & empty baseline even when a category has no entries yet) |
| **Arus kas & Tahunan** | **`Bulanan` (default):** *Arus kas 12 periode* (`Bars full tone="flow"`) + *Ringkasan per periode* table (*Masuk · Keluar · Selisih · Tabungan · Saldo akhir*, click row → Riwayat). *Perkiraan 90 hari* and *Daya tahan saldo* are omitted to avoid flat/misleading projections. **`Tahunan`:** 4-cell yearly KPI bar → 2-col *12 periode {year}* (`Bars wide`) beside *Per kategori* (`CategoryDonut`, matching `/akun`) |

**Mobile (`< 768px`, Insight):** calm read-only vertical check without `ContextStrip`: 4-cell KPI
bar (*Pemasukan · Pengeluaran · Selisih · Tabungan*) → *Sorotan periode ini* → *Per kategori*
donut → *Kalender pengeluaran* → neutral desktop note.

- **Actions:** change tab, period, custom date range, comparison, account, monthly/yearly view;
  click a bar, slice, matrix cell, or category row → filtered Riwayat; tap a calendar day → day
  sheet; click an insight → its drill-down.
- **Flow:** Analitik → Ringkasan → scans KPIs, Sorotan, and spending calendar → switches to
  Kategori → clicks a hot matrix cell → Riwayat filtered to that category and period.
- **Low data:** multi-period blocks show calm low-data guidance instead of empty charts;
  conditional blocks (*Transaksi tidak biasa*, *Merchant teratas*) hide completely when empty.
- **API:** summary, trend, comparison, heatmap, top merchants exist. **New★:**
  `compare=prev|avg3|avg6|last_year`, `from` / `to` and `account_id` on the analytics
  endpoints; `?by=day|week|month|year` on trend; `GET /analytics/category-matrix?periods=`;
  `GET /analytics/cashflow?periods=`; `GET /analytics/patterns`; `GET /analytics/insights`;
  `GET /analytics/year?year=`.

### 3.8 Pengaturan — settings (ringkas, updated D-57)

- **Header:** `Pengaturan` on the left; admin **`Kelola user`** button sits right beside the
  notification bell (`PageHead` `right`).
- **Desktop (balanced 2-column grid):**
  - Left: **Kategori** card grouped clearly into **Pengeluaran** and **Pemasukan** (2-column tile
    grid with custom color badge, custom stroke icon, and monthly budget/rollover meta). Clicking
    any category or `+ Tambah` opens `CategorySheet` with live preview, **12 Soft Studio color
    swatches**, **21 stroke symbols**, budget, rollover, and delete confirmation.
  - Right: **Profil & keamanan** (username, role pill, `"Ganti password"` sheet button instead of
    permanent password inputs, active devices list with `"Keluar lainnya"`), **Telegram** (link /
    unlink), and **Data & ekspor** (CSV & JSON download + version summary). *(Default account /
    "Akun utama" is managed directly from the kebab menu on Akun, D-53.)*
- **Mobile:** the same sections stacked; Keluar at the bottom.
- **Flow:** section → change → toast. Deleting a category or unlinking Telegram asks first
  and says what happens to the data.
- **API:** `GET/POST/PATCH/DELETE /categories` (with `icon` & `color`, migration `0013`),
  `GET /auth/sessions`, `POST /auth/logout-all`, `POST /auth/change-password`, `GET /export`,
  `GET /export/all`.

### 3.9 Pemberitahuan — notifications★

- **Desktop:** a panel that drops from the bell. **Mobile:** a sheet.
- **On it:** budget at 80% and 100%, a recurring item or installment recorded, a goal
  reached, a sinking fund due, "Periode selesai, yuk tutup buku", the weekly insight,
  "Telegram tertaut". Newest first, unread marked.
- **Actions:** open one (goes to its page), "Tandai semua dibaca".
- **API:** a `notifications` table written where alerts and digests are already produced
  (`services/alerts.py`, `digest.py`, recurring), `GET /notifications`,
  `POST /notifications/read`. The same events still go to Telegram.

### 3.10 Kelola user — admin

- **On it:** add-user form; users with transaction count and Telegram state.
- **Actions:** create, reset password (sheet), delete (confirm), "Matikan"★ (disable sign-in
  without deleting).

## 4. "Which account is the biggest drain, and what is the pattern?"

**Charts, not a verdict** (D2, agreed 2026-11-29: "enough as graphs, more analytical"). The
app shows the numbers and charts below and lets the user read them; it does not name a
"paling boncos" account or rank accounts with a combined rule. For an account and a period,
transfers between the user's own accounts left out:

- **Pengeluaran** = expenses on the account; **Pemasukan** = income.
- **Share** = its expenses ÷ all expenses (the one percentage helper, rounded down, D-25).
- **Net** = income − expenses; **Burn** = expenses per day (rounded down); **Habis dalam** =
  saldo ÷ net burn when the net is negative and the saldo positive ("saldo cukup ±9 hari").
- **Change** = expenses against the usual (5.1).

Charts: share of spending per account (bars), spending per account over 6 periods (stacked
bars), saldo per account over the period (lines). The cards are sorted by spending, which is
an order, not a judgement.

Pattern charts on the account page:

- **Per weekday** and **per day of the cycle**. *Not per hour*: web forms and receipts store
  noon, so the hour is not reliable; the page says so.
- **Top categories** on this account.
- **Small expenses**: how many under a threshold (default Rp25 rb) and their share ("68
  transaksi kecil = 31%").
- **Trend over 6 periods** of its spending.

## 5. Analysis definitions

Every number below is computed in `backend/app/services/`; the web only formats. Integer
rupiah; every division rounds down; percentages use the one helper (D-25).

### 5.1 "Usual" — the comparison baseline

- **Usual** = the average of the last *N* **complete** periods (the current one is never in
  it), N = 3 by default, 6 on request. Periods before the user's first transaction do not
  count, so a new user is not compared against zeros.
- Fewer complete periods than N: use the ones there are and say so ("rata-rata 2 periode").
  None: the low-data state (8.9).
- During a period, the current period is compared **to the same day of the cycle**: spending
  to day 12 of this cycle against the usual spending to day 12. Comparing an unfinished
  period with whole ones would always say "down".
- "Periode yang sama tahun lalu" = the cycle that started 12 months earlier.

### 5.2 Savings rate and net

- **Net** = income − expenses of the period (transfers excluded).
- **Savings rate** = net ÷ income, the percentage helper; empty when income is 0. Its
  behaviour for a negative net is pinned by a test when built.

### 5.3 Net worth over time

Total of the computed balances (D-26) of non-archived accounts at the end of each period.
Computable from transactions and opening balances; nothing new is stored.

### 5.4 Fixed vs flexible

**Fixed** = rows created by a recurring item or installment (`source: recurring`);
**flexible** = every other expense. Simple and explainable; a category can be "fixed" in
practice without being recurring. *D7 answered 2026-11-30: recurring rows only, no
per-category switch (D-49).*

### 5.5 Unusual

*(proposal, thresholds to tune after a month of use, open D6)*

- **Unusual transaction:** an expense at least **3×** the median expense of its category over
  the last 3 complete periods **and** at least Rp100 rb. At most five are listed.
- **Rising category:** spending to this day of the cycle at least **30%** and at least
  Rp100 rb above the usual to the same day.
- **New subscription:** a recurring item created in this period.

### 5.6 Insight sentences

- Produced by one service; the web (Beranda, Analitik, Insight) and the bot's weekly insight
  use the same sentences, so the two never disagree.
- Each item returns the sentence, the numbers in it and a link target (the filtered Riwayat
  or the page it is about). The web does not build sentences from numbers.
- **Order:** warnings first (forecast below zero, budget over), then unusual transactions,
  rising categories, bills due, then good news (savings rate up, a goal reached). Beranda
  shows three, Analitik eight, Insight all.
- **Tone:** facts, never judgement. "Jajan 30% di atas biasanya", not "kamu boros". At most one
  emoji per screen (DESIGN.md section 12).

## 6. Planning definitions

### 6.1 Budget workspace

- Two aligned 6-column tables inside one workspace card (updated D-55):
  - **Pemasukan** (top): every income category — **Kategori**, **Rencana** (editable), **Masuk**
    (received so far), —, **Status** (`Tercapai` / `Berjalan` / `—`), —. One-off expected income
    (e.g. reimbursement) uses `Simpan: Bulan ini saja` on `Lainnya` or the matching category.
  - **Pengeluaran** (bottom): every expense category — **Kategori** (with subtle 3-period average
    caption when available), **Rencana** (effective budget: override, else default, plus rollover
    when on), **Terpakai**, **Sisa**, **Status** (`Aman` / `Menipis` / `Lewat` from the exact
    rule, D-25), **Rollover** switch.
- **"Isi rata-rata"** writes the usual into expense plans, rounded down like every average. No
  "round to Rp10 rb": that would be a second rounding rule.
- **"Salin lalu"** copies the previous period's effective expense budgets (without rollover).
- **`Susun: Periode ini / Berikutnya`** picks which period is being planned; **`Simpan: Tiap
  bulan / Bulan ini saja`** writes the category default vs a single-period override (D-15).
- A cell saves on Enter or leaving it, with a toast and "Urungkan"; nothing is lost when the
  page is left.

### 6.2 Expected income and "belum dialokasikan"

- **Expected income** for a period = the sum of per-category plans in the **Pemasukan** table
  (`source: "categories"`, also used in Tutup buku / `period_close`); when all income category
  plans are empty, falls back to any legacy lump-sum setting or the usual income (5.1).
- **Belum dialokasikan** = expected income − total expense plan − the per-period need of goals
  (6.4). Below zero is shown neutrally in red (*"Melebihi pemasukan rencana"*).

### 6.3 Recurring items and installments

- **Frequency:** weekly (a weekday), monthly (day 1–28), yearly (a date), or **custom N-day
  interval** (`interval`, `interval_days` 1–365 with optional `start_date` anchor, e.g. 28-day
  mobile data plan stepping 1 Des → 29 Des → 26 Jan; D-55).
- Omitted/`null` category defaults to `"Lainnya"` of the matching type.
- **Installment** = a recurring expense with an end (`ends_after` a count, or `end_date`). It
  shows "ke-3 dari 12" and the amount still to pay (amount × payments left). After the last
  payment it stops by itself and the bell says so.
- Catch-up works as today: missed runs are recorded on the next daily job.

### 6.4 Goals and sinking funds

- Two kinds: **Tabungan** (save up to a target, optionally by a date) and **Dana sisihan**
  (money set aside for a known cost on a date: Lebaran, school fees, insurance, motor tax).
- **Left** = target − saved. **Needed per period** = left ÷ periods until the date, rounded
  down; in the last period it is simply what is left, so the target is still reached.
- **Estimated date** = the first period in which saved + k × pace ≥ target, where pace is the
  average deposit of the last 3 complete periods. This is an integer comparison, not a new
  rounding rule. No pace yet: "Belum bisa diperkirakan, setor dulu sekali".
- **Reserve in sisa aman** (switch per goal, on by default for a dana sisihan): the part of
  this period's need not yet deposited is held back from the safe amount per day, exactly
  like recurring bills not yet due today. *Caveat for the build:* this only makes sense when
  the total budget includes that money; the workspace shows the "Dana sisihan & target" row so
  the user sees it.
- When a dana sisihan's date arrives, the bell asks "Pakai dana Lebaran?" and offers to set
  up the next one. Nothing happens on its own.

### 6.5 Forecast

- Daily points from tomorrow to +90 days. Start: today's total saldo of non-archived
  accounts. Add recurring income on its dates; subtract recurring expenses and installments
  on theirs; subtract the **flexible daily spend** (5.4), the average flexible expense per
  day over the last 3 complete periods, rounded down, every day.
- Output: the points, the first day below zero (if any), and the next income date.
- It is labelled "perkiraan" everywhere and drawn dashed. It ignores budgets on purpose: it
  shows what the habits say, not what the plan hopes.

### 6.6 Emergency fund

Months covered = total saldo of the accounts the user marks as savings (default: all) ÷ the
usual monthly expenses, rounded down to one decimal ("2,3 bulan").

### 6.7 Period close

A **view**, not a state: nothing is locked, past rows stay editable, nothing is stored. It
reads the finished period: plan vs actual per category, expected vs actual income, goal
deposits vs need, and three highlights (5.6). The bell reminds once when a period ends.

## 7. What stays out (for now)

- **A combined family view** (everyone's spending together). Each user keeps their own data
  (D-18). Agreed: not now.
- Investments, bank connections, iOS / native apps (requirements, "Out of scope").
- Scenarios ("what if I cut Jajan 20%"): the workspace already lets you try numbers before
  saving; a separate simulator is not needed yet.

## 8. Design-system changes

The intended design is [`docs/design-spec.md`](design-spec.md) (D-41; the former `redesignUI/DESIGN.md`, moved on 2026-11-29). The changes below need to go into it
when the first milestone of this rebuild starts: section 4 (navigation: Akun in the sidebar,
the new pill), section 5 (fixed sidebar, page types), section 8 (the new components), section
11 (charts, low data, deltas) and section 15 (checklist). It is now in git (gap U4 fixed).

### 8.1 Text system (F1)

Every block: **label** (13 px, grey) → **value** (one of three sizes) → **caption** (13 px,
at most one line, only when it adds something). All monetary values and balances use **DM Sans**
bold tabular (`lining-nums tabular-nums`, D-53): *hero* (30–38 px), *card value* (22 px),
*row value* (15–18 px). Fraunces stays on page headings (`H1`). Table cells use DM Sans, 14 px
(8.6). A number never appears without a label. Copy: "kamu", sentence case, no mid-dot lists,
no jargon ("proyeksi" and "rollover" become plain words).

### 8.2 Card grid (F2)

12-column grid; cards **S** (3 columns), **M** (6), **L** (12); a row of cards shares one
height (CSS grid rows). Content that does not fit is cut to a summary and "Lihat semua",
never grown. Same padding, title style and empty shape everywhere.

### 8.3 Deltas and status colour

- Up and down are written with a sign and words ("+12% dari biasanya", "−5%"), **without
  colour**. Spending going up is not red.
- Colour is for **real status** only: budget warn (honey), budget over (tomato), saldo
  forecast below zero (tomato + a sentence). The expense series in charts is not red. This
  answers the old D5.

### 8.4 Calendar (F5, F6)

- Colour = total spent that day, in absolute levels against a reference: the daily allowance
  when a budget exists, the usual per day otherwise. Levels: none, up to half, up to the
  reference, up to 1.5×, above 1.5×.
- The legend shows a compact five-step swatch bar (`Sedikit ■■■■■ Banyak`, D-56), with the exact
  rupiah threshold on each swatch's hover tooltip.
- Today = a small dot under the number. Selected = a tomato outline; a tap opens the day's
  rows.
- The same cream → honey → tomato scale colours the category × period matrix, so the colour
  always means "how much was spent".

### 8.5 Layout shell and page types (F4)

- Sidebar fixed to the window's left edge, full height. The 1440 px centred box goes.
- **Ringkas** pages (Beranda, Catat, Akun, Pengaturan, Kelola user): content up to 880 px with
  a panel, up to 1200 px without, as today.
- **Kerja** pages (Riwayat, Rencana, Analitik): content uses the whole width right of the
  sidebar, up to 1440 px.
- Every page keeps the **same left edge**; only the right edge differs by type.
- Right panel: Beranda (Terbaru, Mendatang) keeps a permanent panel; Riwayat opens a
  contextual sticky detail card beside the table only when a row is clicked (D-54). Rencana
  and Analitik have no panel; they need the width.

### 8.6 New components

| Component | Rules |
|---|---|
| **Data table** | Sticky header and first column; numbers right-aligned and tabular; sortable headers; selected row highlighted. Cells show `1.250.000` with "Rp" in the column header. On a tablet the table scrolls sideways **inside its box**; the page never does |
| **Editable cell** | Enter saves, Esc cancels, Tab moves to the next row; toast with Urungkan. Scope ("seterusnya / hanya periode ini") is one switch for the table, not per cell |
| **Tabs** | Under the page header; each tab is a URL so Back and links work. Not used on mobile, where the light pages are one scroll |
| **Filter controls** | Period and account selectors sit in `PageHead`; tab-local switches (e.g. `Bulanan \| Tahunan` on `Arus kas & Tahunan`) sit inline directly below tabs (D-56) |
| **Range picker** | Two months side by side on desktop, a sheet on mobile; presets "Periode ini", "3 periode", "Tahun ini" |
| **Insight card** | Icon tile + one sentence with the key number in bold + "Lihat". No chart inside |
| **Multi-select bar** | Appears when rows are checked: "3 dipilih" + actions; Esc clears |
| **Desktop-only line** | One neutral line "Lengkapnya di layar lebar", same style everywhere |

**Density.** DESIGN.md forbids shrinking text to fit more; that stays. Tables get a written
exception: rows 40–44 px (transaction rows stay 56 / 60 px), 14 px text, and 36 px inputs
inside cells **only at ≥ 1280 px with a mouse** (`pointer: fine`), the same kind of
exception the donut legend already has. Touch screens keep 44 px targets (agreed).

### 8.7 Charts (F3)

- **Hand-drawn SVG, no chart library** (D-17 stays; agreed). Shared building blocks (axis,
  line, bar, area) once a third chart needs them (rule of three).
- **Palette:** 8 warm-muted **Soft Studio** hues (`--chart-1..8` in `tokens.css`, D-53) shared
  between charts and Akun wallet-card headers, plus navbar cocoa (`--chart-other: var(--accent-600)`)
  for "Lainnya" / "Tanpa kategori". Names and amounts sit beside the marks.
- **Separators & geometry:** Donut slices use thin radial `--surface` separators; stacked bars
  use flat crisp corners (no border-radius) with thin horizontal `--surface` separators, Y-axis
  ticks (`max / half / 0`), and top-of-bar values. Per-account cashflow bars colour `Masuk`
  green (`--leaf-500`) and `Keluar` tomato red (`--tomato-500`).
- **Interaction:** hover on desktop highlights the mark and updates the readout cleanly (no
  idle hint text); tap on mobile. A slice or legend row opens the filtered account or Riwayat.

### 8.8 Mascot

New success moments: "Tutup buku selesai" and a goal reached. No mascot on Analitik.

### 8.9 Low-data state

Many new blocks need complete periods (usual, matrix, forecast, close). The database is new
and empty, so **this is the first thing the owner will see**. One pattern everywhere: a ghost
chart in the block's real shape + one sentence ("Muncul setelah 3 periode data, kamu baru
punya 1") + one action when there is one ("Tambahkan gaji sebagai pemasukan berulang").
Never an empty chart or a row of zeros.

## 9. Production readiness (the old M12, plus what the rebuild adds)

Split over two milestones (section 11): what must hold before real data goes online is in
M14, the rest in M20. From [architecture.md](architecture.md), "Planned and not done": nightly backup with a
restore drill (D-35, S3); dependency upgrades, each approved (S12); webhook refuses when no
secret (S1); `/link` code length and attempt limit (S2); ownership checks for `receipt_id`,
`parent_id`, budget `category_id` (S4); CSP and security headers (S5); login rate limit (S6);
non-root container, photo cleanup (S7); CSV formula escaping (S8); streaming upload limit
(S9); string bounds (M4); `/docs` closed (S10); Android host check (S11); `httpx`, Vite proxy,
build output out of git (O2–O4); Caddy + Tailscale (D-33).

Added by this rebuild: automated browser tests for the main flows (sign in, record, undo,
filter, account page, budget workspace) in CI; PNG icons 192 / 512 / maskable and an offline
page; error, empty and low-data states for every page; the bot's wording updated to the new
page names (U1); a "versi dan data" line in Pengaturan; the new bulk endpoint checks every id
(S4 style).

## 10. Decisions

### 10.1 Agreed with the owner (2026-11-29)

| # | Agreed | Was |
|---|---|---|
| A1 | Device roles of section 2: mobile = record, check, light insight; desktop = planning and analysis workspace ([D-44](decisions.md)) | F13 |
| A2 | Mobile pill: Beranda, Riwayat, Catat, Akun, Insight; Rencana from Beranda and the top bar | old D4 |
| A3 | No combined family view for now | — |
| A4 | Installments in scope, as recurring items with an end (6.3) | — |
| A5 | Sinking funds are a kind of goal; their need can be held back from sisa aman, switch per goal (6.4) | — |
| A6 | Expected income is part of planning, so "belum dialokasikan" can be shown (6.2) | — |
| A7 | The mobile analysis page is called **Insight** | — |
| A8 | Deltas carry no colour; colour only for real status; the expense series is not red (8.3) | old D5 |
| A9 | 36 px inputs in table cells only at ≥ 1280 px with a mouse (8.6) | — |
| A10 | Charts stay hand-drawn SVG, no library (8.7, D-17) | — |
| A11 | Per-account analysis is charts and numbers only; no "paling boncos" label or ranking rule (section 4) | old D2 |
| A12 | Milestones "online first": minimal hardening, then shell, Catat and Riwayat, Akun, Rencana, Analitik, and the rest of hardening last (section 11) | old D3 |

Each of these gets its own [decisions.md](decisions.md) entry when the milestone that builds
it starts; D-44 records the device split now.

### 10.2 Still open

- ~~**D1**~~ *Answered 2026-11-29: the text layout and hierarchy (8.1), built in M15 (D-46).*
- ~~**D6**~~ *Answered 2026-11-30: default thresholds accepted — unusual ≥ 3× median and Rp100 rb; rising ≥ +30% and Rp100 rb (D-50).*
- ~~**D7**~~ *Answered 2026-11-30: "fixed" spending = recurring rows only (5.4); no per-category switch.*

## 11. Milestones — "online first" (D3, agreed 2026-11-29)

**Why this order.** Most new analysis and planning needs complete periods of real data:
the usual needs 3, the matrix 12, the forecast 3, the period close 1. Production is down and
the database is empty, so the app goes back online first and starts collecting data with
the M13 UI; the pages that need the most data come last, when the data exists. Each
milestone ends in something that runs end to end; the "Done when" lines are rough and are
sharpened when the milestone becomes active in [roadmap.md](roadmap.md).

**Status (2026-11-30).** M14 is paused (code written, the server steps open); M15–M19 are
committed and M20 is written, waiting for the owner's check. Where the build differs
from this proposal, the decision says so: D-46 (M15), D-47 (M16), D-48 (M17: adjustment
as a transfer, archive), D-49 (M18: the usual built here, D7), D-50 (M19: same-day cutoff, D6, shared insights), D-51 (M20: notifications, hardening).

**Components arrive with their first page**, not in a milestone of their own (YAGNI, rule of
three): the data table with Riwayat, tabs and the toolbar with Rencana, the matrix and range
picker with Analitik.

1. **M14 — Safe to go online (minimal).** Nightly backup off the machine and one restore
   drill (D-35, S3); webhook refuses without a secret (S1); `/link` code length and attempt
   limit (S2); ownership checks for `receipt_id`, `parent_id`, budget `category_id` (S4);
   login limit per IP and username (S6); vulnerable dependencies upgraded, each approved
   (S12); Caddy on the VPS + Tailscale (D-33).
   *Done when:* last night's backup restored into an empty data directory gives the same
   totals; a webhook call without the secret header gets 403; the HTTPS site works on a
   phone through the VPS; `pip-audit` and `npm audit` are clean or every finding is written
   down. **From here real data is recorded every day.**
2. **M15 — Shell and navigation.** Sidebar fixed to the left edge, page types *ringkas* /
   *kerja* (8.5), navigation with Akun in the sidebar and Beranda, Riwayat, Catat, Akun,
   Insight in the pill (2.4), context strip and shared period, text system (8.1), card grid
   (8.2), chart palette (8.7), low-data state (8.9). Akun starts as the existing accounts
   card on its own page; Insight starts as today's Analitik on mobile. DESIGN.md sections 4,
   5, 8, 11 and 15 updated, (DESIGN.md is already in git as `docs/design-spec.md`).
   *Done when:* at 390 / 768 / 1280 / 1536 px the sidebar touches the window's left edge, the
   pill shows the five items, every page has the same left edge, and the updated DESIGN.md
   checklist passes.
3. **M16 — Catat and Riwayat (data quality).** Account in the Catat Cepat chips and a default
   account (FR-6.8), note field, Catat banyak (FR-3.13); Riwayat filter bar, totals, desktop
   table with the detail panel, receipt photo, revisions view, multi-select (FR-3.11, 3.12).
   It comes before the analysis because per-account numbers are only right when every row is
   on the right account; Catat banyak is also the way to re-enter old data.
   *Done when:* a quick add with the chip set to GoPay lands on GoPay; Riwayat filtered by two
   categories and a range shows totals equal to a hand sum; changing three rows at once
   writes three revisions; five pasted lines become five rows; a receipt row shows its photo.
4. **M17 — Akun.** Overview and pattern endpoints, the charts of section 4, archive (FR-6.6),
   visible balance adjustment (FR-6.7). About one to two periods of data exist by now.
   *Done when:* the per-account spending adds up to the period total (tested); an archived
   account leaves the pickers but keeps its history; an adjustment shows as its own row.
5. **M18 — Rencana.** Tabs and toolbar; budget workspace and expected income (6.1, 6.2);
   recurring frequencies and installments (6.3); goals with left, need, estimated date,
   sinking funds and the reserve (6.4); forecast and emergency fund (6.5, 6.6); period close
   (6.7); Rencana ringan on mobile.
   *Done when:* "Isi dari rata-rata" equals a hand-computed average; a "hanya periode ini"
   edit changes only that period; an installment of 12 stops after the 12th (tested); the
   forecast's first day below zero matches a hand example (tested); the close shows the last
   finished period.
6. **M19 — Analitik and Insight.** Section 5: the usual, savings rate, net worth over time,
   matrix, fixed vs flexible, patterns and unusual, Tahunan, insight sentences shared with the
   bot's weekly insight; the full Analitik tabs on desktop and Insight on mobile. Ideally three
   or more complete periods exist by now.
   *Done when:* a matrix cell equals Riwayat's total for that category and period; an
   unfinished period is compared at the same day of the cycle (tested); the bot's weekly
   insight and the web show the same sentences; blocks with too few periods show the
   low-data state.
7. **M20 — Notifications, Pengaturan and the rest of hardening.** Notifications (3.9), profile
   and signed-in devices, full export; CSP and security headers (S5), non-root container and
   photo cleanup (S7), CSV escaping (S8), streaming upload limit (S9), string bounds (M4),
   `/docs` closed (S10), Android host check (S11), O2–O4, browser tests in CI.
   *Done when:* a budget alert at 80% appears under the bell and in Telegram; "Keluar dari
   semua perangkat" ends the other sessions; responses carry a CSP header; an exported
   description starting with `=` opens as text.

**Old data.** If the owner has three or more months of old records, re-entering them right
after M16 (with Catat banyak) gives M17–M19 real history at once. A CSV import would be
faster but needs the duplicate-detection decision first (roadmap, "After the MVP").
