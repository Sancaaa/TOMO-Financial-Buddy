import { Navigate, NavLink, useLocation, useSearchParams } from "react-router-dom";
import { PageHead } from "../components/PageHead";
import { PlanBills } from "../components/PlanBills";
import { PlanBudget } from "../components/PlanBudget";
import { PlanClose } from "../components/PlanClose";
import { PlanForecast } from "../components/PlanForecast";
import { PlanGoals } from "../components/PlanGoals";
import { PlanLight } from "../components/PlanLight";
import { parsePeriod } from "../lib/period";
import { RENCANA_TABS, tabFromPath, tabPath, type RencanaTab } from "../lib/plan";
import { useMediaQuery } from "../lib/useMediaQuery";

/**
 * Rencana (pages.md 3.6). From 1280 px it is five tabs, each its own URL, so Back, a link and a
 * reload all land on the same tab. Below that it is "Rencana ringan": one scrolling page, and
 * every /rencana/... address shows it, so a link made on a computer never opens a broken page.
 */
export function Plan() {
  const wide = useMediaQuery("(min-width: 1280px)");
  const { pathname, search } = useLocation();
  const tab = tabFromPath(pathname);

  if (!wide) {
    return (
      <>
        <PageHead title="Rencana" period strip />
        <PlanLight />
      </>
    );
  }
  // "/rencana" and an unknown tab go to Budget, keeping ?periode=
  if (!tab) return <Navigate to={{ pathname: tabPath("budget"), search }} replace />;
  return <PlanTabs tab={tab} />;
}

function PlanTabs({ tab }: { tab: RencanaTab }) {
  const [params] = useSearchParams();
  // the shared period travels with the tabs; the tab-only choices (?berikutnya, ?tutup) do not
  const periode = parsePeriod(params.get("periode"));

  return (
    <>
      {/* the shared period steers the budget; the other tabs are about dates of their own */}
      <PageHead title="Rencana" period={tab === "budget"} strip />
      <nav className="tabs" aria-label="Bagian Rencana">
        {RENCANA_TABS.map((t) => (
          <NavLink
            key={t.key}
            to={{ pathname: tabPath(t.key), search: periode ? `?periode=${periode}` : "" }}
            className={({ isActive }) => "tab" + (isActive ? " active" : "")}
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
      {tab === "budget" && <PlanBudget />}
      {tab === "tagihan" && <PlanBills />}
      {tab === "target" && <PlanGoals />}
      {tab === "perkiraan" && <PlanForecast />}
      {tab === "tutup-buku" && <PlanClose />}
    </>
  );
}
