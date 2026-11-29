import { Link } from "react-router-dom";
import { Icon, type IconName } from "./Icon";
import { LowData } from "./LowData";
import type { InsightItem } from "../lib/types";

const KNOWN_ICONS = new Set<IconName>([
  "alert", "spark", "arrow-up", "arrow-down", "refresh", "check", "trophy", "chart", "target", "wallet",
]);

function safeIcon(name: string): IconName {
  return KNOWN_ICONS.has(name as IconName) ? (name as IconName) : "spark";
}

/**
 * Highlight the key number/phrase in bold inside the server's sentence (pages.md 8.6).
 * Pure text splitting — never composes sentences or numbers in the browser.
 */
function HighlightedText({ text, highlight }: { text: string; highlight: string }) {
  if (!highlight) return <>{text}</>;
  const idx = text.indexOf(highlight);
  if (idx < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <strong>{highlight}</strong>
      {text.slice(idx + highlight.length)}
    </>
  );
}

/**
 * Shared insight sentence cards (pages.md 5.6, 8.6): icon tile + one factual sentence
 * with the key number in bold + "Lihat" link. Used on Beranda, Analitik, Mobile Insight
 * and Tutup buku highlights.
 */
export function InsightList({
  items,
  periodsUsed,
  emptyText = "Belum ada sorotan khusus untuk periode ini.",
  compact = false,
}: {
  items: InsightItem[];
  periodsUsed?: number;
  emptyText?: string;
  compact?: boolean;
}) {
  if (items.length === 0) {
    if (periodsUsed === 0) {
      return (
        <LowData shape="delta" action={{ label: "Catat transaksi", to: "/catat" }}>
          Insight perbandingan mulai muncul setelah 1 periode lengkap tercatat.
        </LowData>
      );
    }
    return <p className="muted">{emptyText}</p>;
  }

  return (
    <ul className={"insight-list" + (compact ? " compact" : "")}>
      {items.map((it, idx) => (
        <li key={idx} className={`insight-card insight-${it.kind}`}>
          <span className="insight-ico" aria-hidden="true">
            <Icon name={safeIcon(it.icon)} size={18} />
          </span>
          <p className="insight-text">
            <HighlightedText text={it.text} highlight={it.highlight} />
          </p>
          <Link className="insight-link" to={it.target}>
            Lihat
          </Link>
        </li>
      ))}
    </ul>
  );
}
