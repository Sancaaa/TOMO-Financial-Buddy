import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "./Icon";
import { Sheet } from "./Sheet";
import { dateTimeLabel } from "../lib/format";
import { useBudgetAlerts, useMarkNotificationsRead, useNotifications } from "../lib/queries";
import type { NotificationItem } from "../lib/types";

const URGENT_KINDS = new Set(["budget_over", "budget_warn", "budget_alert", "budget"]);

/**
 * Bell button with unread badge + sheet listing active urgent budget alerts and notifications
 * newest first (pages.md 3.9, D-59). Turns urgent red whenever an active budget alert or unread
 * urgent notification exists so Beranda stays free of top alert banners.
 */
export function NotificationBell({ className = "icon-btn" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { data } = useNotifications();
  const alerts = useBudgetAlerts();
  const markRead = useMarkNotificationsRead();

  const unread = data?.unread ?? 0;
  const items = data?.items ?? [];
  const activeAlerts = alerts.data?.alerts ?? [];
  const hasUrgent =
    activeAlerts.length > 0 || items.some((n) => !n.read_at && URGENT_KINDS.has(n.kind));
  const badgeCount = unread + activeAlerts.length;

  function openItem(n: NotificationItem) {
    if (!n.read_at) markRead.mutate([n.id]);
    setOpen(false);
    if (n.target) navigate(n.target);
  }

  function openBudget() {
    setOpen(false);
    navigate("/rencana/budget");
  }

  return (
    <>
      <button
        type="button"
        className={`${className} bell-btn` + (hasUrgent ? " urgent" : "")}
        aria-label={
          hasUrgent
            ? `Pemberitahuan penting (${badgeCount})`
            : badgeCount > 0
              ? `Pemberitahuan (${badgeCount} belum dibaca)`
              : "Pemberitahuan"
        }
        onClick={() => setOpen(true)}
      >
        <Icon name="bell" size={20} />
        {badgeCount > 0 && <span className="bell-badge">{badgeCount > 9 ? "9+" : badgeCount}</span>}
      </button>

      {open && (
        <Sheet title="Pemberitahuan" onClose={() => setOpen(false)}>
          <div className="stack">
            {activeAlerts.length > 0 && (
              <div className="notif-alerts" role="status">
                {activeAlerts.map((msg, i) => (
                  <button
                    key={i}
                    type="button"
                    className="notif-alert"
                    onClick={openBudget}
                  >
                    <span className="notif-alert-ic" aria-hidden="true">
                      <Icon name="alert" size={18} />
                    </span>
                    <span className="notif-title">{msg}</span>
                  </button>
                ))}
              </div>
            )}

            {unread > 0 && (
              <button
                type="button"
                className="btn btn-sm self-start"
                disabled={markRead.isPending}
                onClick={() => markRead.mutate(undefined)}
              >
                Tandai semua dibaca
              </button>
            )}

            {items.length === 0 && activeAlerts.length === 0 ? (
              <p className="muted">Belum ada pemberitahuan.</p>
            ) : items.length > 0 ? (
              <ul className="notif-list">
                {items.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      className={"notif-row" + (!n.read_at ? " unread" : "")}
                      onClick={() => openItem(n)}
                    >
                      <span className="notif-title">{n.title}</span>
                      <span className="hint">{dateTimeLabel(n.created_at)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </Sheet>
      )}
    </>
  );
}
