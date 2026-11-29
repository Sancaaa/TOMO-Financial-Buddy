import { useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ConfirmSheet } from "./ConfirmSheet";
import { LowData } from "./LowData";
import { useToast } from "./Toast";
import { rupiah, rupiahAbs, rupiahPlain, rupiahPlainSigned, shortDate } from "../lib/format";
import { incomeSourceNote, planEdit, planUndo, readAmount, cellStart, STATUS_LABEL, type BudgetPut, type Scope } from "../lib/plan";
import { shiftPeriod, usePeriod } from "../lib/period";
import {
  useCycle, useFillBudget, useSetBudget, useSetCycle, useSetExpectedIncome, useSetRollover, useWorkspace,
} from "../lib/queries";
import type { Workspace, WorkspaceRow } from "../lib/types";

/**
 * Budget tab, the workspace (pages.md 3.6, 6.1, 6.2). Every figure is read from
 * GET /budgets/workspace; the page lays it out and sends edits. A cell saves on Enter or when it
 * is left, with a toast and "Urungkan"; "Berlaku" is one switch for the whole table.
 *
 * "Periode berikutnya" is a choice of this tab (`?berikutnya=1`), not a move of the shared period:
 * the shared period never goes past today's cycle (every other page would have nothing to show
 * there), but planning ahead is the point of this tab.
 */
export function PlanBudget() {
  const { period } = usePeriod();
  const [params, setParams] = useSearchParams();
  const nextOn = params.get("berikutnya") === "1";
  const target = period ? (nextOn ? shiftPeriod(period, 1) : period) : undefined;
  const ws = useWorkspace(target);
  const setBudget = useSetBudget();
  const fill = useFillBudget();
  const setRollover = useSetRollover();
  const toast = useToast();
  const [scope, setScope] = useState<Scope>("forever");
  const [confirm, setConfirm] = useState<"usual" | "previous" | null>(null);
  const [goalsOpen, setGoalsOpen] = useState(false);

  const w = ws.data;
  const stale = ws.isPlaceholderData;
  const noUsual = w !== undefined && w.usual_periods === 0;

  function setNext(on: boolean) {
    setParams(
      (old) => {
        const p = new URLSearchParams(old);
        if (on) p.set("berikutnya", "1");
        else p.delete("berikutnya");
        return p;
      },
      { replace: true },
    );
  }

  const fail = (e: unknown) => toast({ message: e instanceof Error ? e.message : "Gagal menyimpan" });

  async function undo(put: BudgetPut) {
    try {
      await setBudget.mutateAsync(put);
      toast({ message: "Dikembalikan" });
    } catch (e) {
      fail(e);
    }
  }

  async function commit(row: WorkspaceRow, draft: string) {
    if (!w || stale) return;
    const res = planEdit(row, draft, scope, w.period);
    if (res.kind === "none") return;
    if (res.kind === "invalid") {
      toast({ message: res.message });
      return;
    }
    try {
      await setBudget.mutateAsync(res.put);
      toast({
        message: res.note ? `Tersimpan. ${res.note}` : "Tersimpan",
        actions: [{ label: "Urungkan", onClick: () => undo(res.undo) }],
      });
    } catch (e) {
      fail(e);
    }
  }

  async function fillRow(row: WorkspaceRow) {
    if (!w) return;
    try {
      await fill.mutateAsync({ period: w.period, source: "usual", scope, category_ids: [row.category_id] });
      const back = planUndo(row, scope, scope === "period" ? w.period : null);
      toast({
        message: `${row.name} terisi dari rata-rata`,
        actions: [{ label: "Urungkan", onClick: () => undo(back) }],
      });
    } catch (e) {
      fail(e);
    }
  }

  async function fillAll(source: "usual" | "previous") {
    if (!w) return;
    try {
      const r = await fill.mutateAsync({ period: w.period, source, scope });
      toast({
        message:
          r.count === 0
            ? source === "usual"
              ? "Belum ada rata-rata yang bisa diisi."
              : "Periode lalu belum punya rencana untuk disalin."
            : `${r.count} kategori terisi`,
      });
    } catch (e) {
      fail(e);
    }
  }

  const scopeText = scope === "forever" ? "seterusnya (jadi angka tetap tiap periode)" : "hanya untuk periode ini";

  return (
    <>
      <div className="toolbar">
        <div className="seg seg-sm" role="group" aria-label="Periode yang disusun">
          <button className={!nextOn ? "active" : ""} aria-pressed={!nextOn} onClick={() => setNext(false)}>Periode ini</button>
          <button className={nextOn ? "active" : ""} aria-pressed={nextOn} onClick={() => setNext(true)}>Periode berikutnya</button>
        </div>
        <div className="seg seg-sm" role="group" aria-label="Berlaku">
          <button className={scope === "forever" ? "active" : ""} aria-pressed={scope === "forever"} onClick={() => setScope("forever")}>Berlaku: seterusnya</button>
          <button className={scope === "period" ? "active" : ""} aria-pressed={scope === "period"} onClick={() => setScope("period")}>Berlaku: hanya periode ini</button>
        </div>
        <span className="grow-space" />
        <button
          className="btn btn-sm"
          onClick={() => setConfirm("usual")}
          disabled={!w || noUsual || fill.isPending}
          title={noUsual ? "Belum ada periode lengkap untuk dihitung rata-ratanya" : undefined}
        >
          Isi dari rata-rata
        </button>
        <button className="btn btn-sm" onClick={() => setConfirm("previous")} disabled={!w || fill.isPending}>
          Salin dari periode lalu
        </button>
      </div>

      {!w ? (
        <div className="skeleton skeleton-md" aria-busy="true" aria-label="Memuat rencana" />
      ) : (
        <>
          <div className="card-grid">
            <ExpectedIncomeCard ws={w} />
            <div className="card card-s">
              <div className="stat">
                <div className="stat-label">Total rencana</div>
                <div className="stat-value mid">{rupiah(w.total_plan)}</div>
                <div className="stat-caption">Semua kategori pengeluaran.</div>
              </div>
            </div>
            <div className="card card-s">
              <div className="stat">
                <div className="stat-label">Belum dialokasikan</div>
                {w.unallocated < 0 ? (
                  <>
                    <div className="stat-value row">Rencanamu {rupiahAbs(w.unallocated)} di atas pemasukan</div>
                    <div className="stat-caption">Kurangi sedikit rencana, atau naikkan pemasukan yang diharapkan.</div>
                  </>
                ) : (
                  <>
                    <div className="stat-value mid">{rupiah(w.unallocated)}</div>
                    <div className="stat-caption">Pemasukan setelah rencana dan dana sisihan.</div>
                  </>
                )}
              </div>
            </div>
            {w.safe_per_day !== null && (
              <div className="card card-s">
                <div className="stat">
                  <div className="stat-label">Sisa aman per hari</div>
                  <div className="stat-value mid">
                    {rupiah(w.safe_per_day)}
                    <span className="stat-unit">/hari</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {noUsual && (
            <div className="card">
              <LowData shape="delta">
                Kolom "Biasanya" muncul setelah satu periode lengkap. Sementara itu, isi rencana langsung di kolom Rencana.
              </LowData>
            </div>
          )}

          <div className="card">
            <div className="card-head">
              <h2 className="card-title">Rencana {w.label}</h2>
              <span className="hint">{shortDate(w.start)} – {shortDate(w.end)}</span>
            </div>
            {w.rows.length === 0 ? (
              <p className="hint">Belum ada kategori pengeluaran.</p>
            ) : (
              <div className="table-box" aria-busy={stale}>
                <table className="dtable plantable">
                  <thead>
                    <tr>
                      <th>Kategori</th>
                      <th className="num">Biasanya (Rp)</th>
                      <th className="num">Periode lalu (Rp)</th>
                      <th className="num">Terpakai (Rp)</th>
                      <th className="num">Rencana (Rp)</th>
                      <th className="num">Sisa (Rp)</th>
                      <th>Status</th>
                      <th className="wrap">Sisa ikut ke periode berikutnya</th>
                      <th><span className="sr-only">Aksi</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {w.rows.map((r) => (
                      <tr key={r.category_id} className="static">
                        <td className="cell-main">{r.name}</td>
                        <td className="num tabular">{noUsual ? "—" : rupiahPlain(r.usual)}</td>
                        <td className="num tabular">{rupiahPlain(r.previous)}</td>
                        <td className="num tabular">{rupiahPlain(r.spent)}</td>
                        <td className="num cell-edit">
                          <PlanCell
                            key={`${w.period}-${r.category_id}-${r.plan}-${r.plan_source}-${r.rollover_amount}`}
                            row={r}
                            onCommit={commit}
                          />
                          {r.rollover_amount > 0 && (
                            <span className="hint cell-sub">Total {rupiah(r.plan)}, termasuk sisa {rupiah(r.rollover_amount)}</span>
                          )}
                          {r.plan_source === "override" && <span className="hint cell-sub">khusus periode ini</span>}
                        </td>
                        <td className="num tabular">{r.left === null ? "—" : rupiahPlainSigned(r.left)}</td>
                        <td>
                          {r.status === "none" ? (
                            <span className="hint">—</span>
                          ) : (
                            <span className={"pill" + (r.status === "warn" ? " pill-warn" : r.status === "over" ? " pill-over" : "")}>
                              {STATUS_LABEL[r.status]}
                            </span>
                          )}
                        </td>
                        <td>
                          <label className="switch">
                            <input
                              type="checkbox"
                              checked={r.rollover}
                              disabled={setRollover.isPending}
                              aria-label={`Sisa budget ${r.name} ikut ke periode berikutnya`}
                              onChange={(e) => setRollover.mutate({ id: r.category_id, on: e.target.checked }, { onError: fail })}
                            />
                            <span className="switch-track" aria-hidden="true" />
                          </label>
                        </td>
                        <td className="nowrap">
                          <button
                            className="btn btn-sm btn-ghost"
                            onClick={() => fillRow(r)}
                            disabled={noUsual || r.usual === 0 || fill.isPending}
                            title={noUsual ? "Belum ada periode lengkap" : r.usual === 0 ? "Belum ada pengeluaran di kategori ini" : undefined}
                          >
                            Isi rata-rata
                          </button>
                        </td>
                      </tr>
                    ))}

                    <tr className="static rowfoot">
                      <td className="cell-main">
                        Tanpa budget
                        <span className="hint cell-sub">Pengeluaran di kategori tanpa batas</span>
                      </td>
                      <td /><td />
                      <td className="num tabular">{rupiahPlain(w.unbudgeted.spent)}</td>
                      <td colSpan={5} />
                    </tr>

                    <tr className="static rowfoot">
                      <td className="cell-main">
                        {w.goals.length > 0 ? (
                          <button type="button" className="linkbtn" aria-expanded={goalsOpen} onClick={() => setGoalsOpen(!goalsOpen)}>
                            Dana sisihan &amp; target {goalsOpen ? "▾" : "▸"}
                          </button>
                        ) : (
                          "Dana sisihan & target"
                        )}
                        <span className="hint cell-sub">Yang perlu kamu sisihkan periode ini</span>
                      </td>
                      <td /><td /><td />
                      <td className="num tabular">{rupiahPlain(w.goals_need)}</td>
                      <td colSpan={4} />
                    </tr>
                    {goalsOpen &&
                      w.goals.map((g) => (
                        <tr key={g.goal_id} className="static rowsub">
                          <td className="cell-main">
                            {g.name}
                            <span className="hint cell-sub">{g.kind === "sisihan" ? "Dana sisihan" : "Tabungan"}, sudah disetor {rupiah(g.deposited)}</span>
                          </td>
                          <td /><td /><td />
                          <td className="num tabular">{rupiahPlain(g.need)}</td>
                          <td colSpan={4} />
                        </tr>
                      ))}

                    <tr className="static rowtotal">
                      <td className="cell-main">Total kategori</td>
                      <td className="num tabular">{noUsual ? "—" : rupiahPlain(w.total.usual)}</td>
                      <td className="num tabular">{rupiahPlain(w.total.previous)}</td>
                      <td className="num tabular">{rupiahPlain(w.total.spent)}</td>
                      <td className="num tabular">{rupiahPlain(w.total.plan)}</td>
                      <td className="num tabular">{rupiahPlainSigned(w.total.left)}</td>
                      <td colSpan={3} />
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      <CycleCard />

      {confirm && w && (
        <ConfirmSheet
          title={confirm === "usual" ? "Isi semua dari rata-rata?" : "Salin semua dari periode lalu?"}
          message={
            (confirm === "usual"
              ? `Rencana semua kategori di ${w.label} ditimpa dengan rata-rata ${w.usual_periods} periode terakhir, `
              : `Rencana semua kategori di ${w.label} ditimpa dengan rencana periode lalu, `) +
            `${scopeText}. Angka yang sekarang ada diganti. Kategori yang tidak punya angka dilewati. Kamu masih bisa mengubah tiap sel sesudahnya.`
          }
          confirmLabel="Timpa"
          onConfirm={() => fillAll(confirm)}
          onClose={() => setConfirm(null)}
        />
      )}
    </>
  );
}

/**
 * The editable plan cell (pages.md 8.6): Enter saves, Esc cancels, Tab goes to the next row's
 * cell, leaving the cell saves. What counts as a change, and what undoes it, is `planEdit`. The
 * parent re-keys the cell whenever the server's value changes, so the text always follows it.
 */
function PlanCell({ row, onCommit }: { row: WorkspaceRow; onCommit: (row: WorkspaceRow, draft: string) => void }) {
  const start = cellStart(row);
  const [draft, setDraft] = useState(start);
  const cancelled = useRef(false);

  return (
    <input
      className="cell-input num"
      data-plan-cell=""
      inputMode="numeric"
      aria-label={`Rencana ${row.name}`}
      placeholder="—"
      value={draft}
      onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => {
        if (cancelled.current) {
          cancelled.current = false;
          setDraft(start);
          return;
        }
        onCommit(row, draft);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          cancelled.current = true;
          e.currentTarget.blur();
        } else if (e.key === "Tab") {
          const cells = Array.from(e.currentTarget.closest("table")?.querySelectorAll<HTMLInputElement>("input[data-plan-cell]") ?? []);
          const next = cells[cells.indexOf(e.currentTarget) + (e.shiftKey ? -1 : 1)];
          if (next) {
            e.preventDefault();
            next.focus();
          }
        }
      }}
    />
  );
}

/** "Pemasukan yang diharapkan": the number, where it comes from, and an inline edit with its scope. */
function ExpectedIncomeCard({ ws: w }: { ws: Workspace }) {
  const set = useSetExpectedIncome();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [forPeriod, setForPeriod] = useState(false);
  const [err, setErr] = useState("");

  function open() {
    setDraft(w.expected_income_source === "none" ? "" : String(w.expected_income));
    setForPeriod(w.expected_income_source === "period");
    setErr("");
    setEditing(true);
  }

  async function write(amount: number | null) {
    try {
      await set.mutateAsync({ amount, ...(forPeriod ? { period: w.period } : {}) });
      toast({ message: amount === null ? "Kembali memakai rata-rata" : "Pemasukan yang diharapkan tersimpan" });
      setEditing(false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Gagal menyimpan");
    }
  }

  function save() {
    const bound = readAmount(draft); // only for the upper bound; 0 is a real answer here
    if (!bound.ok) {
      setErr(bound.message);
      return;
    }
    const digits = draft.replace(/\D/g, "");
    void write(digits === "" ? null : Number(digits));
  }

  return (
    <div className="card card-s">
      <div className="stat">
        <div className="stat-label">Pemasukan yang diharapkan</div>
        {editing ? (
          <div className="stack-xs">
            <input
              className="cell-input num"
              autoFocus
              inputMode="numeric"
              aria-label="Pemasukan yang diharapkan"
              value={draft}
              onChange={(e) => setDraft(e.target.value.replace(/\D/g, ""))}
              onKeyDown={(e) => {
                if (e.key === "Enter") save();
                if (e.key === "Escape") setEditing(false);
              }}
            />
            <div className="seg seg-sm" role="group" aria-label="Berlaku untuk">
              <button className={!forPeriod ? "active" : ""} onClick={() => setForPeriod(false)}>Semua periode</button>
              <button className={forPeriod ? "active" : ""} onClick={() => setForPeriod(true)}>Hanya periode ini</button>
            </div>
            {err && <span className="err">{err}</span>}
            <div className="actions">
              <button className="btn btn-sm btn-primary" onClick={save} disabled={set.isPending}>Simpan</button>
              <button className="btn btn-sm" onClick={() => setEditing(false)}>Batal</button>
              {(w.expected_income_source === "default" || w.expected_income_source === "period") && (
                <button className="btn btn-sm btn-ghost" onClick={() => write(null)} disabled={set.isPending}>Pakai rata-rata</button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="stat-value mid">{rupiah(w.expected_income)}</div>
            <div className="stat-caption">{incomeSourceNote(w.expected_income_source, w.usual_periods)}</div>
            <button className="btn btn-sm btn-ghost self-start" onClick={open}>Ubah</button>
          </>
        )}
      </div>
    </div>
  );
}

/** Siklus budget: the day the period starts, with one line saying what it changes. */
export function CycleCard() {
  const { data } = useCycle();
  const set = useSetCycle();
  const day = data?.cycle_start_day ?? 1;

  return (
    <div className="card cyclecard">
      <div className="field">
        <label htmlFor="cycle-day">Siklus budget: mulai tiap tanggal</label>
        <select id="cycle-day" value={day} onChange={(e) => set.mutate(Number(e.target.value))} disabled={set.isPending}>
          <option value={1}>1, ikut bulan kalender</option>
          {Array.from({ length: 27 }, (_, i) => i + 2).map((d) => (
            <option key={d} value={d}>Tanggal {d}</option>
          ))}
        </select>
      </div>
      <p className="hint">
        Kalau uang masuk tiap tanggal tertentu, atur di sini: "periode" di semua halaman mengikutinya.
        {data ? ` Sekarang ${shortDate(data.start)} sampai ${shortDate(data.end)}.` : ""}
      </p>
    </div>
  );
}
