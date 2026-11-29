import { useEffect, useRef, useState } from "react";
import { Icon, categoryIcon } from "./Icon";
import { useToast } from "./Toast";
import { TxEditSheet } from "./TxEditSheet";
import { categoryTone } from "../lib/colors";
import { dayHeading, rupiah } from "../lib/format";
import { useDeleteTransaction, useQuickAdd, useQuickPreview } from "../lib/queries";
import type { Transaction } from "../lib/types";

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
export function QuickAdd({ preset }: { preset?: { id: number; text: string } }) {
  const quick = useQuickAdd();
  const del = useDeleteTransaction();
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [bounce, setBounce] = useState(0);
  const toast = useToast();
  const preview = useQuickPreview(text);

  useEffect(() => {
    if (!preset) return;
    setText(preset.text);
    inputRef.current?.focus();
  }, [preset]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      const tx = await quick.mutateAsync(text);
      toast({
        message: `Tercatat: ${rupiah(tx.amount)}, ${tx.category?.name ?? "tanpa kategori"}`,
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
  const tone = categoryTone(p?.category?.name, income);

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
          {!err && !text.trim() && <span className="hint">Ketik seperti makan 15k atau gaji 3jt, lalu Enter.</span>}
          {!err && text.trim() && p?.readable && p.amount != null && p.occurred_at && (
            <>
              <span className="chip guess">{income ? "+" : ""}{rupiah(p.amount)}</span>
              <span className="chip guess">
                <span className="chip-tile" style={{ "--tile-bg": tone.bg, "--tile-fg": tone.fg } as React.CSSProperties}>
                  <Icon name={categoryIcon(p.category?.icon, p.category?.name)} size={14} />
                </span>
                {p.category?.name ?? (income ? "Pemasukan" : "Lainnya")}
              </span>
              <span className="chip guess">{dayHeading(p.occurred_at)}</span>
              {p.account && <span className="chip guess">{p.account.name}</span>}
            </>
          )}
          {!err && text.trim() && p && !p.readable && !preview.stale && (
            <span className="hint">Belum ada nominal. Coba tulis seperti makan 15k.</span>
          )}
        </div>
      </form>

      {editing && <TxEditSheet tx={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
