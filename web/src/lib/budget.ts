import type { BudgetOverview } from "./types";

// A friendly sentence for the budget status (DESIGN.md section 2: never judgemental).
export const STATUS_LINE = {
  ok: "Masih aman, santai saja.",
  warn: "Budget mulai menipis. Pelan-pelan ya.",
  over: "Budget bulan ini sudah terlewati. Tidak apa-apa, atur ulang langkahmu.",
} as const;

export type BudgetStatus = keyof typeof STATUS_LINE;

/**
 * Percentage and status of the TOTAL budget, for the one place that shows them (Beranda).
 * Gap M10: the server sends pct and status per category but not for the total, so the web
 * works it out here; when GET /budgets sends them, this function is the only thing to delete.
 */
export function totalBudgetView(b: BudgetOverview) {
  const spent = b.total_spent;
  const total = b.total_budget ?? 0;
  const pct = total > 0 ? Math.round((spent / total) * 100) : 0;
  const status: BudgetStatus = pct >= 100 ? "over" : pct >= 70 ? "warn" : "ok";
  return { spent, total, pct, status, line: STATUS_LINE[status] };
}
