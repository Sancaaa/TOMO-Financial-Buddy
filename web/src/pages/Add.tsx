import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { BatchAdd } from "../components/BatchAdd";
import { CategoryPicker } from "../components/CategoryPicker";
import { Icon } from "../components/Icon";
import { PageHead } from "../components/PageHead";
import { TxEditSheet } from "../components/TxEditSheet";
import { TxList } from "../components/TxList";
import { useToast } from "../components/Toast";
import { accountSlots, parseCatatParams, type CatatParams, type CatatTab } from "../lib/accounts";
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
import type { OCRResult, Transaction } from "../lib/types";

function useSaved() {
  const toast = useToast();
  const del = useDeleteTransaction();
  return (tx: Transaction, message: string) =>
    toast({ message, actions: [{ label: "Urungkan", onClick: () => del.mutate(tx.id) }] });
}

export function Add() {
  const [search] = useSearchParams();
  const link = parseCatatParams(search);
  const [mode, setMode] = useState<CatatTab>(link.tab ?? "quick");
  const linkKey = search.toString();
  useEffect(() => {
    if (link.tab) setMode(link.tab);
  }, [linkKey]);
  const recent = useTransactions({ limit: 10 });
  const { data: accounts } = useAccounts();
  const accSlots = accountSlots((accounts ?? []).map((a) => a.id));
  const [selected, setSelected] = useState<Transaction | null>(null);

  return (
    <div className="home-layout-grid">
      <div className="home-main">
        <PageHead title="Catat" />

        <div className="seg page-seg" role="tablist" aria-label="Cara mencatat">
          <button role="tab" aria-selected={mode === "quick"} className={mode === "quick" ? "active" : ""} onClick={() => setMode("quick")}>Cepat</button>
          <button role="tab" aria-selected={mode === "form"} className={mode === "form" ? "active" : ""} onClick={() => setMode("form")}>Form</button>
          <button role="tab" aria-selected={mode === "ocr"} className={mode === "ocr" ? "active" : ""} onClick={() => setMode("ocr")}>Struk</button>
          <button role="tab" aria-selected={mode === "transfer"} className={mode === "transfer" ? "active" : ""} onClick={() => setMode("transfer")}>Transfer</button>
        </div>

        <div className="col">
          {mode === "quick" && <BatchAdd accountPreset={link.accountId} />}
          {mode === "form" && <FormMode link={link} />}
          {mode === "ocr" && <OcrMode />}
          {mode === "transfer" && <TransferMode link={link} />}
        </div>
      </div>

      {/* Right sidebar matching Beranda: Baru saja dicatat */}
      <aside className="home-rail" aria-label="Baru saja dicatat">
        <div className="card-head">
          <h2 className="card-title">Baru saja dicatat</h2>
          <Link className="linkbtn" to="/riwayat">Semua</Link>
        </div>
        <TxList
          items={recent.data?.items ?? []}
          onSelect={setSelected}
          loading={recent.isLoading}
          showAccount
          accountSlots={accSlots}
        />
      </aside>

      {selected && <TxEditSheet tx={selected} onClose={() => setSelected(null)} />}
    </div>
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
  const [showMore, setShowMore] = useState(false);

  const catOptions = (categories ?? []).filter((c) => c.type === type);
  const defaultCat = catOptions.find((c) => c.name.trim().toLowerCase() === "lainnya") ?? null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const resolvedAcc = accountId ? Number(accountId) : accounts?.[0]?.id ?? null;
    const tx = await create.mutateAsync({
      type,
      amount: Number(amount),
      category_id: categoryId ?? defaultCat?.id ?? null,
      account_id: resolvedAcc,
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
    <form className="card form-compact" onSubmit={submit}>
      <div className="seg seg-sm">
        <button type="button" className={type === "expense" ? "active" : ""} onClick={() => { setType("expense"); setCategoryId(null); }}>Pengeluaran</button>
        <button type="button" className={type === "income" ? "active" : ""} onClick={() => { setType("income"); setCategoryId(null); }}>Pemasukan</button>
      </div>
      <div className="row">
        <div className="field">
          <label htmlFor="f-amount">Jumlah (Rp)</label>
          <input id="f-amount" inputMode="numeric" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
        </div>
        <div className="field">
          <label htmlFor="f-acc">Akun</label>
          <select id="f-acc" value={accountId || (accounts?.[0] ? String(accounts[0].id) : "")} onChange={(e) => setAccountId(e.target.value)}>
            {(accounts ?? []).map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label>Kategori <span className="hint">(kosong = Lainnya)</span></label>
        <CategoryPicker categories={catOptions} value={categoryId} onChange={setCategoryId} income={type === "income"} compact />
      </div>
      <div className="row">
        <div className="field field-desc">
          <label htmlFor="f-desc">Deskripsi</label>
          <input id="f-desc" maxLength={255} placeholder="opsional" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="f-date">Tanggal</label>
          <input id="f-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>

      {showMore && (
        <div className="field">
          <label htmlFor="f-note">Catatan</label>
          <textarea id="f-note" rows={2} maxLength={2000} placeholder="opsional" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      )}

      <div className="form-foot">
        <button type="button" className="more-toggle" onClick={() => setShowMore((v) => !v)} aria-expanded={showMore}>
          <Icon name="dots" size={16} />
          <span>{showMore ? "Sembunyikan catatan" : "Tambah catatan"}</span>
        </button>
        <button className="btn btn-primary form-submit" disabled={create.isPending || !amount}>
          {create.isPending ? "Menyimpan…" : "Simpan"}
        </button>
      </div>
    </form>
  );
}

function OcrMode() {
  const ocr = useOcr();
  const create = useCreateTransaction();
  const saved = useSaved();
  const { data: accounts } = useAccounts();
  const { data: categories } = useCategories();
  const fileRef = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<OCRResult | null>(null);
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [accountId, setAccountId] = useState("");
  const [note, setNote] = useState("");
  const [showMore, setShowMore] = useState(false);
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
        setNote(
          res.items.length > 0
            ? "Item: " + res.items.slice(0, 6).map((it) => (it.price ? `${it.name} ${rupiah(it.price)}` : it.name)).join(", ")
            : "",
        );
      }
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Struk belum terbaca. Coba foto lagi dengan cahaya lebih terang.");
    }
  }

  async function confirm() {
    if (!result?.draft) return;
    const resolvedAccount = accountId ? Number(accountId) : accounts?.[0]?.id ?? null;
    const tx = await create.mutateAsync({
      type: "expense",
      amount: Number(amount),
      category_id: categoryId,
      account_id: resolvedAccount,
      description: description || null,
      note: note || null,
      occurred_at: result.draft.occurred_at,
      source: "ocr",
      receipt_id: result.receipt_id,
    });
    saved(tx, `Tercatat dari struk: ${rupiah(tx.amount)}`);
    setResult(null);
    setShowMore(false);
    if (fileRef.current) fileRef.current.value = "";
  }

  const expCats = (categories ?? []).filter((c) => c.type === "expense");

  return (
    <div className="card stack">
      <input ref={fileRef} type="file" accept="image/*" capture="environment" onChange={onFile} hidden />
      {!result?.draft && !ocr.isPending ? (
        <button
          type="button"
          className="ocr-dropzone"
          onClick={() => fileRef.current?.click()}
          disabled={ocr.isPending}
        >
          <span className="ocr-dropzone-ic" aria-hidden="true">
            <Icon name="camera" size={24} />
          </span>
          <span className="ocr-dropzone-title">Pilih atau foto struk</span>
          <span className="hint">Foto struk belanja agar nominal, kategori, dan daftar item otomatis terbaca.</span>
        </button>
      ) : (
        <div className="between">
          <span className="card-title mb-0">Hasil baca struk</span>
          <button type="button" className="btn btn-sm" onClick={() => fileRef.current?.click()} disabled={ocr.isPending}>
            <Icon name="camera" size={16} />
            <span>Foto ulang</span>
          </button>
        </div>
      )}
      {ocr.isPending && <div className="center"><span className="spinner" /><span className="hint">Tomo lagi baca strukmu…</span></div>}
      {err && <div className="err">{err}</div>}

      {result && !result.draft && (
        <p className="hint">Struk belum terbaca jelas. Coba foto lebih terang, atau pakai tab Form.</p>
      )}

      {result?.draft && (
        <>
          <div className="row">
            <div className="field">
              <label htmlFor="o-amount">Jumlah (Rp)</label>
              <input id="o-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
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
            </div>
          </div>
          <div className="row">
            <div className="field">
              <label htmlFor="o-desc">Deskripsi</label>
              <input id="o-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="o-cat">Kategori</label>
              <select id="o-cat" value={categoryId ?? ""} onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Otomatis (Lainnya)</option>
                {expCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          </div>

          <button type="button" className="more-toggle" onClick={() => setShowMore((v) => !v)} aria-expanded={showMore}>
            <Icon name="dots" size={16} />
            <span>{showMore ? "Sembunyikan detail" : `Detail & item (${result.items.length})`}</span>
          </button>

          {showMore && (
            <div className="stack-xs">
              {result.items.map((it, i) => (
                <div key={i} className="between">
                  <span className="hint">{it.name}</span>
                  {it.price && <span className="hint tabular">{rupiah(it.price)}</span>}
                </div>
              ))}
              <div className="field">
                <label htmlFor="o-note">Catatan</label>
                <textarea id="o-note" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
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
  const [fee, setFee] = useState("");
  const [feeDeducted, setFeeDeducted] = useState(false);
  const [description, setDescription] = useState("");
  const [note, setNote] = useState("");
  const [showMore, setShowMore] = useState(false);
  const [err, setErr] = useState("");

  const amtNum = Number(amount) || 0;
  const feeNum = Number(fee) || 0;
  const fromName = (accounts ?? []).find((a) => String(a.id) === from)?.name ?? "Asal";
  const toName = (accounts ?? []).find((a) => String(a.id) === to)?.name ?? "Tujuan";
  const feeTooBig = feeDeducted && feeNum > 0 && feeNum >= amtNum;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    if (from === to) {
      setErr("Akun asal dan tujuan harus beda.");
      return;
    }
    if (feeTooBig) {
      setErr("Potongan harus lebih kecil dari nominal transfer.");
      return;
    }
    const feeVal = feeNum;
    try {
      const tx = await transfer.mutateAsync({
        amount: amtNum,
        fee: feeVal,
        fee_deducted: feeDeducted,
        account_id: Number(from),
        dest_account_id: Number(to),
        description: description || null,
        note: note || null,
      });
      const feeMsg = feeVal > 0 ? ` (admin ${rupiah(feeVal)})` : "";
      saved(tx, `${rupiah(tx.amount)} masuk ke ${toName} dari ${fromName}${feeMsg}`);
      setAmount("");
      setFee("");
      setFeeDeducted(false);
      setDescription("");
      setNote("");
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Belum berhasil dipindah. Coba lagi ya.");
    }
  }

  return (
    <form className="card form-compact" onSubmit={submit}>
      <div className="row row-end">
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
      <div className="row row-end">
        <div className="field">
          <label htmlFor="t-amount">Jumlah (Rp)</label>
          <input id="t-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} />
        </div>
        <div className="field">
          <label htmlFor="t-fee">Potongan / biaya admin (Rp)</label>
          <input id="t-fee" inputMode="numeric" placeholder="0 (opsional)" value={fee} onChange={(e) => setFee(e.target.value.replace(/\D/g, ""))} />
        </div>
      </div>

      {feeNum > 0 && (
        <div className="stack-xs">
          <label className="check">
            <input type="checkbox" checked={feeDeducted} onChange={(e) => setFeeDeducted(e.target.checked)} />
            Potong dari nominal (tujuan terima lebih kecil)
          </label>
          {amtNum > 0 && (
            <span className={feeTooBig ? "err" : "hint tabular"}>
              {feeTooBig
                ? "Potongan harus lebih kecil dari nominal transfer."
                : `${fromName} −${rupiah(feeDeducted ? amtNum : amtNum + feeNum)} → ${toName} +${rupiah(feeDeducted ? amtNum - feeNum : amtNum)}`}
            </span>
          )}
        </div>
      )}

      {showMore && (
        <div className="stack-xs">
          <div className="field">
            <label htmlFor="t-desc">Deskripsi</label>
            <input id="t-desc" maxLength={255} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="opsional" />
          </div>
          <div className="field">
            <label htmlFor="t-note">Catatan</label>
            <textarea id="t-note" rows={2} maxLength={2000} placeholder="opsional" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
      )}

      {err && <div className="err">{err}</div>}
      <div className="form-foot">
        <button type="button" className="more-toggle" onClick={() => setShowMore((v) => !v)} aria-expanded={showMore}>
          <Icon name="dots" size={16} />
          <span>{showMore ? "Sembunyikan catatan" : "Deskripsi & catatan"}</span>
        </button>
        <button className="btn btn-primary form-submit" disabled={transfer.isPending || !amount || !from || !to}>
          {transfer.isPending ? "Memindahkan…" : "Pindahkan"}
        </button>
      </div>
    </form>
  );
}
