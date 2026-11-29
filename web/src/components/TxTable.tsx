import { useEffect, useRef } from "react";
import { adjustmentAccountName, adjustmentSign, isAdjustment } from "../lib/accounts";
import { dateLabel, rupiah, timeLabel } from "../lib/format";
import { SOURCES, type TxSort } from "../lib/txFilter";
import type { Transaction } from "../lib/types";

/** The cap of one multi-select: the batch and bulk endpoints take 100 / 200, so 100 keeps both atomic. */
export const MAX_SELECT = 100;

const SOURCE_LABEL: Record<string, string> = {
  ...Object.fromEntries(SOURCES.map((s) => [s.api, s.label])),
  import: "Impor",
};

// "1.250.000": the cell has no "Rp" because the column header says it (pages.md 8.6)
const plain = (n: number) => rupiah(n).replace(/^Rp/, "");

/**
 * Riwayat's data table for wide screens (pages.md 8.6, Riwayat is a *kerja* page): date and
 * time, title, category, account, source, amount. The header and the checkbox column stay in
 * view, amounts are right-aligned with tabular digits, "Tanggal" and "Nominal" sort on the
 * server (`sort`). Clicking a row selects it for the side panel; the checkbox is for
 * multi-select. On a tablet the box scrolls sideways, the page does not.
 */
export function TxTable({
  items,
  selectedId,
  checked,
  sort,
  loading,
  onSelect,
  onToggle,
  onToggleAll,
  onSort,
}: {
  items: Transaction[];
  selectedId: number | null;
  checked: Set<number>;
  sort: TxSort;
  loading: boolean;
  onSelect: (tx: Transaction) => void;
  onToggle: (id: number) => void;
  onToggleAll: () => void;
  onSort: (s: TxSort) => void;
}) {
  const allRef = useRef<HTMLInputElement>(null);
  const loaded = Math.min(items.length, MAX_SELECT);
  const all = items.length > 0 && checked.size >= loaded;
  useEffect(() => {
    // "some but not all" is the dash in the header checkbox
    if (allRef.current) allRef.current.indeterminate = checked.size > 0 && !all;
  }, [checked.size, all]);

  const dateSort = sort === "date_desc" ? "descending" : sort === "date_asc" ? "ascending" : "none";
  const amountSort = sort === "amount_desc" ? "descending" : sort === "amount_asc" ? "ascending" : "none";
  const arrow = (dir: string) => (dir === "descending" ? " ↓" : dir === "ascending" ? " ↑" : "");

  return (
    <div className="table-box" aria-busy={loading}>
      <table className="dtable">
        <thead>
          <tr>
            <th className="col-check">
              <input
                ref={allRef}
                type="checkbox"
                aria-label="Pilih semua baris yang termuat"
                checked={all}
                onChange={onToggleAll}
              />
            </th>
            <th aria-sort={dateSort}>
              <button type="button" className="th-sort" onClick={() => onSort(sort === "date_desc" ? "date_asc" : "date_desc")}>
                Tanggal{arrow(dateSort)}
              </button>
            </th>
            <th>Judul</th>
            <th>Kategori</th>
            <th>Akun</th>
            <th>Sumber</th>
            <th className="num" aria-sort={amountSort}>
              <button type="button" className="th-sort" onClick={() => onSort(sort === "amount_desc" ? "amount_asc" : "amount_desc")}>
                Nominal (Rp){arrow(amountSort)}
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          {loading && items.length === 0 &&
            [0, 1, 2, 3].map((i) => (
              <tr key={i} aria-hidden="true">
                <td colSpan={7}><span className="skeleton skel-line" /></td>
              </tr>
            ))}
          {items.map((tx) => {
            const adjust = isAdjustment(tx);
            const transfer = tx.type === "transfer";
            const income = tx.type === "income";
            return (
              <tr
                key={tx.id}
                className={(tx.id === selectedId ? "selected " : "") + (checked.has(tx.id) ? "checked" : "")}
                tabIndex={0}
                aria-selected={tx.id === selectedId}
                onClick={() => onSelect(tx)}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    onSelect(tx);
                  }
                }}
              >
                <td className="col-check" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    aria-label={`Pilih ${tx.description || tx.category?.name || "transaksi"}`}
                    checked={checked.has(tx.id)}
                    onChange={() => onToggle(tx.id)}
                  />
                </td>
                <td className="nowrap">
                  {dateLabel(tx.occurred_at)} <span className="hint">{timeLabel(tx.occurred_at)}</span>
                </td>
                <td className="cell-title" title={tx.note ?? undefined}>
                  {adjust ? "Penyesuaian saldo" : transfer ? "Transfer" : tx.description || tx.category?.name || (income ? "Pemasukan" : "Lainnya")}
                  {tx.note && <span className="hint"> · ada catatan</span>}
                </td>
                <td>{transfer ? "—" : tx.category?.name ?? "—"}</td>
                <td className="nowrap">
                  {adjust
                    ? adjustmentAccountName(tx)
                    : transfer
                      ? `${tx.account?.name ?? "?"} → ${tx.dest_account?.name ?? "?"}`
                      : tx.account?.name ?? "—"}
                </td>
                <td>{SOURCE_LABEL[tx.source] ?? tx.source}</td>
                <td className={"num tabular " + (income ? "inc" : "")}>
                  {income ? "+" : adjustmentSign(tx)}
                  {plain(tx.amount)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
