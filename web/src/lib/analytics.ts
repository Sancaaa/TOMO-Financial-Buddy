import type { CompareMode } from "./types";

// Pure helpers for the Analitik / Insight screens (M19, pages.md 3.7 and 5).
// No money maths: every sum, average, percentage and level comes from the server.

export type AnalitikTab = "ringkasan" | "kategori" | "arus-kas";

export const ANALITIK_TABS: { key: AnalitikTab; label: string }[] = [
  { key: "ringkasan", label: "Ringkasan" },
  { key: "kategori", label: "Kategori" },
  { key: "arus-kas", label: "Arus kas & Tahunan" },
];

const TAB_KEYS = new Set<string>(ANALITIK_TABS.map((t) => t.key));

export function tabPath(tab: AnalitikTab): string {
  return `/analitik/${tab}`;
}

/** Tab key from a pathname like "/analitik/kategori"; null for "/analitik" or an unknown path. */
export function tabFromPath(pathname: string): AnalitikTab | null {
  const m = /^\/analitik\/([^/]+)\/?$/.exec(pathname);
  return m && TAB_KEYS.has(m[1]) ? (m[1] as AnalitikTab) : null;
}

export const COMPARE_OPTIONS: { value: CompareMode; label: string; short: string }[] = [
  { value: "avg3", label: "Rata-rata 3 periode", short: "biasanya" },
  { value: "prev", label: "Periode lalu", short: "periode lalu" },
  { value: "avg6", label: "Rata-rata 6 periode", short: "rata-rata 6 periode" },
  { value: "last_year", label: "Periode yang sama tahun lalu", short: "tahun lalu" },
];

export function parseCompare(raw: string | null | undefined): CompareMode {
  return raw === "prev" || raw === "avg3" || raw === "avg6" || raw === "last_year" ? raw : "avg3";
}

export function compareShort(mode: CompareMode, periodsUsed: number): string {
  if (mode === "avg3" || mode === "avg6") {
    const target = mode === "avg3" ? 3 : 6;
    if (periodsUsed > 0 && periodsUsed < target) return `rata-rata ${periodsUsed} periode`;
    return mode === "avg3" ? "biasanya" : "rata-rata 6 periode";
  }
  return COMPARE_OPTIONS.find((o) => o.value === mode)?.short ?? "biasanya";
}

/**
 * Neutral delta text (pages.md 8.3): sign + words, never colour.
 * Example: "+12% dari biasanya", "−5% dari periode lalu", "Sama dengan biasanya".
 */
export function deltaText(
  pct: number | null | undefined,
  mode: CompareMode,
  periodsUsed: number,
  sameDayCutoff?: number | null,
): string | null {
  if (pct === null || pct === undefined || periodsUsed === 0) return null;
  const base = compareShort(mode, periodsUsed);
  const cutoffNote = sameDayCutoff ? ` (s.d. hari ke-${sameDayCutoff})` : "";
  if (pct === 0) return `Sama dengan ${base}${cutoffNote}`;
  const sign = pct > 0 ? `+${pct}%` : `−${Math.abs(pct)}%`;
  return `${sign} dari ${base}${cutoffNote}`;
}

/** Compact delta badge ("+12%", "−5%", "0%"), or null when there is no baseline. */
export function deltaShort(pct: number | null | undefined, periodsUsed: number): string | null {
  if (pct === null || pct === undefined || periodsUsed === 0) return null;
  if (pct === 0) return "0%";
  return pct > 0 ? `+${pct}%` : `−${Math.abs(pct)}%`;
}

/** Integer tenths -> "3,5×" or "3×" (display only; computed on server). */
export function ratioLabel(tenths: number): string {
  const whole = Math.trunc(tenths / 10);
  const frac = Math.abs(tenths % 10);
  return frac === 0 ? `${whole}×` : `${whole},${frac}×`;
}

export interface AnalyticsScope {
  month?: string;
  from?: string;
  to?: string;
  accountIds?: number[];
  compare?: CompareMode;
}

/** Build a clean query string for analytics endpoints from the toolbar scope. */
export function scopeQuery(scope: AnalyticsScope, extra?: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams();
  if (scope.from || scope.to) {
    if (scope.from) qs.set("from", scope.from);
    if (scope.to) qs.set("to", scope.to);
  } else if (scope.month) {
    qs.set("month", scope.month);
  }
  if (scope.compare) qs.set("compare", scope.compare);
  for (const id of scope.accountIds ?? []) {
    qs.append("account_id", String(id));
  }
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      if (v !== undefined && v !== "") qs.set(k, String(v));
    }
  }
  const s = qs.toString();
  return s ? `?${s}` : "";
}
