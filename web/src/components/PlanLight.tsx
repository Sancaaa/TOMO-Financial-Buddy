import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { BudgetBar } from "./BudgetBar";
import { Sheet } from "./Sheet";
import { useToast } from "./Toast";
import { CycleCard } from "./PlanBudget";
import { RecurringSheet, groupByDate } from "./PlanBills";
import { ContributeSheet, GoalIcon, GoalRing, GoalSheet } from "./PlanGoals";
import { closeSentences } from "./PlanClose";
import { EmergencyLine } from "./PlanForecast";
import { rupiah, weekdayDate } from "../lib/format";
import { cellStart, forecastSentence, planEdit, type BudgetPut, type Scope } from "../lib/plan";
import { usePeriod } from "../lib/period";
import {
  useBudgets, useEmergency, useForecast, useGoals, usePlanClose, useSetBudget, useUpcoming, useWorkspace, workspaceOptions,
} from "../lib/queries";
import type { SavingGoal, WorkspaceRow } from "../lib/types";

const WIDE = "Lengkapnya di layar lebar";

/**
 * Rencana ringan (pages.md 3.6): one scrolling page for phones and tablets, no tabs. Safe amount,
 * progress per category (tap a row to change its limit), the bills of the next 7 days, the goals,
 * one forecast sentence and the close of the last finished period in three sentences. The table,
 * the chart and the full close say "Lengkapnya di layar lebar". Figures are the server's.
 */
export function PlanLight() {
  const { period } = usePeriod();
  const ws = useWorkspace(period);
  const budgets = useBudgets(period);
  const upcoming = useUpcoming(7);
  const goals = useGoals();
  const forecast = useForecast(90);
  const emergency = useEmergency();
  const close = usePlanClose();

  const [limitRow, setLimitRow] = useState<WorkspaceRow | null>(null);
  const [contribute, setContribute] = useState<SavingGoal | null>(null);
  const [newGoal, setNewGoal] = useState(false);
  const [newBill, setNewBill] = useState(false);

  const w = ws.data;
  const byId = new Map((budgets.data?.categories ?? []).map((c) => [c.category_id, c]));
  const f = forecast.data;
  const closed = close.data;
  const closedHasData = closed !== undefined && (closed.rows.length > 0 || closed.income.actual > 0 || closed.expense.actual > 0);

  return (
    <>
      {w && w.safe_per_day !== null && (
        <section className="card" aria-label="Sisa aman">
          <div className="stat">
            <div className="stat-label">Sisa aman per hari</div>
            <div className="stat-value hero">
              {rupiah(w.safe_per_day)}
              <span className="stat-unit">/hari</span>
            </div>
            <div className="stat-caption">Setelah tagihan dan dana sisihan yang belum jatuh tempo.</div>
          </div>
        </section>
      )}

      <section className="card stack" aria-label="Budget per kategori">
        <h2 className="card-title">Budget per kategori</h2>
        {!w ? (
          <div className="skeleton skeleton-md" aria-busy="true" />
        ) : w.rows.length === 0 ? (
          <p className="hint">Belum ada kategori pengeluaran.</p>
        ) : (
          <div className="bbars">
            {w.rows.map((r) => {
              const b = byId.get(r.category_id);
              // GET /budgets also lists categories with a 0 budget; "no plan" is the workspace's word
              return b && r.plan_source !== "none" ? (
                <BudgetBar
                  key={r.category_id}
                  label={r.name}
                  spent={b.spent}
                  budget={b.budget}
                  pct={b.pct}
                  status={b.status}
                  hint="Ketuk untuk mengubah batasnya"
                  onClick={() => setLimitRow(r)}
                />
              ) : (
                <button key={r.category_id} type="button" className="limitrow" onClick={() => setLimitRow(r)}>
                  <span className="nm">{r.name}</span>
                  <span className="hint">Terpakai {rupiah(r.spent)}, belum ada batas. Ketuk untuk mengisi.</span>
                </button>
              );
            })}
          </div>
        )}
        <p className="wide-note">{WIDE}: tabel rencana, rata-rata, dan pemasukan yang diharapkan.</p>
      </section>

      <section className="card stack" aria-label="Tagihan 7 hari ke depan">
        <div className="card-head">
          <h2 className="card-title">Tagihan 7 hari ke depan</h2>
          <button className="btn btn-sm" onClick={() => setNewBill(true)}>Tambah</button>
        </div>
        {upcoming.isLoading ? (
          <div className="skeleton skeleton-sm" aria-busy="true" />
        ) : (upcoming.data ?? []).length === 0 ? (
          <p className="hint">Tidak ada tagihan atau pemasukan berulang dalam 7 hari ke depan.</p>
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
      </section>

      <section className="card stack" aria-label="Target">
        <div className="card-head">
          <h2 className="card-title">Target dan dana sisihan</h2>
          <button className="btn btn-sm" onClick={() => setNewGoal(true)}>Tambah</button>
        </div>
        {goals.isLoading ? (
          <div className="skeleton skeleton-sm" aria-busy="true" />
        ) : (goals.data ?? []).length === 0 ? (
          <p className="hint">Belum ada target. Contohnya laptop, liburan, atau dana Lebaran.</p>
        ) : (
          <div className="goalrows">
            {(goals.data ?? []).map((g) => (
              <div key={g.id} className="goalrow">
                <GoalRing pct={g.pct} size={56}><GoalIcon goal={g} size={20} /></GoalRing>
                <div className="goalrow-body">
                  <span className="nm">{g.name}</span>
                  <span className="hint">{rupiah(g.saved_amount)} dari {rupiah(g.target_amount)}</span>
                </div>
                <button className="btn btn-sm" onClick={() => setContribute(g)}>Tambah tabungan</button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card stack" aria-label="Perkiraan">
        <h2 className="card-title">Perkiraan saldo</h2>
        {!f ? (
          <div className="skeleton skeleton-sm" aria-busy="true" />
        ) : f.periods_used === 0 ? (
          <p className="muted">Perkiraan muncul setelah satu periode lengkap.</p>
        ) : (
          <p className={"forecast-line" + (f.first_below_zero ? " bad" : "")}>{forecastSentence(f, 90)}</p>
        )}
        {emergency.data && <EmergencyLine e={emergency.data} />}
        <p className="wide-note">{WIDE}: grafik perkiraan 90 hari.</p>
      </section>

      {closedHasData && closed && (
        <section className="card stack" aria-label="Tutup buku">
          <h2 className="card-title">Tutup buku {closed.label}</h2>
          {closeSentences(closed).map((s) => <p key={s}>{s}</p>)}
          <p className="wide-note">{WIDE}: rencana dan kenyataan per kategori.</p>
        </section>
      )}

      <CycleCard />

      {limitRow && w && <LimitSheet row={limitRow} period={w.period} onClose={() => setLimitRow(null)} />}
      {contribute && <ContributeSheet goal={contribute} onClose={() => setContribute(null)} />}
      {newGoal && <GoalSheet goal={{}} onClose={() => setNewGoal(false)} />}
      {newBill && <RecurringSheet item={{}} onClose={() => setNewBill(false)} />}
    </>
  );
}

/**
 * Change the limit of one category (pages.md 3.6): the same "seterusnya / hanya periode ini" choice
 * and the same rules as the cell on the wide screen (`planEdit`). The toast tells the new safe
 * amount per day, read from the server after the save.
 */
function LimitSheet({ row, period, onClose }: { row: WorkspaceRow; period: string; onClose: () => void }) {
  const setBudget = useSetBudget();
  const qc = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState(cellStart(row));
  const [scope, setScope] = useState<Scope>("forever");
  const [err, setErr] = useState("");

  async function undo(put: BudgetPut) {
    try {
      await setBudget.mutateAsync(put);
      toast({ message: "Dikembalikan" });
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : "Gagal" });
    }
  }

  async function submit() {
    const res = planEdit(row, draft, scope, period);
    if (res.kind === "none") {
      onClose();
      return;
    }
    if (res.kind === "invalid") {
      setErr(res.message);
      return;
    }
    setErr("");
    try {
      await setBudget.mutateAsync(res.put);
      let message = res.note ? `Tersimpan. ${res.note}` : "Tersimpan";
      try {
        const fresh = await qc.fetchQuery({ ...workspaceOptions(period), staleTime: 0 });
        if (!res.note && fresh.safe_per_day !== null) message = `Tersimpan. Sisa aman sekarang ${rupiah(fresh.safe_per_day)} per hari.`;
      } catch {
        /* the save worked; the toast just does not mention the safe amount */
      }
      toast({ message, actions: [{ label: "Urungkan", onClick: () => undo(res.undo) }] });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menyimpan");
    }
  }

  return (
    <Sheet title={`Batas ${row.name}`} onClose={onClose}>
      <p className="hint">Terpakai {rupiah(row.spent)}.{row.rollover_amount > 0 ? ` Termasuk sisa ${rupiah(row.rollover_amount)} dari periode lalu, jadi totalnya ${rupiah(row.plan)}; isi batas dasarnya saja.` : ""}</p>
      <div className="field">
        <label htmlFor="limit-amount">Batas (Rp)</label>
        <input
          id="limit-amount"
          inputMode="numeric"
          autoFocus
          value={draft}
          placeholder={row.rollover_amount > 0 ? "batas dasar" : "kosong = tanpa batas"}
          onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
          onKeyDown={(e) => e.key === "Enter" && submit()}
        />
      </div>
      <div className="seg" role="group" aria-label="Berlaku">
        <button className={scope === "forever" ? "active" : ""} onClick={() => setScope("forever")}>Seterusnya</button>
        <button className={scope === "period" ? "active" : ""} onClick={() => setScope("period")}>Hanya periode ini</button>
      </div>
      {err && <div className="err">{err}</div>}
      <button className="btn btn-primary btn-block" onClick={submit} disabled={setBudget.isPending}>Simpan</button>
    </Sheet>
  );
}
