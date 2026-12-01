import { BudgetBar } from "./BudgetBar";
import { Icon } from "./Icon";
import { summarySentence, totalBudgetView } from "../lib/budget";
import { rupiah, rupiahSigned } from "../lib/format";
import { usePeriod } from "../lib/period";
import { useBudgets, useNetWorth, useSummary } from "../lib/queries";

/**
 * Compact context strip under the page title: Saldo total (primary, red when negative),
 * Pemasukan (green) and Pengeluaran (neutral) for the period, plus optional budget bar
 * and status note.
 */
export function ContextStrip() {
  const { period } = usePeriod();
  const netWorth = useNetWorth();
  const summary = useSummary(period);
  const budgets = useBudgets(period);

  if (!netWorth.data) return <div className="ctxstrip skeleton skeleton-sm" aria-hidden="true" />;

  const total = netWorth.data.total;
  const income = summary.data?.total_income ?? 0;
  const expense = summary.data?.total_expense ?? 0;
  const b = budgets.data;
  const view = b && b.total_budget != null ? totalBudgetView(b) : null;
  const sentence = summarySentence(total, b);

  return (
    <section className="ctxstrip" aria-label="Ringkasan periode ini">
      <div className="ctxstrip-stats">
        <div className="stat ctxstrip-primary">
          <div className="stat-label">Saldo total</div>
          <div className={"stat-value mid" + (total < 0 ? " neg" : "")}>
            {rupiahSigned(total)}
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">Pemasukan</div>
          <div className="stat-value row income">
            {income > 0 ? `+${rupiah(income)}` : rupiah(0)}
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">Pengeluaran</div>
          <div className="stat-value row">{rupiah(expense)}</div>
        </div>
      </div>
      {view && (
        <div className="ctxstrip-bar">
          <BudgetBar label="Budget" spent={view.spent} budget={view.total} pct={view.pct} status={view.status} />
        </div>
      )}
      {sentence && (
        <p className={"stat-caption ctxstrip-line" + (total < 0 ? " ctxstrip-warn" : "")}>
          {total < 0 && <Icon name="alert" size={15} />}
          <span>{sentence}</span>
        </p>
      )}
    </section>
  );
}
