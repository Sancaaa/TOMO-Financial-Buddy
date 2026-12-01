import { useMemo } from "react";
import { BudgetBar } from "./BudgetBar";
import { groupByDate } from "./PlanBills";
import { GoalIcon, GoalRing } from "./PlanGoals";
import { totalBudgetView } from "../lib/budget";
import { rupiah, shortDate, weekdayDate } from "../lib/format";
import { PRIORITY_LABEL, sortGoalsByPriority } from "../lib/plan";
import { usePeriod } from "../lib/period";
import { useBudgets, useGoals, useUpcoming, useWorkspace } from "../lib/queries";

/**
 * Rencana ringan (mobile & tablet, < 1280px): strictly read-only quick check.
 * Shows current budget progress, upcoming bills (14 days), and priority-ordered goals.
 * Editing budgets, recurring items, goals and cycles lives on desktop.
 */
export function PlanLight() {
  const { period } = usePeriod();
  const ws = useWorkspace(period);
  const budgets = useBudgets(period);
  const upcoming = useUpcoming(14);
  const goals = useGoals();

  const w = ws.data;
  const bData = budgets.data;
  const totalView = bData && bData.total_budget != null ? totalBudgetView(bData) : null;
  const byId = useMemo(
    () => new Map((bData?.categories ?? []).map((c) => [c.category_id, c])),
    [bData],
  );
  const budgetedRows = useMemo(
    () => (w?.rows ?? []).filter((r) => r.plan_source !== "none" && byId.has(r.category_id)),
    [w, byId],
  );
  const sortedGoals = useMemo(() => sortGoalsByPriority(goals.data ?? []), [goals.data]);

  return (
    <>
      <section className="card stack" aria-label="Budget periode ini">
        <div className="card-head">
          <h2 className="card-title">Budget {w?.label ?? "periode ini"}</h2>
          {w && <span className="hint">{shortDate(w.start)} – {shortDate(w.end)}</span>}
        </div>
        {!w || budgets.isLoading ? (
          <div className="skeleton skeleton-md" aria-busy="true" />
        ) : budgetedRows.length === 0 && !totalView ? (
          <p className="hint">Belum ada budget yang diatur.</p>
        ) : (
          <div className="bbars">
            {totalView && (
              <BudgetBar
                label="Total budget"
                spent={totalView.spent}
                budget={totalView.total}
                pct={totalView.pct}
                status={totalView.status}
              />
            )}
            {budgetedRows.map((r) => {
              const b = byId.get(r.category_id)!;
              return (
                <BudgetBar
                  key={r.category_id}
                  label={r.name}
                  spent={b.spent}
                  budget={b.budget}
                  pct={b.pct}
                  status={b.status}
                />
              );
            })}
          </div>
        )}
      </section>

      <section className="card stack" aria-label="Tagihan 14 hari ke depan">
        <h2 className="card-title">Tagihan 14 hari ke depan</h2>
        {upcoming.isLoading ? (
          <div className="skeleton skeleton-sm" aria-busy="true" />
        ) : (upcoming.data ?? []).length === 0 ? (
          <p className="hint">Tidak ada tagihan atau pemasukan berulang dalam 14 hari ke depan.</p>
        ) : (
          <ol className="billcal">
            {groupByDate(upcoming.data ?? []).map((g) => (
              <li key={g.date} className="billday">
                <span className="billday-date">{weekdayDate(g.date)}</span>
                <ul className="billday-items">
                  {g.items.map((b, i) => (
                    <li key={b.recurring_id + "-" + i} className="billitem">
                      <span className="billitem-name">
                        {b.description || (b.type === "income" ? "Pemasukan" : "Tagihan")}
                        {b.installment && <span className="hint"> {b.installment}</span>}
                      </span>
                      <span className={"tabular " + (b.type === "income" ? "inc" : "")}>
                        {b.type === "income" ? "+" : ""}{rupiah(b.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="card stack" aria-label="Target">
        <h2 className="card-title">Target</h2>
        {goals.isLoading ? (
          <div className="skeleton skeleton-sm" aria-busy="true" />
        ) : sortedGoals.length === 0 ? (
          <p className="hint">Belum ada target tabungan.</p>
        ) : (
          <div className="goalrows">
            {sortedGoals.map((g) => (
              <div key={g.id} className="goalrow">
                <GoalRing pct={g.pct} size={52}><GoalIcon goal={g} size={18} /></GoalRing>
                <div className="goalrow-body">
                  <span className="nm">{g.name}</span>
                  <span className="hint tabular">{rupiah(g.saved_amount)} dari {rupiah(g.target_amount)}</span>
                </div>
                <span className="hint">{g.achieved ? "Tercapai" : PRIORITY_LABEL[g.priority].replace("Prioritas ", "")}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <p className="wide-note">Atur budget, tagihan, dan target lengkapnya di layar lebar.</p>
    </>
  );
}
