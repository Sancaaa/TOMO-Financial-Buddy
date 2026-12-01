import { useState } from "react";
import { Navigate, NavLink, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { CashflowTab, CategoriesTab, OverviewTab } from "../components/AnalyticsTabs";
import { CategoryDonut } from "../components/Charts";
import { Heatmap } from "../components/Heatmap";
import { Icon } from "../components/Icon";
import { InsightList } from "../components/InsightList";
import { PageHead } from "../components/PageHead";
import {
  ANALITIK_TABS, deltaShort, deltaText, tabFromPath, tabPath,
  type AnalitikTab, type AnalyticsScope,
} from "../lib/analytics";
import { chartSlices } from "../lib/colors";
import { rupiah, rupiahSigned } from "../lib/format";
import { parsePeriod, usePeriod } from "../lib/period";
import { useAccounts, useCategories, useCycle, useHeatmap, useInsights, useSummary } from "../lib/queries";
import { useMediaQuery } from "../lib/useMediaQuery";

const signedRp = (n: number) => (n > 0 ? "+" + rupiah(n) : rupiahSigned(n));

/**
 * Analitik (desktop/tablet >= 768 px, 3 focused tabs) and Insight (mobile < 768 px, lean read-only).
 * No ContextStrip, no Bandingkan dropdown, no extra toolbar on Ringkasan/Kategori (D-56).
 */
export function Analytics() {
  const tabletOrUp = useMediaQuery("(min-width: 768px)");
  const desktop = useMediaQuery("(min-width: 1280px)");
  const { pathname, search } = useLocation();
  const tab = tabFromPath(pathname);

  if (!tabletOrUp) {
    return (
      <>
        <PageHead title="Insight" period periodAlign="right" />
        <InsightLight />
      </>
    );
  }

  // Graceful redirects from legacy 6-tab URLs (D-56)
  if (/^\/analitik\/akun\/?$/.test(pathname)) {
    return <Navigate to={{ pathname: "/akun", search }} replace />;
  }
  if (/^\/analitik\/pola\/?$/.test(pathname)) {
    return <Navigate to={{ pathname: tabPath("ringkasan"), search }} replace />;
  }
  if (/^\/analitik\/tahunan\/?$/.test(pathname)) {
    const qs = new URLSearchParams(search);
    qs.set("tampilan", "tahunan");
    return <Navigate to={{ pathname: tabPath("arus-kas"), search: `?${qs}` }} replace />;
  }
  if (!tab) return <Navigate to={{ pathname: tabPath("ringkasan"), search }} replace />;

  return <AnalyticsDesktop tab={tab} matrixPeriods={desktop ? 12 : 6} />;
}

function AnalyticsDesktop({ tab, matrixPeriods }: { tab: AnalitikTab; matrixPeriods: number }) {
  const [params, setParams] = useSearchParams();
  const { period } = usePeriod();
  const { data: accounts } = useAccounts();
  const { data: cycle } = useCycle();

  const rawAcc = params.get("akun");
  const accountId = rawAcc && /^\d+$/.test(rawAcc) ? Number(rawAcc) : null;
  const periode = parsePeriod(params.get("periode"));

  const cashflowView: "monthly" | "yearly" = params.get("tampilan") === "tahunan" ? "yearly" : "monthly";
  const curYear = Number((cycle?.current_period ?? "2026-01").slice(0, 4));
  const [year, setYear] = useState<number | undefined>();
  const shownYear = year ?? curYear;
  const isYearView = tab === "arus-kas" && cashflowView === "yearly";

  const scope: AnalyticsScope = {
    month: period,
    accountIds: accountId ? [accountId] : undefined,
    compare: "avg3",
  };

  function setParam(key: string, val: string | null) {
    setParams((old) => {
      const p = new URLSearchParams(old);
      if (val) p.set(key, val);
      else p.delete(key);
      return p;
    }, { replace: true });
  }

  const tabSearch = (() => {
    const qs = new URLSearchParams();
    if (periode) qs.set("periode", periode);
    if (accountId) qs.set("akun", String(accountId));
    return qs.toString() ? `?${qs}` : "";
  })();

  const accountSelect = (
    <select
      className="cycle-select"
      aria-label="Filter akun"
      value={accountId ?? ""}
      onChange={(e) => setParam("akun", e.target.value || null)}
    >
      <option value="">Semua akun</option>
      {(accounts ?? []).map((a) => (
        <option key={a.id} value={a.id}>{a.name}</option>
      ))}
    </select>
  );

  return (
    <>
      <PageHead
        title="Analitik"
        period={!isYearView}
        periodAlign="right"
        right={accountSelect}
      />

      <nav className="tabs" aria-label="Bagian Analitik">
        {ANALITIK_TABS.map((t) => (
          <NavLink
            key={t.key}
            to={{ pathname: tabPath(t.key), search: tabSearch }}
            className={({ isActive }) => "tab" + (isActive ? " active" : "")}
          >
            {t.label}
          </NavLink>
        ))}
      </nav>

      {tab === "arus-kas" && (
        <div className="ana-bar">
          <div className="seg seg-sm" role="group" aria-label="Tampilan arus kas">
            <button
              type="button"
              className={cashflowView === "monthly" ? "active" : ""}
              aria-pressed={cashflowView === "monthly"}
              onClick={() => setParam("tampilan", null)}
            >
              Bulanan
            </button>
            <button
              type="button"
              className={cashflowView === "yearly" ? "active" : ""}
              aria-pressed={cashflowView === "yearly"}
              onClick={() => setParam("tampilan", "tahunan")}
            >
              Tahunan
            </button>
          </div>
          {isYearView && (
            <div className="periodnav">
              <button
                type="button"
                className="icon-btn"
                onClick={() => setYear(shownYear - 1)}
                aria-label="Tahun sebelumnya"
              >
                <Icon name="chevron-left" size={18} />
              </button>
              <span className="periodnav-range">{shownYear}</span>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setYear(shownYear + 1)}
                disabled={shownYear >= curYear}
                aria-label="Tahun berikutnya"
              >
                <Icon name="chevron-right" size={18} />
              </button>
            </div>
          )}
        </div>
      )}

      {tab === "ringkasan" && <OverviewTab scope={scope} />}
      {tab === "kategori" && <CategoriesTab scope={scope} matrixPeriods={matrixPeriods} />}
      {tab === "arus-kas" && (
        <CashflowTab scope={scope} periods={matrixPeriods} view={cashflowView} year={shownYear} />
      )}
    </>
  );
}

/**
 * Mobile Insight (< 768 px): ultra-clean read-only check without ContextStrip (D-56).
 */
function InsightLight() {
  const { period: month } = usePeriod();
  const navigate = useNavigate();
  const insights = useInsights(month, 4);
  const { data: s } = useSummary(month);
  const { data: h } = useHeatmap(month);
  const { data: categories } = useCategories();

  const catMap = new Map((categories ?? []).map((c) => [c.name, c.id]));
  const toHistory = (id?: number) => {
    const qs = new URLSearchParams();
    if (month) qs.set("periode", month);
    if (id) qs.set("kategori", String(id));
    qs.set("tipe", "expense");
    navigate(`/riwayat?${qs}`);
  };
  const slices = chartSlices(s?.per_category ?? []);
  const bp = s?.baseline_periods ?? 0;
  const incDelta = deltaShort(s?.income_delta_pct, bp);
  const expDelta = deltaShort(s?.expense_delta_pct, bp);
  const insightItems = insights.data?.items ?? [];

  return (
    <div className="stack-md">
      <div className="rstrip plan-kpi" aria-label="Ringkasan periode">
        <div className="stat rstrip-cell">
          <span className="stat-label">Pemasukan</span>
          <span className="stat-value mid income tabular">{s ? rupiah(s.total_income) : "—"}</span>
          {incDelta && <span className="kpi-cap" title={deltaText(s?.income_delta_pct, "avg3", bp, s?.same_day_cutoff) ?? undefined}>{incDelta}</span>}
        </div>
        <div className="stat rstrip-cell">
          <span className="stat-label">Pengeluaran</span>
          <span className="stat-value mid tabular">{s ? rupiah(s.total_expense) : "—"}</span>
          {expDelta && <span className="kpi-cap" title={deltaText(s?.expense_delta_pct, "avg3", bp, s?.same_day_cutoff) ?? undefined}>{expDelta}</span>}
        </div>
        <div className="stat rstrip-cell">
          <span className="stat-label">Selisih</span>
          <span className={"stat-value mid tabular" + (s && s.net < 0 ? " neg" : "")}>{s ? signedRp(s.net) : "—"}</span>
        </div>
        <div className="stat rstrip-cell">
          <span className="stat-label">Tabungan</span>
          <span className="stat-value mid tabular">{s && s.savings_rate !== null ? `${s.savings_rate}%` : "—"}</span>
        </div>
      </div>

      {insightItems.length > 0 && (
        <section className="card">
          <h2 className="card-title">Sorotan</h2>
          <InsightList items={insightItems} compact />
        </section>
      )}

      <section className="card">
        <h2 className="card-title">Per kategori</h2>
        {slices.length === 0 ? (
          <p className="muted">Belum ada pengeluaran.</p>
        ) : (
          <CategoryDonut
            slices={slices}
            total={s?.total_expense ?? 0}
            size={150}
            onPick={(n) => toHistory(catMap.get(n))}
            onPickRest={() => toHistory()}
          />
        )}
      </section>

      {h && (
        <section className="card">
          <h2 className="card-title">Kalender pengeluaran</h2>
          <Heatmap
            days={h.days}
            firstWeekday={h.first_weekday}
            thresholds={h.thresholds}
            referenceSource={h.reference_source}
          />
        </section>
      )}

      <p className="wide-note">Analitik lengkap tersedia di layar lebar.</p>
    </div>
  );
}
