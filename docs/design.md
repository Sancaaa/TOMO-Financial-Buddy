# Design

The visual design **as it exists in `web/`**. The *intended* design, and the rule
that wins when the two disagree, is [`redesignUI/DESIGN.md`](../redesignUI/DESIGN.md)
(decision D-41, milestone M13). This file says how far the code has got.

**State after M13 Stage 5 (2026-11-29):** every screen follows DESIGN.md and the
acceptance list of its section 15 has been checked in a browser (table below). The owner
ticks M13 in the roadmap after running the build and tests and looking at the screenshots.

## Where things live

| What | File |
|---|---|
| Every colour, radius, shadow, spacing step, font and layout size | `web/src/tokens.css` (only place for them) |
| Shell, components, page styles | `web/src/styles.css` (uses tokens only; no colour literal) |
| Logo | `web/public/brand/` — `logo-tomo.svg` (UI), `logo-tomo.png`, `app-icon.png` (tile) |
| Category tile colours | hex in `tokens.css` as `--cat-<slot>-bg/-fg`; `web/src/lib/colors.ts` only maps a category name to a slot (unknown names take a slot by a stable hash) |

## Tokens (summary — values are in `tokens.css` and DESIGN.md section 6)

- **Brand:** `--tomato-500/600/700/100`, `--blush-400`, `--leaf-500/700/100`,
  `--honey-500/700/100`. Tomato **text** uses `--tomato-700`; `--tomato-600` is the
  fill behind white text (contrast, D-41).
- **Neutrals:** `--bg`, `--bg-glow`, `--surface`, `--surface-sunken`, `--border`,
  `--border-strong`, `--text`, `--text-2`, `--text-3`, `--on-brand`.
- **Semantic:** `--income`, `--expense` (neutral, not red), `--danger`, `--warn`, `--ok`.
- **Radius:** `--r-sm 10`, `--r-md 16`, `--r-lg 24`, `--r-pill`. **Shadows:**
  `--shadow-1`, `--shadow-2`, `--shadow-float`, all warm brown. **Spacing:** `--s-1 … --s-12`.
- **Layout:** `--container-max 1440`, `--content-max 880`, `--sidebar-w 220`,
  `--rail-w 72`, `--panel-w 320`, `--nav-pill-h 64`, `--nav-pill-gap 12`.
- **Motion:** `--ease`, `--dur-fast`, `--dur`. **Scrim:** `--scrim` (brown, behind sheets).

There is **no dark theme** in the code. DESIGN.md section 14 says the direction
(warm dark brown); only the token values would change.

Budget status colours (`components/BudgetBar.tsx`): `ok` → `--leaf-500`, `warn` →
`--honey-500`, `over` → `--tomato-500`, always with a text label.

## Typography

| Role | Font |
|---|---|
| Headings, page titles, big numbers, wordmark | **Fraunces** 500–700, axis `SOFT 100` (`--ff-display`) |
| Body, labels, buttons, data | **DM Sans** 400 / 500 / 600 (`--ff-sans`) |

Both load from Google Fonts in `web/index.html`; Fraunces without italics, so
the italic word on the login title is a synthesised slant until Login is redone.
`body` sets `font-variant-numeric: lining-nums` (Fraunces would otherwise draw
old-style digits, "Rpo" for Rp0); amounts add `tabular-nums` (`.tabular`,
`.tx .amt`, `.metric .value`, `.safe .big`). Money is `Rp15.000`, charts use the
short form `Rp1,5jt` / `Rp15rb` (`src/lib/format.ts`).

## Layout and navigation

One shell, `components/Layout.tsx`; the three modes are CSS only.

| Width | Navigation | Content |
|---|---|---|
| < 768 | Top bar (logo + wordmark, gear to Pengaturan) and a **floating pill**, 64 px, 12 px above the bottom edge (+ safe area): Beranda, Riwayat, **Catat** (middle, 56 px, raised), Rencana, Analitik. Icons only, each with an `aria-label` | one column, 16 px gutter, bottom padding clears the pill |
| 768–1279 | **72 px icon rail**: the same five, Pengaturan and Keluar at the bottom | content to 880 px, 32 px gutter |
| ≥ 1280 | **220 px sidebar** with labels, active item `--tomato-100` / `--tomato-700` | content to 880 px, 40 px gutter, inside a 1440 px container |

Every page has the same left edge. Pages with a side panel have a 880 px content column;
the others use the panel's area for their second column, so their content is up to
1200 px wide from 1280 px (`.cols` puts two cards side by side). The **right panel**
(DESIGN.md section 5) exists for Beranda and Riwayat:
the shell renders an empty `<aside class="panel">` on routes listed in
`PANEL_ROUTES` (`components/Layout.tsx`) and the page fills it with a portal
(`useLayoutPanel()`). It is a 320 px column from 1280 px with a sunken background,
a block under the content in two columns from 768 px, and plain extra content
under 768 px. Beranda's panel is Terbaru and Mendatang; Riwayat's is the filters (month,
category, search) on tablet and desktop, while on mobile the filters are a card above
the list, because a panel under the list would hide them.

Routes: `/login`, `/` Beranda, `/riwayat`, `/catat` (was `/tambah`),
`/rencana` and `/pengaturan` (the old `/kelola`, split), `/analitik`, `/admin`
(admins only; the menu stays lit on Pengaturan there). `/tambah` and `/kelola`
redirect. *Rencana*: total budget, budget cycle, recurring, saving goals.
*Pengaturan*: Kelola User link (admin), Telegram link, categories, accounts, and
Keluar (shown only under 768 px, where there is no sidebar). Both were moved
from the old Kelola page unchanged.

Sheets (`.overlay` + `.sheet`) slide up from the bottom under 768 px and are a
centred dialog from 768 px. Page headers (`PageHead`): eyebrow + title on the
left, controls on the right. A period title reads "Nov 2026" for a calendar
cycle and "5 Okt – 4 Nov 2026" for a custom cycle day.

## Beranda on mobile (Stage 3, under 768 px)

Order, top to bottom (DESIGN.md section 5): the shell's top bar (logo, gear); **summary
strip** (period, Saldo | Pengeluaran, budget bar, one sentence that includes the safe
amount per day); **Catat Cepat**; **Kategori** chips; **Terbaru** (grouped by day, rows
60 px); **Mendatang**. The last two are the side panel, which the shell puts under the
content on mobile. The page title is not repeated (the period is in the strip). Saldo is
Fraunces and scales from 22 px to 32 px with the screen so it fits beside Pengeluaran
without wrapping (about 26 px on a 390 px phone). The goals card and the donut are
desktop only; dated goals still show under Mendatang. First-run and negative-balance
states use the same strip.

## Mascot

The supplied logo, drawn by `components/Tomato.tsx` as an `<img>` of
`/brand/logo-tomo.svg`; `size` is the height. It is never redrawn. The file has
no faceless or other-expression variant, so the old `face` option is gone.
Where it appears: sidebar / top bar (32 px), the Beranda welcome card and the
empty "per kategori" card (96 px, never both at once), Rencana's achieved goals
(22 px), and the Login hero (112 px). No screen has more than one large mascot.

## Components

| Component | File | What it is |
|---|---|---|
| `Layout` | `components/Layout.tsx` | App shell: top bar, sidebar / rail, floating pill, side-panel slot (`useLayoutPanel`) |
| `PageHead` | `components/PageHead.tsx` | H1 28/34 + right-side controls; no eyebrow |
| `SummaryStrip` | `components/SummaryStrip.tsx` | Mobile Beranda's top block: saldo and pengeluaran side by side, budget bar, one friendly sentence (with "Catat pemasukan" below zero or "Atur budget" without a budget) |
| `CategoryChips` | `components/CategoryChips.tsx` | Mobile Beranda's "Kategori" row: this period's categories as chips that scroll sideways; a tap opens Riwayat for that category and period |
| `QuickAdd` | `components/QuickAdd.tsx` | Catat Cepat: input, guess chips (`POST /transactions/quick/preview`, D-42), Enter saves, focus returns, toast with Urungkan / Ubah |
| `Toast` | `components/Toast.tsx` | `ToastProvider` (in `Layout`) and `useToast()`: one message at a time, 5 s, with actions such as "Urungkan" |
| `ConfirmSheet`, `ConfirmButton` | `components/ConfirmSheet.tsx` | "Are you sure?" sheet for every destructive action (delete, unlink); `ConfirmButton` is a button that opens it |
| `CategoryPicker` | `components/CategoryPicker.tsx` | Category tiles for forms: 4 columns, 64 px tile, 12 px label, tomato ring on the chosen one |
| `HomePanel` | `components/HomePanel.tsx` | Beranda's panel: Terbaru (grouped by day) and Mendatang (next recurring items and dated goals) |
| `Sheet` | `components/Sheet.tsx` | Bottom sheet / centred dialog |
| `TxList` + `SwipeRow` | `components/TxList.tsx`, `SwipeRow.tsx` | Rows grouped under "Hari ini" / "Kemarin" / "27 Nov"; tile, title over category, amount; swipe reveals "Ubah" / "Hapus" |
| `TxEditSheet` | `components/TxEditSheet.tsx` | Edit amount, type, category (tiles), account, description, date; delete asks first and can be undone |
| `BudgetBar` | `components/BudgetBar.tsx` | Name, spent of budget, track, and a text status ("52% terpakai", "… mulai menipis", "… sudah lewat") |
| `Donut`, `Bars` | `components/Charts.tsx` | Hand-drawn SVG; total in the donut's centre; a month without data is a thin ghost bar; 12 px axis text; series colours are tokens |
| `Heatmap` | `components/Heatmap.tsx` | Calendar of the budget cycle: five levels cream to honey to tomato, today ringed, with a legend |
| `Tomato` | `components/Tomato.tsx` | The logo image |
| `Icon` | `components/Icon.tsx` | Line icons (stroke 1.75, 24 × 24, `currentColor`); `settings` is a gear |

CSS building blocks in `styles.css`: the shell (`.app`, `.topbar`, `.sidebar`,
`.main`, `.panel`, `.bottomnav`), `.card` + `.card-title`, `.grid-2`,
`.display-num` / `.duo` / `.per-day`, `.notice`, `.empty-state`, `.skeleton`,
`.quick*` (Catat Cepat), `.toast*`, `.btn` (+ `-primary` solid pill, `-danger`,
`-sm`, `-block`, all at least 44 px high), `.field` (48 px, 2 px focus ring),
`.chip`, `.seg`, `.tx` row, `.day-head`, `.cat-badge` (tile from `--tile-bg` /
`--tile-fg`), `.legend`, `.bbar` / `.track`, `.pill`, `.spinner`, `.icon-btn`.

Destructive actions (delete a transaction, category, account, recurring item, goal or
user; unlink Telegram) ask first with a `ConfirmSheet`. Deleting a transaction, from the
swipe row or the edit sheet, then shows a toast with "Urungkan", which posts the same row
again (new id; the receipt link and raw text are not carried over, D-43).

Beranda picks its layout with `useMediaQuery("(max-width: 767px)")`
(`lib/useMediaQuery.ts`) instead of hiding duplicated blocks with CSS, so only one
Catat Cepat input ever exists. The total-budget percentage and status live in one
function, `totalBudgetView()` (`lib/budget.ts`), used by both layouts (gap M10).

Money: `rupiah()` is unchanged (its Python twin gives the same text);
`rupiahSigned()` adds the real minus sign for a balance below zero ("−Rp89.000").

## Motion

- The Catat button bounces once (1 → 1.04 → 1, 220 ms) after a save; the toast
  rises in; the budget fill grows (220 ms); loading placeholders pulse.
- Swipe rows animate with a .18 s transform; vertical scrolling is never
  captured until the gesture is clearly horizontal.
- Floating tomatoes on Login (8 s), spinner (.7 s).
- No hover transitions on cards or rows.
- `prefers-reduced-motion: reduce` turns off the bounce, the float, the spinner,
  the pulse, the swipe and fill transitions; the toast fades for 150 ms instead of rising.

## Voice and tone

Casual, warm, slightly playful Indonesian; never judgemental. Short
confirmations ("✅ Tercatat"), gentle alerts ("🍅 Budget Makan sudah 85% nih —
… Pelan-pelan ya."), friendly empty states with one suggested action.

## PWA and Android

- Manifest (`web/vite.config.ts`): name "TOMO — teman catat keuangan", short
  name "TOMO", `display: standalone`, `lang: id`, `theme_color #C93F35`,
  `background_color #F6ECDD`. Icons: `brand/app-icon.png` (600 px tile, `any`)
  and `brand/logo-tomo.svg`. **No 192 / 512 PNG and no maskable icon yet.**
- Android wrapper: launcher icon and splash from `android/res/`, an injected
  style that turns off zoom, tap highlight and text selection outside inputs.
  Its refresh spinner colours are not part of the web tokens.

## Acceptance check (DESIGN.md section 15, Stage 5)

Checked on 2026-11-29 against a scratch database with demo data, in a desktop browser
(Chromium through Playwright), at 390 / 768 / 1280 / 1536 px. Screenshots:
`redesignUI/stage5-screenshots/` (28 files, every screen at every width).

| # | Item | Result | How it was checked |
|---|---|---|---|
| 1 | No hard-coded values in components | **Pass** | `grep` for hex and `rgba(` outside `tokens.css`: 0. Radius literals in `styles.css`: 0 (the three small ones became tokens). 8 inline `style` props remain, all dynamic (tile colours, bar width, swipe offset, legend swatch) |
| 2 | One shell and one left edge | **Pass** | `main` left edge measured on all 7 routes at 768, 1280 and 1536: identical per width (the 7 px difference at 1536 is the scrollbar). Width: 880 px with a panel, up to 1200 px without |
| 3 | Money uses `lining-nums tabular-nums`; `Rp0` reads as zero | **Pass** | `body` sets lining numerals; amounts add tabular; seen in screenshots. Short form changed to the DESIGN.md spelling "Rp15 rb" / "Rp1,2 jt" (test updated) |
| 4 | Text at least 12 px, main text at least 13 px, contrast at least 4.5:1 | **Pass** | Script over every visible text node on the 7 routes at 1280 and 390, plus the edit sheet: 0 below 12 px, lowest contrast 4.95:1 (white on `--tomato-600`). Disabled controls excluded |
| 5 | Mobile 390: no horizontal scroll, pill does not cover the last content, touch targets at least 44 px | **Pass** | Script on all routes: overflow 0, clearance 24 px or more, no target under 44 px (also at 768). One deliberate exception: the donut legend rows are 36 px on a wide screen with a mouse (1280 px and up, pointer fine) |
| 6 | Catat Cepat works with the keyboard, focus returns, undo exists | **Pass** | Typed and pressed Enter: saved, input empty, focus on the input, toast with "Urungkan"; undo removed the row |
| 7 | Beranda at 1280 and 1536 feels full but airy | **Pass, with a note** | The legend now shows the top five categories plus "Semua n kategori"; the empty area under "Target nabung" is about 170 px at 1536 |
| 8 | One large mascot per screen | **Pass** | Counted logo images 64 px or taller on every route: 0 on app screens, 1 on Login, 1 on first-run Beranda (the empty donut card hides its mascot then) |
| 9 | `prefers-reduced-motion` respected | **Pass** | Emulated "reduce": the Catat button does not bounce, the toast fades for 150 ms instead of rising, no other animation runs |

Other rules checked: no all-caps or letter-spaced text (`text-transform` and
`letter-spacing` do not occur in `styles.css`), no "A · B · C" metadata or arrow in a
sentence, every input has a label (17 labels were linked to their controls in this stage),
lists show rows in the shape of the real ones while loading instead of "no records".

## What still breaks DESIGN.md (after Stage 5)

These are known and unscheduled unless the owner's Stage 5 check adds them.

- **Catat Cepat chips are not editable.** DESIGN.md section 8 wants the guess chips
  themselves to be editable; here they only show the guess. A wrong category is fixed
  after saving, with "Ubah" in the toast (the categorizer learns from that).
- **No "estimated date a goal is reached"** and no "amount left" on a goal (section 11);
  both are calculations the server does not offer.
- **Mobile Beranda uses chips, not a tile grid** (section 5 over section 3, see above).
  Undated goals have no place there.
- **Budget percentage:** `lib/budget.ts` still computes the total-budget percentage and
  status in the browser (gap M10).
- **Undo of a transaction delete is a re-post**, not a restore (D-43). Receipt link and raw
  text of the original are lost.
- **Deleting other things cannot be undone**, only confirmed (category, account, recurring
  item, goal, user).
- **The Catat form** uses a plain date input and a dropdown for the account.
- **Leftover literals:** none in colours. Eight inline `style` props remain, all dynamic
  (tile colours, bar width, swipe offset, legend swatch).
- **Row entry animation (section 10)** is not built: a new row appears without the 220 ms slide.
- **Not tested on real devices:** safe-area insets under the pill, the swipe gesture, the
  native date and month pickers. The layouts were checked in a desktop browser at
  390 / 768 / 1280 / 1536 px (and 360 / 430 for Beranda).

## Wanted, not built

More mascot poses (celebrating, worried, sleeping, searching, holding a
receipt), illustrated empty states, 192 / 512 / maskable PNG icons, an OG
image, celebration confetti, dark mode.
