import { useState } from "react";
import { useToast } from "./Toast";
import { dateInput, todayInput } from "../lib/format";
import { useAccounts, useBatchCreate, useBulk, useCategories, usePreviewBatch } from "../lib/queries";

const MAX_LINES = 100; // the API's limit for preview-batch and batch
const MAX_LINE_CHARS = 255;

const EXAMPLE = `makan 15k
kemarin gojek 24rb
gaji 3jt
tgl 2 kopi 18rb`;

// One line of the pasted text after the server read it. The cells are strings because they are
// typed into; they become numbers only when saved.
interface Row {
  key: number;
  line: string;
  readable: boolean;
  amount: string;
  type: "expense" | "income";
  categoryId: number | null;
  accountId: number | null;
  date: string; // YYYY-MM-DD
  occurredAt: string | null; // the server's guess, kept so an untouched date keeps its time
  description: string;
}

/**
 * Catat banyak (pages.md 3.4, desktop only): paste several lines, the server reads each with
 * the same parser as Catat Cepat (preview-batch), every cell can be corrected here, then one
 * "Simpan semua" saves them all or none (batch). A line the server could not read stays in the
 * table marked "Belum terbaca" and is not saved until it has an amount or is removed.
 */
export function BatchAdd() {
  const { data: categories } = useCategories();
  const { data: accounts } = useAccounts();
  const preview = usePreviewBatch();
  const save = useBatchCreate();
  const bulk = useBulk();
  const toast = useToast();

  const [text, setText] = useState("");
  const [accountId, setAccountId] = useState<string>(""); // "" = the default account (server side)
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState("");

  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const tooMany = lines.length > MAX_LINES;
  const tooLong = lines.some((l) => l.length > MAX_LINE_CHARS);

  async function read() {
    setErr("");
    try {
      const res = await preview.mutateAsync({ lines, accountId: accountId ? Number(accountId) : null });
      setRows(
        res.items.map((it, i) => ({
          key: i,
          line: it.line,
          readable: it.readable,
          amount: it.amount != null ? String(it.amount) : "",
          type: it.type ?? "expense",
          categoryId: it.category?.id ?? null,
          accountId: it.account?.id ?? null,
          date: it.occurred_at ? dateInput(it.occurred_at) : todayInput(),
          occurredAt: it.occurred_at,
          description: it.description ?? "",
        })),
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Belum bisa dibaca. Coba lagi ya.");
    }
  }

  function patch(key: number, change: Partial<Row>) {
    setRows((rs) => rs && rs.map((r) => (r.key === key ? { ...r, ...change } : r)));
  }

  // the picker above the table moves every row to that account
  function pickAll(value: string) {
    setAccountId(value);
    if (value) setRows((rs) => rs && rs.map((r) => ({ ...r, accountId: Number(value) })));
  }

  const ready = (rows ?? []).filter((r) => r.amount !== "" && Number(r.amount) > 0);
  const waiting = (rows ?? []).length - ready.length;

  async function saveAll() {
    setErr("");
    const items = ready.map((r) => ({
      amount: Number(r.amount),
      type: r.type,
      category_id: r.categoryId,
      account_id: r.accountId,
      description: r.description || null,
      // an untouched day keeps the time the parser gave; a changed day is noon, as in the form
      occurred_at:
        r.occurredAt && r.date === dateInput(r.occurredAt)
          ? r.occurredAt
          : new Date(r.date + "T12:00:00").toISOString(),
      source: "web",
      raw_input: r.line,
    }));
    try {
      const created = await save.mutateAsync(items);
      const ids = created.map((t) => t.id);
      toast({
        message: `${created.length} transaksi tercatat`,
        actions: [{ label: "Urungkan", onClick: () => bulk.mutate({ ids, action: "delete" }) }],
      });
      setText("");
      setRows(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Belum tersimpan. Coba lagi ya.");
    }
  }

  const catsFor = (type: Row["type"]) => (categories ?? []).filter((c) => c.type === type);

  return (
    <div className="card stack">
      <div className="field">
        <label htmlFor="batch-text">Tempel beberapa baris, satu transaksi per baris</label>
        <textarea
          id="batch-text"
          rows={6}
          placeholder={EXAMPLE}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <span className="hint">Tulisnya sama seperti di Catat Cepat. Maksimal {MAX_LINES} baris.</span>
      </div>
      <div className="actions">
        <div className="field batch-acc">
          <label htmlFor="batch-account">Akun untuk semua baris</label>
          <select id="batch-account" value={accountId} onChange={(e) => pickAll(e.target.value)}>
            <option value="">Akun utama</option>
            {(accounts ?? []).map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </div>
        <button
          type="button"
          className="btn btn-primary batch-read"
          onClick={read}
          disabled={preview.isPending || lines.length === 0 || tooMany || tooLong}
        >
          {preview.isPending ? "Membaca…" : "Pratinjau"}
        </button>
      </div>
      {tooMany && <div className="err">Terlalu banyak baris ({lines.length}). Maksimal {MAX_LINES} sekali simpan.</div>}
      {tooLong && <div className="err">Ada baris yang lebih dari {MAX_LINE_CHARS} huruf. Persingkat dulu ya.</div>}
      {err && <div className="err">{err}</div>}

      {rows && rows.length > 0 && (
        <>
          <div className="table-box">
            <table className="dtable batch-table">
              <thead>
                <tr>
                  <th>Baris asli</th>
                  <th>Nominal (Rp)</th>
                  <th>Tipe</th>
                  <th>Kategori</th>
                  <th>Akun</th>
                  <th>Tanggal</th>
                  <th>Judul</th>
                  <th><span className="sr-only">Hapus baris</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const unread = !r.readable && !(r.amount !== "" && Number(r.amount) > 0);
                  return (
                    <tr key={r.key} className={unread ? "unread" : ""}>
                      <td className="batch-line">
                        <span title={r.line}>{r.line}</span>
                        {unread && <span className="pill pill-warn">Belum terbaca</span>}
                      </td>
                      <td>
                        <input
                          className="cell-input num"
                          inputMode="numeric"
                          aria-label={`Nominal untuk ${r.line}`}
                          value={r.amount}
                          onChange={(e) => patch(r.key, { amount: e.target.value.replace(/\D/g, "") })}
                        />
                      </td>
                      <td>
                        <select
                          className="cell-input"
                          aria-label={`Tipe untuk ${r.line}`}
                          value={r.type}
                          onChange={(e) => patch(r.key, { type: e.target.value as Row["type"], categoryId: null })}
                        >
                          <option value="expense">Pengeluaran</option>
                          <option value="income">Pemasukan</option>
                        </select>
                      </td>
                      <td>
                        <select
                          className="cell-input"
                          aria-label={`Kategori untuk ${r.line}`}
                          value={r.categoryId ?? ""}
                          onChange={(e) => patch(r.key, { categoryId: e.target.value ? Number(e.target.value) : null })}
                        >
                          <option value="">— tanpa —</option>
                          {catsFor(r.type).map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <select
                          className="cell-input"
                          aria-label={`Akun untuk ${r.line}`}
                          value={r.accountId ?? ""}
                          onChange={(e) => patch(r.key, { accountId: e.target.value ? Number(e.target.value) : null })}
                        >
                          <option value="">— tanpa —</option>
                          {(accounts ?? []).map((a) => (
                            <option key={a.id} value={a.id}>{a.name}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          className="cell-input"
                          type="date"
                          aria-label={`Tanggal untuk ${r.line}`}
                          value={r.date}
                          onChange={(e) => e.target.value && patch(r.key, { date: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          className="cell-input"
                          maxLength={255}
                          aria-label={`Judul untuk ${r.line}`}
                          value={r.description}
                          onChange={(e) => patch(r.key, { description: e.target.value })}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm"
                          aria-label={`Hapus baris ${r.line}`}
                          onClick={() => setRows((rs) => rs && rs.filter((x) => x.key !== r.key))}
                        >
                          Hapus
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {waiting > 0 && (
            <p className="hint">
              {waiting} baris belum terbaca dan tidak ikut disimpan. Isi nominalnya atau hapus barisnya.
            </p>
          )}
          <button type="button" className="btn btn-primary" onClick={saveAll} disabled={save.isPending || ready.length === 0}>
            {save.isPending ? "Menyimpan…" : `Simpan semua (${ready.length})`}
          </button>
        </>
      )}
      {rows && rows.length === 0 && <p className="hint">Semua baris sudah dihapus. Tempel lagi kalau mau lanjut.</p>}
    </div>
  );
}
