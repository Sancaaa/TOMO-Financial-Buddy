import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmSheet } from "./ConfirmSheet";
import { Icon } from "./Icon";
import { Sheet } from "./Sheet";
import { useToast } from "./Toast";
import { accountSlots } from "../lib/accounts";
import { rupiah, rupiahPlain, shortDate, todayInput, weekdayDate } from "../lib/format";
import {
  FREQUENCY_LABEL, WEEKDAYS, frequencyLabel, installmentLabel, recurringBody, recurringFormOf, recurringStatus,
  type RecurringForm,
} from "../lib/plan";
import { useAccountsAll, useCategories, useDeleteRecurring, useRecurring, useSaveRecurring, useUpcoming } from "../lib/queries";
import type { Frequency, Recurring, UpcomingBill } from "../lib/types";

const STATUS_TEXT = { aktif: "Aktif", jeda: "Jeda", selesai: "Selesai" } as const;
const MONTH_NAMES = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

/** The bills in a list of dates, one group per day, in the order the server sent them. */
export function groupByDate(items: UpcomingBill[]): { date: string; items: UpcomingBill[] }[] {
  const groups: { date: string; items: UpcomingBill[] }[] = [];
  for (const it of items) {
    const last = groups[groups.length - 1];
    if (last && last.date === it.date) last.items.push(it);
    else groups.push({ date: it.date, items: [it] });
  }
  return groups;
}

/**
 * Tagihan (pages.md 3.6, 6.3): clean 2-column layout on desktop:
 *   - Left: recurring items & installments table with kebab row actions
 *   - Right: sticky 30-day upcoming schedule card
 */
export function PlanBills() {
  const recurring = useRecurring();
  const upcoming = useUpcoming(30);
  const accounts = useAccountsAll();
  const save = useSaveRecurring();
  const del = useDeleteRecurring();
  const toast = useToast();
  const [edit, setEdit] = useState<Partial<Recurring> | null>(null);
  const [deleting, setDeleting] = useState<Recurring | null>(null);

  const accountName = useMemo(() => new Map((accounts.data ?? []).map((a) => [a.id, a.name])), [accounts.data]);
  const slots = useMemo(() => accountSlots((accounts.data ?? []).map((a) => a.id)), [accounts.data]);
  const items = recurring.data ?? [];

  async function toggle(r: Recurring) {
    try {
      await save.mutateAsync({ id: r.id, body: { active: !r.active } });
      toast({ message: r.active ? "Tagihan dijeda" : "Tagihan aktif lagi" });
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : "Gagal mengubah" });
    }
  }

  return (
    <>
      <div className="bills-split">
        <section className="card histcard" aria-label="Transaksi berulang">
          <div className="card-head">
            <h2 className="card-title">Transaksi berulang &amp; cicilan</h2>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setEdit({})}>
              <Icon name="plus" size={16} />
              <span>Tambah tagihan</span>
            </button>
          </div>
          {items.length === 0 && !recurring.isLoading ? (
            <p className="hint pad-y">Belum ada tagihan atau pemasukan rutin. Contohnya kos, kuota, gaji, atau cicilan.</p>
          ) : (
            <div className="table-box table-box-flow">
              <table className="dtable hist-table">
                <thead>
                  <tr>
                    <th>Deskripsi</th>
                    <th className="num">Nominal (Rp)</th>
                    <th>Jadwal</th>
                    <th>Berikutnya</th>
                    <th>Akun</th>
                    <th>Status</th>
                    <th className="col-kebab"><span className="sr-only">Aksi</span></th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((r) => {
                    const status = recurringStatus(r);
                    const inst = installmentLabel(r);
                    const slot = r.account_id != null ? slots.get(r.account_id) : undefined;
                    return (
                      <tr key={r.id} className="static">
                        <td>
                          <span className="cell-main">{r.description || "(tanpa nama)"}</span>
                          {r.is_installment && (
                            <span className="hint cell-sub">
                              Cicilan {inst}
                              {r.remaining_amount !== null && r.payments_left ? ` · sisa ${rupiah(r.remaining_amount)}` : ""}
                            </span>
                          )}
                        </td>
                        <td className={"num tabular " + (r.type === "income" ? "inc" : "exp")}>
                          {r.type === "income" ? "+" : ""}{rupiahPlain(r.amount)}
                        </td>
                        <td className="nowrap cell-date">{frequencyLabel(r)}</td>
                        <td className="nowrap cell-date">{r.active ? shortDate(r.next_run) : "—"}</td>
                        <td className="nowrap cell-acc">
                          {r.account_id != null && accountName.has(r.account_id) ? (
                            <span className="acc-cell">
                              {slot !== undefined && (
                                <span className="acc-dot" style={{ background: `var(--chart-${slot})` }} aria-hidden="true" />
                              )}
                              <span>{accountName.get(r.account_id)}</span>
                            </span>
                          ) : (
                            <span className="hint">—</span>
                          )}
                        </td>
                        <td>
                          <span className={"pill" + (status === "aktif" ? "" : " pill-quiet")}>{STATUS_TEXT[status]}</span>
                        </td>
                        <td className="col-kebab">
                          <RowKebab
                            label={r.description || "tagihan"}
                            canToggle={status !== "selesai"}
                            active={r.active}
                            onEdit={() => setEdit(r)}
                            onToggle={() => void toggle(r)}
                            onDelete={() => setDeleting(r)}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside className="card bills-upcoming" aria-label="30 hari ke depan">
          <h2 className="card-title">30 hari ke depan</h2>
          {upcoming.isLoading ? (
            <div className="skeleton skeleton-md" aria-busy="true" />
          ) : (upcoming.data ?? []).length === 0 ? (
            <p className="hint">Belum ada tagihan atau pemasukan berulang dalam 30 hari ke depan.</p>
          ) : (
            <ol className="billcal">
              {groupByDate(upcoming.data ?? []).map((g) => (
                <li key={g.date} className="billday">
                  <span className="billday-date">{weekdayDate(g.date)}</span>
                  <ul className="billday-items">
                    {g.items.map((b, i) => (
                      <li key={b.recurring_id + "-" + i} className="billitem">
                        <span className="billitem-name">
                          {b.description || (b.type === "income" ? "Pemasukan" : "Tagihan")}
                          {b.installment && <span className="hint"> {b.installment}</span>}
                        </span>
                        <span className={"tabular " + (b.type === "income" ? "inc" : "")}>
                          {b.type === "income" ? "+" : ""}{rupiah(b.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          )}
        </aside>
      </div>

      {edit && <RecurringSheet item={edit} onClose={() => setEdit(null)} />}
      {deleting && (
        <ConfirmSheet
          title="Hapus transaksi berulang?"
          message={`"${deleting.description || "Tanpa nama"}" tidak akan dicatat otomatis lagi. Transaksi yang sudah tercatat tetap ada.`}
          confirmLabel="Hapus"
          onConfirm={async () => {
            await del.mutateAsync(deleting.id);
            toast({ message: "Tagihan dihapus" });
          }}
          onClose={() => setDeleting(null)}
        />
      )}
    </>
  );
}

function RowKebab({
  label,
  canToggle,
  active,
  onEdit,
  onToggle,
  onDelete,
}: {
  label: string;
  canToggle: boolean;
  active: boolean;
  onEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pos) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setPos(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setPos(null);
    const close = () => setPos(null);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [pos]);

  function toggleMenu() {
    if (pos) {
      setPos(null);
      return;
    }
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    // Flip upward if opening near the bottom of the viewport
    const estH = canToggle ? 132 : 92;
    const top = r.bottom + 6 + estH > window.innerHeight ? Math.max(8, r.top - estH - 6) : r.bottom + 6;
    setPos({ top, right: Math.max(8, window.innerWidth - r.right) });
  }

  return (
    <div className="kebab-wrap">
      <button
        ref={btnRef}
        type="button"
        className={"kebab-btn" + (pos ? " active" : "")}
        aria-label={`Aksi ${label}`}
        aria-expanded={pos !== null}
        onClick={toggleMenu}
      >
        <Icon name="dots" size={18} />
      </button>
      {pos &&
        createPortal(
          <div
            ref={popRef}
            className="kebab-pop kebab-fixed"
            style={{ top: pos.top, right: pos.right }}
            role="menu"
          >
            <button type="button" className="kebab-item" role="menuitem" onClick={() => { setPos(null); onEdit(); }}>Ubah</button>
            {canToggle && (
              <button type="button" className="kebab-item" role="menuitem" onClick={() => { setPos(null); onToggle(); }}>
                {active ? "Jeda" : "Aktifkan lagi"}
              </button>
            )}
            <button type="button" className="kebab-item danger" role="menuitem" onClick={() => { setPos(null); onDelete(); }}>Hapus</button>
          </div>,
          document.body,
        )}
    </div>
  );
}

export function RecurringSheet({ item, onClose }: { item: Partial<Recurring>; onClose: () => void }) {
  const save = useSaveRecurring();
  const { data: categories } = useCategories();
  const { data: accounts } = useAccountsAll();
  const toast = useToast();
  const [f, setF] = useState<RecurringForm>(() => recurringFormOf(item.id ? (item as Recurring) : undefined));
  const [err, setErr] = useState("");
  const set = <K extends keyof RecurringForm>(k: K, v: RecurringForm[K]) => setF((old) => ({ ...old, [k]: v }));

  const catOptions = (categories ?? []).filter((c) => c.type === f.type);
  const accOptions = (accounts ?? []).filter((a) => !a.archived || a.id === item.account_id);

  async function submit() {
    const built = recurringBody(f);
    if (!built.ok) {
      setErr(built.message);
      return;
    }
    setErr("");
    try {
      await save.mutateAsync({ id: item.id, body: built.body });
      toast({ message: item.id ? "Tagihan diperbarui" : "Tagihan ditambahkan" });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menyimpan");
    }
  }

  return (
    <Sheet title={item.id ? "Ubah transaksi berulang" : "Transaksi berulang"} onClose={onClose}>
      <div className="seg seg-sm">
        <button type="button" className={f.type === "expense" ? "active" : ""} onClick={() => setF({ ...f, type: "expense", categoryId: "" })}>Pengeluaran</button>
        <button type="button" className={f.type === "income" ? "active" : ""} onClick={() => setF({ ...f, type: "income", categoryId: "" })}>Pemasukan</button>
      </div>
      <div className="row">
        <div className="field">
          <label htmlFor="rc-amount">Nominal (Rp)</label>
          <input id="rc-amount" inputMode="numeric" value={f.amount} onChange={(e) => set("amount", e.target.value.replace(/\D/g, ""))} />
        </div>
        <div className="field">
          <label htmlFor="rc-desc">Deskripsi</label>
          <input id="rc-desc" value={f.description} onChange={(e) => set("description", e.target.value)} placeholder="mis. Kos, Spotify, Gaji" maxLength={255} />
        </div>
      </div>

      <div className="row">
        <div className="field">
          <label htmlFor="rc-freq">Jadwal</label>
          <select id="rc-freq" value={f.frequency} onChange={(e) => set("frequency", e.target.value as Frequency)}>
            {(Object.keys(FREQUENCY_LABEL) as Frequency[]).map((k) => <option key={k} value={k}>{FREQUENCY_LABEL[k]}</option>)}
          </select>
        </div>
        {f.frequency === "weekly" && (
          <div className="field">
            <label htmlFor="rc-weekday">Hari</label>
            <select id="rc-weekday" value={f.weekday} onChange={(e) => set("weekday", e.target.value)}>
              {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </select>
          </div>
        )}
        {f.frequency === "yearly" && (
          <div className="field">
            <label htmlFor="rc-month">Bulan</label>
            <select id="rc-month" value={f.month} onChange={(e) => set("month", e.target.value)}>
              {MONTH_NAMES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
          </div>
        )}
        {f.frequency === "interval" && (
          <>
            <div className="field">
              <label htmlFor="rc-interval">Setiap (hari)</label>
              <input
                id="rc-interval"
                inputMode="numeric"
                placeholder="28"
                value={f.intervalDays}
                onChange={(e) => set("intervalDays", e.target.value.replace(/\D/g, ""))}
              />
            </div>
            <div className="field">
              <label htmlFor="rc-start">Mulai / tgl beli</label>
              <input
                id="rc-start"
                type="date"
                value={f.startDate || todayInput()}
                onChange={(e) => set("startDate", e.target.value)}
              />
            </div>
          </>
        )}
        {f.frequency !== "weekly" && f.frequency !== "interval" && (
          <div className="field">
            <label htmlFor="rc-day">Tanggal (1–28)</label>
            <select id="rc-day" value={f.day} onChange={(e) => set("day", e.target.value)}>
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
        )}
      </div>
      {f.frequency === "interval" && (
        <span className="hint">Misal beli kuota 1 Des tiap 28 hari → otomatis lanjut 29 Des, 26 Jan, dst.</span>
      )}

      <div className="row">
        <div className="field">
          <label htmlFor="rc-cat">Kategori</label>
          <select id="rc-cat" value={f.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
            <option value="">Otomatis (Lainnya)</option>
            {catOptions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="rc-acc">Akun</label>
          <select id="rc-acc" value={f.accountId} onChange={(e) => set("accountId", e.target.value)}>
            <option value="">— pilih akun —</option>
            {accOptions.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
      </div>

      <label className="check">
        <input type="checkbox" checked={f.installment} onChange={(e) => set("installment", e.target.checked)} />
        Cicilan (berhenti sendiri setelah pembayaran terakhir)
      </label>
      {f.installment && (
        <div className="stack-xs">
          <div className="seg seg-sm">
            <button type="button" className={f.endMode === "count" ? "active" : ""} onClick={() => set("endMode", "count")}>Berapa kali</button>
            <button type="button" className={f.endMode === "date" ? "active" : ""} onClick={() => set("endMode", "date")}>Sampai tanggal</button>
          </div>
          {f.endMode === "count" ? (
            <div className="field">
              <label htmlFor="rc-count">Berapa kali bayar</label>
              <input id="rc-count" inputMode="numeric" value={f.endsAfter} onChange={(e) => set("endsAfter", e.target.value.replace(/\D/g, ""))} placeholder="mis. 12" />
              {item.runs_done ? <span className="hint">Sudah dibayar {item.runs_done} kali.</span> : null}
            </div>
          ) : (
            <div className="field">
              <label htmlFor="rc-end">Pembayaran terakhir paling lambat</label>
              <input id="rc-end" type="date" value={f.endDate} onChange={(e) => set("endDate", e.target.value)} />
            </div>
          )}
        </div>
      )}

      {err && <div className="err">{err}</div>}
      <button type="button" className="btn btn-primary btn-block" onClick={submit} disabled={save.isPending}>Simpan</button>
    </Sheet>
  );
}
