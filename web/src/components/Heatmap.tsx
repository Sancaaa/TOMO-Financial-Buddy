import { useState } from "react";
import { Link } from "react-router-dom";
import { Sheet } from "./Sheet";
import { TxList } from "./TxList";
import { monthShort, rupiah, rupiahShort, shortDate, todayInput } from "../lib/format";
import { useTransactions } from "../lib/queries";
import type { HeatmapDay } from "../lib/types";

const WD = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

/**
 * Spending calendar (pages.md 8.4, F5/F6):
 * - Colour = total spent that day, in server-computed absolute levels (0..4) against daily
 *   budget allowance or usual daily spend (thresholds come from the server, zero web maths).
 * - Legend prints the actual rupiah ranges + caption "Warna = total pengeluaran hari itu".
 * - Today = small dot under the number. Selected = tomato outline; tapping opens a sheet
 *   with that day's rows.
 */
export function Heatmap({
  days,
  firstWeekday,
  thresholds,
  referenceSource = "none",
  accountIds,
}: {
  days: HeatmapDay[];
  firstWeekday: number; // 0=Senin .. 6=Minggu, of the first date
  thresholds?: [number, number, number];
  referenceSource?: "budget" | "usual" | "none";
  accountIds?: number[];
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const blanks = Array.from({ length: firstWeekday });
  // Only when the cycle spans two calendar months do the cells need a month cue.
  const crossesMonths = new Set(days.map((d) => d.date.slice(0, 7))).size > 1;
  const today = todayInput();

  const dayTxs = useTransactions(
    {
      from: selected ?? "",
      to: selected ?? "",
      type: "expense",
      account_id: accountIds && accountIds.length > 0 ? accountIds : undefined,
    },
    selected !== null,
  );

  const selectedDay = selected ? days.find((d) => d.date === selected) : null;
  const hasThresholds = thresholds && thresholds[2] > 0;
  const refCaption =
    referenceSource === "budget"
      ? "Warna = total pengeluaran hari itu (dibanding batas harian budget)."
      : referenceSource === "usual"
        ? "Warna = total pengeluaran hari itu (dibanding rata-rata harian biasanya)."
        : "Warna = total pengeluaran hari itu.";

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
          const isToday = d.date === today;
          const isSelected = d.date === selected;
          return (
            <button
              type="button"
              key={d.date}
              title={`${shortDate(d.date)}: ${rupiah(d.total)}`}
              aria-label={`${shortDate(d.date)}, pengeluaran ${rupiah(d.total)}`}
              aria-pressed={isSelected}
              onClick={() => setSelected(d.date)}
              className={`heat heat-${d.level}${isToday ? " today" : ""}${isSelected ? " selected" : ""}`}
            >
              <span>{dayOfMonth}</span>
              {showMonth && <span className="heat-month">{monthShort(d.date.slice(0, 7))}</span>}
              {isToday && <span className="heat-today-dot" aria-hidden="true" />}
            </button>
          );
        })}
      </div>

      <div className="heat-legend-ranges" aria-label="Skala warna pengeluaran harian">
        {hasThresholds ? (
          <>
            <span className="heat-leg-item"><span className="heat heat-0 swatch" /> Rp0</span>
            <span className="heat-leg-item"><span className="heat heat-1 swatch" /> ≤ {rupiahShort(thresholds[0])}</span>
            <span className="heat-leg-item"><span className="heat heat-2 swatch" /> ≤ {rupiahShort(thresholds[1])}</span>
            <span className="heat-leg-item"><span className="heat heat-3 swatch" /> ≤ {rupiahShort(thresholds[2])}</span>
            <span className="heat-leg-item"><span className="heat heat-4 swatch" /> &gt; {rupiahShort(thresholds[2])}</span>
          </>
        ) : (
          <>
            <span className="heat-leg-item"><span className="heat heat-0 swatch" /> Rp0</span>
            <span className="heat-leg-item"><span className="heat heat-2 swatch" /> Ada pengeluaran</span>
          </>
        )}
      </div>
      <p className="hint mt-2">{refCaption}</p>

      {selected && (
        <Sheet
          title={`Pengeluaran ${shortDate(selected)}`}
          onClose={() => setSelected(null)}
        >
          <div className="stack-sm">
            {selectedDay && (
              <div className="stat">
                <span className="stat-label">Total hari ini</span>
                <span className="stat-value mid tabular">{rupiah(selectedDay.total)}</span>
              </div>
            )}
            {dayTxs.isLoading ? (
              <div className="skeleton skeleton-sm" aria-busy="true" />
            ) : (dayTxs.data?.items.length ?? 0) === 0 ? (
              <p className="muted">Tidak ada pengeluaran tercatat di hari ini.</p>
            ) : (
              <TxList items={dayTxs.data?.items ?? []} />
            )}
            <Link
              className="btn btn-sm self-start"
              to={`/riwayat?dari=${selected}&sampai=${selected}&tipe=expense`}
            >
              Buka di Riwayat
            </Link>
          </div>
        </Sheet>
      )}
    </div>
  );
}
