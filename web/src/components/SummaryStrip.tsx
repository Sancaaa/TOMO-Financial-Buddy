import { useNavigate } from "react-router-dom";
import { BudgetBar } from "./BudgetBar";
import { PeriodNav } from "./PeriodNav";
import { totalBudgetView } from "../lib/budget";
import { rupiah, rupiahSigned } from "../lib/format";
import { usePeriod } from "../lib/period";
import { useBudgets, useNetWorth, useSummary } from "../lib/queries";

/**
 * Beranda's top summary card on mobile (< 768 px, D-58):
 * Period selector, total saldo (DM Sans tabular), Masuk & Keluar, and optional budget bar.
 * No Sisa aman per hari prose.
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

  return (
    <section className="card strip" aria-label="Ringkasan periode ini">
      <div className="strip-period"><PeriodNav /></div>
      <div className="stat">
        <div className="stat-label">Saldo total</div>
        <div className={"stat-value mid tabular" + (total < 0 ? " neg" : "")}>{rupiahSigned(total)}</div>
      </div>

      <div className="stat-row mt-2">
        <div className="stat">
          <div className="stat-label">Pemasukan</div>
          <div className="stat-value row income tabular">{rupiah(summary.data?.total_income ?? 0)}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Pengeluaran</div>
          <div className="stat-value row tabular">{rupiah(summary.data?.total_expense ?? 0)}</div>
        </div>
      </div>

      {view && (
        <div className="mt-3">
          <BudgetBar label="Budget periode ini" spent={view.spent} budget={view.total} pct={view.pct} status={view.status} />
        </div>
      )}

      {total < 0 ? (
        <button type="button" className="btn btn-sm mt-3 self-start" onClick={onAddIncome}>
          Catat pemasukan
        </button>
      ) : !view ? (
        <button type="button" className="btn btn-sm mt-3 self-start" onClick={() => navigate("/rencana")}>
          Atur budget
        </button>
      ) : null}
    </section>
  );
}
