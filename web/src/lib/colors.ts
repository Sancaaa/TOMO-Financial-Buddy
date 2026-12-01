import type { Slice } from "../components/Charts";
// Category colours (DESIGN.md section 6). The hex values live in tokens.css as
// --cat-<slot>-bg / --cat-<slot>-fg; this file only says which slot a category uses, so
// there is no colour literal here.
const SLOTS = [
  "makan", "transport", "jajan", "hiburan", "kesehatan", "kos", "kuliah", "kuota", "lainnya",
] as const;
type Slot = (typeof SLOTS)[number];

const NAME_SLOT: Record<string, Slot> = {
  Makan: "makan",
  Transport: "transport",
  Jajan: "jajan",
  Hiburan: "hiburan",
  Kesehatan: "kesehatan",
  Kos: "kos",
  Kuliah: "kuliah",
  "Kuota/Pulsa": "kuota",
  Lainnya: "lainnya",
};

// The default income categories. A user-made income category is told apart by `income`.
const INCOME_NAMES = new Set(["Kiriman", "Beasiswa", "Gaji/Freelance"]);

export interface CategoryTone {
  bg: string; // tile background
  fg: string; // icon colour, also the chart colour
}

function slotTone(slot: Slot | "income"): CategoryTone {
  return { bg: `var(--cat-${slot}-bg)`, fg: `var(--cat-${slot}-fg)` };
}

/**
 * The pair for a category. Names without a fixed slot take one from the list by a stable
 * hash of the name, so a category keeps its colour between visits ("rotating", DESIGN.md).
 */
export function categoryTone(name: string | null | undefined, income = false): CategoryTone {
  if (income || (name && INCOME_NAMES.has(name))) return slotTone("income");
  if (!name) return slotTone("lainnya");
  const fixed = NAME_SLOT[name];
  if (fixed) return slotTone(fixed);
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return slotTone(SLOTS[h % SLOTS.length]);
}

export const TOP_SLICES = 5;

/**
 * Donut / list slices (pages.md 8.7): the first five categories take the first five chart hues,
 * everything else is one grey "Lainnya". A category literally called "Lainnya" always goes into
 * the grey bucket so the name never appears twice. The server already sorts by amount.
 * The grey slice's `value` is only the size of its arc (drawing). It is never DISPLAYED: a
 * summed amount would be money maths in the web (CLAUDE.md), so the row shows a count of
 * categories instead. A "Lainnya" amount needs the server to return it (a later API change).
 */
export function chartSlices(items: { name: string; total: number; share_pct?: number | null }[]): Slice[] {
  const named = items.filter((c) => c.name !== "Lainnya");
  const top: Slice[] = named.slice(0, TOP_SLICES).map((c, i) => ({
    name: c.name,
    value: c.total,
    color: `var(--chart-${i + 1})`,
    slot: i + 1,
    pct: c.share_pct ?? undefined,
  }));
  const rest = [...named.slice(TOP_SLICES), ...items.filter((c) => c.name === "Lainnya")];
  if (rest.length === 0) return top;
  if (rest.length === 1 && rest[0].name === "Lainnya") {
    return [
      ...top,
      {
        name: "Lainnya",
        value: rest[0].total,
        color: "var(--chart-other)",
        slot: "other",
        pct: rest[0].share_pct ?? undefined,
      },
    ];
  }
  const value = rest.reduce((sum, c) => sum + c.total, 0); // arc size only, see above
  return [...top, { name: "Lainnya", value, color: "var(--chart-other)", slot: "other", rest: true, count: rest.length }];
}
