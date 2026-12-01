import { useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ConfirmSheet } from "./ConfirmSheet";
import { categoryIcon, Icon } from "./Icon";
import { PlanCloseSheet } from "./PlanClose";
import { useToast } from "./Toast";
import { categoryTone } from "../lib/colors";
import { rupiah, rupiahPlain, rupiahPlainSigned, rupiahShort, rupiahSigned, shortDate } from "../lib/format";
import { cellStart, incomeSourceNote, planEdit, STATUS_LABEL, type BudgetPut, type Scope } from "../lib/plan";
import { shiftPeriod, usePeriod } from "../lib/period";
import {
  useCategories, useCycle, useFillBudget, useSetBudget, useSetCycle, useSetRollover, useWorkspace,
} from "../lib/queries";
import type { IncomeWorkspaceRow, WorkspaceRow } from "../lib/types";

type EditableRow = Pick<WorkspaceRow, "category_id" | "name" | "plan_source" | "base" | "default">;

/**
 * Budget workspace (pages.md 3.6, 6.1):
 *   1. Clean 4-cell KPI bar (Pemasukan rencana · Rencana keluar · Belum dialokasikan · Terpakai)
 *      — Pemasukan rencana is driven directly from the Pemasukan table below.
 *   2. Unified workspace card: toolbar + Pemasukan table + Pengeluaran table sharing one 6-col grid
 *      so Kategori, Rencana, realisasi (Masuk/Terpakai), and Status align vertically.
 *   3. Compact inline Siklus budget footer.
 */
export function PlanBudget({ initialCloseOpen = false }: { initialCloseOpen?: boolean }) {
  const { period } = usePeriod();
  const [params, setParams] = useSearchParams();
  const nextOn = params.get("berikutnya") === "1";
  const target = period ? (nextOn ? shiftPeriod(period, 1) : period) : undefined;
  const ws = useWorkspace(target);
  const { data: categories } = useCategories();
  const setBudget = useSetBudget();
  const fill = useFillBudget();
  const setRollover = useSetRollover();
  const toast = useToast();

  const [scope, setScope] = useState<Scope>("forever");
  const [confirm, setConfirm] = useState<"usual" | "previous" | null>(null);
  const [closeOpen, setCloseOpen] = useState(initialCloseOpen);

  const w = ws.data;
  const stale = ws.isPlaceholderData;
  const noUsual = w !== undefined && w.usual_periods === 0;
  const catIcons = new Map((categories ?? []).map((c) => [c.id, c.icon]));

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

  async function commit(row: EditableRow, draft: string) {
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

  const scopeText = scope === "forever" ? "tiap bulan (jadi angka rutin)" : "hanya untuk bulan ini";

  if (!w) {
    return <div className="skeleton skeleton-md" aria-busy="true" aria-label="Memuat rencana" />;
  }

  const incomeRows: IncomeWorkspaceRow[] = w.income_rows ?? [];
  const incomeTotal = w.income_total ?? { plan: 0, received: 0 };

  return (
    <>
      <div className="rstrip plan-kpi" aria-label="Ringkasan rencana">
        <div className="stat rstrip-cell">
          <span className="stat-label">Pemasukan rencana</span>
          <span className="stat-value mid income tabular">{rupiah(w.expected_income)}</span>
          <span className="kpi-cap">{incomeSourceNote(w.expected_income_source, w.usual_periods)}</span>
        </div>
        <div className="stat rstrip-cell">
          <span className="stat-label">Rencana keluar</span>
          <span className="stat-value mid tabular">{rupiah(w.total_plan)}</span>
          <span className="kpi-cap">{shortDate(w.start)} – {shortDate(w.end)}</span>
        </div>
        <div className="stat rstrip-cell">
          <span className="stat-label">Belum dialokasikan</span>
          <span className={"stat-value mid tabular" + (w.unallocated < 0 ? " neg" : "")}>
            {rupiahSigned(w.unallocated)}
          </span>
          <span className="kpi-cap">
            {w.unallocated < 0 ? "Melebihi pemasukan rencana" : "Sisa pemasukan belum dibagi"}
          </span>
        </div>
        <div className="stat rstrip-cell">
          <span className="stat-label">Terpakai</span>
          <span className="stat-value mid tabular">{rupiah(w.total.spent)}</span>
          <span className="kpi-cap">Periode {w.label}</span>
        </div>
      </div>

      <section className="card histcard" aria-label={`Rencana ${w.label}`}>
        <div className="hist-toolbar">
          <div className="hist-toolbar-row">
            <div className="plan-ctrl">
              <span className="hint">Susun</span>
              <div className="seg seg-sm" role="group" aria-label="Periode yang disusun">
                <button type="button" className={!nextOn ? "active" : ""} aria-pressed={!nextOn} onClick={() => setNext(false)}>Periode ini</button>
                <button type="button" className={nextOn ? "active" : ""} aria-pressed={nextOn} onClick={() => setNext(true)}>Berikutnya</button>
              </div>
            </div>
            <div className="plan-ctrl">
              <span className="hint">Simpan</span>
              <div className="seg seg-sm" role="group" aria-label="Berlaku untuk">
                <button type="button" className={scope === "forever" ? "active" : ""} aria-pressed={scope === "forever"} onClick={() => setScope("forever")}>Tiap bulan</button>
                <button type="button" className={scope === "period" ? "active" : ""} aria-pressed={scope === "period"} onClick={() => setScope("period")}>Bulan ini saja</button>
              </div>
            </div>
            <span className="grow-space" />
            <div className="fmenus">
              <button
                type="button"
                className="fdrop"
                onClick={() => setConfirm("usual")}
                disabled={noUsual || fill.isPending}
                title={noUsual ? "Muncul setelah 1 periode lengkap" : "Isi pengeluaran dari rata-rata 3 periode"}
              >
                Isi rata-rata
              </button>
              <button type="button" className="fdrop" onClick={() => setConfirm("previous")} disabled={fill.isPending}>
                Salin lalu
              </button>
              <button type="button" className="fdrop" onClick={() => setCloseOpen(true)}>
                Tutup buku
              </button>
            </div>
          </div>
        </div>

        {/* Section 1: Pemasukan */}
        {incomeRows.length > 0 && (
          <>
            <div className="plan-sec-head">
              <h2 className="plan-sec-title">Pemasukan</h2>
              <span className="hint">Ketik angka di kolom Rencana, Enter untuk simpan</span>
            </div>
            <div className="table-box table-box-flow" aria-busy={stale}>
              <table className="dtable hist-table plan-table">
                <PlanCols />
                <thead>
                  <tr>
                    <th>Kategori</th>
                    <th className="num">Rencana (Rp)</th>
                    <th className="num">Masuk (Rp)</th>
                    <th aria-hidden="true" />
                    <th>Status</th>
                    <th aria-hidden="true" />
                  </tr>
                </thead>
                <tbody>
                  {incomeRows.map((r) => {
                    const tone = categoryTone(r.name, true, r.color);
                    const reached = r.plan > 0 && r.received >= r.plan;
                    return (
                      <tr key={r.category_id} className="static">
                        <td>
                          <div className="plan-cat">
                            <span className="cat-pill-ic" style={{ "--tile-bg": tone.bg, "--tile-fg": tone.fg } as React.CSSProperties}>
                              <Icon name={categoryIcon(catIcons.get(r.category_id), r.name)} size={13} />
                            </span>
                            <span className="cell-main">{r.name}</span>
                          </div>
                        </td>
                        <td className="num cell-edit">
                          <PlanCell
                            key={`${w.period}-inc-${r.category_id}-${r.plan}-${r.plan_source}`}
                            row={r}
                            onCommit={commit}
                          />
                          {r.plan_source === "override" && <span className="hint cell-sub">khusus bulan ini</span>}
                        </td>
                        <td className="num tabular inc">{rupiahPlain(r.received)}</td>
                        <td />
                        <td>
                          {r.plan === 0 ? (
                            <span className="hint">—</span>
                          ) : reached ? (
                            <span className="pill">Tercapai</span>
                          ) : (
                            <span className="pill pill-quiet">Berjalan</span>
                          )}
                        </td>
                        <td />
                      </tr>
                    );
                  })}
                  <tr className="static rowtotal">
                    <td className="cell-main">Total pemasukan</td>
                    <td className="num tabular">{rupiahPlain(incomeTotal.plan)}</td>
                    <td className="num tabular inc">{rupiahPlain(incomeTotal.received)}</td>
                    <td colSpan={3} />
                  </tr>
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Section 2: Pengeluaran */}
        <div className={"plan-sec-head" + (incomeRows.length > 0 ? " plan-sec-gap" : "")}>
          <h2 className="plan-sec-title">Pengeluaran</h2>
          <span className="hint">Rollover memindahkan sisa budget ke periode berikutnya</span>
        </div>

        {w.rows.length === 0 ? (
          <p className="hint pad-y">Belum ada kategori pengeluaran.</p>
        ) : (
          <div className="table-box table-box-flow" aria-busy={stale}>
            <table className="dtable hist-table plan-table">
              <PlanCols />
              <thead>
                <tr>
                  <th>Kategori</th>
                  <th className="num">Rencana (Rp)</th>
                  <th className="num">Terpakai (Rp)</th>
                  <th className="num">Sisa (Rp)</th>
                  <th>Status</th>
                  <th className="col-roll">Rollover</th>
                </tr>
              </thead>
              <tbody>
                {w.rows.map((r) => {
                  const tone = categoryTone(r.name, false, r.color);
                  return (
                    <tr key={r.category_id} className="static">
                      <td>
                        <div className="plan-cat">
                          <span className="cat-pill-ic" style={{ "--tile-bg": tone.bg, "--tile-fg": tone.fg } as React.CSSProperties}>
                            <Icon name={categoryIcon(catIcons.get(r.category_id), r.name)} size={13} />
                          </span>
                          <div>
                            <span className="cell-main">{r.name}</span>
                            {!noUsual && r.usual > 0 && (
                              <span className="hint cell-sub">Rata-rata {rupiahShort(r.usual)}</span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="num cell-edit">
                        <PlanCell
                          key={`${w.period}-${r.category_id}-${r.plan}-${r.plan_source}-${r.rollover_amount}`}
                          row={r}
                          onCommit={commit}
                        />
                        {r.rollover_amount > 0 && (
                          <span className="hint cell-sub">+ sisa {rupiahShort(r.rollover_amount)}</span>
                        )}
                        {r.plan_source === "override" && <span className="hint cell-sub">khusus bulan ini</span>}
                      </td>
                      <td className="num tabular">{rupiahPlain(r.spent)}</td>
                      <td className={"num tabular" + (r.left !== null && r.left < 0 ? " over-text" : "")}>
                        {r.left === null ? "—" : rupiahPlainSigned(r.left)}
                      </td>
                      <td>
                        {r.status === "none" ? (
                          <span className="hint">—</span>
                        ) : (
                          <span className={"pill" + (r.status === "warn" ? " pill-warn" : r.status === "over" ? " pill-over" : "")}>
                            {STATUS_LABEL[r.status]}
                          </span>
                        )}
                      </td>
                      <td className="col-roll">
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
                    </tr>
                  );
                })}

                {w.unbudgeted.spent > 0 && (
                  <tr className="static rowfoot">
                    <td className="cell-main">
                      Tanpa budget
                      <span className="hint cell-sub">Pengeluaran di kategori tanpa batas</span>
                    </td>
                    <td className="num">—</td>
                    <td className="num tabular">{rupiahPlain(w.unbudgeted.spent)}</td>
                    <td colSpan={3} />
                  </tr>
                )}

                <tr className="static rowtotal">
                  <td className="cell-main">Total pengeluaran</td>
                  <td className="num tabular">{rupiahPlain(w.total.plan)}</td>
                  <td className="num tabular">{rupiahPlain(w.total.spent)}</td>
                  <td className={"num tabular" + (w.total.left < 0 ? " over-text" : "")}>
                    {rupiahPlainSigned(w.total.left)}
                  </td>
                  <td colSpan={2} />
                </tr>
              </tbody>
            </table>
          </div>
        )}

        <CycleInline />
      </section>

      {closeOpen && <PlanCloseSheet onClose={() => setCloseOpen(false)} />}

      {confirm && (
        <ConfirmSheet
          title={confirm === "usual" ? "Isi semua dari rata-rata?" : "Salin semua dari periode lalu?"}
          message={
            (confirm === "usual"
              ? `Rencana semua kategori pengeluaran di ${w.label} ditimpa dengan rata-rata ${w.usual_periods} periode terakhir, `
              : `Rencana semua kategori pengeluaran di ${w.label} ditimpa dengan rencana periode lalu, `) +
            `${scopeText}. Kategori yang belum punya angka dilewati.`
          }
          confirmLabel="Timpa"
          onConfirm={() => fillAll(confirm)}
          onClose={() => setConfirm(null)}
        />
      )}
    </>
  );
}

/** Shared column widths so Pemasukan and Pengeluaran align vertically across every column. */
function PlanCols() {
  return (
    <colgroup>
      <col className="pcol-cat" />
      <col className="pcol-plan" />
      <col className="pcol-actual" />
      <col className="pcol-left" />
      <col className="pcol-status" />
      <col className="pcol-roll" />
    </colgroup>
  );
}

/** Editable plan cell: Enter or blur saves, Esc cancels, Tab moves to next row. */
function PlanCell({ row, onCommit }: { row: EditableRow; onCommit: (row: EditableRow, draft: string) => void }) {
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
          const cells = Array.from(e.currentTarget.closest(".histcard")?.querySelectorAll<HTMLInputElement>("input[data-plan-cell]") ?? []);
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

/** Compact one-line cycle start control at the bottom of the Budget card. */
function CycleInline() {
  const { data } = useCycle();
  const set = useSetCycle();
  const toast = useToast();
  const day = data?.cycle_start_day ?? 1;

  return (
    <div className="cycle-inline">
      <div className="cycle-inline-left">
        <label htmlFor="cycle-day" className="hint">Siklus budget mulai tiap tanggal</label>
        <select
          id="cycle-day"
          className="cycle-select"
          value={day}
          onChange={(e) =>
            set.mutate(Number(e.target.value), {
              onSuccess: () => toast({ message: "Siklus budget diperbarui" }),
            })
          }
          disabled={set.isPending}
        >
          <option value={1}>1 (bulan kalender)</option>
          {Array.from({ length: 27 }, (_, i) => i + 2).map((d) => (
            <option key={d} value={d}>Tanggal {d}</option>
          ))}
        </select>
      </div>
      {data && <span className="hint">Periode aktif: {shortDate(data.start)} – {shortDate(data.end)}</span>}
    </div>
  );
}
