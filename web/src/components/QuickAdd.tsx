import { useEffect, useRef, useState } from "react";
import { Icon, categoryIcon } from "./Icon";
import { Sheet } from "./Sheet";
import { useToast } from "./Toast";
import { TxEditSheet } from "./TxEditSheet";
import { categoryTone } from "../lib/colors";
import { dayHeading, rupiah } from "../lib/format";
import { useAuth } from "../lib/auth";
import { useAccounts, useDeleteTransaction, useQuickAdd, useQuickPreview } from "../lib/queries";
import type { Transaction } from "../lib/types";

// The account the person picked with the chip. It lives here, outside the component, so it
// survives going from Beranda to Catat and back, and ends when the page is reloaded; a reload
// is the "I am done with this" signal, and nothing is stored in the browser or on the server.
let chosenAccountId: number | null = null;

/**
 * Catat Cepat (DESIGN.md section 8): one box, "makan 15k" + Enter.
 * While typing, the chips show what the server would save (amount, category, day), from
 * POST /transactions/quick/preview (D-42): the same parser as Enter, so they cannot differ.
 * After Enter the box empties and keeps focus; a toast offers Urungkan (deletes the new row)
 * and Ubah (the edit sheet, where a wrong category is corrected and the categorizer learns).
 *
 * `preset` lets the page put text in the box and focus it (e.g. "gaji " for income); a new
 * `id` means "do it again".
 */
export function QuickAdd({
  preset,
  accountPreset = null,
}: {
  preset?: { id: number; text: string };
  /** an account from the link (/catat?akun=…, "Catat di akun ini"): chosen like a tap on the chip */
  accountPreset?: number | null;
}) {
  const quick = useQuickAdd();
  const del = useDeleteTransaction();
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [bounce, setBounce] = useState(0);
  const toast = useToast();
  const { user } = useAuth();
  const { data: accounts } = useAccounts();
  const [chosen, setChosenState] = useState<number | null>(chosenAccountId);
  const [picking, setPicking] = useState(false);
  // a chosen account that was deleted meanwhile is dropped, not sent (the API would say 422)
  const chosenAcc = (accounts ?? []).find((a) => a.id === chosen) ?? null;
  const accountId = chosenAcc ? chosenAcc.id : null;
  const preview = useQuickPreview(text, accountId);
  function choose(id: number | null) {
    chosenAccountId = id;
    setChosenState(id);
    setPicking(false);
    inputRef.current?.focus();
  }

  useEffect(() => {
    if (accountPreset === null) return;
    chosenAccountId = accountPreset;
    setChosenState(accountPreset);
  }, [accountPreset]);

  useEffect(() => {
    if (!preset) return;
    setText(preset.text);
    inputRef.current?.focus();
  }, [preset]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      const tx = await quick.mutateAsync({ text, accountId });
      const msg =
        tx.type === "transfer"
          ? `Transfer ${rupiah(tx.amount)}: ${tx.account?.name ?? "?"} → ${tx.dest_account?.name ?? "?"}`
          : `Tercatat: ${rupiah(tx.amount)}, ${tx.category?.name ?? "tanpa kategori"}`;
      toast({
        message: msg,
        actions: [
          { label: "Urungkan", onClick: () => del.mutate(tx.id) },
          { label: "Ubah", onClick: () => setEditing(tx) },
        ],
      });
      setText("");
      setBounce((n) => n + 1);
      inputRef.current?.focus();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Belum tersimpan. Coba lagi ya.");
    }
  }

  const p = preview.data;
  const income = p?.type === "income";
  const tone = categoryTone(p?.category?.name, income, p?.category?.color);
  // Untouched, the chip shows what the server would use: what the preview says, else the default.
  const defaultAcc = (accounts ?? []).find((a) => a.id === user?.default_account_id) ?? null;
  const accountName = chosenAcc?.name ?? p?.account?.name ?? defaultAcc?.name ?? null;
  const accountChip = accountName && (
    <button
      type="button"
      className="chip guess chip-btn"
      onClick={() => setPicking(true)}
      aria-label={`Akun ${accountName}. Ketuk untuk memilih akun lain`}
    >
      Akun: {accountName}
    </button>
  );

  return (
    <>
      <form className="quick" onSubmit={submit}>
        <label className="sr-only" htmlFor="quick-input">Catat cepat</label>
        <div className="quick-row">
          <input
            id="quick-input"
            ref={inputRef}
            className="quick-input"
            placeholder="makan 15k"
            autoComplete="off"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <button
            key={bounce}
            className={"btn btn-primary quick-btn" + (bounce > 0 ? " bounce" : "")}
            disabled={quick.isPending || !text.trim()}
          >
            {quick.isPending ? "…" : "Catat"}
          </button>
        </div>

        <div className={"quick-chips" + (preview.stale ? " stale" : "")} aria-live="polite">
          {err && <span className="err">{err}</span>}
          {!err && !text.trim() && (
            <>
              <span className="hint">Ketik seperti makan 15k atau gaji 3jt, lalu Enter.</span>
              {accountChip}
            </>
          )}
          {!err && text.trim() && p?.readable && p.amount != null && p.occurred_at && (
            p.type === "transfer" ? (
              <>
                <span className="chip guess">{rupiah(p.amount)}</span>
                <span className="chip guess">
                  <Icon name="swap" size={14} /> {p.account?.name ?? "?"} → {p.dest_account?.name ?? "?"}
                </span>
                {p.fee != null && p.fee > 0 && (
                  <span className="chip guess">
                    {p.fee_deducted ? `potong ${rupiah(p.fee)}` : `+admin ${rupiah(p.fee)}`}
                  </span>
                )}
                <span className="chip guess">{dayHeading(p.occurred_at)}</span>
              </>
            ) : (
              <>
                <span className="chip guess">{income ? "+" : ""}{rupiah(p.amount)}</span>
                <span className="chip guess">
                  <span className="chip-tile" style={{ "--tile-bg": tone.bg, "--tile-fg": tone.fg } as React.CSSProperties}>
                    <Icon name={categoryIcon(p.category?.icon, p.category?.name)} size={14} />
                  </span>
                  {p.category?.name ?? (income ? "Pemasukan" : "Lainnya")}
                </span>
                <span className="chip guess">{dayHeading(p.occurred_at)}</span>
                {accountChip}
              </>
            )
          )}
          {!err && text.trim() && p && !p.readable && !preview.stale && (
            <>
              <span className="hint">Belum ada nominal. Coba tulis seperti makan 15k.</span>
              {accountChip}
            </>
          )}
        </div>
      </form>

      {picking && (
        <Sheet title="Catat ke akun mana?" onClose={() => setPicking(false)}>
          <div className="txlist">
            {(accounts ?? []).map((a) => (
              <button key={a.id} type="button" className="tx" onClick={() => choose(a.id)}>
                <span className="body">
                  <span className="desc">{a.name}</span>
                  <span className="meta">
                    {a.id === (chosenAcc?.id ?? defaultAcc?.id) ? "Dipakai sekarang" : a.type === "ewallet" ? "E-wallet" : a.type === "bank" ? "Bank" : "Cash"}
                    {a.id === user?.default_account_id ? ", akun utama" : ""}
                  </span>
                </span>
              </button>
            ))}
          </div>
          {chosenAcc && (
            <button type="button" className="btn btn-block" onClick={() => choose(null)}>
              Kembali ke akun utama
            </button>
          )}
          <p className="hint">Pilihan ini dipakai untuk catatan berikutnya sampai halaman dimuat ulang.</p>
        </Sheet>
      )}

      {editing && <TxEditSheet tx={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
