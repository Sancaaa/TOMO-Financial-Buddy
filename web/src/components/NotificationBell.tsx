import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "./Icon";
import { Sheet } from "./Sheet";
import { dateTimeLabel } from "../lib/format";
import { useMarkNotificationsRead, useNotifications } from "../lib/queries";
import type { NotificationItem } from "../lib/types";

/** Bell button with unread badge + sheet listing notifications newest first (pages.md 3.9). */
export function NotificationBell({ className = "icon-btn" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { data } = useNotifications();
  const markRead = useMarkNotificationsRead();
  const unread = data?.unread ?? 0;
  const items = data?.items ?? [];

  function openItem(n: NotificationItem) {
    if (!n.read_at) markRead.mutate([n.id]);
    setOpen(false);
    if (n.target) navigate(n.target);
  }

  return (
    <>
      <button
        type="button"
        className={`${className} bell-btn`}
        aria-label={unread > 0 ? `Pemberitahuan (${unread} belum dibaca)` : "Pemberitahuan"}
        onClick={() => setOpen(true)}
      >
        <Icon name="bell" size={20} />
        {unread > 0 && <span className="bell-badge">{unread > 9 ? "9+" : unread}</span>}
      </button>

      {open && (
        <Sheet title="Pemberitahuan" onClose={() => setOpen(false)}>
          <div className="stack-sm">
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
            {items.length === 0 ? (
              <p className="muted">Belum ada pemberitahuan.</p>
            ) : (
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
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}
