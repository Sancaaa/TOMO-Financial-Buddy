import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon";
import { useToast } from "./Toast";
import { dateInput, rupiah, todayInput } from "../lib/format";
import { useAccounts, useBatchCreate, useBulk, useCategories, usePreviewBatch, useQuickAdd } from "../lib/queries";

const MAX_LINES = 100;
const MAX_LINE_CHARS = 255;

const EXAMPLE = `makan 15k qris
kopi 22rb card
gaji 10jt bca`;

interface Row {
  key: number;
  line: string;
  readable: boolean;
  amount: string;
  type: "expense" | "income" | "transfer";
  categoryId: number | null;
  accountId: number | null;
  destAccountId: number | null;
  fee: string;
  feeDeducted: boolean;
  date: string;
  occurredAt: string | null;
  description: string;
  note: string;
  error: string | null;
}

/**
 * Unified Catat Cepat: works for 1 line (save immediately or preview) or many lines at once.
 * Each preview row shows only the core fields (judul, nominal, kategori, akun) with no
 * horizontal scroll; a kebab (⋯) expands full fields (tipe, tanggal, catatan, hapus).
 */
export function BatchAdd({
  accountPreset = null,
  preset,
  header,
  rowsCount = 4,
}: {
  accountPreset?: number | null;
  preset?: { id: number; text: string };
  header?: ReactNode;
  rowsCount?: number;
}) {
  const { data: categories } = useCategories();
  const { data: accounts } = useAccounts();
  const preview = usePreviewBatch();
  const quick = useQuickAdd();
  const save = useBatchCreate();
  const bulk = useBulk();
  const toast = useToast();
  const textRef = useRef<HTMLTextAreaElement>(null);

  const [text, setText] = useState("");
  const [accountId, setAccountId] = useState<string>(accountPreset ? String(accountPreset) : "");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [openKey, setOpenKey] = useState<number | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (accountPreset !== null) setAccountId(String(accountPreset));
  }, [accountPreset]);

  useEffect(() => {
    if (!preset) return;
    setText(preset.text);
    setRows(null);
    setErr("");
    textRef.current?.focus();
  }, [preset]);

  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const tooMany = lines.length > MAX_LINES;
  const tooLong = lines.some((l) => l.length > MAX_LINE_CHARS);

  async function read() {
    setErr("");
    setOpenKey(null);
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
          destAccountId: it.dest_account?.id ?? null,
          fee: it.fee && it.fee > 0 ? String(it.fee) : "",
          feeDeducted: Boolean(it.fee_deducted),
          date: it.occurred_at ? dateInput(it.occurred_at) : todayInput(),
          occurredAt: it.occurred_at,
          description: it.description ?? "",
          note: "",
          error: it.error ?? null,
        })),
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Belum bisa dibaca. Coba lagi ya.");
    }
  }

  async function saveSingleDirect() {
    if (lines.length !== 1) return;
    setErr("");
    try {
      const tx = await quick.mutateAsync({ text: lines[0], accountId: accountId ? Number(accountId) : null });
      const msg =
        tx.type === "transfer"
          ? `Transfer ${rupiah(tx.amount)}: ${tx.account?.name ?? "?"} → ${tx.dest_account?.name ?? "?"}`
          : `Tercatat: ${rupiah(tx.amount)}, ${tx.category?.name ?? "tanpa kategori"}`;
      toast({
        message: msg,
        actions: [{ label: "Urungkan", onClick: () => bulk.mutate({ ids: [tx.id], action: "delete" }) }],
      });
      setText("");
      setRows(null);
      textRef.current?.focus();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Nominal belum terbaca. Coba tulis seperti makan 15k.");
    }
  }

  function patch(key: number, change: Partial<Row>) {
    setRows((rs) => rs && rs.map((r) => (r.key === key ? { ...r, ...change } : r)));
  }

  function pickAll(value: string) {
    setAccountId(value);
    if (value) {
      setRows((rs) =>
        rs && rs.map((r) => (r.type === "transfer" ? r : { ...r, accountId: Number(value) })),
      );
    }
  }

  const rowValid = (r: Row) => {
    const amt = Number(r.amount);
    const feeVal = r.fee ? Number(r.fee) : 0;
    if (r.amount === "" || amt <= 0) return false;
    if (r.type !== "transfer") return true;
    if (r.accountId === null || r.destAccountId === null || r.accountId === r.destAccountId) return false;
    return !(r.feeDeducted && feeVal >= amt);
  };
  const ready = (rows ?? []).filter(rowValid);
  const waiting = (rows ?? []).length - ready.length;

  async function saveAll() {
    setErr("");
    const accNames = new Map((accounts ?? []).map((a) => [a.id, a.name]));
    const items: Record<string, unknown>[] = [];
    for (const r of ready) {
      const amt = Number(r.amount);
      const feeVal = r.type === "transfer" && r.fee ? Number(r.fee) : 0;
      const occurredAt =
        r.occurredAt && r.date === dateInput(r.occurredAt)
          ? r.occurredAt
          : new Date(r.date + "T12:00:00").toISOString();
      items.push({
        amount: r.type === "transfer" && r.feeDeducted ? amt - feeVal : amt,
        type: r.type,
        category_id: r.type === "transfer" ? null : r.categoryId,
        account_id: r.accountId,
        dest_account_id: r.type === "transfer" ? r.destAccountId : null,
        description: r.description || null,
        note: r.note || null,
        occurred_at: occurredAt,
        source: "web",
        raw_input: r.line,
      });
      if (feeVal > 0) {
        const src = accNames.get(r.accountId!) ?? "?";
        const dst = accNames.get(r.destAccountId!) ?? "?";
        items.push({
          amount: feeVal,
          type: "expense",
          category_id: null,
          account_id: r.accountId,
          dest_account_id: null,
          description: `Biaya transfer ${src} → ${dst}`,
          note: null,
          occurred_at: occurredAt,
          source: "web",
          raw_input: r.line,
        });
      }
    }
    try {
      const created = await save.mutateAsync(items);
      const ids = created.map((t) => t.id);
      toast({
        message: `${created.length} transaksi tercatat`,
        actions: [{ label: "Urungkan", onClick: () => bulk.mutate({ ids, action: "delete" }) }],
      });
      setText("");
      setRows(null);
      setOpenKey(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Belum tersimpan. Coba lagi ya.");
    }
  }

  const catsFor = (type: Row["type"]) => (categories ?? []).filter((c) => c.type === type);

  return (
    <div className="card stack">
      {header}
      <div className="field">
        <label className="sr-only" htmlFor="fast-text">Catat cepat</label>
        <textarea
          id="fast-text"
          ref={textRef}
          rows={rowsCount}
          placeholder={EXAMPLE}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && lines.length > 0 && !tooMany && !tooLong) {
              e.preventDefault();
              void (lines.length === 1 && !rows ? saveSingleDirect() : read());
            }
          }}
        />
      </div>

      <div className="actions">
        <div className="field batch-acc">
          <label htmlFor="fast-account">Akun</label>
          <select id="fast-account" value={accountId} onChange={(e) => pickAll(e.target.value)}>
            <option value="">Otomatis</option>
            {(accounts ?? []).map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </div>
        {lines.length === 0 && !rows ? (
          <button type="button" className="btn btn-primary batch-read" disabled>
            Catat
          </button>
        ) : lines.length === 1 && !rows ? (
          <>
            <button
              type="button"
              className="btn batch-read"
              onClick={read}
              disabled={preview.isPending || tooLong}
            >
              Pratinjau
            </button>
            <button
              type="button"
              className="btn btn-primary batch-read"
              onClick={saveSingleDirect}
              disabled={quick.isPending || tooLong}
            >
              {quick.isPending ? "Menyimpan…" : "Catat"}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn btn-primary batch-read"
            onClick={read}
            disabled={preview.isPending || lines.length === 0 || tooMany || tooLong}
          >
            {preview.isPending ? "Membaca…" : lines.length > 1 ? `Pratinjau (${lines.length})` : "Pratinjau"}
          </button>
        )}
      </div>

      {tooMany && <div className="err">Terlalu banyak baris ({lines.length}). Maksimal {MAX_LINES} sekali simpan.</div>}
      {tooLong && <div className="err">Ada baris yang lebih dari {MAX_LINE_CHARS} huruf. Persingkat dulu ya.</div>}
      {err && <div className="err">{err}</div>}

      {rows && rows.length > 0 && (
        <>
          <div className="fast-list">
            {rows.map((r) => {
              const unread = !rowValid(r);
              const expanded = openKey === r.key;
              return (
                <div key={r.key} className={"fast-row" + (unread ? " unread" : "")}>
                  <div className="fast-row-top">
                    <input
                      className="cell-input fast-desc"
                      maxLength={255}
                      placeholder={r.type === "transfer" ? "Transfer" : r.line}
                      aria-label={`Deskripsi untuk ${r.line}`}
                      value={r.description}
                      onChange={(e) => patch(r.key, { description: e.target.value })}
                    />
                    <input
                      className={"cell-input num fast-amt" + (r.type === "income" ? " inc" : "")}
                      inputMode="numeric"
                      placeholder="Nominal"
                      aria-label={`Nominal untuk ${r.line}`}
                      value={r.amount}
                      onChange={(e) => patch(r.key, { amount: e.target.value.replace(/\D/g, "") })}
                    />
                    <button
                      type="button"
                      className={"kebab-btn" + (expanded ? " active" : "")}
                      aria-label={`Detail lengkap untuk ${r.line}`}
                      aria-expanded={expanded}
                      onClick={() => setOpenKey(expanded ? null : r.key)}
                    >
                      <Icon name="dots" size={18} />
                    </button>
                  </div>

                  <div className="fast-row-meta">
                    {r.type === "transfer" ? (
                      <>
                        <select
                          className="cell-input"
                          aria-label={`Dari akun untuk ${r.line}`}
                          value={r.accountId ?? ""}
                          onChange={(e) => patch(r.key, { accountId: e.target.value ? Number(e.target.value) : null })}
                        >
                          <option value="">Dari akun</option>
                          {(accounts ?? []).map((a) => (
                            <option key={a.id} value={a.id}>Dari: {a.name}</option>
                          ))}
                        </select>
                        <select
                          className="cell-input"
                          aria-label={`Ke akun untuk ${r.line}`}
                          value={r.destAccountId ?? ""}
                          onChange={(e) => patch(r.key, { destAccountId: e.target.value ? Number(e.target.value) : null })}
                        >
                          <option value="">Ke akun</option>
                          {(accounts ?? []).map((a) => (
                            <option key={a.id} value={a.id}>Ke: {a.name}</option>
                          ))}
                        </select>
                      </>
                    ) : (
                      <>
                        <select
                          className="cell-input"
                          aria-label={`Kategori untuk ${r.line}`}
                          value={r.categoryId ?? ""}
                          onChange={(e) => patch(r.key, { categoryId: e.target.value ? Number(e.target.value) : null })}
                        >
                          <option value="">Otomatis (Lainnya)</option>
                          {catsFor(r.type).map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </select>
                        <select
                          className="cell-input"
                          aria-label={`Akun untuk ${r.line}`}
                          value={r.accountId ?? ""}
                          onChange={(e) => patch(r.key, { accountId: e.target.value ? Number(e.target.value) : null })}
                        >
                          <option value="">Tanpa akun</option>
                          {(accounts ?? []).map((a) => (
                            <option key={a.id} value={a.id}>{a.name}</option>
                          ))}
                        </select>
                      </>
                    )}
                  </div>

                  {r.type === "transfer" && Number(r.fee) > 0 && Number(r.amount) > 0 && (
                    <span className="hint tabular">
                      {(() => {
                        const amt = Number(r.amount);
                        const feeVal = Number(r.fee);
                        const src = (accounts ?? []).find((a) => a.id === r.accountId)?.name ?? "Asal";
                        const dst = (accounts ?? []).find((a) => a.id === r.destAccountId)?.name ?? "Tujuan";
                        if (r.feeDeducted && feeVal >= amt) return "Potongan harus lebih kecil dari nominal.";
                        const outAmt = r.feeDeducted ? amt : amt + feeVal;
                        const inAmt = r.feeDeducted ? amt - feeVal : amt;
                        return `${src} −${rupiah(outAmt)} → ${dst} +${rupiah(inAmt)} (admin ${rupiah(feeVal)})`;
                      })()}
                    </span>
                  )}

                  {unread && (
                    <span className="pill pill-warn self-start">
                      {r.error
                        ? r.error
                        : r.type === "transfer"
                          ? "Pilih 2 akun berbeda & isi nominal"
                          : "Belum terbaca — isi nominal atau hapus"}
                    </span>
                  )}

                  {expanded && (
                    <div className="fast-row-extra">
                      <div className="row">
                        <div className="field">
                          <label>Tipe</label>
                          <select
                            className="cell-input"
                            value={r.type}
                            onChange={(e) => {
                              const next = e.target.value as Row["type"];
                              patch(r.key, {
                                type: next,
                                categoryId: null,
                                destAccountId: next === "transfer" ? r.destAccountId : null,
                              });
                            }}
                          >
                            <option value="expense">Pengeluaran</option>
                            <option value="income">Pemasukan</option>
                            <option value="transfer">Transfer</option>
                          </select>
                        </div>
                        <div className="field">
                          <label>Tanggal</label>
                          <input
                            className="cell-input"
                            type="date"
                            value={r.date}
                            onChange={(e) => e.target.value && patch(r.key, { date: e.target.value })}
                          />
                        </div>
                      </div>
                      {r.type === "transfer" && (
                        <>
                          <div className="field">
                            <label>Admin / potongan (Rp)</label>
                            <input
                              className="cell-input num"
                              inputMode="numeric"
                              placeholder="0 (opsional)"
                              value={r.fee}
                              onChange={(e) => patch(r.key, { fee: e.target.value.replace(/\D/g, "") })}
                            />
                          </div>
                          {Number(r.fee) > 0 && (
                            <label className="check">
                              <input
                                type="checkbox"
                                checked={r.feeDeducted}
                                onChange={(e) => patch(r.key, { feeDeducted: e.target.checked })}
                              />
                              Potong dari nominal (tujuan terima lebih kecil)
                            </label>
                          )}
                        </>
                      )}
                      <div className="field">
                        <label>Catatan</label>
                        <input
                          className="cell-input"
                          maxLength={2000}
                          placeholder="opsional"
                          value={r.note}
                          onChange={(e) => patch(r.key, { note: e.target.value })}
                        />
                      </div>
                      <div className="between">
                        <span className="hint">Teks asli: {r.line}</span>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => setRows((rs) => rs && rs.filter((x) => x.key !== r.key))}
                        >
                          Hapus baris
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {waiting > 0 && (
            <p className="hint">{waiting} baris belum terbaca dan tidak ikut disimpan.</p>
          )}
          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={saveAll}
            disabled={save.isPending || ready.length === 0}
          >
            {save.isPending ? "Menyimpan…" : ready.length === 1 ? "Simpan" : `Simpan semua (${ready.length})`}
          </button>
        </>
      )}
      {rows && rows.length === 0 && <p className="hint">Semua baris sudah dihapus.</p>}
    </div>
  );
}
