import { useState } from "react";
import { ConfirmSheet } from "./ConfirmSheet";
import { Icon, categoryIcon } from "./Icon";
import { Sheet } from "./Sheet";
import { categoryTone } from "../lib/colors";
import type { Account, Category } from "../lib/types";

type Picker = "category" | "account" | "delete" | null;

/**
 * The multi-select bar (pages.md 8.6): "3 dipilih" with the actions. Each action asks the page
 * to do ONE bulk request; the page shows the toast. The server's message is shown here when a
 * request is refused, e.g. a transfer in a category change.
 */
export function BulkBar({
  count,
  categories,
  accounts,
  busy,
  error,
  hasAdjustment = false,
  onCategory,
  onAccount,
  onDelete,
  onCancel,
}: {
  count: number;
  categories: Category[];
  accounts: Account[];
  busy: boolean;
  error: string;
  /** an adjustment row is selected: the API refuses to change it, so only "Hapus" stays on */
  hasAdjustment?: boolean;
  onCategory: (id: number | null) => Promise<void>;
  onAccount: (id: number) => Promise<void>;
  onDelete: () => Promise<void>;
  onCancel: () => void;
}) {
  const [picker, setPicker] = useState<Picker>(null);
  const close = () => setPicker(null);

  return (
    <div className="bulkbar" role="region" aria-label="Aksi untuk transaksi terpilih">
      <strong>{count} dipilih</strong>
      <button type="button" className="btn btn-sm" disabled={busy || hasAdjustment} onClick={() => setPicker("category")}>Ubah kategori</button>
      <button type="button" className="btn btn-sm" disabled={busy || hasAdjustment} onClick={() => setPicker("account")}>Ubah akun</button>
      <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => setPicker("delete")}>Hapus</button>
      <button type="button" className="btn btn-sm btn-ghost" onClick={onCancel}>Batal</button>
      {hasAdjustment && (
        <span className="hint bulkbar-err">Penyesuaian saldo tidak bisa diubah. Lepas centangnya untuk mengubah kategori atau akun; menghapus tetap bisa.</span>
      )}
      {error && <span className="err bulkbar-err" role="alert">{error}</span>}

      {picker === "category" && (
        <Sheet title={`Ubah kategori ${count} transaksi`} onClose={close}>
          <div className="txlist">
            <button type="button" className="tx" onClick={() => { close(); void onCategory(null); }}>
              <span className="body"><span className="desc">Tanpa kategori</span></span>
            </button>
            {categories.map((c) => {
              const tone = categoryTone(c.name, c.type === "income");
              return (
                <button key={c.id} type="button" className="tx" onClick={() => { close(); void onCategory(c.id); }}>
                  <span className="cat-badge" style={{ "--tile-bg": tone.bg, "--tile-fg": tone.fg } as React.CSSProperties}>
                    <Icon name={categoryIcon(c.icon, c.name)} size={20} />
                  </span>
                  <span className="body">
                    <span className="desc">{c.name}</span>
                    <span className="meta">{c.type === "income" ? "Pemasukan" : "Pengeluaran"}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <p className="hint">Transfer tidak punya kategori. Kalau ada transfer di pilihanmu, perubahannya ditolak.</p>
        </Sheet>
      )}

      {picker === "account" && (
        <Sheet title={`Pindahkan ${count} transaksi ke akun`} onClose={close}>
          <div className="txlist">
            {accounts.map((a) => (
              <button key={a.id} type="button" className="tx" onClick={() => { close(); void onAccount(a.id); }}>
                <span className="body">
                  <span className="desc">{a.name}</span>
                  <span className="meta">{a.type === "ewallet" ? "E-wallet" : a.type === "bank" ? "Bank" : "Cash"}</span>
                </span>
              </button>
            ))}
          </div>
          <p className="hint">Untuk transfer, yang diganti adalah akun asalnya.</p>
        </Sheet>
      )}

      {picker === "delete" && (
        <ConfirmSheet
          title={`Hapus ${count} transaksi?`}
          message="Transaksi ini dihapus dari saldo dan riwayatmu. Kamu masih bisa mengurungkannya selama 5 detik setelahnya."
          confirmLabel="Hapus"
          onConfirm={onDelete}
          onClose={close}
        />
      )}
    </div>
  );
}
