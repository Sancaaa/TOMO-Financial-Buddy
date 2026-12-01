import { Icon, categoryIcon } from "./Icon";
import { categoryTone } from "../lib/colors";
import type { Category } from "../lib/types";

/**
 * Category tiles for forms (DESIGN.md section 8): a 4-column grid of 64px tiles with a 12px
 * label under each; the chosen one has a 2px tomato ring. Tapping the chosen tile again clears
 * it ("tanpa kategori"). Replaces the long dropdown on the Catat form and the edit sheet.
 */
export function CategoryPicker({
  categories,
  value,
  onChange,
  income = false,
  compact = false,
}: {
  categories: Category[];
  value: number | null;
  onChange: (id: number | null) => void;
  income?: boolean;
  compact?: boolean;
}) {
  return (
    <div className={"tiles" + (compact ? " tiles-compact" : "")} role="radiogroup" aria-label="Kategori">
      {categories.map((c) => {
        const tone = categoryTone(c.name, income || c.type === "income", c.color);
        const on = value === c.id;
        return (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={on}
            className={"tile-btn" + (on ? " on" : "")}
            onClick={() => onChange(on ? null : c.id)}
          >
            <span className="tile" style={{ "--tile-bg": tone.bg, "--tile-fg": tone.fg } as React.CSSProperties}>
              <Icon name={categoryIcon(c.icon, c.name)} size={compact ? 15 : 24} />
            </span>
            <span className="tile-label">{c.name}</span>
          </button>
        );
      })}
    </div>
  );
}
