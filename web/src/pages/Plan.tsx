import { Navigate, NavLink, useLocation, useSearchParams } from "react-router-dom";
import { PageHead } from "../components/PageHead";
import { PlanBills } from "../components/PlanBills";
import { PlanBudget } from "../components/PlanBudget";
import { PlanGoals } from "../components/PlanGoals";
import { PlanLight } from "../components/PlanLight";
import { parsePeriod } from "../lib/period";
import { RENCANA_TABS, tabFromPath, tabPath, type RencanaTab } from "../lib/plan";
import { useMediaQuery } from "../lib/useMediaQuery";

/**
 * Rencana (pages.md 3.6):
 *   - Desktop (>= 1280px): 3 focused tabs (Budget · Tagihan · Target), no ContextStrip;
 *     Tutup buku opens as a sheet from Budget (and `/rencana/tutup-buku` opens it directly).
 *   - Mobile / tablet (< 1280px): calm, read-only overview (PlanLight) for quick checks.
 */
export function Plan() {
  const wide = useMediaQuery("(min-width: 1280px)");
  const { pathname, search } = useLocation();
  const wantsClose = pathname.startsWith("/rencana/tutup-buku");
  const wantsForecast = pathname.startsWith("/rencana/perkiraan");
  const tab = wantsClose ? "budget" : tabFromPath(pathname);

  if (wantsForecast) return <Navigate to={{ pathname: "/analitik/arus-kas", search }} replace />;

  if (!wide) {
    return (
      <>
        <PageHead title="Rencana" period periodAlign="right" />
        <PlanLight />
      </>
    );
  }
  // "/rencana" or unknown segment redirects to Budget keeping ?periode=
  if (!tab) return <Navigate to={{ pathname: tabPath("budget"), search }} replace />;
  return <PlanTabs tab={tab} initialCloseOpen={wantsClose} />;
}

function PlanTabs({ tab, initialCloseOpen }: { tab: RencanaTab; initialCloseOpen: boolean }) {
  const [params] = useSearchParams();
  const periode = parsePeriod(params.get("periode"));

  return (
    <>
      <PageHead title="Rencana" period={tab === "budget"} periodAlign="right" />
      <nav className="tabs" aria-label="Bagian Rencana">
        {RENCANA_TABS.map((t) => (
          <NavLink
            key={t.key}
            to={{ pathname: tabPath(t.key), search: periode ? `?periode=${periode}` : "" }}
            className={({ isActive }) => "tab" + (isActive || (t.key === "budget" && initialCloseOpen) ? " active" : "")}
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
      {tab === "budget" && <PlanBudget initialCloseOpen={initialCloseOpen} />}
      {tab === "tagihan" && <PlanBills />}
      {tab === "target" && <PlanGoals />}
    </>
  );
}
