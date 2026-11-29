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

/** Chart / legend colour for a category. */
export function categoryColor(name: string | null | undefined, income = false): string {
  return categoryTone(name, income).fg;
}
