import { useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import { CategoryChips } from "../components/CategoryChips";
import { CategoryDonut } from "../components/Charts";
import { HomePanel } from "../components/HomePanel";
import { InsightList } from "../components/InsightList";
import { useLayoutPanel } from "../components/Layout";
import { PageHead } from "../components/PageHead";
import { QuickAdd } from "../components/QuickAdd";
import { SummaryStrip } from "../components/SummaryStrip";
import { Tomato } from "../components/Tomato";
import { Icon } from "../components/Icon";
import { BudgetBar } from "../components/BudgetBar";
import { deltaText } from "../lib/analytics";
import { totalBudgetView } from "../lib/budget";
import { chartSlices } from "../lib/colors";
import { rupiah, rupiahSigned } from "../lib/format";
import { usePeriod } from "../lib/period";
import { useBudgetAlerts, useBudgets, useCategories, useGoals, useInsights, useNetWorth, useSummary } from "../lib/queries";
import { useMediaQuery } from "../lib/useMediaQuery";

// A card shows a summary and never grows with the data (pages.md 8.2); the rest is behind
// "Lihat semua".
const MAX_ACCOUNTS = 3;
const MAX_GOALS = 3;

/**
 * Beranda. Desktop and tablet: Catat Cepat, then a card grid (Saldo, Budget, per category,
 * goals); the right panel (Terbaru, Mendatang) is rendered by HomePanel.
 * Mobile (< 768 px, DESIGN.md section 5): the summary strip, Catat Cepat, the category chips,
 * then the same panel content below. Same data and hooks; only the blocks differ.
 */
export function Dashboard() {
  const { period: month } = usePeriod(); // the URL's period, else the cycle that holds today (D-32)
  const summary = useSummary(month);
  const budgets = useBudgets(month);
  const alerts = useBudgetAlerts();
  const insights = useInsights(month, 3);
  const goals = useGoals();
  const netWorth = useNetWorth();
  const { data: categories } = useCategories();
  const navigate = useNavigate();
  const panelEl = useLayoutPanel();
  const mobile = useMediaQuery("(max-width: 767px)"); // below this the shell has no sidebar
  const [preset, setPreset] = useState<{ id: number; text: string } | undefined>();

  const catMap = new Map((categories ?? []).map((c) => [c.name, c.id]));
  function drilldown(name: string) {
    const id = catMap.get(name);
    const qs = new URLSearchParams();
    if (month) qs.set("periode", month);
    if (id) qs.set("kategori", String(id));
    navigate(`/riwayat?${qs}`);
  }
  const analyticsPath = `/analitik${month ? `?periode=${month}` : ""}`;
  // Put text in Catat Cepat and focus it (the box is the one place to record anything).
  const focusQuick = (text = "") => setPreset({ id: Date.now(), text });

  const slices = chartSlices(summary.data?.per_category ?? []);

  const firstRun =
    summary.data && netWorth.data && summary.data.count === 0 &&
    netWorth.data.total === 0 && budgets.data?.total_budget == null;
  const goalList = goals.data ?? [];
  const accountList = netWorth.data?.accounts ?? [];
  const alertList = alerts.data?.alerts ?? [];
  const expDelta = summary.data
    ? deltaText(summary.data.expense_delta_pct, "avg3", summary.data.baseline_periods, summary.data.same_day_cutoff)
    : null;
  const incDelta = summary.data
    ? deltaText(summary.data.income_delta_pct, "avg3", summary.data.baseline_periods, summary.data.same_day_cutoff)
    : null;
  const insightItems = insights.data?.items ?? [];

  return (
    <>
      {!mobile && <PageHead period />}

      {firstRun && (
        <div className="card empty-state">
          <Tomato size={96} />
          <h2 className="card-title">Selamat datang di TOMO</h2>
          <p className="muted">
            Atur saldo awal akunmu di Akun dan budget bulanan di Rencana. Atau langsung
            catat pengeluaran pertamamu di kolom di bawah.
          </p>
          <button className="btn btn-primary" onClick={() => navigate("/akun")}>
            Atur sekarang
          </button>
        </div>
      )}

      {alertList.length > 0 && (
        <div className="notice" role="status">
          {alertList.map((m, i) => (
            <div key={i} className="ico-txt">
              <Icon name="alert" size={18} /> {m}
            </div>
          ))}
        </div>
      )}

      {mobile && <SummaryStrip onAddIncome={() => focusQuick("gaji ")} />}

      <QuickAdd preset={preset} />

      {mobile ? (
        <>
          <CategoryChips items={summary.data?.per_category ?? []} onPick={drilldown} />
          {!firstRun && insights.data && (insightItems.length > 0 || insights.data.periods_used === 0) && (
            <div className="card">
              <div className="between mb-2">
                <h2 className="card-title mb-0">Insight</h2>
                <Link className="linkbtn" to={analyticsPath}>Semua</Link>
              </div>
              <InsightList items={insightItems} periodsUsed={insights.data.periods_used} compact />
            </div>
          )}
        </>
      ) : (
        <div className="card-grid">
          {/* Saldo */}
          <div className="card card-m">
            <h2 className="card-title">Saldo</h2>
            {netWorth.data ? (
              <>
                <div className="stat">
                  <div className="stat-label">Total semua akun</div>
                  <div className={"stat-value hero" + (netWorth.data.total < 0 ? " neg" : "")}>{rupiahSigned(netWorth.data.total)}</div>
                </div>
                {netWorth.data.total < 0 && (
                  <div className="stack-xs mt-2">
                    <p className="muted">Saldo di bawah nol. Sudah catat pemasukan bulan ini?</p>
                    <button className="btn btn-sm self-start" onClick={() => focusQuick("gaji ")}>
                      Catat pemasukan
                    </button>
                  </div>
                )}
                <div className="stat-row">
                  <div className="stat">
                    <div className="stat-label">Pengeluaran</div>
                    <div className="stat-value row">{rupiah(summary.data?.total_expense ?? 0)}</div>
                    {expDelta && <div className="stat-caption">{expDelta}</div>}
                  </div>
                  <div className="stat">
                    <div className="stat-label">Pemasukan</div>
                    <div className="stat-value row income">{rupiah(summary.data?.total_income ?? 0)}</div>
                    {incDelta && <div className="stat-caption">{incDelta}</div>}
                  </div>
                </div>
                {accountList.length > 0 && (
                  <div className="legend mt-3">
                    {accountList.slice(0, MAX_ACCOUNTS).map((a) => (
                      <div className="li" key={a.id}>
                        <span className="nm">{a.name}</span>
                        <span className="vl tabular">{rupiahSigned(a.balance)}</span>
                      </div>
                    ))}
                  </div>
                )}
                {accountList.length > MAX_ACCOUNTS && (
                  <Link className="card-more" to="/akun">Lihat semua</Link>
                )}
              </>
            ) : (
              <div className="skeleton skeleton-sm" aria-hidden="true" />
            )}
          </div>

          {/* Budget and the safe amount per day: the planner's headline number */}
          {budgets.data?.total_budget != null ? (() => {
            const b = budgets.data;
            const { spent, total, pct, status } = totalBudgetView(b);
            const showReserved = b.reserved_recurring > 0;
            const showUnbudgeted = !b.total_budget_explicit && b.unbudgeted_spent > 0;
            return (
              <div className="card card-m">
                <h2 className="card-title">Budget periode ini</h2>
                <div className="stat">
                  <div className="stat-label">Sisa aman per hari</div>
                  <div className="stat-value hero">
                    {b.safe_to_spend != null ? rupiah(b.safe_to_spend) : "—"}
                    <span className="stat-unit">/hari</span>
                  </div>
                  <div className="stat-caption">
                    {b.days_left} hari lagi
                    {b.exhaust_day ? `. Dengan laju ini, budget habis sekitar tanggal ${b.exhaust_day}.` : "."}
                  </div>
                </div>
                <div className="mt-3">
                  <BudgetBar label="Total periode ini" spent={spent} budget={total} pct={pct} status={status} />
                </div>
                {(showReserved || showUnbudgeted) && (
                  <div className="stat-row">
                    {showReserved && (
                      <div className="stat">
                        <div className="stat-label">Disisihkan untuk tagihan rutin</div>
                        <div className="stat-value row">{rupiah(b.reserved_recurring)}</div>
                      </div>
                    )}
                    {showUnbudgeted && (
                      <div className="stat">
                        <div className="stat-label">Belanja tanpa budget</div>
                        <div className="stat-value row">{rupiah(b.unbudgeted_spent)}</div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })() : (
            <div className="card card-m">
              <h2 className="card-title">Budget periode ini</h2>
              {(budgets.data?.projected_month_total ?? 0) > 0 && budgets.data && (
                <div className="stat">
                  <div className="stat-label">Perkiraan total akhir periode</div>
                  <div className="stat-value hero">{rupiah(budgets.data.projected_month_total)}</div>
                  <div className="stat-caption">
                    Dari rata-rata {rupiah(budgets.data.avg_daily_spend)} per hari.
                  </div>
                </div>
              )}
              <p className="muted mt-2">
                Atur budget supaya kamu tahu berapa sisa aman untuk dibelanjakan tiap hari.
              </p>
              <button className="btn btn-primary mt-3 self-start" onClick={() => navigate("/rencana/budget")}>
                Atur budget
              </button>
            </div>
          )}

          {/* Per category: top five hues and one grey "Lainnya" */}
          <div className="card card-m">
            <h2 className="card-title">Pengeluaran per kategori</h2>
            {slices.length === 0 ? (
              <div className="empty-state">
                {!firstRun && <Tomato size={96} />}
                <p className="muted">Belum ada pengeluaran periode ini. Yuk catat yang pertama.</p>
                <button className="btn btn-sm" onClick={() => focusQuick()}>Catat pengeluaran</button>
              </div>
            ) : (
              <CategoryDonut
                slices={slices}
                total={summary.data?.total_expense ?? 0}
                size={150}
                onPick={drilldown}
                onPickRest={() => navigate(analyticsPath)}
              />
            )}
            {slices.some((s) => s.rest) && (
              <Link className="card-more" to={analyticsPath}>Lihat semua</Link>
            )}
          </div>

          {/* Savings goals */}
          <div className="card card-m">
            <h2 className="card-title">Target nabung</h2>
            {goalList.length === 0 ? (
              <div className="empty-state">
                <p className="muted">Belum ada target. Mulai dari yang kecil, misalnya dana darurat atau liburan.</p>
                <button className="btn btn-sm" onClick={() => navigate("/rencana/target")}>
                  Buat target
                </button>
              </div>
            ) : (
              <div className="bbars">
                {goalList.slice(0, MAX_GOALS).map((g) => (
                  <div key={g.id} className="stack-xs">
                    <BudgetBar
                      label={g.name}
                      spent={g.saved_amount}
                      budget={g.target_amount}
                      pct={g.pct}
                      status="ok"
                      statusLabel="terkumpul"
                    />
                    {g.achieved && <span className="pill ico-txt"><Icon name="trophy" size={13} /> Tercapai</span>}
                  </div>
                ))}
              </div>
            )}
            {goalList.length > MAX_GOALS && <Link className="card-more" to="/rencana/target">Lihat semua</Link>}
          </div>

          {/* Insight strip (pages.md 3.2, 5.6): up to three shared insight sentences */}
          {!firstRun && insights.data && (
            <div className="card card-l">
              <div className="between mb-2">
                <h2 className="card-title mb-0">Insight periode ini</h2>
                <Link className="linkbtn" to={analyticsPath}>Lihat semua di Analitik</Link>
              </div>
              <InsightList items={insightItems} periodsUsed={insights.data.periods_used} compact />
            </div>
          )}
        </div>
      )}

      {panelEl && createPortal(<HomePanel />, panelEl)}
    </>
  );
}
