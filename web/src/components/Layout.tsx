import { useState } from "react";
import { NavLink, Outlet, useLocation, useOutletContext } from "react-router-dom";
import { Tomato } from "./Tomato";
import { ToastProvider } from "./Toast";
import { Icon, type IconName } from "./Icon";
import { useAuth } from "../lib/auth";

type Tab = { to: string; label: string; icon: IconName; end?: boolean; add?: boolean };

// The five main places, in DESIGN.md order. Mobile shows them in the floating pill with
// Catat in the middle; sidebar and rail show the same list.
const PRIMARY: Tab[] = [
  { to: "/", label: "Beranda", icon: "home", end: true },
  { to: "/riwayat", label: "Riwayat", icon: "list" },
  { to: "/catat", label: "Catat", icon: "plus", add: true },
  { to: "/rencana", label: "Rencana", icon: "target" },
  { to: "/analitik", label: "Analitik", icon: "chart" },
];

const SETTINGS: Tab = { to: "/pengaturan", label: "Pengaturan", icon: "settings" };

// Routes that have a side panel (DESIGN.md section 5: Beranda and Riwayat).
const PANEL_ROUTES = ["/", "/riwayat"];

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
  const [panelEl, setPanelEl] = useState<HTMLElement | null>(null);
  // The user admin page lives under Pengaturan, so the menu stays lit there.
  const settingsActive = pathname.startsWith("/pengaturan") || pathname.startsWith("/admin");
  const hasPanel = PANEL_ROUTES.includes(pathname);

  return (
    <ToastProvider>
    <div className={"app" + (hasPanel ? " has-panel" : "")}>
      {/* mobile (< 768): brand left, settings gear right; no sidebar */}
      <header className="topbar">
        <div className="brand">
          <Tomato size={32} />
          <span className="wordmark">TOMO</span>
        </div>
        <NavLink
          to={SETTINGS.to}
          className={"iconlink" + (settingsActive ? " active" : "")}
          aria-label={SETTINGS.label}
        >
          <Icon name={SETTINGS.icon} size={22} />
        </NavLink>
      </header>

      {/* >= 768: icon rail; >= 1280: sidebar with labels (same markup, CSS decides) */}
      <aside className="sidebar">
        <div className="brand">
          <Tomato size={32} />
          <span className="wordmark">TOMO</span>
        </div>
        <nav className="sidenav" aria-label="Menu utama">
          {PRIMARY.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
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
        {PRIMARY.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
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
