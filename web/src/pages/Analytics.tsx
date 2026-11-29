import { Navigate, NavLink, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { AccountsTab, CashflowTab, CategoriesTab, OverviewTab, PatternsTab, YearTab } from "../components/AnalyticsTabs";
import { Bars, CategoryDonut } from "../components/Charts";
import { Heatmap } from "../components/Heatmap";
import { InsightList } from "../components/InsightList";
import { LowData } from "../components/LowData";
import { PageHead } from "../components/PageHead";
import {
  ANALITIK_TABS, COMPARE_OPTIONS, parseCompare, tabFromPath, tabPath,
  type AnalitikTab, type AnalyticsScope,
} from "../lib/analytics";
import { chartSlices } from "../lib/colors";
import { monthShort, rangeLabel, rupiah } from "../lib/format";
import { parsePeriod, usePeriod } from "../lib/period";
import {
  useAccounts, useCategories, useHeatmap, useInsights, useSummary, useTopMerchants, useTrend,
} from "../lib/queries";
import { useMediaQuery } from "../lib/useMediaQuery";
import type { CompareMode } from "../lib/types";

/**
 * Analitik (desktop/tablet >= 768 px, 6 URL tabs) and Insight (mobile < 768 px, one scroll).
 * Tablet uses 6 periods in matrix/cashflow; desktop uses 12 (pages.md 2.1, 3.7).
 */
export function Analytics() {
  const tabletOrUp = useMediaQuery("(min-width: 768px)");
  const desktop = useMediaQuery("(min-width: 1280px)");
  const { pathname, search } = useLocation();
  const tab = tabFromPath(pathname);

  if (!tabletOrUp) {
    return (
      <>
        <PageHead title="Insight" period strip />
        <InsightLight />
      </>
    );
  }
  if (!tab) return <Navigate to={{ pathname: tabPath("ringkasan"), search }} replace />;
  return <AnalyticsDesktop tab={tab} matrixPeriods={desktop ? 12 : 6} />;
}

function AnalyticsDesktop({ tab, matrixPeriods }: { tab: AnalitikTab; matrixPeriods: number }) {
  const [params, setParams] = useSearchParams();
  const { period } = usePeriod();
  const { data: accounts } = useAccounts();

  const from = params.get("dari") ?? "";
  const to = params.get("sampai") ?? "";
  const hasRange = Boolean(from || to);
  const compare = parseCompare(params.get("banding"));
  const rawAcc = params.get("akun");
  const accountId = rawAcc && /^\d+$/.test(rawAcc) ? Number(rawAcc) : null;
  const periode = parsePeriod(params.get("periode"));

  const scope: AnalyticsScope = {
    month: hasRange ? undefined : period,
    from: hasRange ? from : undefined,
    to: hasRange ? to : undefined,
    accountIds: accountId ? [accountId] : undefined,
    compare,
  };

  function setParam(key: string, val: string | null) {
    setParams((old) => {
      const p = new URLSearchParams(old);
      if (val) p.set(key, val);
      else p.delete(key);
      return p;
    }, { replace: true });
  }

  function clearRange() {
    setParams((old) => {
      const p = new URLSearchParams(old);
      p.delete("dari");
      p.delete("sampai");
      return p;
    }, { replace: true });
  }

  const tabSearch = (() => {
    const qs = new URLSearchParams();
    if (periode) qs.set("periode", periode);
    if (from) qs.set("dari", from);
    if (to) qs.set("sampai", to);
    if (compare !== "avg3") qs.set("banding", compare);
    if (accountId) qs.set("akun", String(accountId));
    return qs.toString() ? `?${qs}` : "";
  })();

  const supportsRange = tab === "ringkasan" || tab === "kategori" || tab === "pola";
  const supportsCompare = tab === "ringkasan" || tab === "kategori";

  return (
    <>
      <PageHead
        title="Analitik"
        period={tab !== "tahunan"}
        range={supportsRange && hasRange ? { text: rangeLabel(from, to), onReset: clearRange } : undefined}
        strip
      />
      <nav className="tabs" aria-label="Bagian Analitik">
        {ANALITIK_TABS.map((t) => (
          <NavLink key={t.key} to={{ pathname: tabPath(t.key), search: tabSearch }}
            className={({ isActive }) => "tab" + (isActive ? " active" : "")}>
            {t.label}
          </NavLink>
        ))}
      </nav>

      {tab !== "akun" && (
        <div className="toolbar analytics-toolbar">
          {supportsRange && (
            <div className="toolbar-group">
              <input type="date" className="input input-sm" value={from} aria-label="Tanggal mulai" onChange={(e) => setParam("dari", e.target.value || null)} />
              <span className="hint">–</span>
              <input type="date" className="input input-sm" value={to} aria-label="Tanggal akhir" onChange={(e) => setParam("sampai", e.target.value || null)} />
              {hasRange && <button type="button" className="btn btn-sm" onClick={clearRange}>Kembali ke periode</button>}
            </div>
          )}
          {supportsCompare && (
            <label className="toolbar-field">
              <span className="hint">Bandingkan</span>
              <select className="input input-sm" value={compare} onChange={(e) => setParam("banding", e.target.value === "avg3" ? null : (e.target.value as CompareMode))}>
                {COMPARE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
          )}
          <label className="toolbar-field">
            <span className="hint">Akun</span>
            <select className="input input-sm" value={accountId ?? ""} onChange={(e) => setParam("akun", e.target.value || null)}>
              <option value="">Semua akun</option>
              {(accounts ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
        </div>
      )}

      {tab === "ringkasan" && <OverviewTab scope={scope} />}
      {tab === "kategori" && <CategoriesTab scope={scope} matrixPeriods={matrixPeriods} />}
      {tab === "arus-kas" && <CashflowTab scope={scope} periods={matrixPeriods} />}
      {tab === "akun" && <AccountsTab month={period} />}
      {tab === "pola" && <PatternsTab scope={scope} />}
      {tab === "tahunan" && <YearTab accountIds={scope.accountIds} />}
    </>
  );
}

function InsightLight() {
  const { period: month } = usePeriod();
  const navigate = useNavigate();
  const insights = useInsights(month);
  const { data: s } = useSummary(month);
  const trend = useTrend(6, month);
  const { data: h } = useHeatmap(month);
  const { data: m } = useTopMerchants(month);
  const { data: categories } = useCategories();

  const catMap = new Map((categories ?? []).map((c) => [c.name, c.id]));
  const toHistory = (id?: number) => {
    const qs = new URLSearchParams();
    if (month) qs.set("periode", month);
    if (id) qs.set("kategori", String(id));
    navigate(`/riwayat?${qs}`);
  };
  const slices = chartSlices(s?.per_category ?? []);
  const pts = (trend.data?.points ?? []).map((p) => ({ label: p.label || monthShort(p.month), expense: p.expense, income: p.income }));
  const withData = pts.filter((p) => p.expense > 0 || p.income > 0).length;

  return (
    <div className="stack-md">
      <div className="card">
        <h2 className="card-title">Sorotan periode ini</h2>
        {insights.isLoading ? <div className="skeleton skeleton-sm" aria-busy="true" /> : (
          <InsightList items={insights.data?.items ?? []} periodsUsed={insights.data?.periods_used} />
        )}
      </div>
      <div className="card">
        <h2 className="card-title">Per kategori</h2>
        {slices.length === 0 ? <p className="muted">Belum ada pengeluaran di periode ini.</p> : (
          <CategoryDonut slices={slices} total={s?.total_expense ?? 0} size={150} onPick={(n) => toHistory(catMap.get(n))} onPickRest={() => toHistory()} />
        )}
      </div>
      <div className="card">
        <h2 className="card-title">Tren 6 periode</h2>
        {trend.data && withData < 2 ? (
          <LowData shape="bars" action={{ label: "Catat pengeluaran", to: "/catat" }}>
            {`Muncul setelah 2 periode data, kamu ${withData === 0 ? "belum punya" : `baru punya ${withData}`}.`}
          </LowData>
        ) : <Bars data={pts} />}
      </div>
      {h && (
        <div className="card">
          <h2 className="card-title">Kalender pengeluaran</h2>
          <Heatmap days={h.days} firstWeekday={h.first_weekday} thresholds={h.thresholds} referenceSource={h.reference_source} />
        </div>
      )}
      {(m?.merchants.length ?? 0) > 0 && (
        <div className="card">
          <h2 className="card-title">Merchant teratas</h2>
          <div className="legend">
            {m!.merchants.map((it) => (
              <div className="li" key={it.merchant}><span className="nm">{it.merchant}</span><span className="hint">{it.count}×</span><span className="vl tabular">{rupiah(it.total)}</span></div>
            ))}
          </div>
        </div>
      )}
      <p className="wide-note">Matriks 12 periode, perbandingan bebas, dan tab Tahunan lengkapnya di layar lebar.</p>
    </div>
  );
}
