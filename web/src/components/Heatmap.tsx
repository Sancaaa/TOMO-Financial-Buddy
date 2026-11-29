import { monthShort, rupiah, shortDate, todayInput } from "../lib/format";

const WD = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

// Five levels, cream to honey to tomato (DESIGN.md section 11). The cut-offs are share of the
// busiest day, which is only for colouring; no amount is calculated or shown from it.
function level(total: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (total <= 0) return 0;
  const r = total / max;
  return r > 0.75 ? 4 : r > 0.5 ? 3 : r > 0.25 ? 2 : 1;
}

export function Heatmap({
  days,
  firstWeekday,
}: {
  days: { date: string; total: number }[]; // real dates (YYYY-MM-DD): a cycle can cross two months
  firstWeekday: number; // 0=Senin .. 6=Minggu, of the first date
}) {
  const max = Math.max(1, ...days.map((d) => d.total));
  const blanks = Array.from({ length: firstWeekday });
  // Only when the cycle spans two calendar months do the cells need a month cue.
  const crossesMonths = new Set(days.map((d) => d.date.slice(0, 7))).size > 1;
  const today = todayInput();

  return (
    <div>
      <div className="heat-grid">
        {WD.map((w) => (
          <div key={w} className="heat-wd">{w}</div>
        ))}
        {blanks.map((_, i) => (
          <div key={"b" + i} />
        ))}
        {days.map((d, i) => {
          const dayOfMonth = Number(d.date.slice(8, 10));
          const showMonth = crossesMonths && (i === 0 || dayOfMonth === 1);
          return (
            <div
              key={d.date}
              title={`${shortDate(d.date)}: ${rupiah(d.total)}`}
              className={`heat heat-${level(d.total, max)}${d.date === today ? " today" : ""}`}
            >
              {dayOfMonth}
              {showMonth && <span className="heat-month">{monthShort(d.date.slice(0, 7))}</span>}
            </div>
          );
        })}
      </div>
      <div className="heat-legend" aria-hidden="true">
        <span>Sedikit</span>
        {[0, 1, 2, 3, 4].map((l) => (
          <span key={l} className={`heat heat-${l} swatch`} />
        ))}
        <span>Banyak</span>
      </div>
    </div>
  );
}
