import { categoryIcon, Icon } from "./Icon";
import { SwipeRow, type SwipeAction } from "./SwipeRow";
import { adjustmentAccountName, adjustmentSign, isAdjustment } from "../lib/accounts";
import { categoryTone } from "../lib/colors";
import { dayHeading, dayKey, rupiah } from "../lib/format";
import { useDeleteTx } from "../lib/useDeleteTx";
import type { Transaction } from "../lib/types";

function tile(bg: string, fg: string) {
  return { "--tile-bg": bg, "--tile-fg": fg } as React.CSSProperties;
}

/**
 * Transactions grouped under day headings ("Hari ini", "Kemarin", "27 Nov"), newest first as
 * the server sent them (DESIGN.md section 8). A row is: tile, title over category (and
 * optional account chip on Riwayat), amount on the right. The day is in the heading, so it
 * is not repeated in each row.
 */
export function TxList({
  items,
  onSelect,
  loading = false,
  showAccount = false,
  accountSlots,
}: {
  items: Transaction[];
  onSelect?: (tx: Transaction) => void;
  /** true while the list is still being fetched: rows in the shape of the real ones, not a blank */
  loading?: boolean;
  /** show the account badge beside category (used on Riwayat mobile/tablet) */
  showAccount?: boolean;
  accountSlots?: Map<number, number>;
}) {
  const deleteTx = useDeleteTx();

  if (loading && items.length === 0) {
    return (
      <div className="txlist" aria-busy="true" aria-label="Memuat catatan">
        {[0, 1, 2].map((i) => (
          <div key={i} className="tx static skel-row" aria-hidden="true">
            <span className="cat-badge skeleton" />
            <span className="body">
              <span className="skeleton skel-line" />
              <span className="skeleton skel-line short" />
            </span>
            <span className="skeleton skel-amt" />
          </div>
        ))}
      </div>
    );
  }

  if (items.length === 0) {
    return <p className="hint pad-y">Belum ada catatan. Yuk catat yang pertama.</p>;
  }

  const groups: { key: string; heading: string; rows: Transaction[] }[] = [];
  for (const tx of items) {
    const key = dayKey(tx.occurred_at);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.rows.push(tx);
    else groups.push({ key, heading: dayHeading(tx.occurred_at), rows: [tx] });
  }

  return (
    <div className="txlist">
      {groups.map((g) => (
        <section key={g.key} className="day-group">
          <h3 className="day-head">{g.heading}</h3>
          {g.rows.map((tx) => {
            const actions: SwipeAction[] = [
              { label: "Ubah", kind: "edit", onClick: () => onSelect?.(tx) },
              { label: "Hapus", kind: "del", onClick: () => deleteTx(tx) },
            ];

            let content;
            if (isAdjustment(tx)) {
              // a transfer with one side empty (D-48): one account, a sign, not "A → B"
              const tone = categoryTone("Lainnya");
              content = (
                <div className="tx">
                  <span className="cat-badge" style={tile(tone.bg, tone.fg)}>
                    <Icon name="wallet" size={20} />
                  </span>
                  <span className="body">
                    <span className="desc">{tx.description || "Penyesuaian saldo"}</span>
                    <span className="meta">{adjustmentAccountName(tx)}</span>
                  </span>
                  <span className="amt tabular tf">
                    {adjustmentSign(tx)}
                    {rupiah(tx.amount)}
                  </span>
                </div>
              );
            } else if (tx.type === "transfer") {
              const tone = categoryTone("Lainnya");
              const route = `${tx.account?.name ?? "?"} → ${tx.dest_account?.name ?? "?"}`;
              content = (
                <div className="tx">
                  <span className="cat-badge" style={tile(tone.bg, tone.fg)}>
                    <Icon name="swap" size={20} />
                  </span>
                  <span className="body">
                    <span className="desc ico-txt">
                      {tx.description || route}
                      {tx.note && <Icon name="note" size={13} />}
                    </span>
                    <span className="meta">{tx.description ? route : "Transfer"}</span>
                  </span>
                  <span className="amt tabular tf">⇄ {rupiah(tx.amount)}</span>
                </div>
              );
            } else {
              const income = tx.type === "income";
              const catName = tx.category?.name ?? (income ? "Pemasukan" : "Lainnya");
              const tone = categoryTone(tx.category?.name, income, tx.category?.color);
              const accSlot = tx.account_id != null ? accountSlots?.get(tx.account_id) : undefined;
              content = (
                <div className="tx">
                  <span className="cat-badge" style={tile(tone.bg, tone.fg)}>
                    <Icon name={categoryIcon(tx.category?.icon, tx.category?.name)} size={20} />
                  </span>
                  <span className="body">
                    <span className="desc ico-txt">
                      {tx.description || catName}
                      {tx.note && <Icon name="note" size={13} />}
                      {(tx.receipt_id !== null || tx.source === "ocr") && <Icon name="camera" size={13} />}
                    </span>
                    <span className="meta tx-meta-row">
                      <span>{catName}</span>
                      {showAccount && tx.account && (
                        <span className="tx-acc">
                          {accSlot !== undefined && (
                            <span className="acc-dot" style={{ background: `var(--chart-${accSlot})` }} aria-hidden="true" />
                          )}
                          <span>{tx.account.name}</span>
                        </span>
                      )}
                    </span>
                  </span>
                  <span className={"amt tabular " + (income ? "inc" : "exp")}>
                    {income ? "+" : ""}
                    {rupiah(tx.amount)}
                  </span>
                </div>
              );
            }

            return (
              <SwipeRow key={tx.id} actions={actions} onTap={() => onSelect?.(tx)}>
                {content}
              </SwipeRow>
            );
          })}
        </section>
      ))}
    </div>
  );
}
