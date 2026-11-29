import { useNavigate } from "react-router-dom";
import { Bars, CategoryDonut } from "../components/Charts";
import { Heatmap } from "../components/Heatmap";
import { PageHead } from "../components/PageHead";
import { Icon } from "../components/Icon";
import { LowData } from "../components/LowData";
import { BudgetBar } from "../components/BudgetBar";
import { chartSlices } from "../lib/colors";
import { monthShort, periodLabel, rupiah } from "../lib/format";
import { usePeriod } from "../lib/period";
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
  const { period: month } = usePeriod();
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

  // a count, not a rupiah sum: adding amounts is money maths and stays on the server
  const subsCount = (recurring.data ?? []).filter((r) => r.active && r.type === "expense").length;
  const heatDays = heatmap.data?.days ?? [];
  const topMerchants = merchants.data?.merchants ?? [];

  const catMap = new Map((categories ?? []).map((c) => [c.name, c.id]));
  function toHistory(categoryId?: number) {
    const qs = new URLSearchParams();
    if (month) qs.set("periode", month);
    if (categoryId) qs.set("category_id", String(categoryId));
    navigate(`/riwayat?${qs}`);
  }
  const drilldown = (name: string) => toHistory(catMap.get(name));

  const slices = chartSlices(summary.data?.per_category ?? []);

  const points = (trend.data?.points ?? []).map((p) => ({
    label: monthShort(p.month),
    expense: p.expense,
    income: p.income,
  }));

  // periods that have any data, counted from the points the trend endpoint already sends
  const periodsWithData = points.filter((p) => p.expense > 0 || p.income > 0).length;
  const cmp = comparison.data;

  return (
    <>
      <PageHead title="Analitik" period strip />

      <div className="cols">
        <div className="col">
          <div className="card">
            <h2 className="card-title">Per kategori</h2>
            <p className="hint mb-3">{month ? periodLabel(month, cycle.data?.cycle_start_day ?? 1, summary.data) : ""}</p>
            {slices.length === 0 ? (
              <p className="muted">Belum ada pengeluaran di periode ini.</p>
            ) : (
              <CategoryDonut
                slices={slices}
                total={summary.data?.total_expense ?? 0}
                size={160}
                onPick={drilldown}
                onPickRest={() => toHistory()}
              />
            )}
          </div>

          <div className="card">
            <h2 className="card-title">Dibanding periode lalu</h2>
            {cmp && cmp.pct != null ? (
              // Sign and words, no colour: spending going up is not an alarm (pages.md 8.3)
              <div className="stat">
                <div className="stat-label">Pengeluaran periode ini</div>
                <div className="stat-value card">
                  {cmp.up ? "+" : "−"}{Math.abs(cmp.pct)}%
                </div>
                <div className="stat-caption">
                  {cmp.up ? "Naik" : "Turun"} dari periode lalu
                  {cmp.driver_category ? `, terutama di ${cmp.driver_category}` : ""}.
                </div>
              </div>
            ) : (
              cmp && (
                <LowData shape="delta" action={{ label: "Catat pengeluaran", to: "/catat" }}>
                  Muncul setelah periode lalu punya pengeluaran, jadi ada yang bisa dibandingkan.
                </LowData>
              )
            )}
          </div>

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
            <h2 className="card-title">Tren 6 periode</h2>
            {trend.data && periodsWithData < 2 ? (
              <LowData shape="bars" action={{ label: "Catat pengeluaran", to: "/catat" }}>
                {`Muncul setelah 2 periode data, kamu ${periodsWithData === 0 ? "belum punya" : "baru punya " + periodsWithData}.`}
              </LowData>
            ) : (
              <>
                <Bars data={points} />
                <div className="legend legend-row">
                  <div className="li"><span className="sw sw-expense" /><span className="nm">Pengeluaran</span></div>
                  <div className="li"><span className="sw sw-income" /><span className="nm">Pemasukan</span></div>
                </div>
              </>
            )}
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

          {subsCount > 0 && (
            <div className="card pad-sm between">
              <span className="ico-txt"><Icon name="refresh" size={18} /> Langganan dan tagihan rutin</span>
              <span>{subsCount} aktif</span>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
