import { useEffect, useRef } from "react";
import { categoryIcon, Icon } from "./Icon";
import { adjustmentAccountName, adjustmentSign, isAdjustment } from "../lib/accounts";
import { categoryTone } from "../lib/colors";
import { dateLabel, rupiah } from "../lib/format";
import type { TxSort } from "../lib/txFilter";
import type { Transaction } from "../lib/types";

/** The cap of one multi-select: the batch and bulk endpoints take 100 / 200, so 100 keeps both atomic. */
export const MAX_SELECT = 100;

// "1.250.000": the cell has no "Rp" because the column header says it (pages.md 8.6)
const plain = (n: number) => rupiah(n).replace(/^Rp/, "");

function formatDate(iso: string, currentYear: number): string {
  const y = new Date(iso).getFullYear();
  return y === currentYear ? dateLabel(iso) : `${dateLabel(iso)} ${y}`;
}

function AccountDot({ id, slots }: { id: number | null | undefined; slots?: Map<number, number> }) {
  const slot = id != null ? slots?.get(id) : undefined;
  if (slot === undefined) return null;
  return <span className="acc-dot" style={{ background: `var(--chart-${slot})` }} aria-hidden="true" />;
}

/**
 * Riwayat's 5-column data table for desktop: Tanggal, Judul, Kategori, Akun, Nominal (Rp).
 * Clean hierarchy: Judul and Nominal carry visual weight; Tanggal, Kategori, and Akun stay calm.
 */
export function TxTable({
  items,
  selectedId,
  checked,
  sort,
  loading,
  accountSlots,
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
  accountSlots?: Map<number, number>;
  onSelect: (tx: Transaction) => void;
  onToggle: (id: number) => void;
  onToggleAll: () => void;
  onSort: (s: TxSort) => void;
}) {
  const allRef = useRef<HTMLInputElement>(null);
  const loaded = Math.min(items.length, MAX_SELECT);
  const all = items.length > 0 && checked.size >= loaded;
  const currentYear = new Date().getFullYear();
  useEffect(() => {
    if (allRef.current) allRef.current.indeterminate = checked.size > 0 && !all;
  }, [checked.size, all]);

  const dateSort = sort === "date_desc" ? "descending" : sort === "date_asc" ? "ascending" : "none";
  const amountSort = sort === "amount_desc" ? "descending" : sort === "amount_asc" ? "ascending" : "none";
  const arrow = (dir: string) => (dir === "descending" ? " ↓" : dir === "ascending" ? " ↑" : "");

  return (
    <div className="table-box table-box-flow" aria-busy={loading}>
      <table className="dtable hist-table">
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
            <th className="num" aria-sort={amountSort}>
              <button type="button" className="th-sort" onClick={() => onSort(sort === "amount_desc" ? "amount_asc" : "amount_desc")}>
                Nominal (Rp){arrow(amountSort)}
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          {loading && items.length === 0 &&
            [0, 1, 2, 3, 4].map((i) => (
              <tr key={i} aria-hidden="true">
                <td colSpan={6}><span className="skeleton skel-line" /></td>
              </tr>
            ))}
          {items.map((tx) => {
            const adjust = isAdjustment(tx);
            const transfer = tx.type === "transfer";
            const income = tx.type === "income";
            const catName = tx.category?.name ?? (income ? "Pemasukan" : "Lainnya");
            const tone = adjust || transfer ? categoryTone("Lainnya") : categoryTone(tx.category?.name, income, tx.category?.color);
            const titleText = adjust
              ? tx.description || "Penyesuaian saldo"
              : transfer
                ? tx.description || "Transfer"
                : tx.description || catName;
            const adjAccId = tx.dest_account_id ?? tx.account_id;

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
                    aria-label={`Pilih ${titleText}`}
                    checked={checked.has(tx.id)}
                    onChange={() => onToggle(tx.id)}
                  />
                </td>
                <td className="nowrap cell-date">{formatDate(tx.occurred_at, currentYear)}</td>
                <td className="cell-title" title={tx.note ?? titleText}>
                  <span className="title-wrap">
                    <span className="title-text">{titleText}</span>
                    {tx.note && (
                      <span className="row-ind" title={`Catatan: ${tx.note}`} aria-label="Ada catatan">
                        <Icon name="note" size={14} />
                      </span>
                    )}
                    {tx.receipt_id !== null && (
                      <span className="row-ind" title="Ada foto struk" aria-label="Ada foto struk">
                        <Icon name="camera" size={14} />
                      </span>
                    )}
                  </span>
                </td>
                <td className="nowrap">
                  <span className={"cat-pill" + (adjust || transfer ? " cat-pill-muted" : "")}>
                    <span
                      className="cat-pill-ic"
                      style={{ "--tile-bg": tone.bg, "--tile-fg": tone.fg } as React.CSSProperties}
                    >
                      <Icon
                        name={adjust ? "wallet" : transfer ? "swap" : categoryIcon(tx.category?.icon, tx.category?.name)}
                        size={13}
                      />
                    </span>
                    <span>{adjust ? "Penyesuaian" : transfer ? "Transfer" : catName}</span>
                  </span>
                </td>
                <td className="nowrap cell-acc">
                  {adjust ? (
                    <span className="acc-cell">
                      <AccountDot id={adjAccId} slots={accountSlots} />
                      <span>{adjustmentAccountName(tx)}</span>
                    </span>
                  ) : transfer ? (
                    <span className="acc-cell">
                      <AccountDot id={tx.account_id} slots={accountSlots} />
                      <span>{tx.account?.name ?? "?"}</span>
                      <span className="hint">→</span>
                      <AccountDot id={tx.dest_account_id} slots={accountSlots} />
                      <span>{tx.dest_account?.name ?? "?"}</span>
                    </span>
                  ) : tx.account ? (
                    <span className="acc-cell">
                      <AccountDot id={tx.account_id} slots={accountSlots} />
                      <span>{tx.account.name}</span>
                    </span>
                  ) : (
                    <span className="hint">—</span>
                  )}
                </td>
                <td className={"num tabular cell-amt " + (income ? "inc" : transfer || adjust ? "tf" : "exp")}>
                  {income ? "+" : adjust ? adjustmentSign(tx) : transfer ? "⇄ " : ""}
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
