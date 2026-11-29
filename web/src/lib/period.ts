import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { useCycle } from "./queries";

// One shared period for the pages that look at a budget cycle (pages.md 2.5). It lives in
// the URL as `?periode=2026-11`, so a link, a reload and the browser's back button all keep
// it. The label is the cycle's name from the server (D-32); the hook never works out dates.

const PERIOD_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** The label if it is a well-formed "YYYY-MM", else null (a hand-edited URL must not reach the API). */
export function parsePeriod(raw: string | null | undefined): string | null {
  return raw && PERIOD_RE.test(raw) ? raw : null;
}

/** "2026-11" moved by `delta` months; "2026-01" -1 gives "2025-12". Label arithmetic only. */
export function shiftPeriod(label: string, delta: number): string {
  const m = PERIOD_RE.exec(label);
  if (!m) return label;
  const index = Number(m[1]) * 12 + (Number(m[2]) - 1) + delta;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}-${String(month).padStart(2, "0")}`;
}

export interface PeriodState {
  /** the chosen period, else the cycle that holds today; undefined until the server has said */
  period: string | undefined;
  /** the cycle that holds today (the newest period there is data for) */
  currentPeriod: string | undefined;
  canNext: boolean;
  prev: () => void;
  next: () => void;
  /** choose a period; one equal to today's cycle is dropped from the URL */
  setPeriod: (label: string) => void;
}

export function usePeriod(): PeriodState {
  const [params, setParams] = useSearchParams();
  const cycle = useCycle();
  const currentPeriod = cycle.data?.current_period;
  const period = parsePeriod(params.get("periode")) ?? currentPeriod;

  const setPeriod = useCallback(
    (label: string) => {
      const clean = parsePeriod(label);
      if (!clean) return;
      // keep the other parameters (a category filter in Riwayat, for example)
      setParams(
        (old) => {
          const p = new URLSearchParams(old);
          if (clean === currentPeriod) p.delete("periode");
          else p.set("periode", clean);
          return p;
        },
        { replace: true },
      );
    },
    [currentPeriod, setParams],
  );

  // No period after today's: there is nothing to look at there yet.
  const canNext = period !== undefined && currentPeriod !== undefined && period < currentPeriod;

  return {
    period,
    currentPeriod,
    canNext,
    prev: () => period && setPeriod(shiftPeriod(period, -1)),
    next: () => period && canNext && setPeriod(shiftPeriod(period, 1)),
    setPeriod,
  };
}
