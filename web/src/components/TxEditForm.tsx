import { useState } from "react";
import { CategoryPicker } from "./CategoryPicker";
import { ConfirmButton } from "./ConfirmSheet";
import { Icon } from "./Icon";
import { useToast } from "./Toast";
import { receiptImageUrl } from "../lib/api";
import { adjustmentAccountName, adjustmentDirection, isAdjustment } from "../lib/accounts";
import { dateInput, dateLabel, rupiah } from "../lib/format";
import { describeRevision } from "../lib/revisions";
import { useAccounts, useAccountsAll, useCategories, useRevisions, useUpdateTransaction } from "../lib/queries";
import { useDeleteTx } from "../lib/useDeleteTx";
import type { Transaction } from "../lib/types";

/**
 * Compact edit form of one transaction, shared between Riwayat's desktop detail card and the
 * mobile bottom sheet. Reuses `.form-compact` + compact category chips + folded Catatan so
 * the full form including Simpan & Hapus fits comfortably inside one desktop screen.
 */
export function TxEditForm({
  tx,
  onDone,
}: {
  tx: Transaction;
  onDone: (reason?: "save" | "delete") => void;
}) {
  return isAdjustment(tx) ? <AdjustmentDetail tx={tx} onDone={onDone} /> : <RowEditor tx={tx} onDone={onDone} />;
}

function AdjustmentDetail({ tx, onDone }: { tx: Transaction; onDone: (reason?: "save" | "delete") => void }) {
  const deleteTx = useDeleteTx();
  const up = adjustmentDirection(tx) === "up";
  return (
    <div className="form-compact edit-form">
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
        Penyesuaian tidak bisa diubah. Hapus lalu sesuaikan lagi kalau angkanya keliru.
      </p>
      <ConfirmButton
        className="btn btn-danger btn-block"
        title="Hapus penyesuaian?"
        message="Saldo akun kembali seperti sebelum penyesuaian ini. Kamu masih bisa mengurungkannya selama 5 detik setelahnya."
        confirmLabel="Hapus"
        onConfirm={async () => {
          await deleteTx(tx);
          onDone("delete");
        }}
      >
        Hapus penyesuaian
      </ConfirmButton>
    </div>
  );
}

function RowEditor({ tx, onDone }: { tx: Transaction; onDone: (reason?: "save" | "delete") => void }) {
  const { data: categories } = useCategories();
  const { data: accounts } = useAccounts();
  const update = useUpdateTransaction();
  const deleteTx = useDeleteTx();
  const toast = useToast();
  const transfer = tx.type === "transfer";

  const [type, setType] = useState(tx.type);
  const [amount, setAmount] = useState(String(tx.amount));
  const [description, setDescription] = useState(tx.description ?? "");
  const [note, setNote] = useState(tx.note ?? "");
  const [showNote, setShowNote] = useState(Boolean(tx.note));
  const [showRevs, setShowRevs] = useState(false);
  const [categoryId, setCategoryId] = useState<number | null>(tx.category_id);
  const [accountId, setAccountId] = useState<string>(tx.account_id ? String(tx.account_id) : "");
  const [destAccountId, setDestAccountId] = useState<string>(tx.dest_account_id ? String(tx.dest_account_id) : "");
  const [date, setDate] = useState(dateInput(tx.occurred_at));
  const [err, setErr] = useState("");

  const catOptions = (categories ?? []).filter(
    (c) => c.type === (type === "income" ? "income" : "expense"),
  );
  const defaultCat = catOptions.find((c) => c.name.trim().toLowerCase() === "lainnya") ?? null;

  async function save() {
    setErr("");
    if (transfer) {
      if (!accountId || !destAccountId) {
        setErr("Pilih akun asal dan tujuan.");
        return;
      }
      if (accountId === destAccountId) {
        setErr("Akun asal dan tujuan harus beda.");
        return;
      }
    }
    const body: Record<string, unknown> = {
      amount: Number(amount),
      description: description || null,
      note: note || null,
      account_id: accountId ? Number(accountId) : null,
    };
    if (transfer) {
      body.dest_account_id = Number(destAccountId);
    } else {
      body.type = type;
      body.category_id = categoryId ?? defaultCat?.id ?? null;
    }
    // Only when the day was changed: sending it always would reset the time to noon and
    // leave a "change" in the kept versions every time someone presses Simpan.
    if (date !== dateInput(tx.occurred_at)) body.occurred_at = new Date(date + "T12:00:00").toISOString();
    try {
      await update.mutateAsync({ id: tx.id, body });
      toast({ message: "Perubahan tersimpan" });
      onDone("save");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Belum tersimpan. Coba lagi ya.");
    }
  }

  return (
    <div className="form-compact edit-form">
      {!transfer && (
        <div className="seg seg-sm">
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

      {transfer ? (
        <>
          <div className="row">
            <div className="field">
              <label htmlFor={`edit-amount-${tx.id}`}>Jumlah (Rp)</label>
              <input id={`edit-amount-${tx.id}`} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
            </div>
            <div className="field">
              <label htmlFor={`edit-date-${tx.id}`}>Tanggal</label>
              <input id={`edit-date-${tx.id}`} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>
          <div className="row">
            <div className="field">
              <label htmlFor={`edit-acc-${tx.id}`}>Dari akun</label>
              <select id={`edit-acc-${tx.id}`} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {(accounts ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                {tx.account && !(accounts ?? []).some((a) => a.id === tx.account!.id) && (
                  <option value={tx.account.id}>{tx.account.name} (arsip)</option>
                )}
              </select>
            </div>
            <div className="field">
              <label htmlFor={`edit-dest-${tx.id}`}>Ke akun</label>
              <select id={`edit-dest-${tx.id}`} value={destAccountId} onChange={(e) => setDestAccountId(e.target.value)}>
                {(accounts ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                {tx.dest_account && !(accounts ?? []).some((a) => a.id === tx.dest_account!.id) && (
                  <option value={tx.dest_account.id}>{tx.dest_account.name} (arsip)</option>
                )}
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor={`edit-desc-${tx.id}`}>Deskripsi</label>
            <input id={`edit-desc-${tx.id}`} maxLength={255} placeholder="opsional" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
        </>
      ) : (
        <>
          <div className="row">
            <div className="field">
              <label htmlFor={`edit-amount-${tx.id}`}>Jumlah (Rp)</label>
              <input id={`edit-amount-${tx.id}`} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
            </div>
            <div className="field">
              <label htmlFor={`edit-acc-${tx.id}`}>Akun</label>
              <select id={`edit-acc-${tx.id}`} value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {tx.account_id === null && <option value="">— tanpa akun —</option>}
                {(accounts ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                {tx.account && !(accounts ?? []).some((a) => a.id === tx.account!.id) && (
                  <option value={tx.account.id}>{tx.account.name} (arsip)</option>
                )}
              </select>
            </div>
          </div>
          <div className="field">
            <label>Kategori <span className="hint">(kosong = Lainnya)</span></label>
            <CategoryPicker categories={catOptions} value={categoryId} onChange={setCategoryId} income={type === "income"} compact />
          </div>
          <div className="row">
            <div className="field field-desc">
              <label htmlFor={`edit-desc-${tx.id}`}>Deskripsi</label>
              <input id={`edit-desc-${tx.id}`} maxLength={255} placeholder="opsional" value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor={`edit-date-${tx.id}`}>Tanggal</label>
              <input id={`edit-date-${tx.id}`} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
          </div>
        </>
      )}

      {showNote && (
        <div className="field">
          <label htmlFor={`edit-note-${tx.id}`}>Catatan</label>
          <textarea
            id={`edit-note-${tx.id}`}
            rows={2}
            maxLength={2000}
            placeholder="opsional"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      )}

      <div className="edit-extras">
        <button type="button" className="more-toggle" onClick={() => setShowNote((v) => !v)} aria-expanded={showNote}>
          <Icon name="note" size={14} />
          <span>{showNote ? "Sembunyikan catatan" : "Tambah catatan"}</span>
        </button>
        <button type="button" className="more-toggle" onClick={() => setShowRevs((v) => !v)} aria-expanded={showRevs}>
          <span>{showRevs ? "Tutup riwayat ubah" : "Riwayat ubah"}</span>
        </button>
      </div>

      {showRevs && <Revisions txId={tx.id} />}
      {tx.receipt_id !== null && <ReceiptPhoto id={tx.receipt_id} />}

      {err && <div className="err">{err}</div>}
      <div className="edit-actions">
        <button className="btn btn-primary edit-save" onClick={save} disabled={update.isPending || !amount}>
          {update.isPending ? "Menyimpan…" : "Simpan"}
        </button>
        <ConfirmButton
          className="btn btn-danger"
          title="Hapus transaksi?"
          message="Transaksi ini dihapus dari saldo dan riwayatmu. Kamu masih bisa mengurungkannya selama 5 detik setelahnya."
          confirmLabel="Hapus"
          onConfirm={async () => {
            await deleteTx(tx);
            onDone("delete");
          }}
        >
          <Icon name="trash" size={16} />
          <span>Hapus</span>
        </ConfirmButton>
      </div>
    </div>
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

function Revisions({ txId }: { txId: number }) {
  const { data: categories } = useCategories();
  const { data: accounts } = useAccountsAll();
  const revs = useRevisions(txId);

  if (revs.isLoading) return <span className="hint">Memuat riwayat perubahan…</span>;
  if (revs.isError) return <span className="err">Belum bisa memuat perubahannya.</span>;
  if (!revs.data || revs.data.length === 0) return <span className="hint">Belum pernah diubah.</span>;
  return (
    <ul className="revlist">
      {revs.data.map((r) => (
        <li key={r.id}>{describeRevision(r, categories ?? [], accounts ?? [])}</li>
      ))}
    </ul>
  );
}
