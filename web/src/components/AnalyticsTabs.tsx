import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ValueBars } from "./AccountCharts";
import { Bars, CategoryDonut, type Slice } from "./Charts";
import { Heatmap } from "./Heatmap";
import { InsightList } from "./InsightList";
import { deltaShort, deltaText, ratioLabel, type AnalyticsScope } from "../lib/analytics";
import { chartSlices } from "../lib/colors";
import {
  dateLabel, rupiah, rupiahDiff, rupiahPlain, rupiahShort, rupiahSigned,
} from "../lib/format";
import {
  useCashflow, useCategories, useCategoryMatrix, useHeatmap, useInsights,
  usePatterns, useSummary, useTopMerchants, useTrend, useYearReport,
} from "../lib/queries";
import type { TrendGranularity } from "../lib/types";

const signedRp = (n: number) => (n > 0 ? "+" + rupiah(n) : rupiahSigned(n));
const GRANULARITY: { key: TrendGranularity; label: string }[] = [
  { key: "day", label: "Hari" },
  { key: "week", label: "Minggu" },
  { key: "month", label: "Bulan" },
];

export function historyUrl(
  scope: AnalyticsScope,
  extra: { period?: string; from?: string; to?: string; categoryId?: number | null; tipe?: string } = {},
) {
  const qs = new URLSearchParams();
  if (extra.period) qs.set("periode", extra.period);
  else if (extra.from || extra.to) {
    if (extra.from) qs.set("dari", extra.from);
    if (extra.to) qs.set("sampai", extra.to);
  } else if (scope.month) qs.set("periode", scope.month);
  if (extra.categoryId) qs.set("kategori", String(extra.categoryId));
  if (extra.tipe) qs.set("tipe", extra.tipe);
  if (scope.accountIds?.length) qs.set("akun", scope.accountIds.join(","));
  return `/riwayat?${qs}`;
}

/**
 * Tab 1 — Ringkasan (D-56):
 *   1. 4-cell KPI strip (deltas only when baseline exists)
 *   2. Hero 2-col: Masuk & keluar (proportional flow bars) + Sorotan
 *   3. Detail 2-col: Kalender pengeluaran (compact) + Pengeluaran per kategori (Donut)
 *   4. Conditional Transaksi tidak biasa & Merchant teratas
 */
export function OverviewTab({ scope }: { scope: AnalyticsScope }) {
  const navigate = useNavigate();
  const [by, setBy] = useState<TrendGranularity>("week");
  const { data: s } = useSummary(scope);
  const { data: categories } = useCategories();
  const trend = useTrend(6, scope, { by });
  const insights = useInsights(scope.month, 4);
  const { data: h } = useHeatmap(scope);
  const { data: p } = usePatterns(scope);
  const { data: m } = useTopMerchants(scope);

  const pts = trend.data?.points ?? [];
  const withData = pts.filter((pt) => pt.expense > 0 || pt.income > 0).length;
  const bp = s?.baseline_periods ?? 0;
  const incDelta = deltaShort(s?.income_delta_pct, bp);
  const expDelta = deltaShort(s?.expense_delta_pct, bp);
  const unusual = p?.unusual ?? [];
  const merchants = m?.merchants ?? [];
  const nameId = new Map((categories ?? []).filter((c) => c.type === "expense").map((c) => [c.name, c.id]));
  const slices = chartSlices(s?.per_category ?? []);

  return (
    <div className="stack-md">
      <div className="rstrip plan-kpi" aria-label="Ringkasan periode">
        <div className="stat rstrip-cell">
          <span className="stat-label">Pemasukan</span>
          <span className="stat-value mid income tabular">{s ? rupiah(s.total_income) : "—"}</span>
          {incDelta && (
            <span className="kpi-cap" title={deltaText(s?.income_delta_pct, "avg3", bp, s?.same_day_cutoff) ?? undefined}>
              {incDelta} vs biasanya
            </span>
          )}
        </div>
        <div className="stat rstrip-cell">
          <span className="stat-label">Pengeluaran</span>
          <span className="stat-value mid tabular">{s ? rupiah(s.total_expense) : "—"}</span>
          {expDelta && (
            <span className="kpi-cap" title={deltaText(s?.expense_delta_pct, "avg3", bp, s?.same_day_cutoff) ?? undefined}>
              {expDelta} vs biasanya
            </span>
          )}
        </div>
        <div className="stat rstrip-cell">
          <span className="stat-label">Selisih</span>
          <span className={"stat-value mid tabular" + (s && s.net < 0 ? " neg" : "")}>
            {s ? signedRp(s.net) : "—"}
          </span>
        </div>
        <div className="stat rstrip-cell">
          <span className="stat-label">Tabungan</span>
          <span className="stat-value mid tabular">
            {s && s.savings_rate !== null ? `${s.savings_rate}%` : "—"}
          </span>
          {s?.baseline_savings_rate != null && bp > 0 && (
            <span className="kpi-cap">Biasanya {s.baseline_savings_rate}%</span>
          )}
        </div>
      </div>

      <div className="ana-hero">
        <section className="card">
          <div className="between wrap gap-2 mb-2">
            <h2 className="card-title mb-0">Masuk &amp; keluar</h2>
            <div className="seg seg-sm" role="group" aria-label="Skala waktu">
              {GRANULARITY.map((g) => (
                <button
                  key={g.key}
                  type="button"
                  className={by === g.key ? "active" : ""}
                  aria-pressed={by === g.key}
                  onClick={() => setBy(g.key)}
                >
                  {g.label}
                </button>
              ))}
            </div>
          </div>
          {trend.data && by === "month" && withData < 2 ? (
            <p className="muted">Butuh minimal 2 periode data untuk tren bulanan.</p>
          ) : pts.length === 0 ? (
            <p className="muted">Belum ada transaksi.</p>
          ) : (
            <>
              <Bars
                wide
                tone="flow"
                data={pts.map((pt) => ({ label: pt.label || pt.month, expense: pt.expense, income: pt.income }))}
                onPick={(i) =>
                  navigate(
                    historyUrl(
                      scope,
                      by === "month" ? { period: pts[i].month } : { from: pts[i].start, to: pts[i].end },
                    ),
                  )
                }
              />
              <div className="legend legend-row mt-1">
                <div className="li"><span className="sw sw-in" /><span className="nm">Masuk</span></div>
                <div className="li"><span className="sw sw-out" /><span className="nm">Keluar</span></div>
              </div>
            </>
          )}
        </section>

        <section className="card">
          <h2 className="card-title">Sorotan</h2>
          {insights.isLoading ? (
            <div className="skeleton skeleton-sm" aria-busy="true" />
          ) : (
            <InsightList items={insights.data?.items ?? []} emptyText="Belum ada sorotan." compact />
          )}
        </section>
      </div>

      <div className="ana-split">
        <section className="card">
          <h2 className="card-title">Kalender pengeluaran</h2>
          {!h ? (
            <div className="skeleton skeleton-md" aria-busy="true" />
          ) : (
            <Heatmap
              days={h.days}
              firstWeekday={h.first_weekday}
              thresholds={h.thresholds}
              referenceSource={h.reference_source}
              accountIds={scope.accountIds}
            />
          )}
        </section>

        <section className="card">
          <div className="between wrap gap-2 mb-3">
            <h2 className="card-title mb-0">Pengeluaran per kategori</h2>
            <Link className="linkbtn" to="/analitik/kategori">Detail</Link>
          </div>
          {!s ? (
            <div className="skeleton skeleton-sm" aria-busy="true" />
          ) : slices.length === 0 ? (
            <p className="muted">Belum ada pengeluaran.</p>
          ) : (
            <CategoryDonut
              slices={slices}
              total={s.total_expense}
              size={160}
              onPick={(n) => navigate(historyUrl(scope, { categoryId: nameId.get(n), tipe: "expense" }))}
              onPickRest={() => navigate(historyUrl(scope, { tipe: "expense" }))}
            />
          )}
        </section>
      </div>

      {merchants.length > 0 && (
        <section className="card">
          <h2 className="card-title">Merchant teratas</h2>
          <div className="legend">
            {merchants.slice(0, 5).map((it) => (
              <div className="li" key={it.merchant}>
                <span className="nm">{it.merchant}</span>
                <span className="hint">{it.count}×</span>
                <span className="vl tabular">{rupiah(it.total)}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {unusual.length > 0 && (
        <section className="card">
          <h2 className="card-title">Transaksi tidak biasa</h2>
          <div className="table-box table-box-flow">
            <table className="dtable hist-table">
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Keterangan</th>
                  <th>Kategori</th>
                  <th className="num">Jumlah</th>
                  <th className="num">Rasio</th>
                </tr>
              </thead>
              <tbody>
                {unusual.map((u) => (
                  <tr key={u.transaction_id} className="static">
                    <td className="nowrap cell-date">{dateLabel(u.occurred_at)}</td>
                    <td className="cell-main">{u.description || u.category_name}</td>
                    <td>
                      <Link className="linkbtn" to={historyUrl(scope, { categoryId: u.category_id, tipe: "expense" })}>
                        {u.category_name}
                      </Link>
                    </td>
                    <td className="num tabular">{rupiahPlain(u.amount)}</td>
                    <td className="num tabular">
                      <span className="pill pill-warn" title={`Median ${rupiah(u.category_median)}`}>
                        {ratioLabel(u.ratio_tenths)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

/**
 * Tab 2 — Kategori (D-56):
 *   1. Two balanced Donut charts side-by-side:
 *      - Left: Sebaran kategori (Donut + integrated Rincian kategori table inside the same card)
 *      - Right: Tetap vs fleksibel (Donut)
 *   2. Matriks {matrixPeriods} periode (shown when >= 2 periods exist)
 *   3. Tren kategori — ALWAYS renders the chart (showing empty axis & periods if category has 0 entries)
 */
export function CategoriesTab({ scope, matrixPeriods }: { scope: AnalyticsScope; matrixPeriods: number }) {
  const navigate = useNavigate();
  const { data: s } = useSummary(scope);
  const { data: mat } = useCategoryMatrix(scope.month, matrixPeriods, scope.accountIds);
  const { data: categories } = useCategories();
  const expenseCats = (categories ?? []).filter((c) => c.type === "expense");
  const [pickedCat, setPickedCat] = useState<number | null>(null);
  const activeCatId =
    pickedCat ?? s?.per_category.find((c) => c.category_id !== null)?.category_id ?? expenseCats[0]?.id ?? null;
  const { data: catTrend } = useTrend(
    matrixPeriods,
    { month: scope.month, accountIds: scope.accountIds },
    { categoryId: activeCatId },
  );

  const nameId = new Map(expenseCats.map((c) => [c.name, c.id]));
  const slices = chartSlices(s?.per_category ?? []);
  const trendPts = catTrend?.points ?? [];
  const hasMultiPeriod = (mat?.periods_with_data ?? 0) >= 2;

  const fixedFlexSlices: Slice[] = s && s.total_expense > 0
    ? [
        ...(s.fixed_expense > 0
          ? [{ name: "Tetap (tagihan rutin)", value: s.fixed_expense, color: "var(--chart-2)", slot: 2 as const, pct: s.fixed_pct }]
          : []),
        ...(s.flexible_expense > 0
          ? [{ name: "Fleksibel", value: s.flexible_expense, color: "var(--chart-1)", slot: 1 as const, pct: s.flexible_pct }]
          : []),
      ]
    : [];

  return (
    <div className="stack-md">
      <div className="ana-split-eq">
        <section className="card">
          <h2 className="card-title">Sebaran kategori</h2>
          {!s ? (
            <div className="skeleton skeleton-sm" aria-busy="true" />
          ) : slices.length === 0 ? (
            <p className="muted">Belum ada pengeluaran.</p>
          ) : (
            <CategoryDonut
              slices={slices}
              total={s.total_expense}
              size={160}
              onPick={(n) => navigate(historyUrl(scope, { categoryId: nameId.get(n), tipe: "expense" }))}
              onPickRest={() => navigate(historyUrl(scope, { tipe: "expense" }))}
            />
          )}
        </section>

        <section className="card">
          <h2 className="card-title">Tetap vs fleksibel</h2>
          {!s ? (
            <div className="skeleton skeleton-sm" aria-busy="true" />
          ) : fixedFlexSlices.length === 0 ? (
            <p className="muted">Belum ada pengeluaran.</p>
          ) : (
            <CategoryDonut
              slices={fixedFlexSlices}
              total={s.total_expense}
              size={160}
              ariaLabel="Donut tetap vs fleksibel"
              onPick={(name) =>
                navigate(name.startsWith("Tetap") ? "/rencana/tagihan" : historyUrl(scope, { tipe: "expense" }))
              }
            />
          )}
        </section>
      </div>

      {mat && !hasMultiPeriod ? (
        <p className="wide-note">Matriks {matrixPeriods} periode muncul setelah minimal 2 periode data.</p>
      ) : hasMultiPeriod && mat ? (
        <section className="card">
          <h2 className="card-title">Matriks {matrixPeriods} periode</h2>
          <div className="table-box">
            <table className="dtable matrix-table">
              <thead>
                <tr>
                  <th className="matrix-sticky">Kategori</th>
                  {mat.periods.map((per) => (
                    <th key={per.month} className="num" title={per.month}>{per.label}</th>
                  ))}
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {mat.rows.map((r) => (
                  <tr key={r.category_id ?? r.name} className="static">
                    <td className="cell-main matrix-sticky">{r.name}</td>
                    {r.cells.map((cell) => (
                      <td key={cell.month} className={`num tabular mcell mcell-${cell.level}`}>
                        {cell.amount > 0 ? (
                          <Link
                            className="mcell-link"
                            title={`${r.name}, ${cell.month}: ${rupiah(cell.amount)}`}
                            to={historyUrl(scope, { period: cell.month, categoryId: r.category_id, tipe: "expense" })}
                          >
                            {rupiahShort(cell.amount).replace(/^Rp/, "")}
                          </Link>
                        ) : (
                          <span className="hint">—</span>
                        )}
                      </td>
                    ))}
                    <td className="num tabular">{rupiahPlain(r.total)}</td>
                  </tr>
                ))}
                <tr className="static rowtotal">
                  <td className="cell-main matrix-sticky">Total</td>
                  {mat.totals.map((t) => (
                    <td key={t.month} className="num tabular">
                      {t.total > 0 ? rupiahShort(t.total).replace(/^Rp/, "") : "—"}
                    </td>
                  ))}
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="card">
        <div className="between wrap gap-2 mb-2">
          <h2 className="card-title mb-0">Tren kategori</h2>
          <select
            className="cycle-select"
            value={activeCatId ?? ""}
            onChange={(e) => setPickedCat(e.target.value ? Number(e.target.value) : null)}
            aria-label="Pilih kategori"
          >
            {expenseCats.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
        {!catTrend ? (
          <div className="skeleton skeleton-sm" aria-busy="true" />
        ) : (
          <ValueBars
            wide
            values={trendPts.map((pt) => pt.expense)}
            labels={trendPts.map((pt) => pt.label || pt.month)}
            titles={trendPts.map((pt) => pt.month)}
            ariaLabel="Tren kategori"
          />
        )}
      </section>
    </div>
  );
}

/**
 * Tab 3 — Arus kas & Tahunan (D-56):
 *   - Bulanan: Arus kas flow bars + Ringkasan per periode table (clean, factual; Forecast & Runway removed)
 *   - Tahunan: KPI 4 sel -> 12 periode bars + Per kategori Donut (matching Akun)
 */
export function CashflowTab({
  scope,
  periods,
  view,
  year,
}: {
  scope: AnalyticsScope;
  periods: number;
  view: "monthly" | "yearly";
  year: number;
}) {
  if (view === "yearly") {
    return <YearSection year={year} accountIds={scope.accountIds} />;
  }
  return <MonthlyCashflowSection scope={scope} periods={periods} />;
}

function MonthlyCashflowSection({ scope, periods }: { scope: AnalyticsScope; periods: number }) {
  const navigate = useNavigate();
  const { data } = useCashflow(scope.month, periods, scope.accountIds);

  return (
    <div className="stack-md">
      <section className="card">
        <div className="between wrap gap-2 mb-2">
          <h2 className="card-title mb-0">Arus kas {periods} periode</h2>
          <div className="legend legend-row">
            <div className="li"><span className="sw sw-in" /><span className="nm">Masuk</span></div>
            <div className="li"><span className="sw sw-out" /><span className="nm">Keluar</span></div>
          </div>
        </div>
        {!data ? (
          <div className="skeleton skeleton-md" aria-busy="true" />
        ) : data.periods_with_data < 2 ? (
          <p className="muted">Muncul setelah minimal 2 periode data.</p>
        ) : (
          <Bars
            full
            tone="flow"
            data={data.points.map((pt) => ({ label: pt.label, expense: pt.expense, income: pt.income }))}
            onPick={(i) => navigate(historyUrl(scope, { period: data.points[i].month }))}
            ariaLabel="Masuk dan keluar per periode"
          />
        )}
      </section>

      {data && data.periods_with_data >= 2 && (
        <section className="card">
          <h2 className="card-title">Ringkasan per periode</h2>
          <div className="table-box table-box-flow">
            <table className="dtable hist-table">
              <thead>
                <tr>
                  <th>Periode</th>
                  <th className="num">Masuk</th>
                  <th className="num">Keluar</th>
                  <th className="num">Selisih</th>
                  <th className="num">Tabungan</th>
                  <th className="num">Saldo akhir</th>
                </tr>
              </thead>
              <tbody>
                {[...data.points].reverse().map((pt) => (
                  <tr
                    key={pt.month}
                    onClick={() => navigate(historyUrl(scope, { period: pt.month }))}
                  >
                    <td className="cell-main">{pt.month}</td>
                    <td className="num tabular inc">{rupiahPlain(pt.income)}</td>
                    <td className="num tabular">{rupiahPlain(pt.expense)}</td>
                    <td className={"num tabular" + (pt.net < 0 ? " over-text" : "")}>{rupiahDiff(pt.net)}</td>
                    <td className="num tabular">{pt.savings_rate !== null ? `${pt.savings_rate}%` : "—"}</td>
                    <td className="num tabular">{rupiah(pt.net_worth)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

function YearSection({ year, accountIds }: { year: number; accountIds?: number[] }) {
  const navigate = useNavigate();
  const { data } = useYearReport(year, accountIds);
  const { data: categories } = useCategories();

  if (!data) return <div className="skeleton skeleton-md" aria-busy="true" />;
  if (data.periods_with_data < 2) {
    return (
      <section className="card">
        <p className="muted">Ringkasan {data.year} muncul setelah minimal 2 periode data.</p>
      </section>
    );
  }

  const nameId = new Map((categories ?? []).filter((c) => c.type === "expense").map((c) => [c.name, c.id]));
  const yearSlices = chartSlices(data.per_category);

  return (
    <div className="stack-md">
      <div className="rstrip plan-kpi" aria-label={`Ringkasan tahun ${data.year}`}>
        <div className="stat rstrip-cell">
          <span className="stat-label">Masuk {data.year}</span>
          <span className="stat-value mid income tabular">{rupiah(data.total_income)}</span>
        </div>
        <div className="stat rstrip-cell">
          <span className="stat-label">Keluar {data.year}</span>
          <span className="stat-value mid tabular">{rupiah(data.total_expense)}</span>
        </div>
        <div className="stat rstrip-cell">
          <span className="stat-label">Selisih</span>
          <span className={"stat-value mid tabular" + (data.net < 0 ? " neg" : "")}>{signedRp(data.net)}</span>
          {data.savings_rate !== null && <span className="kpi-cap">Tabungan {data.savings_rate}%</span>}
        </div>
        <div className="stat rstrip-cell">
          <span className="stat-label">Terbesar</span>
          <span className="stat-value mid tabular">
            {data.busiest_period ? rupiah(data.busiest_period.expense) : "—"}
          </span>
          {data.busiest_period && <span className="kpi-cap">{data.busiest_period.label}</span>}
        </div>
      </div>

      <div className="ana-hero">
        <section className="card">
          <h2 className="card-title">12 periode {data.year}</h2>
          <Bars
            wide
            tone="flow"
            data={data.months.map((m) => ({ label: m.label, expense: m.expense, income: m.income }))}
            onPick={(i) => navigate(historyUrl({ accountIds }, { period: data.months[i].month }))}
          />
          {data.months.some((m) => m.season_note) && (
            <div className="season-notes mt-3">
              {data.months
                .filter((m) => m.season_note)
                .map((m) => (
                  <span key={m.month} className="pill pill-quiet">{m.label}: {m.season_note}</span>
                ))}
            </div>
          )}
        </section>

        <section className="card">
          <h2 className="card-title">Per kategori</h2>
          {yearSlices.length === 0 ? (
            <p className="muted">Belum ada pengeluaran.</p>
          ) : (
            <CategoryDonut
              slices={yearSlices}
              total={data.total_expense}
              size={160}
              onPick={(n) =>
                navigate(
                  historyUrl({ accountIds }, { from: data.start, to: data.end, categoryId: nameId.get(n), tipe: "expense" }),
                )
              }
              onPickRest={() => navigate(historyUrl({ accountIds }, { from: data.start, to: data.end, tipe: "expense" }))}
            />
          )}
        </section>
      </div>
    </div>
  );
}
