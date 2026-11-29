import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bars, Donut } from "../components/Charts";
import { Heatmap } from "../components/Heatmap";
import { PageHead } from "../components/PageHead";
import { Icon } from "../components/Icon";
import { BudgetBar } from "../components/BudgetBar";
import { categoryColor } from "../lib/colors";
import { monthShort, periodLabel, rupiah, rupiahShort } from "../lib/format";
import {
  useBudgets,
  useCategories,
  useComparison,
  useCycle,
  useHeatmap,
  useRecurring,
  useSummary,
  useTopMerchants,
  useTrend,
} from "../lib/queries";

export function Analytics() {
  const cycle = useCycle();
  // null = follow the cycle that holds today; the picker overrides it.
  const [picked, setPicked] = useState<string | null>(null);
  const month = picked ?? cycle.data?.current_period;
  const summary = useSummary(month);
  const trend = useTrend(6, month);
  const budgets = useBudgets(month);
  const comparison = useComparison(month);
  const heatmap = useHeatmap(month);
  const merchants = useTopMerchants(month);
  const recurring = useRecurring();
  const { data: categories } = useCategories();
  const navigate = useNavigate();
  const budgeted = (budgets.data?.categories ?? []).filter((c) => c.budget > 0);

  const subsTotal = (recurring.data ?? [])
    .filter((r) => r.active && r.type === "expense")
    .reduce((s, r) => s + r.amount, 0);
  const heatDays = heatmap.data?.days ?? [];
  const topMerchants = merchants.data?.merchants ?? [];

  const catMap = new Map((categories ?? []).map((c) => [c.name, c.id]));
  function toHistory(categoryId?: number) {
    const qs = new URLSearchParams();
    if (month) qs.set("month", month);
    if (categoryId) qs.set("category_id", String(categoryId));
    navigate(`/riwayat?${qs}`);
  }
  const drilldown = (name: string) => toHistory(catMap.get(name));

  const slices = (summary.data?.per_category ?? []).map((c) => ({
    name: c.name,
    value: c.total,
    color: categoryColor(c.name),
  }));

  const points = (trend.data?.points ?? []).map((p) => ({
    label: monthShort(p.month),
    expense: p.expense,
    income: p.income,
  }));

  const monthsWithData = points.filter((p) => p.expense > 0 || p.income > 0).length;
  const cmp = comparison.data;

  return (
    <>
      <PageHead
        title="Analitik"
        right={
          <input
            type="month"
            className="month-input"
            aria-label="Bulan"
            value={month ?? ""}
            onChange={(e) => setPicked(e.target.value || null)}
          />
        }
      />

      <div className="cols">
        <div className="col">
          <div className="card">
            <h2 className="card-title">Per kategori</h2>
            <p className="hint mb-3">{month ? periodLabel(month, cycle.data?.cycle_start_day ?? 1, summary.data) : ""}</p>
            {slices.length === 0 ? (
              <p className="muted">Belum ada pengeluaran di periode ini.</p>
            ) : (
              <div className="donut-row">
                <Donut data={slices} centerLabel={rupiahShort(summary.data?.total_expense ?? 0)} size={160} />
                <div className="legend">
                  {slices.map((s) => (
                    <button type="button" className="li" key={s.name} onClick={() => drilldown(s.name)}>
                      <span className="sw" style={{ background: s.color }} />
                      <span className="nm">{s.name}</span>
                      <span className="vl tabular">{rupiah(s.value)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {cmp && cmp.pct != null && (
            <div className={"notice " + (cmp.up ? "" : "good")}>
              <span className="ico-txt">
                <Icon name={cmp.up ? "arrow-up" : "arrow-down"} size={18} />
                {Math.abs(cmp.pct)}% {cmp.up ? "lebih boros" : "lebih hemat"} dari bulan lalu
                {cmp.driver_category ? `, terutama di ${cmp.driver_category}` : ""}.
              </span>
            </div>
          )}

          {heatDays.some((d) => d.total > 0) && (
            <div className="card">
              <h2 className="card-title">Kalender pengeluaran</h2>
              <Heatmap days={heatDays} firstWeekday={heatmap.data?.first_weekday ?? 0} />
            </div>
          )}
        </div>

        <div className="col">
          {budgeted.length > 0 && (
            <div className="card">
              <h2 className="card-title">Budget per kategori</h2>
              <div className="bbars">
                {budgeted.map((c) => (
                  <BudgetBar
                    key={c.category_id}
                    label={c.name}
                    spent={c.spent}
                    budget={c.budget}
                    pct={c.pct}
                    status={c.status}
                    hint={c.exhaust_day ? `Dengan laju ini, habis sekitar tanggal ${c.exhaust_day}.` : undefined}
                    onClick={() => toHistory(c.category_id)}
                  />
                ))}
              </div>
            </div>
          )}

          <div className="card">
            <h2 className="card-title">Tren 6 bulan</h2>
            <Bars data={points} />
            <div className="legend legend-row">
              <div className="li"><span className="sw sw-expense" /><span className="nm">Pengeluaran</span></div>
              <div className="li"><span className="sw sw-income" /><span className="nm">Pemasukan</span></div>
            </div>
            {monthsWithData < 2 && <p className="hint mt-2">Tren muncul setelah 2 bulan data.</p>}
          </div>

          {topMerchants.length > 0 && (
            <div className="card">
              <h2 className="card-title">Merchant teratas</h2>
              <div className="legend">
                {topMerchants.map((m) => (
                  <div className="li" key={m.merchant}>
                    <span className="nm">{m.merchant}</span>
                    <span className="hint">{m.count}×</span>
                    <span className="vl tabular">{rupiah(m.total)}</span>
                  </div>
                ))}
              </div>
              <p className="hint mt-2">Dari struk yang kamu foto.</p>
            </div>
          )}

          {subsTotal > 0 && (
            <div className="card pad-sm between">
              <span className="ico-txt"><Icon name="refresh" size={18} /> Langganan dan tagihan rutin</span>
              <span className="tabular"><strong>{rupiah(subsTotal)}</strong>/bln</span>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
