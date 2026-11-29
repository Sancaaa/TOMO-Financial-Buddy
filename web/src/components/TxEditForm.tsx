import { useState } from "react";
import { CategoryPicker } from "./CategoryPicker";
import { ConfirmButton } from "./ConfirmSheet";
import { receiptImageUrl } from "../lib/api";
import { adjustmentAccountName, adjustmentDirection, isAdjustment } from "../lib/accounts";
import { dateInput, dateLabel, rupiah } from "../lib/format";
import { describeRevision } from "../lib/revisions";
import { useAccounts, useCategories, useRevisions, useUpdateTransaction } from "../lib/queries";
import { useDeleteTx } from "../lib/useDeleteTx";
import type { Transaction } from "../lib/types";

/**
 * The edit form of one transaction, with its receipt photo and its kept versions. It is the
 * body of the edit sheet (mobile, tablet) and of Riwayat's right panel (desktop), so the two
 * can never drift apart. `onDone` runs after a save or a delete; give the form a `key` of the
 * transaction id so a new selection starts from that row's values.
 */
export function TxEditForm({ tx, onDone }: { tx: Transaction; onDone: () => void }) {
  // the API refuses to edit an adjustment (D-48), so it gets a read-only view with "Hapus" only
  return isAdjustment(tx) ? <AdjustmentDetail tx={tx} onDone={onDone} /> : <RowEditor tx={tx} onDone={onDone} />;
}

function AdjustmentDetail({ tx, onDone }: { tx: Transaction; onDone: () => void }) {
  const deleteTx = useDeleteTx();
  const up = adjustmentDirection(tx) === "up";
  return (
    <>
      <div className="stat">
        <span className="stat-label">Penyesuaian saldo</span>
        <span className="stat-value mid tabular">
          {up ? "+" : "−"}
          {rupiah(tx.amount)}
        </span>
        <span className="stat-caption">{up ? "Saldo naik" : "Saldo turun"} di {adjustmentAccountName(tx)}</span>
      </div>
      <div className="stat">
        <span className="stat-label">Tanggal</span>
        <span className="stat-value row">{dateLabel(tx.occurred_at)}</span>
      </div>
      {tx.note && (
        <div className="stat">
          <span className="stat-label">Catatan</span>
          <span className="stat-caption">{tx.note}</span>
        </div>
      )}
      <p className="hint">
        Penyesuaian tidak bisa diubah, dan tidak dihitung sebagai pemasukan atau pengeluaran. Hapus lalu sesuaikan lagi kalau angkanya keliru.
      </p>
      <ConfirmButton
        className="btn btn-danger btn-block"
        title="Hapus penyesuaian?"
        message="Saldo akun kembali seperti sebelum penyesuaian ini. Kamu masih bisa mengurungkannya selama 5 detik setelahnya."
        confirmLabel="Hapus"
        onConfirm={async () => {
          await deleteTx(tx);
          onDone();
        }}
      >
        Hapus penyesuaian
      </ConfirmButton>
    </>
  );
}

function RowEditor({ tx, onDone }: { tx: Transaction; onDone: () => void }) {
  const { data: categories } = useCategories();
  const { data: accounts } = useAccounts();
  const update = useUpdateTransaction();
  const deleteTx = useDeleteTx();
  const transfer = tx.type === "transfer";

  const [type, setType] = useState(tx.type);
  const [amount, setAmount] = useState(String(tx.amount));
  const [description, setDescription] = useState(tx.description ?? "");
  const [note, setNote] = useState(tx.note ?? "");
  const [categoryId, setCategoryId] = useState<number | null>(tx.category_id);
  const [accountId, setAccountId] = useState<string>(tx.account_id ? String(tx.account_id) : "");
  const [date, setDate] = useState(dateInput(tx.occurred_at));
  const [err, setErr] = useState("");

  const catOptions = (categories ?? []).filter(
    (c) => c.type === (type === "income" ? "income" : "expense"),
  );

  async function save() {
    setErr("");
    const body: Record<string, unknown> = {
      amount: Number(amount),
      description: description || null,
      note: note || null,
      account_id: accountId ? Number(accountId) : null,
    };
    if (!transfer) {
      body.type = type;
      body.category_id = categoryId;
    }
    // Only when the day was changed: sending it always would reset the time to noon and
    // leave a "change" in the kept versions every time someone presses Simpan.
    if (date !== dateInput(tx.occurred_at)) body.occurred_at = new Date(date + "T12:00:00").toISOString();
    try {
      await update.mutateAsync({ id: tx.id, body });
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Belum tersimpan. Coba lagi ya.");
    }
  }

  return (
    <>
      {!transfer && (
        <div className="seg">
          <button
            type="button"
            className={type === "expense" ? "active" : ""}
            onClick={() => { setType("expense"); if (type !== "expense") setCategoryId(null); }}
          >
            Pengeluaran
          </button>
          <button
            type="button"
            className={type === "income" ? "active" : ""}
            onClick={() => { setType("income"); if (type !== "income") setCategoryId(null); }}
          >
            Pemasukan
          </button>
        </div>
      )}
      <div className="field">
        <label htmlFor={`edit-amount-${tx.id}`}>Jumlah (Rp)</label>
        <input id={`edit-amount-${tx.id}`} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
      </div>
      <div className="field">
        <label htmlFor={`edit-desc-${tx.id}`}>Deskripsi</label>
        <input id={`edit-desc-${tx.id}`} maxLength={255} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      {!transfer && (
        <div className="field">
          <label>Kategori</label>
          <CategoryPicker categories={catOptions} value={categoryId} onChange={setCategoryId} income={type === "income"} />
        </div>
      )}
      <div className="field">
        <label htmlFor={`edit-date-${tx.id}`}>Tanggal</label>
        <input id={`edit-date-${tx.id}`} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor={`edit-acc-${tx.id}`}>{transfer ? "Dari akun" : "Akun"}</label>
        <select id={`edit-acc-${tx.id}`} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
          <option value="">— tanpa —</option>
          {(accounts ?? []).map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
          {/* the row's own account may be archived: it is not in the picker list, but it must still show */}
          {tx.account && !(accounts ?? []).some((a) => a.id === tx.account!.id) && (
            <option value={tx.account.id}>{tx.account.name} (diarsipkan)</option>
          )}
        </select>
        {transfer && tx.dest_account && <span className="hint">Tujuan: {tx.dest_account.name}</span>}
        <span className="hint">Kalau akunnya diubah, saldo akun lama dikembalikan dan saldo akun baru berkurang.</span>
      </div>
      <div className="field">
        <label htmlFor={`edit-note-${tx.id}`}>Catatan</label>
        <textarea
          id={`edit-note-${tx.id}`}
          rows={3}
          maxLength={2000}
          placeholder="opsional"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>

      {err && <div className="err">{err}</div>}
      <button className="btn btn-primary btn-block" onClick={save} disabled={update.isPending || !amount}>
        {update.isPending ? "Menyimpan…" : "Simpan"}
      </button>

      {tx.receipt_id !== null && <ReceiptPhoto id={tx.receipt_id} />}
      <Revisions txId={tx.id} />

      <ConfirmButton
        className="btn btn-danger btn-block"
        title="Hapus transaksi?"
        message="Transaksi ini dihapus dari saldo dan riwayatmu. Kamu masih bisa mengurungkannya selama 5 detik setelahnya."
        confirmLabel="Hapus"
        onConfirm={async () => {
          await deleteTx(tx);
          onDone();
        }}
      >
        Hapus transaksi
      </ConfirmButton>
    </>
  );
}

// The photo of the receipt this row was made from; a tap opens it full size in a new tab.
function ReceiptPhoto({ id }: { id: number }) {
  const [missing, setMissing] = useState(false);
  if (missing) return <p className="hint">Foto struknya tidak ditemukan.</p>;
  return (
    <div className="field">
      <span className="field-label">Foto struk</span>
      <a href={receiptImageUrl(id)} target="_blank" rel="noopener noreferrer" className="receipt-photo" aria-label="Buka foto struk ukuran penuh">
        <img src={receiptImageUrl(id)} alt="Foto struk" loading="lazy" onError={() => setMissing(true)} />
      </a>
    </div>
  );
}

// "Lihat perubahan": the kept old versions of this row (D-27), newest first, read when opened.
function Revisions({ txId }: { txId: number }) {
  const [open, setOpen] = useState(false);
  const { data: categories } = useCategories();
  const { data: accounts } = useAccounts();
  const revs = useRevisions(open ? txId : null);

  return (
    <div className="stack-xs">
      <button type="button" className="btn btn-sm self-start" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? "Sembunyikan perubahan" : "Lihat perubahan"}
      </button>
      {open && revs.isLoading && <span className="hint">Memuat…</span>}
      {open && revs.isError && <span className="err">Belum bisa memuat perubahannya. Coba lagi ya.</span>}
      {open && revs.data && revs.data.length === 0 && <span className="hint">Belum pernah diubah.</span>}
      {open && revs.data && revs.data.length > 0 && (
        <ul className="revlist">
          {revs.data.map((r) => (
            <li key={r.id}>{describeRevision(r, categories ?? [], accounts ?? [])}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
