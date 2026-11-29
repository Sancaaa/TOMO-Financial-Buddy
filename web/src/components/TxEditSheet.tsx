import { useState } from "react";
import { Sheet } from "./Sheet";
import { CategoryPicker } from "./CategoryPicker";
import { ConfirmButton } from "./ConfirmSheet";
import { useAccounts, useCategories, useUpdateTransaction } from "../lib/queries";
import { useDeleteTx } from "../lib/useDeleteTx";
import type { Transaction } from "../lib/types";

export function TxEditSheet({ tx, onClose }: { tx: Transaction; onClose: () => void }) {
  const { data: categories } = useCategories();
  const { data: accounts } = useAccounts();
  const update = useUpdateTransaction();
  const deleteTx = useDeleteTx();

  const [type, setType] = useState(tx.type);
  const [amount, setAmount] = useState(String(tx.amount));
  const [description, setDescription] = useState(tx.description ?? "");
  const [categoryId, setCategoryId] = useState<number | null>(tx.category_id);
  const [accountId, setAccountId] = useState<string>(tx.account_id ? String(tx.account_id) : "");
  const [date, setDate] = useState(tx.occurred_at.slice(0, 10));

  const catOptions = (categories ?? []).filter(
    (c) => c.type === (type === "income" ? "income" : "expense"),
  );

  async function save() {
    await update.mutateAsync({
      id: tx.id,
      body: {
        type,
        amount: Number(amount),
        description: description || null,
        category_id: categoryId,
        account_id: accountId ? Number(accountId) : null,
        occurred_at: new Date(date + "T12:00:00").toISOString(),
      },
    });
    onClose();
  }

  return (
    <Sheet title="Ubah transaksi" onClose={onClose}>
      <div className="seg">
        <button className={type === "expense" ? "active" : ""} onClick={() => setType("expense")}>
          Pengeluaran
        </button>
        <button className={type === "income" ? "active" : ""} onClick={() => setType("income")}>
          Pemasukan
        </button>
      </div>
      <div className="field">
        <label htmlFor="txeditsheet-fld1">Jumlah (Rp)</label>
        <input id="txeditsheet-fld1" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
      </div>
      <div className="field">
        <label htmlFor="txeditsheet-fld2">Deskripsi</label>
        <input id="txeditsheet-fld2" value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="field">
        <label>Kategori</label>
        <CategoryPicker categories={catOptions} value={categoryId} onChange={setCategoryId} income={type === "income"} />
      </div>
      <div className="field">
        <label htmlFor="txeditsheet-fld3">Tanggal</label>
        <input id="txeditsheet-fld3" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="txeditsheet-fld4">Akun</label>
        <select id="txeditsheet-fld4" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          <option value="">— tanpa —</option>
          {(accounts ?? []).map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <span className="hint">Kalau akunnya diubah, saldo akun lama dikembalikan dan saldo akun baru berkurang.</span>
      </div>
      <button className="btn btn-primary btn-block" onClick={save} disabled={update.isPending || !amount}>
        {update.isPending ? "Menyimpan…" : "Simpan"}
      </button>
      <ConfirmButton
        className="btn btn-danger btn-block"
        title="Hapus transaksi?"
        message="Transaksi ini dihapus dari saldo dan riwayatmu. Kamu masih bisa mengurungkannya selama 5 detik setelahnya."
        confirmLabel="Hapus"
        onConfirm={async () => {
          await deleteTx(tx);
          onClose();
        }}
      >
        Hapus transaksi
      </ConfirmButton>
    </Sheet>
  );
}
