import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BatchAdd } from "../components/BatchAdd";
import { BudgetOverviewChart, CategoryDonut, type BudgetCategoryRow } from "../components/Charts";
import { Icon } from "../components/Icon";
import { PageHead } from "../components/PageHead";
import { GoalIcon } from "../components/PlanGoals";
import { SummaryStrip } from "../components/SummaryStrip";
import { Tomato } from "../components/Tomato";
import { TxEditSheet } from "../components/TxEditSheet";
import { TxList } from "../components/TxList";
import { accountSlots } from "../lib/accounts";
import { deltaShort, deltaText } from "../lib/analytics";
import { totalBudgetView } from "../lib/budget";
import { categoryTone, chartSlices } from "../lib/colors";
import { rupiah, rupiahShort, rupiahSigned } from "../lib/format";
import { usePeriod } from "../lib/period";
import { sortGoalsByPriority } from "../lib/plan";
import {
  useBudgets,
  useCategories,
  useGoals,
  useNetWorth,
  useSummary,
  useTransactions,
} from "../lib/queries";
import type { Transaction } from "../lib/types";
import { useMediaQuery } from "../lib/useMediaQuery";

const MAX_GOALS = 4;
const MAX_BUDGET_CATS = 4;
const MAX_RECENT = 10;

const signedRp = (n: number) => (n > 0 ? "+" + rupiah(n) : rupiahSigned(n));

type CategoryChartMode = "expense" | "income";

/**
 * Beranda (D-59) — clean 3-column portal on desktop:
 *   - Left: Navigation sidebar (Layout)
 *   - Center: PageHead -> 4-cell KPI strip -> 2 layers (4 cards total):
 *       Layer 1: Catat cepat (BatchAdd) | Per kategori Donut (Pengeluaran / Pemasukan toggle)
 *       Layer 2: Target tabungan (horizontal pill rows) | Budget vs Aktual (3-zone gauge + category lines)
 *   - Right: Pure History sidebar (Riwayat terbaru, click to edit)
 * Budget alerts live inside the urgent red NotificationBell; Sorotan and Dompet cards are omitted.
 */
export function Dashboard() {
  const { period: month } = usePeriod();
  const summary = useSummary(month);
  const budgets = useBudgets(month);
  const goals = useGoals();
  const netWorth = useNetWorth();
  const recent = useTransactions({ month, limit: MAX_RECENT }, month !== undefined);
  const { data: categories } = useCategories();
  const navigate = useNavigate();
  const mobile = useMediaQuery("(max-width: 767px)");
  const [catMode, setCatMode] = useState<CategoryChartMode>("expense");
  const [preset, setPreset] = useState<{ id: number; text: string } | undefined>();
  const [selectedTx, setSelectedTx] = useState<Transaction | null>(null);

  const expCatMap = new Map(
    (categories ?? []).filter((c) => c.type === "expense").map((c) => [c.name, c.id]),
  );
  const catColorById = new Map((categories ?? []).map((c) => [c.id, c.color]));
  const incCatMap = new Map(
    (categories ?? []).filter((c) => c.type === "income").map((c) => [c.name, c.id]),
  );

  function drilldown(name: string, type: CategoryChartMode = "expense") {
    const id = (type === "income" ? incCatMap : expCatMap).get(name);
    const qs = new URLSearchParams();
    if (month) qs.set("periode", month);
    if (id) qs.set("kategori", String(id));
    qs.set("tipe", type);
    navigate(`/riwayat?${qs}`);
  }

  const periodQs = month ? `?periode=${month}` : "";
  const analyticsPath = `/analitik/kategori${periodQs}`;
  const focusQuick = (text = "") => setPreset({ id: Date.now(), text });

  const s = summary.data;
  const activeRawCats = catMode === "income" ? (s?.income_per_category ?? []) : (s?.per_category ?? []);
  const activeSlices = chartSlices(activeRawCats);
  const activeTotal = catMode === "income" ? (s?.total_income ?? 0) : (s?.total_expense ?? 0);

  const firstRun =
    s &&
    netWorth.data &&
    s.count === 0 &&
    netWorth.data.total === 0 &&
    budgets.data?.total_budget == null;
  const sortedGoals = sortGoalsByPriority(goals.data ?? []);
  const accountList = netWorth.data?.accounts ?? [];
  const accSlots = accountSlots(accountList.map((a) => a.id));
  const bp = s?.baseline_periods ?? 0;
  const incDelta = deltaShort(s?.income_delta_pct, bp);
  const expDelta = deltaShort(s?.expense_delta_pct, bp);

  const b = budgets.data;
  const totalBudget = b && b.total_budget != null ? totalBudgetView(b) : null;
  const budgetCatRows: BudgetCategoryRow[] = b
    ? [...b.categories]
        .filter((c) => c.budget > 0)
        .sort((a, x) => x.pct - a.pct)
        .slice(0, MAX_BUDGET_CATS)
        .map((c) => ({
          categoryId: c.category_id,
          name: c.name,
          spent: c.spent,
          budget: c.budget,
          pct: c.pct,
          color: categoryTone(c.name, false, catColorById.get(c.category_id)).fg,
        }))
    : [];
  const hasBudget = totalBudget !== null || budgetCatRows.length > 0;

  const quickHeader = (
    <div className="card-head tight">
      <h2 className="card-title">Catat cepat</h2>
      <div className="home-shortcuts">
        <Link className="home-shortcut" to="/catat?tab=form">Form</Link>
        <Link className="home-shortcut" to="/catat?tab=ocr">Struk</Link>
        <Link className="home-shortcut" to="/catat?tab=transfer">Transfer</Link>
      </div>
    </div>
  );

  return (
    <div className="home-layout-grid">
      <div className="home-main">
        {!mobile && <PageHead title="Beranda" period periodAlign="right" />}

        {firstRun && (
          <div className="card empty-state">
            <Tomato size={80} />
            <h2 className="card-title">Selamat datang di TOMO</h2>
            <p className="muted">
              Atur saldo awal akunmu di Akun dan budget bulanan di Rencana, atau langsung catat
              transaksi pertamamu di bawah.
            </p>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate("/akun")}>
              Atur sekarang
            </button>
          </div>
        )}

        {mobile ? (
          <SummaryStrip onAddIncome={() => focusQuick("gaji ")} />
        ) : (
          <div className="rstrip plan-kpi" aria-label="Ringkasan beranda">
            <div className="stat rstrip-cell">
              <span className="stat-label">Saldo total</span>
              <span className={"stat-value mid tabular" + ((netWorth.data?.total ?? 0) < 0 ? " neg" : "")}>
                {netWorth.data ? rupiahSigned(netWorth.data.total) : "—"}
              </span>
              {netWorth.data && netWorth.data.total < 0 && (
                <button type="button" className="linkbtn kpi-cap" onClick={() => focusQuick("gaji ")}>
                  Catat pemasukan
                </button>
              )}
            </div>
            <div className="stat rstrip-cell">
              <span className="stat-label">Pemasukan</span>
              <span className="stat-value mid income tabular">{s ? rupiah(s.total_income) : "—"}</span>
              {incDelta && (
                <span
                  className="kpi-cap"
                  title={deltaText(s?.income_delta_pct, "avg3", bp, s?.same_day_cutoff) ?? undefined}
                >
                  {incDelta} vs biasanya
                </span>
              )}
            </div>
            <div className="stat rstrip-cell">
              <span className="stat-label">Pengeluaran</span>
              <span className="stat-value mid tabular">{s ? rupiah(s.total_expense) : "—"}</span>
              {expDelta && (
                <span
                  className="kpi-cap"
                  title={deltaText(s?.expense_delta_pct, "avg3", bp, s?.same_day_cutoff) ?? undefined}
                >
                  {expDelta} vs biasanya
                </span>
              )}
            </div>
            <div className="stat rstrip-cell">
              <span className="stat-label">Selisih</span>
              <span
                className={
                  "stat-value mid tabular" +
                  (s && s.net < 0 ? " neg" : s && s.net > 0 ? " income" : "")
                }
              >
                {s ? signedRp(s.net) : "—"}
              </span>
              {s && s.savings_rate !== null && (
                <span className="kpi-cap">Tabungan {s.savings_rate}%</span>
              )}
            </div>
          </div>
        )}

        {/* Layer 1: Catat cepat + Per kategori (Pengeluaran / Pemasukan) */}
        <div className="home-grid">
          <BatchAdd preset={preset} header={quickHeader} rowsCount={mobile ? 2 : 4} />

          <section className="card home-donut">
            <div className="card-head">
              <h2 className="card-title">Per kategori</h2>
              <div className="mini-seg" role="tablist" aria-label="Jenis kategori">
                <button
                  type="button"
                  role="tab"
                  aria-selected={catMode === "expense"}
                  className={catMode === "expense" ? "active" : ""}
                  onClick={() => setCatMode("expense")}
                >
                  Pengeluaran
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={catMode === "income"}
                  className={catMode === "income" ? "active" : ""}
                  onClick={() => setCatMode("income")}
                >
                  Pemasukan
                </button>
              </div>
            </div>

            {activeSlices.length === 0 ? (
              <div className="home-empty">
                <p className="muted">
                  {catMode === "income"
                    ? "Belum ada pemasukan periode ini."
                    : "Belum ada pengeluaran periode ini."}
                </p>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => focusQuick(catMode === "income" ? "gaji " : "")}
                >
                  {catMode === "income" ? "Catat pemasukan" : "Catat pengeluaran"}
                </button>
              </div>
            ) : (
              <CategoryDonut
                slices={activeSlices}
                total={activeTotal}
                size={148}
                ariaLabel={catMode === "income" ? "Pemasukan per kategori" : "Pengeluaran per kategori"}
                onPick={(name) => drilldown(name, catMode)}
                onPickRest={() => navigate(analyticsPath)}
              />
            )}
          </section>
        </div>

        {/* Layer 2: Target tabungan + Budget vs Aktual */}
        <div className="home-grid">
          <section className="card">
            <div className="card-head">
              <span className="home-card-title-wrap">
                <span className="home-card-ic" aria-hidden="true">
                  <Icon name="target" size={18} />
                </span>
                <h2 className="card-title">Target tabungan</h2>
              </span>
              <Link className="btn btn-sm" to="/rencana/target">
                <Icon name="plus" size={15} />
                <span>Tambah</span>
              </Link>
            </div>

            {goals.isLoading ? (
              <div className="skeleton skeleton-sm" aria-hidden="true" />
            ) : sortedGoals.length === 0 ? (
              <div className="home-empty">
                <p className="muted">Belum ada target tabungan.</p>
                <button type="button" className="btn btn-sm" onClick={() => navigate("/rencana/target")}>
                  Buat target
                </button>
              </div>
            ) : (
              <div className="goal-pill-list">
                {sortedGoals.slice(0, MAX_GOALS).map((g) => (
                  <Link
                    key={g.id}
                    to="/rencana/target"
                    className="goal-pill-row"
                    title={`${g.name}: ${rupiah(g.saved_amount)} / ${rupiah(g.target_amount)} (${g.pct}%)`}
                  >
                    <span className="goal-pill-ic" aria-hidden="true">
                      <GoalIcon goal={g} size={18} />
                    </span>
                    <span className="goal-pill-name">{g.name}</span>
                    <span className="goal-pill-pct tabular">{g.pct}%</span>
                    <span className="goal-pill-track" aria-hidden="true">
                      <span
                        className={"goal-pill-fill" + (g.achieved ? " done" : "")}
                        style={{ width: `${Math.min(g.pct, 100)}%` }}
                      />
                    </span>
                    <span className="goal-pill-amt tabular">
                      {rupiahShort(g.saved_amount)}
                      <span className="goal-pill-sep"> / </span>
                      {rupiahShort(g.target_amount)}
                    </span>
                    <span className="goal-pill-chev" aria-hidden="true">
                      <Icon name="chevron-right" size={16} />
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <h2 className="card-title">Budget vs Aktual</h2>
              <Link className="linkbtn" to={`/rencana/budget${periodQs}`}>Atur</Link>
            </div>
            {budgets.isLoading ? (
              <div className="skeleton skeleton-sm" aria-hidden="true" />
            ) : !hasBudget ? (
              <div className="home-empty">
                <p className="muted">Belum ada budget untuk periode ini.</p>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => navigate(`/rencana/budget${periodQs}`)}
                >
                  Atur budget
                </button>
              </div>
            ) : (
              <BudgetOverviewChart
                total={
                  totalBudget
                    ? {
                        spent: totalBudget.spent,
                        budget: totalBudget.total,
                        pct: totalBudget.pct,
                      }
                    : null
                }
                categories={budgetCatRows}
                onPickCategory={(name) => drilldown(name, "expense")}
                onPickTotal={() => navigate(`/rencana/budget${periodQs}`)}
              />
            )}
          </section>
        </div>
      </div>

      {/* Right sidebar: purely History */}
      <aside className="home-rail" aria-label="Riwayat terbaru">
        <div className="card-head">
          <h2 className="card-title">Riwayat terbaru</h2>
          <Link className="linkbtn" to={`/riwayat${periodQs}`}>Semua</Link>
        </div>
        <TxList
          items={recent.data?.items ?? []}
          onSelect={setSelectedTx}
          loading={recent.isLoading}
          showAccount
          accountSlots={accSlots}
        />
      </aside>

      {selectedTx && <TxEditSheet tx={selectedTx} onClose={() => setSelectedTx(null)} />}
    </div>
  );
}
