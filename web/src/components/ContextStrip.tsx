import { BudgetBar } from "./BudgetBar";
import { summarySentence, totalBudgetView } from "../lib/budget";
import { rupiah, rupiahSigned } from "../lib/format";
import { usePeriod } from "../lib/period";
import { useBudgets, useNetWorth, useSummary } from "../lib/queries";

/**
 * The compact context strip under the page title (pages.md 2.5): saldo, spending of the
 * period, a thin total-budget bar and one sentence. Same data and the same sentence as
 * Beranda's SummaryStrip; no maths of its own.
 */
export function ContextStrip() {
  const { period } = usePeriod();
  const netWorth = useNetWorth();
  const summary = useSummary(period);
  const budgets = useBudgets(period);

  if (!netWorth.data) return <div className="ctxstrip skeleton skeleton-sm" aria-hidden="true" />;

  const total = netWorth.data.total;
  const b = budgets.data;
  const view = b && b.total_budget != null ? totalBudgetView(b) : null;

  return (
    <section className="ctxstrip" aria-label="Ringkasan periode ini">
      <div className="stat">
        <div className="stat-label">Saldo total</div>
        <div className="stat-value row">{rupiahSigned(total)}</div>
      </div>
      <div className="stat">
        <div className="stat-label">Pengeluaran periode ini</div>
        <div className="stat-value row">{rupiah(summary.data?.total_expense ?? 0)}</div>
      </div>
      {view && (
        <div className="ctxstrip-bar">
          <BudgetBar label="Budget" spent={view.spent} budget={view.total} pct={view.pct} status={view.status} />
        </div>
      )}
      <p className="stat-caption ctxstrip-line">{summarySentence(total, b)}</p>
    </section>
  );
}
