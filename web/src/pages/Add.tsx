import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { BatchAdd } from "../components/BatchAdd";
import { CategoryPicker } from "../components/CategoryPicker";
import { Icon } from "../components/Icon";
import { PageHead } from "../components/PageHead";
import { QuickAdd } from "../components/QuickAdd";
import { TxEditSheet } from "../components/TxEditSheet";
import { TxList } from "../components/TxList";
import { useToast } from "../components/Toast";
import { parseCatatParams, type CatatParams } from "../lib/accounts";
import { rupiah, todayInput } from "../lib/format";
import {
  useAccounts,
  useCategories,
  useCreateTransaction,
  useDeleteTransaction,
  useOcr,
  useTransactions,
  useTransfer,
} from "../lib/queries";
import { useMediaQuery } from "../lib/useMediaQuery";
import type { OCRResult, Transaction } from "../lib/types";

type Mode = "quick" | "form" | "ocr" | "transfer" | "batch";

/** Reports a saved row with a toast that can undo it (the same pattern as Catat Cepat). */
function useSaved() {
  const toast = useToast();
  const del = useDeleteTransaction();
  return (tx: Transaction, message: string) =>
    toast({ message, actions: [{ label: "Urungkan", onClick: () => del.mutate(tx.id) }] });
}

export function Add() {
  // Links from the account page (/catat?akun=2, /catat?tab=transfer&dari=2) say which tab and
  // which account to start with; the values are read once here and checked in parseCatatParams.
  const [search] = useSearchParams();
  const link = parseCatatParams(search);
  const [picked, setMode] = useState<Mode>(link.tab ?? "quick");
  const linkKey = search.toString();
  useEffect(() => {
    if (link.tab) setMode(link.tab);
    // only when the link itself changes, not on every render
  }, [linkKey]);
  // Catat banyak is a table: it is offered where the table fits (pages.md 3.4), as a fifth tab.
  const wide = useMediaQuery("(min-width: 1280px)");
  const mode: Mode = picked === "batch" && !wide ? "quick" : picked;
  const recent = useTransactions({ limit: 6 });
  const [selected, setSelected] = useState<Transaction | null>(null);

  return (
    <>
      <PageHead title="Catat" strip />

      <div className="seg" role="tablist" aria-label="Cara mencatat">
        <button role="tab" aria-selected={mode === "quick"} className={mode === "quick" ? "active" : ""} onClick={() => setMode("quick")}>Cepat</button>
        <button role="tab" aria-selected={mode === "form"} className={mode === "form" ? "active" : ""} onClick={() => setMode("form")}>Form</button>
        <button role="tab" aria-selected={mode === "ocr"} className={mode === "ocr" ? "active" : ""} onClick={() => setMode("ocr")}>Struk</button>
        <button role="tab" aria-selected={mode === "transfer"} className={mode === "transfer" ? "active" : ""} onClick={() => setMode("transfer")}>Transfer</button>
        {wide && <button role="tab" aria-selected={mode === "batch"} className={mode === "batch" ? "active" : ""} onClick={() => setMode("batch")}>Banyak</button>}
      </div>

      <div className="cols">
        <div className="col">
          {mode === "quick" && <QuickAdd accountPreset={link.accountId} />}
          {mode === "form" && <FormMode link={link} />}
          {mode === "ocr" && <OcrMode />}
          {mode === "transfer" && <TransferMode link={link} />}
          {mode === "batch" && <BatchAdd />}
        </div>
        <div className="col">
          <div className="card">
            <h2 className="card-title">Baru saja dicatat</h2>
            <TxList items={recent.data?.items ?? []} onSelect={setSelected} loading={recent.isLoading} />
          </div>
        </div>
      </div>

      {selected && <TxEditSheet tx={selected} onClose={() => setSelected(null)} />}
    </>
  );
}

function FormMode({ link }: { link: CatatParams }) {
  const { data: categories } = useCategories();
  const { data: accounts } = useAccounts();
  const create = useCreateTransaction();
  const saved = useSaved();

  const [type, setType] = useState<"expense" | "income">("expense");
  const [amount, setAmount] = useState("");
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [accountId, setAccountId] = useState(link.accountId ? String(link.accountId) : "");
  const [date, setDate] = useState(todayInput());
  const [description, setDescription] = useState("");
  const [note, setNote] = useState("");

  const catOptions = (categories ?? []).filter((c) => c.type === type);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const tx = await create.mutateAsync({
      type,
      amount: Number(amount),
      category_id: categoryId,
      account_id: accountId ? Number(accountId) : null,
      description: description || null,
      note: note || null,
      occurred_at: new Date(date + "T12:00:00").toISOString(),
      source: "web",
    });
    saved(tx, `Tercatat: ${rupiah(tx.amount)}`);
    setAmount("");
    setDescription("");
    setNote("");
    setCategoryId(null);
  }

  return (
    <form className="card stack" onSubmit={submit}>
      <div className="seg">
        <button type="button" className={type === "expense" ? "active" : ""} onClick={() => { setType("expense"); setCategoryId(null); }}>Pengeluaran</button>
        <button type="button" className={type === "income" ? "active" : ""} onClick={() => { setType("income"); setCategoryId(null); }}>Pemasukan</button>
      </div>
      <div className="field">
        <label htmlFor="f-amount">Jumlah (Rp)</label>
        <input id="f-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
      </div>
      <div className="field">
        <label>Kategori</label>
        <CategoryPicker categories={catOptions} value={categoryId} onChange={setCategoryId} income={type === "income"} />
      </div>
      <div className="row">
        <div className="field">
          <label htmlFor="f-date">Tanggal</label>
          <input id="f-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="f-acc">Akun</label>
          <select id="f-acc" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Akun pertama</option>
            {(accounts ?? []).map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="f-desc">Deskripsi</label>
        <input id="f-desc" maxLength={255} value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="f-note">Catatan</label>
        <textarea id="f-note" rows={3} maxLength={2000} placeholder="opsional" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <button className="btn btn-primary btn-block" disabled={create.isPending || !amount}>
        {create.isPending ? "Menyimpan…" : "Simpan"}
      </button>
    </form>
  );
}

function OcrMode() {
  const ocr = useOcr();
  const create = useCreateTransaction();
  const saved = useSaved();
  const { data: accounts } = useAccounts();
  const fileRef = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<OCRResult | null>(null);
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [accountId, setAccountId] = useState("");
  const [err, setErr] = useState("");

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr("");
    setResult(null);
    try {
      const res = await ocr.mutateAsync(file);
      setResult(res);
      if (res.draft) {
        setAmount(String(res.draft.amount));
        setDescription(res.draft.description ?? "");
        setCategoryId(res.draft.category_id);
      }
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Struk belum terbaca. Coba foto lagi dengan cahaya lebih terang.");
    }
  }

  async function confirm() {
    if (!result?.draft) return;
    // account_id wajib ada agar saldo ikut berkurang (tanpa akun, transaksi tidak masuk ke saldo mana pun).
    const resolvedAccount = accountId ? Number(accountId) : accounts?.[0]?.id ?? null;
    const tx = await create.mutateAsync({
      type: "expense",
      amount: Number(amount),
      category_id: categoryId,
      account_id: resolvedAccount,
      description: description || null,
      occurred_at: result.draft.occurred_at,
      source: "ocr",
      receipt_id: result.receipt_id,
    });
    saved(tx, `Tercatat dari struk: ${rupiah(tx.amount)}`);
    setResult(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  return (
    <div className="card stack">
      <input ref={fileRef} type="file" accept="image/*" capture="environment" onChange={onFile} hidden />
      <button className="btn btn-primary btn-block" onClick={() => fileRef.current?.click()} disabled={ocr.isPending}>
        {ocr.isPending ? "Membaca struk…" : (
          <><Icon name="camera" size={18} /> Pilih atau foto struk</>
        )}
      </button>
      {ocr.isPending && <div className="center"><span className="spinner" /><span className="hint">Tomo lagi baca strukmu…</span></div>}
      {err && <div className="err">{err}</div>}

      {result && !result.draft && (
        <p className="hint">Struk belum terbaca jelas. Coba foto lebih terang, atau pakai tab Form.</p>
      )}

      {result?.draft && (
        <>
          <div className="between">
            <span className="hint">{result.merchant ?? "Struk"}</span>
            <span className="pill">yakin {Math.round(result.confidence * 100)}%</span>
          </div>
          <div className="field">
            <label htmlFor="o-amount">Jumlah (Rp)</label>
            <input id="o-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
          </div>
          <div className="field">
            <label htmlFor="o-desc">Deskripsi</label>
            <input id="o-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="o-acc">Akun</label>
            <select
              id="o-acc"
              value={accountId || (accounts?.[0] ? String(accounts[0].id) : "")}
              onChange={(e) => setAccountId(e.target.value)}
            >
              {(accounts ?? []).map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
            <span className="hint">Saldo akun ini yang akan berkurang.</span>
          </div>
          {result.items.length > 0 && (
            <div className="stack-xs">
              <span className="hint">Item terbaca ({result.items.length}):</span>
              {result.items.map((it, i) => (
                <div key={i} className="between">
                  <span className="hint">{it.name}</span>
                  {it.price && <span className="hint tabular">{rupiah(it.price)}</span>}
                </div>
              ))}
            </div>
          )}
          <button className="btn btn-primary btn-block" onClick={confirm} disabled={create.isPending || !amount}>
            {create.isPending ? "Menyimpan…" : "Simpan transaksi"}
          </button>
        </>
      )}
    </div>
  );
}

function TransferMode({ link }: { link: CatatParams }) {
  const { data: accounts } = useAccounts();
  const transfer = useTransfer();
  const saved = useSaved();
  const [from, setFrom] = useState(link.from ? String(link.from) : "");
  const [to, setTo] = useState(link.to ? String(link.to) : "");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (from === to) {
      setErr("Akun asal dan tujuan harus beda.");
      return;
    }
    try {
      const tx = await transfer.mutateAsync({
        amount: Number(amount),
        account_id: Number(from),
        dest_account_id: Number(to),
        description: description || null,
        note: note || null,
      });
      const names = (accounts ?? []).reduce<Record<string, string>>((m, a) => ((m[a.id] = a.name), m), {});
      saved(tx, `${rupiah(tx.amount)} dipindah dari ${names[from]} ke ${names[to]}`);
      setAmount("");
      setDescription("");
      setNote("");
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Belum berhasil dipindah. Coba lagi ya.");
    }
  }

  return (
    <form className="card stack" onSubmit={submit}>
      <div className="row">
        <div className="field">
          <label htmlFor="t-from">Dari akun</label>
          <select id="t-from" value={from} onChange={(e) => setFrom(e.target.value)}>
            <option value="">Pilih akun</option>
            {(accounts ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="t-to">Ke akun</label>
          <select id="t-to" value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">Pilih akun</option>
            {(accounts ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="t-amount">Jumlah (Rp)</label>
        <input id="t-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
      </div>
      <div className="field">
        <label htmlFor="t-desc">Deskripsi</label>
        <input id="t-desc" maxLength={255} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="opsional" />
      </div>
      <div className="field">
        <label htmlFor="t-note">Catatan</label>
        <textarea id="t-note" rows={3} maxLength={2000} placeholder="opsional" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      {err && <div className="err">{err}</div>}
      <button className="btn btn-primary btn-block" disabled={transfer.isPending || !amount || !from || !to}>
        {transfer.isPending ? "Memindahkan…" : "Pindahkan"}
      </button>
    </form>
  );
}
