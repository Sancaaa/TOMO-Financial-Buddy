import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ContextStrip } from "./ContextStrip";
import { Icon } from "./Icon";
import { NotificationBell } from "./NotificationBell";
import { PeriodNav } from "./PeriodNav";

// Page title (DESIGN.md: H1 28/34) with controls on the right. No eyebrow line above it:
// DESIGN.md section 13 forbids all-caps letter-spaced eyebrows.
//   period: the shared period control (pages.md 2.5). Without a `title` the period's name is
//           the h1 itself (Beranda); with one it sits beside the title (or right when periodAlign="right").
//   strip:  the compact context strip under the title (every page except Beranda, Pengaturan
//           and Kelola user).
export function PageHead({
  title,
  backTo,
  backLabel = "Kembali",
  right,
  period = false,
  periodAlign = "left",
  range,
  strip = false,
}: {
  title?: string;
  backTo?: string;
  backLabel?: string;
  right?: ReactNode;
  period?: boolean;
  periodAlign?: "left" | "right";
  /** replaces the period control with a range's text and "Kembali ke periode" (Riwayat) */
  range?: { text: string; onReset: () => void };
  strip?: boolean;
}) {
  return (
    <>
      <header className="pagehead">
        {backTo && (
          <Link className="icon-btn pagehead-back" to={backTo} aria-label={backLabel}>
            <Icon name="arrow-left" size={20} />
          </Link>
        )}
        {title && <h1>{title}</h1>}
        {period && periodAlign === "left" && <PeriodNav heading={!title} range={range} />}
        <div className="pagehead-right">
          {period && periodAlign === "right" && <PeriodNav heading={false} range={range} />}
          {right}
          <span className="hide-mobile"><NotificationBell /></span>
        </div>
      </header>
      {strip && <ContextStrip />}
    </>
  );
}
