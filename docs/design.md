# Design

The visual design **as it exists** in `web/` (everything lives in one file,
[`web/src/styles.css`](../web/src/styles.css)). The direction is decision D-22:
*warm editorial, tomato-themed*. Screenshots for reference go in `stitch/web/`
(desktop) and `stitch/pwa/` (mobile); they are not committed.

## The core rule: two layers

A finance app is read every day, so numbers must be easy to read.

1. **Personality in the chrome, calm in the data.** Grain, big serif italics,
   floating tomatoes, tilted cards live in the *chrome*: login, page headers,
   navigation, empty states, mascot moments. *Data surfaces* — transaction
   lists, amounts, charts, forms — stay quiet and high-contrast. Decoration
   never covers a number.
2. **Warm, not cold.** Cream, tomato, leaf green, brown ink. No blue.
3. **Character, not clutter.** Grain + one or two tomatoes + a serif title is
   enough.
4. **Friendly, never judgemental.** Playful Indonesian copy; the mascot is
   concerned when money runs low, never scolding.

## Colour tokens

Defined on `:root` in `styles.css`. **There is no dark theme in the code**:
no `prefers-color-scheme` rule and no dark values exist. The dark column below
is the proposal from the old design doc, kept so the work is ready when dark
mode is scheduled (it is in "After the MVP").

| Token | Light (in code) | Dark (proposed, not in code) | Used for |
|---|---|---|---|
| `--cream` | `#f4ead9` | `#211812` | Page background, metric tiles, hover |
| `--cream-2` | `#ecdfca` | `#2A201A` | Progress track, heatmap empty cell |
| `--paper` | `#fffaf1` | `#2A201A` | Cards, sheets, inputs, nav bars |
| `--sand` | `#dcccb2` | `#3A2E24` | Strong borders, tilted-card border |
| `--border` | `#e7dbc4` | `#3A2E24` | Hairlines between rows |
| `--ink` | `#201105` | `#F2ECE3` | Main text, expense amounts |
| `--ink-soft` | `#4a3626` | — | Secondary text |
| `--ink-muted` | `#86735c` | — | Hints, captions, inactive nav |
| `--tomato` | `#de3b26` | `#D9564A` | Brand, primary action, links, active icon |
| `--tomato-bright` | `#ff5638` | — | Gradient start of primary buttons |
| `--tomato-deep` | `#ab2415` | — | Active nav text, delete swipe action |
| `--tomato-pale` | `#fbd4cb` | — | Active nav background, focus ring, active chip |
| `--tomato-tint` | `#fce9e3` | — | Page wash, active menu row |
| `--leaf` | `#3fa74c` | — | Budget "ok" |
| `--leaf-dark` | `#237a2c` | — | Income amounts, pill text |
| `--leaf-tint` | `#e2efd7` | — | Pill background |
| `--gold` | `#e6a52c` | — | Accent gradient end |
| `--gold-tint` | `#f8eccf` | — | Page wash |
| `--warning` | `#e0982a` | — | Budget "warn" (70–99%) |
| `--danger` | `#c8341f` | — | Budget "over" (≥100%), errors, danger button |

Other tokens: `--radius-card: 15px`, `--radius-control: 11px`, pills `999px`;
shadows `--shadow-card`, `--shadow-lift`, `--shadow-tomato` (warm brown, never
grey); `--nav-h: 66px`.

Budget status colours: `ok` → `--leaf`, `warn` → `--warning`, `over` →
`--danger` (`components/BudgetBar.tsx`).

Known drift: the mascot SVG (`Tomato.tsx`), the chart palette, the PWA
manifest (`theme_color #C0392B`, `background_color #F2ECE3`) and
`index.html`'s `theme-color` still use the older palette values, not the
tokens above.

### Chart palette per category (`src/lib/colors.ts`)

| Category | Colour | | Category | Colour |
|---|---|---|---|---|
| Makan | `#C0392B` | | Hiburan | `#9B5C6B` |
| Jajan | `#D9992E` | | Kesehatan | `#D98C7A` |
| Transport | `#8C6239` | | Lainnya | `#A89A86` |
| Kuota/Pulsa | `#5B8C7B` | | Kiriman | `#4CAF50` |
| Kos | `#7D5A50` | | Beasiswa | `#6FAF52` |
| Kuliah | `#4C7A34` | | Gaji/Freelance | `#2E7D32` |

Any other category name gets a stable colour from a 9-colour fallback list
(hash of the name). The heatmap mixes `--tomato` into `--cream-2` by
intensity.

## Typography

| Role | Font | Notes |
|---|---|---|
| Headings, page titles, big numbers, wordmark | **Playfair Display** 700 / 900, italic 400 / 700 | `--ff-display`; page title `clamp(26px, 5vw, 38px)`, metric value 26 px, safe-to-spend 30 px, login title 40 px |
| Body, labels, buttons, data | **DM Sans** 400 / 500 | `--ff-sans`; body 15 px / 1.55 |
| Every amount | DM Sans with `font-variant-numeric: tabular-nums` | class `.tabular`, also on `.tx .amt` |
| Eyebrow labels | DM Sans, 11–11.5 px, uppercase, letter-spacing .14–.18 em | `.pagehead .eyebrow`, `.section-title`, `.eyebrow-sm` |

Fonts load from Google Fonts in `web/index.html`. Money is formatted
`Rp15.000`; charts use the short form `Rp1,5jt` / `Rp15rb`
(`src/lib/format.ts`).

## Texture and decoration

- **Grain**: a fixed, click-through SVG noise layer (`.grain`, opacity .5 of a
  5% noise) over everything.
- **Wash**: two radial gradients (tomato tint top-right, gold tint
  bottom-left) on `body::before`, fixed to the viewport.
- **Floating tomatoes**: `.deco-float` at 16% opacity, an 8 s float animation;
  only in chrome (login, sidebar footer).
- **Tilted card**: `.card.tilt`, 1.5 px sand border, rotated −1.4°, straightens
  on focus — for special moments, not regular data.
- **Accent card**: `.card.accent`, a 4 px tomato→gold strip on top.

## Layout

| Width | Layout |
|---|---|
| < 1024 px (mobile, tablet) | One column, `max-width: 600px`, centered. Fixed bottom nav (66 px + safe area): Beranda, Riwayat, **Tambah** (raised round tomato button), Analitik, and a burger menu holding Kelola (+ Admin for admins) and logout |
| ≥ 1024 px (desktop) | Sticky sidebar 240 px (wordmark, all nav items, decorative tomato, logout) + content up to 1080 px; `.cols` becomes two equal columns |

Sheets (`.overlay` + `.sheet`) slide up from the bottom on mobile and become a
centered dialog on desktop. Page headers (`PageHead`): eyebrow + serif title on
the left, controls (e.g. month picker) on the right. Narrow pages use
`.narrow` (760 px) or `.narrow-sm` (560 px).

Routes: `/login`, `/` Beranda, `/riwayat`, `/tambah`, `/analitik`, `/kelola`,
`/admin` (admins only).

## Components

| Component | File | What it is |
|---|---|---|
| `Layout` | `components/Layout.tsx` | App shell: sidebar, bottom nav, burger sheet |
| `PageHead` | `components/PageHead.tsx` | Eyebrow + serif title + right-side controls |
| `Sheet` | `components/Sheet.tsx` | Bottom sheet / centered dialog |
| `TxList` + `SwipeRow` | `components/TxList.tsx`, `SwipeRow.tsx` | Transaction rows; swipe left reveals "Ubah" / "Hapus"; tap opens the edit sheet; Enter/Space work |
| `TxEditSheet` | `components/TxEditSheet.tsx` | Edit amount, type, category, account, description, date |
| `BudgetBar` | `components/BudgetBar.tsx` | Name, spent / budget, coloured track, "habis ~tgl N" |
| `Donut`, `Bars` | `components/Charts.tsx` | Hand-drawn SVG; values in `<title>` tooltips |
| `Heatmap` | `components/Heatmap.tsx` | Month calendar, Monday first, intensity by spend |
| `Tomato` | `components/Tomato.tsx` | Mascot SVG, optional face, sizes |
| `Icon` | `components/Icon.tsx` | Line icons (stroke 1.8, 24 × 24, `currentColor`) for nav, categories, actions |

CSS building blocks in `styles.css`: `.card` (+ `.pad-sm`, `.tilt`,
`.accent`), `.btn` (+ `-primary` gradient with tomato glow, `-danger`, `-sm`,
`-block`), `.field` (tomato focus ring), `.metrics` / `.metric`, `.chip`,
`.seg` (segmented control), `.tx` row and `.cat-badge` (icon on a 15% tint
of the category colour), `.legend`, `.bbar` / `.track`, `.pill`, `.spinner`,
`.icon-btn`.

Transaction rows: category badge, description (one line, ellipsis; a small
camera icon when it came from a receipt), meta line (category · date), amount
on the right — expenses in `--ink`, income in `--leaf-dark` with a `+`.
Transfers show "Cash → GoPay" and "Transfer · date".

## Motion

- Buttons scale to .98 when pressed; the add button to .94.
- Swipe rows animate with a .18 s transform; vertical scrolling is never
  captured until the gesture is clearly horizontal.
- Floating tomatoes (8 s), spinner (.7 s), budget fill (.3 s), card hover
  lift on desktop.
- `prefers-reduced-motion: reduce` turns off the float, the spinner and the
  swipe transition.

## Voice and tone

Casual, warm, slightly playful Indonesian; never judgemental. Short
confirmations ("✅ Tercatat"), gentle alerts ("🍅 Budget Makan sudah 85% nih —
… Pelan-pelan ya."), friendly empty states with one suggested action. The 🍅
is Tomo's signature; use it sparingly near data.

## PWA and Android

- Manifest (`web/vite.config.ts`): name "TOMO — teman catat keuangan", short
  name "TOMO", `display: standalone`, `lang: id`, one SVG icon
  (`public/tomo.svg`, `any maskable`). No PNG icons yet.
- Android wrapper: launcher icon and splash from `android/res/`, refresh
  spinner in tomato / leaf / gold on paper, and an injected style that turns
  off zoom, tap highlight and text selection outside inputs.

## Wanted, not built

From the old design direction (kept as ideas, not scheduled): more mascot
poses (celebrating, worried, sleeping, searching, holding a receipt), illustrated
empty states, more category icons, PNG PWA icons (192, 512, maskable) and an
Apple touch icon, an OG image, a locked-up wordmark, celebration confetti.
