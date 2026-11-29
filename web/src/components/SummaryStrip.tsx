import { useNavigate } from "react-router-dom";
import { BudgetBar } from "./BudgetBar";
import { totalBudgetView } from "../lib/budget";
import { periodLabel, rupiah, rupiahSigned } from "../lib/format";
import { useBudgets, useCycle, useNetWorth, useSummary } from "../lib/queries";

/**
 * Beranda's top block on mobile (DESIGN.md section 5): saldo and this period's spending side
 * by side, the budget bar under them, and one friendly sentence. Desktop has the larger
 * Saldo and Sisa aman cards instead.
 */
export function SummaryStrip({ onAddIncome }: { onAddIncome: () => void }) {
  const navigate = useNavigate();
  const cycle = useCycle();
  const month = cycle.data?.current_period;
  const summary = useSummary(month);
  const budgets = useBudgets();
  const netWorth = useNetWorth();

  if (!netWorth.data) return <div className="card skeleton skeleton-md" aria-hidden="true" />;

  const total = netWorth.data.total;
  const b = budgets.data;
  const view = b && b.total_budget != null ? totalBudgetView(b) : null;

  let sentence: string;
  if (total < 0) sentence = "Saldo di bawah nol. Sudah catat pemasukan bulan ini?";
  else if (view && b)
    sentence = view.line + (b.safe_to_spend != null ? ` Sisa aman ${rupiah(b.safe_to_spend)} per hari.` : "");
  else sentence = "Atur budget supaya kamu tahu sisa aman untuk dibelanjakan tiap hari.";

  return (
    <section className="card strip" aria-label="Ringkasan bulan ini">
      {cycle.data && (
        <div className="strip-period">
          {periodLabel(cycle.data.current_period, cycle.data.cycle_start_day, cycle.data)}
        </div>
      )}
      <div className="strip-row">
        <div>
          <div className="label">Saldo</div>
          <div className="strip-saldo tabular">{rupiahSigned(total)}</div>
        </div>
        <div className="strip-right">
          <div className="label">Pengeluaran</div>
          <div className="strip-out tabular">{rupiah(summary.data?.total_expense ?? 0)}</div>
        </div>
      </div>

      {view && (
        <div className="mt-3">
          <BudgetBar label="Budget bulan ini" spent={view.spent} budget={view.total} pct={view.pct} status={view.status} />
        </div>
      )}

      <p className="strip-line">{sentence}</p>
      {total < 0 && (
        <button className="btn btn-sm" onClick={onAddIncome}>Catat pemasukan</button>
      )}
      {total >= 0 && !view && (
        <button className="btn btn-sm" onClick={() => navigate("/rencana")}>Atur budget</button>
      )}
    </section>
  );
}
