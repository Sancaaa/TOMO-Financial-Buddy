import { Icon, categoryIcon } from "./Icon";
import { categoryTone } from "../lib/colors";
import { rupiahShort } from "../lib/format";
import { useCategories } from "../lib/queries";

/**
 * "Kategori" row on mobile Beranda (DESIGN.md section 5): where this period's money went,
 * as chips you scroll sideways; the only horizontal scroll allowed on mobile. Tapping one
 * opens Riwayat for that category and period, same as a legend row on desktop.
 */
export function CategoryChips({
  items,
  onPick,
}: {
  items: { name: string; total: number }[];
  onPick: (name: string) => void;
}) {
  const { data: categories } = useCategories();
  const byName = new Map((categories ?? []).filter((c) => c.type === "expense").map((c) => [c.name, c]));

  return (
    <section className="stack-xs">
      <h2 className="card-title tight">Kategori</h2>
      {items.length === 0 ? (
        <p className="hint">Belum ada pengeluaran bulan ini. Ketik di kolom di atas untuk mulai.</p>
      ) : (
        <div className="cat-scroll">
          {items.map((c) => {
            const meta = byName.get(c.name);
            const tone = categoryTone(c.name, false, meta?.color);
            return (
              <button key={c.name} type="button" className="cat-chip" onClick={() => onPick(c.name)}>
                <span
                  className="cat-badge sm"
                  style={{ "--tile-bg": tone.bg, "--tile-fg": tone.fg } as React.CSSProperties}
                >
                  <Icon name={categoryIcon(meta?.icon, c.name)} size={18} />
                </span>
                <span className="cat-chip-text">
                  <span className="cat-chip-name">{c.name}</span>
                  <span className="cat-chip-sum tabular">{rupiahShort(c.total)}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
