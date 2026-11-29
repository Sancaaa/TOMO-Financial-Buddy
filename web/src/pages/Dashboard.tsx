import { useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { CategoryChips } from "../components/CategoryChips";
import { Donut } from "../components/Charts";
import { HomePanel } from "../components/HomePanel";
import { useLayoutPanel } from "../components/Layout";
import { PageHead } from "../components/PageHead";
import { QuickAdd } from "../components/QuickAdd";
import { SummaryStrip } from "../components/SummaryStrip";
import { Tomato } from "../components/Tomato";
import { Icon } from "../components/Icon";
import { BudgetBar } from "../components/BudgetBar";
import { totalBudgetView } from "../lib/budget";
import { categoryColor } from "../lib/colors";
import { periodLabel, rupiah, rupiahShort, rupiahSigned } from "../lib/format";
import { useBudgetAlerts, useBudgets, useCategories, useCycle, useGoals, useNetWorth, useSummary } from "../lib/queries";
import { useMediaQuery } from "../lib/useMediaQuery";

/**
 * Beranda. Desktop and tablet: Catat Cepat, then Saldo and Sisa aman cards, then the category
 * donut and the goals; the right panel (Terbaru, Mendatang) is rendered by HomePanel.
 * Mobile (< 768 px, DESIGN.md section 5): the summary strip, Catat Cepat, the category chips,
 * then the same panel content below. Same data and hooks; only the blocks differ.
 */
export function Dashboard() {
  const cycle = useCycle();
  const month = cycle.data?.current_period; // the server says which cycle today is in (D-32)
  const summary = useSummary(month);
  const budgets = useBudgets();
  const alerts = useBudgetAlerts();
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
    if (month) qs.set("month", month);
    if (id) qs.set("category_id", String(id));
    navigate(`/riwayat?${qs}`);
  }
  // Put text in Catat Cepat and focus it (the box is the one place to record anything).
  const focusQuick = (text = "") => setPreset({ id: Date.now(), text });

  const slices = (summary.data?.per_category ?? []).map((c) => ({
    name: c.name,
    value: c.total,
    color: categoryColor(c.name),
  }));

  const firstRun =
    summary.data && netWorth.data && summary.data.count === 0 &&
    netWorth.data.total === 0 && budgets.data?.total_budget == null;
  const goalList = goals.data ?? [];
  const alertList = alerts.data?.alerts ?? [];

  return (
    <>
      {!mobile && (
        <PageHead
          title={cycle.data ? periodLabel(cycle.data.current_period, cycle.data.cycle_start_day, cycle.data) : "Bulan ini"}
        />
      )}

      {firstRun && (
        <div className="card empty-state">
          <Tomato size={96} />
          <h2 className="card-title">Selamat datang di TOMO</h2>
          <p className="muted">
            Atur saldo awal akunmu di Pengaturan dan budget bulanan di Rencana. Atau langsung
            catat pengeluaran pertamamu di kolom di bawah.
          </p>
          <button className="btn btn-primary" onClick={() => navigate("/pengaturan")}>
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
        <CategoryChips items={summary.data?.per_category ?? []} onPick={drilldown} />
      ) : (
        <>
          <div className="grid-2">
            {/* Saldo */}
            <div className="card">
              <h2 className="card-title">Saldo</h2>
              {netWorth.data ? (
                <>
                  <div className="display-num tabular">{rupiahSigned(netWorth.data.total)}</div>
                  {netWorth.data.total < 0 ? (
                    <div className="stack-xs mt-2">
                      <p className="muted">Saldo di bawah nol. Sudah catat pemasukan bulan ini?</p>
                      <button className="btn btn-sm self-start" onClick={() => focusQuick("gaji ")}>
                        Catat pemasukan
                      </button>
                    </div>
                  ) : (
                    <p className="hint">di {netWorth.data.accounts.length} akun</p>
                  )}
                  <div className="duo">
                    <div>
                      <div className="label">Pengeluaran bulan ini</div>
                      <div className="num tabular">{rupiah(summary.data?.total_expense ?? 0)}</div>
                    </div>
                    <div>
                      <div className="label">Pemasukan bulan ini</div>
                      <div className="num tabular income">{rupiah(summary.data?.total_income ?? 0)}</div>
                    </div>
                  </div>
                  {netWorth.data.accounts.length > 0 && (
                    <div className="legend mt-3">
                      {netWorth.data.accounts.map((a) => (
                        <div className="li" key={a.id}>
                          <span className="nm">{a.name}</span>
                          <span className="vl tabular">{rupiahSigned(a.balance)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="skeleton skeleton-sm" aria-hidden="true" />
              )}
            </div>

            {/* Budget dan sisa aman per hari: the planner's headline number */}
            {budgets.data?.total_budget != null ? (() => {
              const b = budgets.data;
              const { spent, total, pct, status, line } = totalBudgetView(b);
              return (
                <div className="card">
                  <h2 className="card-title">Sisa aman per hari</h2>
                  <div className="display-num tabular">
                    {b.safe_to_spend != null ? rupiah(b.safe_to_spend) : "—"}
                    <span className="per-day">/hari</span>
                  </div>
                  <p className="muted">{line}</p>
                  <p className="hint">
                    {b.days_left} hari lagi
                    {b.exhaust_day ? `. Dengan laju ini, budget habis sekitar tanggal ${b.exhaust_day}.` : "."}
                  </p>
                  <div className="mt-3">
                    <BudgetBar label="Total bulan ini" spent={spent} budget={total} pct={pct} status={status} />
                  </div>
                  {b.reserved_recurring > 0 && (
                    <p className="hint mt-2">
                      Sudah disisihkan {rupiah(b.reserved_recurring)} untuk tagihan rutin yang belum jatuh tempo.
                    </p>
                  )}
                  {!b.total_budget_explicit && b.unbudgeted_spent > 0 && (
                    <p className="hint mt-2">
                      +{rupiah(b.unbudgeted_spent)} belanja di kategori tanpa budget (di luar hitungan di atas).
                    </p>
                  )}
                </div>
              );
            })() : (
              <div className="card">
                <h2 className="card-title">Budget bulan ini</h2>
                {(budgets.data?.projected_month_total ?? 0) > 0 && budgets.data && (
                  <>
                    <div className="display-num tabular">{rupiah(budgets.data.projected_month_total)}</div>
                    <p className="hint">
                      Perkiraan total akhir bulan, dari rata-rata {rupiah(budgets.data.avg_daily_spend)} per hari.
                    </p>
                  </>
                )}
                <p className="muted mt-2">
                  Atur budget supaya kamu tahu berapa sisa aman untuk dibelanjakan tiap hari.
                </p>
                <button className="btn btn-primary mt-3" onClick={() => navigate("/rencana")}>
                  Atur budget
                </button>
              </div>
            )}
          </div>

          <div className="grid-2">
            {/* Per kategori */}
            <div className="card">
              <h2 className="card-title">Pengeluaran per kategori</h2>
              {slices.length === 0 ? (
                <div className="empty-state">
                  {!firstRun && <Tomato size={96} />}
                  <p className="muted">Belum ada pengeluaran bulan ini. Yuk catat yang pertama.</p>
                  <button className="btn btn-sm" onClick={() => focusQuick()}>Catat pengeluaran</button>
                </div>
              ) : (
                <div className="donut-row">
                  <Donut
                    data={slices}
                    centerLabel={rupiahShort(summary.data?.total_expense ?? 0)}
                    size={150}
                  />
                  <div className="legend">
                    {slices.slice(0, 5).map((s) => (
                      <button type="button" className="li" key={s.name} onClick={() => drilldown(s.name)}>
                        <span className="sw" style={{ background: s.color }} />
                        <span className="nm">{s.name}</span>
                        <span className="vl tabular">{rupiah(s.value)}</span>
                      </button>
                    ))}
                    {slices.length > 5 && (
                      <button type="button" className="li more" onClick={() => navigate("/analitik")}>
                        <span className="nm">Semua {slices.length} kategori</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Target nabung */}
            <div className="card">
              <h2 className="card-title">Target nabung</h2>
              {goalList.length === 0 ? (
                <div className="stack-xs">
                  <p className="muted">Belum ada target. Mulai dari yang kecil, misalnya dana darurat atau liburan.</p>
                  <button className="btn btn-sm self-start" onClick={() => navigate("/rencana")}>
                    Buat target
                  </button>
                </div>
              ) : (
                <div className="bbars">
                  {goalList.map((g) => (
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
            </div>
          </div>
        </>
      )}

      {panelEl && createPortal(<HomePanel />, panelEl)}
    </>
  );
}
