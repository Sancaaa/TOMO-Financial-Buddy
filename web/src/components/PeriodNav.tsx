import { useRef } from "react";
import { Icon } from "./Icon";
import { periodLabel } from "../lib/format";
import { usePeriod } from "../lib/period";
import { useCycle, useSummary } from "../lib/queries";

/**
 * The one period control (pages.md 2.5): the period's name with ‹ › around it. Tapping the
 * name opens the browser's own month picker. The text is `periodLabel`, so the dates are the
 * ones the server sent. With `heading` the name is the page's h1 (Beranda); without it the
 * name is plain text next to the page title.
 */
export function PeriodNav({
  heading = false,
  range,
}: {
  heading?: boolean;
  /** A free range or all time is on (Riwayat): show its text and a way back instead of ‹ › */
  range?: { text: string; onReset: () => void };
}) {
  const { period, canNext, prev, next, setPeriod } = usePeriod();
  const cycle = useCycle();
  const summary = useSummary(period); // only for the dates of the period
  const pickRef = useRef<HTMLInputElement>(null);

  const text = period
    ? periodLabel(period, cycle.data?.cycle_start_day ?? 1, summary.data)
    : "Periode";

  function openPicker() {
    const el = pickRef.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus(); // browsers without showPicker(): the focused input still takes typing
    }
  }

  if (range) {
    return (
      <div className="periodnav">
        <span className="periodnav-range">{range.text}</span>
        <button type="button" className="btn btn-sm" onClick={range.onReset}>Kembali ke periode</button>
      </div>
    );
  }

  const label = (
    <button type="button" className="periodnav-label" onClick={openPicker} aria-label={`Pilih periode, sekarang ${text}`}>
      {text}
    </button>
  );

  return (
    <div className="periodnav">
      <button type="button" className="icon-btn" onClick={prev} disabled={!period} aria-label="Periode sebelumnya">
        <Icon name="chevron-left" size={20} />
      </button>
      {heading ? <h1>{label}</h1> : label}
      <button type="button" className="icon-btn" onClick={next} disabled={!canNext} aria-label="Periode berikutnya">
        <Icon name="chevron-right" size={20} />
      </button>
      {/* the picker itself; the visible control is the button above */}
      <input
        ref={pickRef}
        type="month"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        value={period ?? ""}
        onChange={(e) => e.target.value && setPeriod(e.target.value)}
      />
    </div>
  );
}
