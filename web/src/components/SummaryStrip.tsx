import { useNavigate } from "react-router-dom";
import { BudgetBar } from "./BudgetBar";
import { PeriodNav } from "./PeriodNav";
import { summarySentence, totalBudgetView } from "../lib/budget";
import { rupiah, rupiahSigned } from "../lib/format";
import { usePeriod } from "../lib/period";
import { useBudgets, useNetWorth, useSummary } from "../lib/queries";

/**
 * Beranda's top block on mobile (DESIGN.md section 5): saldo and this period's spending side
 * by side, the budget bar under them, and one friendly sentence. Desktop has the larger
 * Saldo and Sisa aman cards instead. Mobile Beranda has no page title, so the period control
 * lives at the top of this card.
 */
export function SummaryStrip({ onAddIncome }: { onAddIncome: () => void }) {
  const navigate = useNavigate();
  const { period } = usePeriod();
  const summary = useSummary(period);
  const budgets = useBudgets(period);
  const netWorth = useNetWorth();

  if (!netWorth.data) return <div className="card skeleton skeleton-md" aria-hidden="true" />;

  const total = netWorth.data.total;
  const b = budgets.data;
  const view = b && b.total_budget != null ? totalBudgetView(b) : null;
  const sentence = summarySentence(total, b);

  return (
    <section className="card strip" aria-label="Ringkasan periode ini">
      <div className="strip-period"><PeriodNav /></div>
      <div className="strip-row">
        <div className="stat">
          <div className="stat-label">Saldo total</div>
          <div className={"stat-value hero" + (total < 0 ? " neg" : "")}>{rupiahSigned(total)}</div>
        </div>
        <div className="stat strip-right">
          <div className="stat-label">Pengeluaran periode ini</div>
          <div className="stat-value row">{rupiah(summary.data?.total_expense ?? 0)}</div>
        </div>
      </div>

      {view && (
        <div className="mt-3">
          <BudgetBar label="Budget periode ini" spent={view.spent} budget={view.total} pct={view.pct} status={view.status} />
        </div>
      )}

      <p className="stat-caption strip-line">{sentence}</p>
      {total < 0 && (
        <button className="btn btn-sm" onClick={onAddIncome}>Catat pemasukan</button>
      )}
      {total >= 0 && !view && (
        <button className="btn btn-sm" onClick={() => navigate("/rencana")}>Atur budget</button>
      )}
    </section>
  );
}
