import { useState } from "react";
import { ConfirmButton } from "./ConfirmSheet";
import { Sheet } from "./Sheet";
import { useToast } from "./Toast";
import { rupiah, rupiahPlain, shortDate, weekdayDate } from "../lib/format";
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
 * Tagihan (pages.md 3.6, 6.3): the next 30 days of bills and incomes by date, then the table of
 * recurring items with their frequency, next date, account and status, and installments with
 * "ke-3 dari 12" and what is still to pay (all from the server). Add, edit, pause, delete.
 */
export function PlanBills() {
  const recurring = useRecurring();
  const upcoming = useUpcoming(30);
  const accounts = useAccountsAll();
  const save = useSaveRecurring();
  const del = useDeleteRecurring();
  const toast = useToast();
  const [edit, setEdit] = useState<Partial<Recurring> | null>(null);

  const accountName = new Map((accounts.data ?? []).map((a) => [a.id, a.name]));
  const items = recurring.data ?? [];

  async function toggle(r: Recurring) {
    try {
      await save.mutateAsync({ id: r.id, body: { active: !r.active } });
      toast({ message: r.active ? "Tagihan dijeda" : "Tagihan jalan lagi" });
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : "Gagal mengubah" });
    }
  }

  return (
    <>
      <div className="toolbar">
        <button className="btn btn-primary btn-sm" onClick={() => setEdit({})}>Tambah tagihan</button>
      </div>

      <div className="card">
        <div className="card-head">
          <h2 className="card-title">30 hari ke depan</h2>
        </div>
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
      </div>

      <div className="card">
        <div className="card-head">
          <h2 className="card-title">Transaksi berulang</h2>
        </div>
        {items.length === 0 && !recurring.isLoading ? (
          <p className="hint">Belum ada. Contohnya kos, gaji, atau cicilan.</p>
        ) : (
          <div className="table-box">
            <table className="dtable">
              <thead>
                <tr>
                  <th>Deskripsi</th>
                  <th className="num">Nominal (Rp)</th>
                  <th>Frekuensi</th>
                  <th>Berikutnya</th>
                  <th>Akun</th>
                  <th>Status</th>
                  <th><span className="sr-only">Aksi</span></th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => {
                  const status = recurringStatus(r);
                  const inst = installmentLabel(r);
                  return (
                    <tr key={r.id} className="static">
                      <td>
                        <span className="cell-main">{r.description || "(tanpa nama)"}</span>
                        {r.type === "income" && <span className="hint"> pemasukan</span>}
                        {r.is_installment && (
                          <span className="hint cell-sub">
                            Cicilan {inst}
                            {r.remaining_amount !== null && r.payments_left ? `, sisa ${rupiah(r.remaining_amount)}` : ""}
                          </span>
                        )}
                      </td>
                      <td className={"num tabular " + (r.type === "income" ? "inc" : "")}>
                        {r.type === "income" ? "+" : ""}{rupiahPlain(r.amount)}
                      </td>
                      <td className="nowrap">{frequencyLabel(r)}</td>
                      <td className="nowrap">{r.active ? shortDate(r.next_run) : "—"}</td>
                      <td>{r.account_id != null ? accountName.get(r.account_id) ?? "—" : "—"}</td>
                      <td>
                        <span className={"pill" + (status === "aktif" ? "" : " pill-quiet")}>{STATUS_TEXT[status]}</span>
                      </td>
                      <td className="nowrap cell-actions">
                        <button className="btn btn-sm" onClick={() => setEdit(r)}>Ubah</button>
                        {status !== "selesai" && (
                          <button className="btn btn-sm" onClick={() => toggle(r)} disabled={save.isPending}>
                            {r.active ? "Jeda" : "Lanjut"}
                          </button>
                        )}
                        <ConfirmButton
                          title="Hapus transaksi berulang?"
                          message={`"${r.description || "Tanpa nama"}" tidak akan dicatat otomatis lagi. Transaksi yang sudah tercatat tetap ada.`}
                          confirmLabel="Hapus"
                          onConfirm={() => del.mutateAsync(r.id)}
                        >
                          Hapus
                        </ConfirmButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {edit && <RecurringSheet item={edit} onClose={() => setEdit(null)} />}
    </>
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
  // an archived account stays on the item it already has, but is not offered to a new one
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
      <div className="seg">
        <button className={f.type === "expense" ? "active" : ""} onClick={() => setF({ ...f, type: "expense", categoryId: "" })}>Pengeluaran</button>
        <button className={f.type === "income" ? "active" : ""} onClick={() => setF({ ...f, type: "income", categoryId: "" })}>Pemasukan</button>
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
          <label htmlFor="rc-freq">Seberapa sering</label>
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
        {f.frequency !== "weekly" && (
          <div className="field">
            <label htmlFor="rc-day">Tanggal (1–28)</label>
            <select id="rc-day" value={f.day} onChange={(e) => set("day", e.target.value)}>
              {Array.from({ length: 28 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
        )}
      </div>

      <div className="row">
        <div className="field">
          <label htmlFor="rc-cat">Kategori</label>
          <select id="rc-cat" value={f.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
            <option value="">— tanpa —</option>
            {catOptions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="rc-acc">Akun</label>
          <select id="rc-acc" value={f.accountId} onChange={(e) => set("accountId", e.target.value)}>
            <option value="">— tanpa —</option>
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
          <div className="seg">
            <button className={f.endMode === "count" ? "active" : ""} onClick={() => set("endMode", "count")}>Berapa kali</button>
            <button className={f.endMode === "date" ? "active" : ""} onClick={() => set("endMode", "date")}>Sampai tanggal</button>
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
      <button className="btn btn-primary btn-block" onClick={submit} disabled={save.isPending}>Simpan</button>
      {f.type === "income" && <p className="hint">Pemasukan berulang, misalnya gaji, membuat perkiraan saldo lebih tepat.</p>}
    </Sheet>
  );
}
