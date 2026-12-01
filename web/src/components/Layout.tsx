import { useState } from "react";
import { NavLink, Outlet, useLocation, useOutletContext, useSearchParams } from "react-router-dom";
import { Tomato } from "./Tomato";
import { ToastProvider } from "./Toast";
import { Icon, type IconName } from "./Icon";
import { NotificationBell } from "./NotificationBell";
import { useAuth } from "../lib/auth";
import { parsePeriod } from "../lib/period";
import { rupiahSigned } from "../lib/format";
import { useNetWorth } from "../lib/queries";

type Tab = { to: string; label: string; icon: IconName; end?: boolean; add?: boolean };

// Sidebar and rail (pages.md 2.4): Beranda, Riwayat, Catat, Akun, Rencana, Analitik.
const SIDE: Tab[] = [
  { to: "/", label: "Beranda", icon: "home", end: true },
  { to: "/riwayat", label: "Riwayat", icon: "list" },
  { to: "/catat", label: "Catat", icon: "plus", add: true },
  { to: "/akun", label: "Akun", icon: "wallet" },
  { to: "/rencana", label: "Rencana", icon: "target" },
  { to: "/analitik", label: "Analitik", icon: "chart" },
];

// Mobile pill: Catat in the middle, Rencana moves to the top bar, Analitik is "Insight" here.
const PILL: Tab[] = [
  { to: "/", label: "Beranda", icon: "home", end: true },
  { to: "/riwayat", label: "Riwayat", icon: "list" },
  { to: "/catat", label: "Catat", icon: "plus", add: true },
  { to: "/akun", label: "Akun", icon: "wallet" },
  { to: "/analitik", label: "Insight", icon: "spark" },
];

const SETTINGS: Tab = { to: "/pengaturan", label: "Pengaturan", icon: "settings" };
const PLAN: Tab = { to: "/rencana", label: "Rencana", icon: "target" };

// Pages that share the period in the URL (pages.md 2.5): links between them carry `?periode=`.
// Akun itself is always live; period browsing lives inside each account's detail page.
const PERIOD_ROUTES = ["/", "/riwayat", "/rencana", "/analitik"];

// Routes that have a permanent side panel (Beranda). Riwayat uses its own contextual
// detail drawer so the table enjoys full width until a row is selected.
const PANEL_ROUTES = ["/"];

// Page types (pages.md 8.5). *kerja* pages use the whole width right of the sidebar, up to
// --kerja-max; every other page is *ringkas* and keeps the narrow reading width. Only the
// width differs, so every page keeps the same left edge.
const KERJA_ROUTES = ["/riwayat", "/rencana", "/analitik"];
// Rencana has sub-addresses (its tabs); the others are single paths
const isKerjaPath = (pathname: string) => KERJA_ROUTES.some((r) => pathname === r || pathname.startsWith(r + "/"));

interface LayoutContext {
  /** the shell's panel element; a page with a panel portals its content into it */
  panelEl: HTMLElement | null;
}

/** For a page that has a side panel: where to render it (with createPortal). */
export function useLayoutPanel(): HTMLElement | null {
  return useOutletContext<LayoutContext>().panelEl;
}

export function Layout() {
  const { logout } = useAuth();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const netWorth = useNetWorth();
  const [panelEl, setPanelEl] = useState<HTMLElement | null>(null);
  // The user admin page lives under Pengaturan, so the menu stays lit there.
  const settingsActive = pathname.startsWith("/pengaturan") || pathname.startsWith("/admin");
  const hasPanel = PANEL_ROUTES.includes(pathname);
  const isKerja = isKerjaPath(pathname);

  // Keep the chosen period when moving between the period pages. Read from the URL here, so
  // a link built from a page that has no period in its URL (the default) stays clean.
  const periode = parsePeriod(params.get("periode"));
  const dest = (to: string) => ({
    pathname: to,
    search: periode && PERIOD_ROUTES.includes(to) ? `?periode=${periode}` : "",
  });

  return (
    <ToastProvider>
    <div className={"app" + (hasPanel ? " has-panel" : "") + (isKerja ? " kerja" : "")}>
      {/* mobile (< 768): brand left, Rencana and settings gear right; no sidebar */}
      <header className="topbar">
        <div className="brand">
          <Tomato size={32} />
          <span className="wordmark">TOMO</span>
        </div>
        <div className="topbar-actions">
          <NavLink
            to={dest(PLAN.to)}
            className={({ isActive }) => "iconlink" + (isActive ? " active" : "")}
            aria-label={PLAN.label}
          >
            <Icon name={PLAN.icon} size={22} />
          </NavLink>
          <NotificationBell className="iconlink" />
          <NavLink
            to={SETTINGS.to}
            className={"iconlink" + (settingsActive ? " active" : "")}
            aria-label={SETTINGS.label}
          >
            <Icon name={SETTINGS.icon} size={22} />
          </NavLink>
        </div>
      </header>

      {/* >= 768: icon rail; >= 1280: sidebar with labels (same markup, CSS decides) */}
      <aside className="sidebar">
        <div className="brand-block">
          <div className="brand">
            <Tomato size={32} />
            <span className="wordmark">TOMO</span>
          </div>
          {/* only in the wide sidebar; the rail has no room, the context strip has it */}
          {netWorth.data && (
            <div className="side-saldo">
              <div className="stat">
                <span className="stat-label">Saldo total</span>
                <span className={"stat-value row" + (netWorth.data.total < 0 ? " neg" : "")}>
                  {rupiahSigned(netWorth.data.total)}
                </span>
              </div>
            </div>
          )}
        </div>
        <nav className="sidenav" aria-label="Menu utama">
          {SIDE.map((t) => (
            <NavLink
              key={t.to}
              to={dest(t.to)}
              end={t.end}
              title={t.label}
              className={({ isActive }) => "sidelink" + (isActive ? " active" : "")}
            >
              <span className="ic"><Icon name={t.icon} size={20} /></span>
              <span className="label">{t.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="side-bottom">
          <NavLink
            to={SETTINGS.to}
            title={SETTINGS.label}
            className={"sidelink" + (settingsActive ? " active" : "")}
          >
            <span className="ic"><Icon name={SETTINGS.icon} size={20} /></span>
            <span className="label">{SETTINGS.label}</span>
          </NavLink>
          <button type="button" className="sidelink" title="Keluar" onClick={logout}>
            <span className="ic"><Icon name="logout" size={20} /></span>
            <span className="label">Keluar</span>
          </button>
        </div>
      </aside>

      <main className="main">
        <Outlet context={{ panelEl } satisfies LayoutContext} />
      </main>

      {hasPanel && <aside className="panel" ref={setPanelEl} aria-label="Ringkasan samping" />}

      {/* mobile (< 768): floating pill, icon only, so each item carries an aria-label */}
      <nav className="bottomnav" aria-label="Menu utama">
        {PILL.map((t) => (
          <NavLink
            key={t.to}
            to={dest(t.to)}
            end={t.end}
            aria-label={t.label}
            title={t.label}
            className={({ isActive }) =>
              "navitem" + (t.add ? " add" : "") + (isActive ? " active" : "")
            }
          >
            <Icon name={t.icon} size={t.add ? 26 : 20} stroke={t.add ? 2.2 : undefined} />
          </NavLink>
        ))}
      </nav>
    </div>
    </ToastProvider>
  );
}
