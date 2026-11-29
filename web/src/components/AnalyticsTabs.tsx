import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { LineChart, ShareBars, StackedBars, ValueBars, type ShareRow } from "./AccountCharts";
import { Bars, CategoryDonut } from "./Charts";
import { Heatmap } from "./Heatmap";
import { Icon } from "./Icon";
import { InsightList } from "./InsightList";
import { LowData } from "./LowData";
import { accountLink, accountSlots, accountTypeLabel } from "../lib/accounts";
import { deltaText, ratioLabel, type AnalyticsScope } from "../lib/analytics";
import { chartSlices } from "../lib/colors";
import { dateLabel, monthShort, rupiah, rupiahDiff, rupiahPlain, rupiahShort, rupiahSigned } from "../lib/format";
import {
  useAccountsOverview, useCashflow, useCategories, useCategoryMatrix, useCycle,
  useHeatmap, useInsights, usePatterns, useSummary, useTopMerchants, useTrend, useYearReport,
} from "../lib/queries";
import type { TrendGranularity } from "../lib/types";

const signedRp = (n: number) => (n > 0 ? "+" + rupiah(n) : rupiahSigned(n));
const GRANULARITY: { key: TrendGranularity; label: string }[] = [
  { key: "day", label: "Hari" }, { key: "week", label: "Minggu" },
  { key: "month", label: "Bulan" }, { key: "year", label: "Tahun" },
];
const WD_SHORT = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
const WD_FULL = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];
const SMALL_STEPS = [15_000, 25_000, 50_000];

function historyUrl(
  scope: AnalyticsScope,
  extra: { period?: string; from?: string; to?: string; categoryId?: number | null; tipe?: string } = {},
) {
  const qs = new URLSearchParams();
  if (extra.period) qs.set("periode", extra.period);
  else if (extra.from || extra.to) {
    if (extra.from) qs.set("dari", extra.from);
    if (extra.to) qs.set("sampai", extra.to);
  } else if (scope.from || scope.to) {
    if (scope.from) qs.set("dari", scope.from);
    if (scope.to) qs.set("sampai", scope.to);
  } else if (scope.month) qs.set("periode", scope.month);
  if (extra.categoryId) qs.set("kategori", String(extra.categoryId));
  if (extra.tipe) qs.set("tipe", extra.tipe);
  if (scope.accountIds?.length) qs.set("akun", scope.accountIds.join(","));
  return `/riwayat?${qs}`;
}

export function OverviewTab({ scope }: { scope: AnalyticsScope }) {
  const navigate = useNavigate();
  const [by, setBy] = useState<TrendGranularity>("month");
  const { data: s } = useSummary(scope);
  const trend = useTrend(6, scope, { by });
  const insights = useInsights(scope.month, 8);
  const pts = trend.data?.points ?? [];
  const withData = pts.filter((p) => p.expense > 0 || p.income > 0).length;
  const cmp = scope.compare ?? "avg3";
  const bp = s?.baseline_periods ?? 0;

  return (
    <div className="card-grid">
      <StatCard label="Pemasukan" value={s ? rupiah(s.total_income) : "—"} valueClass="income"
        caption={deltaText(s?.income_delta_pct, cmp, bp, s?.same_day_cutoff) ?? (bp === 0 ? "Belum ada pembanding" : "Tanpa pemasukan sebelumnya")} />
      <StatCard label="Pengeluaran" value={s ? rupiah(s.total_expense) : "—"}
        caption={deltaText(s?.expense_delta_pct, cmp, bp, s?.same_day_cutoff) ?? (bp === 0 ? "Belum ada pembanding" : "Tanpa pengeluaran sebelumnya")} />
      <StatCard label="Selisih" value={s ? signedRp(s.net) : "—"}
        caption={s?.baseline_net != null && bp > 0 ? `Pembanding ${signedRp(s.baseline_net)}` : "Masuk dikurangi keluar"} />
      <StatCard label="Tingkat tabungan" value={s && s.savings_rate !== null ? `${s.savings_rate}%` : "—"}
        caption={s?.savings_rate === null ? "Belum ada pemasukan" : s?.baseline_savings_rate != null && bp > 0 ? `Biasanya ${s.baseline_savings_rate}%` : "Porsi pemasukan tersisa"} />

      <div className="card card-l">
        <div className="between wrap gap-2 mb-3">
          <h2 className="card-title mb-0">Masuk dan keluar</h2>
          <div className="seg seg-sm" role="group" aria-label="Skala waktu">
            {GRANULARITY.map((g) => (
              <button key={g.key} type="button" className={by === g.key ? "on" : ""} onClick={() => setBy(g.key)}>{g.label}</button>
            ))}
          </div>
        </div>
        {trend.data && by === "month" && withData < 2 ? (
          <LowData shape="bars" action={{ label: "Catat pengeluaran", to: "/catat" }}>
            {`Muncul setelah 2 periode data, kamu ${withData === 0 ? "belum punya" : `baru punya ${withData}`}.`}
          </LowData>
        ) : pts.length === 0 ? (
          <p className="muted">Belum ada transaksi di rentang ini.</p>
        ) : (
          <>
            <Bars
              data={pts.map((p) => ({ label: p.label || p.month, expense: p.expense, income: p.income }))}
              onPick={(i) => navigate(historyUrl(scope, by === "month" ? { period: pts[i].month } : { from: pts[i].start, to: pts[i].end }))}
            />
            <div className="between wrap gap-2 mt-2">
              <div className="legend legend-row">
                <div className="li"><span className="sw sw-expense" /><span className="nm">Pengeluaran</span></div>
                <div className="li"><span className="sw sw-income" /><span className="nm">Pemasukan</span></div>
              </div>
              <span className="hint">Klik batang untuk membuka Riwayat.</span>
            </div>
          </>
        )}
      </div>

      <div className="card card-l">
        <h2 className="card-title">Insight periode ini</h2>
        {insights.isLoading ? <div className="skeleton skeleton-sm" aria-busy="true" /> : (
          <InsightList items={insights.data?.items ?? []} periodsUsed={insights.data?.periods_used} />
        )}
      </div>
    </div>
  );
}

export function CategoriesTab({ scope, matrixPeriods }: { scope: AnalyticsScope; matrixPeriods: number }) {
  const navigate = useNavigate();
  const { data: s } = useSummary(scope);
  const { data: mat } = useCategoryMatrix(scope.month, matrixPeriods, scope.accountIds);
  const { data: categories } = useCategories();
  const expenseCats = (categories ?? []).filter((c) => c.type === "expense");
  const [pickedCat, setPickedCat] = useState<number | null>(null);
  const activeCatId = pickedCat ?? s?.per_category.find((c) => c.category_id !== null)?.category_id ?? expenseCats[0]?.id ?? null;
  const { data: catTrend } = useTrend(matrixPeriods, { month: scope.month, accountIds: scope.accountIds }, { categoryId: activeCatId });

  const nameId = new Map(expenseCats.map((c) => [c.name, c.id]));
  const slices = chartSlices(s?.per_category ?? []);
  const cmp = scope.compare ?? "avg3";
  const trendPts = catTrend?.points ?? [];
  const trendActive = trendPts.filter((p) => p.expense > 0).length;

  return (
    <div className="card-grid">
      <div className="card card-m">
        <h2 className="card-title">Sebaran per kategori</h2>
        {!s ? <div className="skeleton skeleton-sm" aria-busy="true" /> : slices.length === 0 ? (
          <p className="muted">Belum ada pengeluaran di rentang ini.</p>
        ) : (
          <CategoryDonut
            slices={slices} total={s.total_expense} size={156}
            onPick={(n) => navigate(historyUrl(scope, { categoryId: nameId.get(n), tipe: "expense" }))}
            onPickRest={() => navigate(historyUrl(scope, { tipe: "expense" }))}
          />
        )}
      </div>

      <div className="card card-m">
        <h2 className="card-title">Tetap vs fleksibel</h2>
        {!s ? <div className="skeleton skeleton-sm" aria-busy="true" /> : s.total_expense === 0 ? (
          <p className="muted">Belum ada pengeluaran di rentang ini.</p>
        ) : (
          <>
            <ShareBars rows={[
              { key: "fixed", name: "Tetap (tagihan rutin & cicilan)", amount: s.fixed_expense, pct: s.fixed_pct, slot: 2 },
              { key: "flex", name: "Fleksibel (harian)", amount: s.flexible_expense, pct: s.flexible_pct, slot: 1 },
            ]} />
            <p className="hint mt-3">Tetap = transaksi otomatis dari tagihan rutin.</p>
          </>
        )}
      </div>

      {s && s.per_category.length > 0 && (
        <div className="card card-l">
          <h2 className="card-title">Rincian kategori</h2>
          <div className="table-box">
            <table className="dtable">
              <thead><tr><th>Kategori</th><th className="num">Keluar (Rp)</th><th className="num">Porsi</th><th className="num">Pembanding (Rp)</th><th>Perubahan</th></tr></thead>
              <tbody>
                {s.per_category.map((c) => (
                  <tr key={c.category_id ?? c.name} onClick={() => navigate(historyUrl(scope, { categoryId: c.category_id, tipe: "expense" }))}>
                    <td className="cell-main">{c.name}</td>
                    <td className="num tabular">{rupiahPlain(c.total)}</td>
                    <td className="num tabular">{c.share_pct}%</td>
                    <td className="num tabular">{c.baseline !== null ? rupiahPlain(c.baseline) : "—"}</td>
                    <td className="hint">{deltaText(c.delta_pct, cmp, s.baseline_periods, s.same_day_cutoff) ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="card card-l">
        <div className="between wrap gap-2 mb-2">
          <h2 className="card-title mb-0">Matriks kategori × {matrixPeriods} periode</h2>
          <span className="hint">Klik sel untuk melihat di Riwayat.</span>
        </div>
        {!mat ? <div className="skeleton skeleton-md" aria-busy="true" /> : mat.periods_with_data < 2 ? (
          <LowData shape="bars" action={{ label: "Catat pengeluaran", to: "/catat" }}>
            {`Muncul setelah 2 periode punya data, kamu baru punya ${mat.periods_with_data}.`}
          </LowData>
        ) : (
          <div className="table-box">
            <table className="dtable matrix-table">
              <thead>
                <tr>
                  <th className="matrix-sticky">Kategori</th>
                  {mat.periods.map((p) => <th key={p.month} className="num" title={p.month}>{p.label}</th>)}
                  <th className="num">Total (Rp)</th>
                </tr>
              </thead>
              <tbody>
                {mat.rows.map((r) => (
                  <tr key={r.category_id ?? r.name} className="static">
                    <td className="cell-main matrix-sticky">{r.name}</td>
                    {r.cells.map((cell) => (
                      <td key={cell.month} className={`num tabular mcell mcell-${cell.level}`}>
                        {cell.amount > 0 ? (
                          <Link className="mcell-link" title={`${r.name}, ${cell.month}: ${rupiah(cell.amount)}`}
                            to={historyUrl(scope, { period: cell.month, categoryId: r.category_id, tipe: "expense" })}>
                            {rupiahShort(cell.amount).replace(/^Rp/, "")}
                          </Link>
                        ) : <span className="hint">—</span>}
                      </td>
                    ))}
                    <td className="num tabular">{rupiahPlain(r.total)}</td>
                  </tr>
                ))}
                <tr className="static rowtotal">
                  <td className="cell-main matrix-sticky">Total</td>
                  {mat.totals.map((t) => <td key={t.month} className="num tabular">{t.total > 0 ? rupiahShort(t.total).replace(/^Rp/, "") : "—"}</td>)}
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card card-l">
        <div className="between wrap gap-2 mb-3">
          <h2 className="card-title mb-0">Tren satu kategori</h2>
          <select className="input input-sm" value={activeCatId ?? ""} onChange={(e) => setPickedCat(e.target.value ? Number(e.target.value) : null)} aria-label="Pilih kategori">
            {expenseCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        {trendActive < 2 ? (
          <LowData shape="bars">{`Kategori ini baru punya catatan di ${trendActive} periode.`}</LowData>
        ) : (
          <ValueBars values={trendPts.map((p) => p.expense)} labels={trendPts.map((p) => p.label || p.month)} titles={trendPts.map((p) => p.month)} ariaLabel="Tren kategori" />
        )}
      </div>
    </div>
  );
}

export function CashflowTab({ scope, periods }: { scope: AnalyticsScope; periods: number }) {
  const { data } = useCashflow(scope.month, periods, scope.accountIds);
  if (!data) return <div className="skeleton skeleton-md" aria-busy="true" />;
  if (data.periods_with_data < 2) {
    return (
      <div className="card">
        <h2 className="card-title">Arus kas &amp; kekayaan</h2>
        <LowData shape="bars" action={{ label: "Catat transaksi", to: "/catat" }}>
          {`Muncul setelah 2 periode data, kamu ${data.periods_with_data === 0 ? "belum punya" : `baru punya ${data.periods_with_data}`}.`}
        </LowData>
      </div>
    );
  }
  const pts = data.points;
  return (
    <div className="card-grid">
      <div className="card card-m">
        <h2 className="card-title">Arus kas per periode</h2>
        <Bars data={pts.map((p) => ({ label: p.label, expense: p.expense, income: p.income }))} ariaLabel="Masuk dan keluar per periode" />
      </div>
      <div className="card card-m">
        <h2 className="card-title">Total saldo dari waktu ke waktu</h2>
        <LineChart values={pts.map((p) => p.net_worth)} startLabel={pts[0]?.label ?? ""} endLabel={pts[pts.length - 1]?.label ?? ""} slot={2} />
        <p className="hint mt-2">Total saldo akun aktif di akhir setiap periode.</p>
      </div>
      <div className="card card-l">
        <h2 className="card-title">Selisih &amp; tingkat tabungan</h2>
        <div className="table-box">
          <table className="dtable">
            <thead><tr><th>Periode</th><th className="num">Masuk (Rp)</th><th className="num">Keluar (Rp)</th><th className="num">Selisih (Rp)</th><th className="num">Tabungan</th><th className="num">Saldo akhir</th></tr></thead>
            <tbody>
              {[...pts].reverse().map((p) => (
                <tr key={p.month} className="static">
                  <td className="cell-main">{p.month}</td>
                  <td className="num tabular inc">{rupiahPlain(p.income)}</td>
                  <td className="num tabular">{rupiahPlain(p.expense)}</td>
                  <td className="num tabular">{rupiahDiff(p.net)}</td>
                  <td className="num tabular">{p.savings_rate !== null ? `${p.savings_rate}%` : "—"}</td>
                  <td className="num tabular">{rupiah(p.net_worth)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function AccountsTab({ month }: { month: string | undefined }) {
  const { data: o } = useAccountsOverview(month);
  const [params] = useSearchParams();
  if (!o) return <div className="skeleton skeleton-md" aria-busy="true" />;
  const slots = accountSlots(o.accounts.map((a) => a.id));
  const shareRows: ShareRow[] = o.accounts.filter((a) => a.expense > 0).map((a) => ({
    key: a.id, name: a.name, amount: a.expense, pct: a.share_pct, slot: slots.get(a.id) ?? 1, to: accountLink(a.id, params),
  }));
  if (o.unassigned?.expense) shareRows.push({ key: "none", name: "Tanpa akun", amount: o.unassigned.expense, pct: null, slot: "other" });
  const sorted = [...o.accounts].sort((a, b) => a.id - b.id);
  const stacked = (o.accounts[0]?.trend ?? []).map((t, i) => ({
    label: monthShort(t.month), parts: sorted.map((a) => ({ key: a.id, name: a.name, value: a.trend[i]?.expense ?? 0 })),
  }));
  return (
    <div className="card-grid">
      <div className="card card-m">
        <h2 className="card-title">Porsi per akun</h2>
        {shareRows.length === 0 ? <p className="muted">Belum ada pengeluaran.</p> : <ShareBars rows={shareRows} />}
      </div>
      <div className="card card-m">
        <h2 className="card-title">Per akun, 6 periode</h2>
        {o.periods_with_data < 2 ? (
          <LowData shape="bars">{`Muncul setelah 2 periode data, kamu baru punya ${o.periods_with_data}.`}</LowData>
        ) : (
          <StackedBars periods={stacked} slots={slots} legend={sorted.map((a) => ({ id: a.id, name: a.name }))} />
        )}
      </div>
      <div className="card card-l">
        <div className="between mb-2">
          <h2 className="card-title mb-0">Daftar akun</h2>
          <Link className="linkbtn" to={month ? `/akun?periode=${month}` : "/akun"}>Buka halaman Akun</Link>
        </div>
        <div className="table-box">
          <table className="dtable">
            <thead><tr><th>Akun</th><th className="num">Saldo (Rp)</th><th className="num">Keluar (Rp)</th><th className="num">Porsi</th><th>Dibanding biasanya</th><th /></tr></thead>
            <tbody>
              {o.accounts.map((a) => (
                <tr key={a.id} className="static">
                  <td className="cell-main">{a.name}<span className="hint cell-sub">{accountTypeLabel(a.type)}</span></td>
                  <td className="num tabular">{rupiahSigned(a.balance)}</td>
                  <td className="num tabular">{rupiahPlain(a.expense)}</td>
                  <td className="num tabular">{a.share_pct}%</td>
                  <td className="hint">{deltaText(a.usual_delta_pct, "avg3", o.usual_periods) ?? "—"}</td>
                  <td className="num"><Link className="linkbtn" to={accountLink(a.id, params)}>Lihat pola</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function PatternsTab({ scope }: { scope: AnalyticsScope }) {
  const [small, setSmall] = useState(25_000);
  const { data: h } = useHeatmap(scope);
  const { data: p } = usePatterns(scope, small);
  const { data: m } = useTopMerchants(scope);
  return (
    <div className="card-grid">
      <div className="card card-m">
        <h2 className="card-title">Kalender pengeluaran</h2>
        {!h ? <div className="skeleton skeleton-md" aria-busy="true" /> : (
          <Heatmap days={h.days} firstWeekday={h.first_weekday} thresholds={h.thresholds} referenceSource={h.reference_source} accountIds={scope.accountIds} />
        )}
      </div>
      <div className="card card-m">
        <h2 className="card-title">Per hari dalam seminggu</h2>
        {!p ? <div className="skeleton skeleton-sm" aria-busy="true" /> : p.weekday.every((v) => v === 0) ? <p className="muted">Belum ada pengeluaran.</p> : (
          <>
            <ValueBars values={p.weekday} labels={WD_SHORT} titles={WD_FULL} ariaLabel="Pengeluaran per hari" />
            <p className="hint mt-2">Tidak dibagi per jam karena input form dan struk disimpan di jam siang.</p>
          </>
        )}
      </div>
      <div className="card card-m">
        <h2 className="card-title">Per hari siklus</h2>
        {!p ? <div className="skeleton skeleton-sm" aria-busy="true" /> : p.cycle_day.every((v) => v === 0) ? <p className="muted">Belum ada pengeluaran.</p> : (
          <ValueBars values={p.cycle_day} labels={p.cycle_day.map((_, i) => String(i + 1))} titles={p.cycle_day.map((_, i) => `Hari ke-${i + 1}`)} labelEvery={p.cycle_day.length > 20 ? 5 : 2} ariaLabel="Pengeluaran per hari siklus" />
        )}
      </div>
      <div className="card card-m">
        <div className="between wrap gap-2 mb-2">
          <h2 className="card-title mb-0">Belanja kecil</h2>
          <div className="seg seg-sm">
            {SMALL_STEPS.map((st) => <button key={st} type="button" className={small === st ? "on" : ""} onClick={() => setSmall(st)}>≤ {rupiahShort(st)}</button>)}
          </div>
        </div>
        {!p ? <div className="skeleton skeleton-sm" aria-busy="true" /> : p.small.total_count === 0 ? <p className="muted">Belum ada pengeluaran.</p> : (
          <div className="stat">
            <span className="stat-label">{p.small.count} dari {p.small.total_count} transaksi (≤ {rupiah(p.small.threshold)})</span>
            <span className="stat-value mid tabular">{rupiah(p.small.expense)}</span>
            <span className="stat-caption">{p.small.share_pct}% dari total pengeluaran.</span>
          </div>
        )}
      </div>
      <div className="card card-l">
        <h2 className="card-title">Transaksi tidak biasa</h2>
        {!p ? <div className="skeleton skeleton-sm" aria-busy="true" /> : p.unusual_periods_used === 0 ? (
          <LowData shape="delta">Muncul setelah minimal 1 periode lengkap agar ada median kategori.</LowData>
        ) : p.unusual.length === 0 ? (
          <p className="muted">Tidak ada transaksi ≥ 3× median kategori dan ≥ Rp100.000.</p>
        ) : (
          <div className="table-box">
            <table className="dtable">
              <thead><tr><th>Tanggal</th><th>Keterangan</th><th>Kategori</th><th className="num">Jumlah (Rp)</th><th className="num">Median</th><th className="num">Rasio</th></tr></thead>
              <tbody>
                {p.unusual.map((u) => (
                  <tr key={u.transaction_id} className="static">
                    <td className="nowrap">{dateLabel(u.occurred_at)}</td>
                    <td className="cell-main">{u.description || u.category_name}</td>
                    <td><Link className="linkbtn" to={historyUrl(scope, { categoryId: u.category_id, tipe: "expense" })}>{u.category_name}</Link></td>
                    <td className="num tabular">{rupiah(u.amount)}</td>
                    <td className="num tabular hint">{rupiah(u.category_median)}</td>
                    <td className="num tabular">{ratioLabel(u.ratio_tenths)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="card card-m">
        <h2 className="card-title">Merchant teratas</h2>
        {(m?.merchants.length ?? 0) === 0 ? <p className="muted">Belum ada data merchant dari struk.</p> : (
          <div className="legend">
            {m!.merchants.map((it) => (
              <div className="li" key={it.merchant}><span className="nm">{it.merchant}</span><span className="hint">{it.count}×</span><span className="vl tabular">{rupiah(it.total)}</span></div>
            ))}
          </div>
        )}
      </div>
      <div className="card card-m">
        <div className="between mb-2">
          <h2 className="card-title mb-0">Langganan &amp; tagihan rutin</h2>
          <Link className="linkbtn" to="/rencana/tagihan">Kelola</Link>
        </div>
        {p && (
          <div className="stack-xs">
            <div className="between"><span className="ico-txt"><Icon name="refresh" size={18} /> Tagihan aktif</span><span>{p.active_subscriptions_count} aktif</span></div>
            {p.new_subscriptions.map((sub) => (
              <div className="li" key={sub.id}><span className="nm">Baru: {sub.description || "Tagihan"}</span><span className="vl tabular">{rupiah(sub.amount)}</span></div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function YearTab({ accountIds }: { accountIds?: number[] }) {
  const navigate = useNavigate();
  const { data: cycle } = useCycle();
  const curY = Number((cycle?.current_period ?? "2026-01").slice(0, 4));
  const [year, setYear] = useState<number | undefined>();
  const shown = year ?? curY;
  const { data } = useYearReport(shown, accountIds);

  return (
    <div className="stack-md">
      <div className="toolbar">
        <div className="periodnav">
          <button type="button" className="icon-btn" onClick={() => setYear(shown - 1)} aria-label="Tahun sebelumnya"><Icon name="chevron-left" size={20} /></button>
          <span className="periodnav-range">Tahun {shown}</span>
          <button type="button" className="icon-btn" onClick={() => setYear(shown + 1)} disabled={shown >= curY} aria-label="Tahun berikutnya"><Icon name="chevron-right" size={20} /></button>
        </div>
      </div>
      {!data ? <div className="skeleton skeleton-md" aria-busy="true" /> : data.periods_with_data < 2 ? (
        <div className="card">
          <LowData shape="bars" action={{ label: "Catat transaksi", to: "/catat" }}>
            {`Ringkasan tahun ${data.year} muncul setelah 2 periode data, kamu baru punya ${data.periods_with_data}.`}
          </LowData>
        </div>
      ) : (
        <div className="card-grid">
          <StatCard label={`Masuk ${data.year}`} value={rupiah(data.total_income)} valueClass="income" caption={`${data.periods_with_data} periode tercatat`} />
          <StatCard label={`Keluar ${data.year}`} value={rupiah(data.total_expense)} caption="Seluruh pengeluaran" />
          <StatCard label="Selisih setahun" value={signedRp(data.net)} caption={data.savings_rate !== null ? `Tabungan ${data.savings_rate}%` : "Belum ada pemasukan"} />
          <StatCard label="Periode terbesar" value={data.busiest_period ? rupiah(data.busiest_period.expense) : "—"} caption={data.busiest_period?.label ?? "—"} />
          <div className="card card-l">
            <h2 className="card-title">12 periode di {data.year}</h2>
            <Bars
              data={data.months.map((m) => ({ label: m.label, expense: m.expense, income: m.income }))}
              onPick={(i) => navigate(historyUrl({ accountIds }, { period: data.months[i].month }))}
            />
            <div className="season-notes mt-3">
              {data.months.filter((m) => m.season_note).map((m) => <span key={m.month} className="pill pill-quiet">{m.label}: {m.season_note}</span>)}
            </div>
          </div>
          <div className="card card-l">
            <h2 className="card-title">Total per kategori</h2>
            {data.per_category.length === 0 ? <p className="muted">Belum ada pengeluaran.</p> : (
              <ShareBars rows={data.per_category.map((c, i) => ({
                key: c.category_id ?? c.name, name: c.name, amount: c.total, pct: c.share_pct,
                slot: i < 8 ? i + 1 : "other",
                to: historyUrl({ accountIds }, { from: data.start, to: data.end, categoryId: c.category_id, tipe: "expense" }),
              }))} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, caption, valueClass = "" }: { label: string; value: string; caption?: string; valueClass?: string }) {
  return (
    <div className="card card-s">
      <div className="stat">
        <span className="stat-label">{label}</span>
        <span className={`stat-value mid tabular ${valueClass}`}>{value}</span>
        {caption && <span className="stat-caption">{caption}</span>}
      </div>
    </div>
  );
}
