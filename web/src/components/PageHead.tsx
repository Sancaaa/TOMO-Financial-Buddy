import type { ReactNode } from "react";
import { ContextStrip } from "./ContextStrip";
import { NotificationBell } from "./NotificationBell";
import { PeriodNav } from "./PeriodNav";

// Page title (DESIGN.md: H1 28/34) with controls on the right. No eyebrow line above it:
// DESIGN.md section 13 forbids all-caps letter-spaced eyebrows.
//   period: the shared period control (pages.md 2.5). Without a `title` the period's name is
//           the h1 itself (Beranda); with one it sits beside the title.
//   strip:  the compact context strip under the title (every page except Beranda, Pengaturan
//           and Kelola user).
export function PageHead({
  title,
  right,
  period = false,
  range,
  strip = false,
}: {
  title?: string;
  right?: ReactNode;
  period?: boolean;
  /** replaces the period control with a range's text and "Kembali ke periode" (Riwayat) */
  range?: { text: string; onReset: () => void };
  strip?: boolean;
}) {
  return (
    <>
      <header className="pagehead">
        {title && <h1>{title}</h1>}
        {period && <PeriodNav heading={!title} range={range} />}
        <div className="pagehead-right">
          {right}
          <span className="hide-mobile"><NotificationBell /></span>
        </div>
      </header>
      {strip && <ContextStrip />}
    </>
  );
}
