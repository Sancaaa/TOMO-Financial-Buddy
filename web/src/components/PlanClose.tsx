import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "./Icon";
import { InsightList } from "./InsightList";
import { Sheet } from "./Sheet";
import { Tomato } from "./Tomato";
import { rupiah, rupiahDiff, rupiahPlain, shortDate } from "../lib/format";
import { shiftPeriod, usePeriod } from "../lib/period";
import { usePlanClose } from "../lib/queries";
import type { PeriodClose } from "../lib/types";

/**
 * Tutup buku sheet (pages.md 6.7): read-only review of a finished period opened on demand from
 * Budget (or via notification link `/rencana/tutup-buku`), instead of occupying a permanent tab.
 */
export function PlanCloseSheet({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const { currentPeriod } = usePeriod();
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const last = usePlanClose();
  const sel = usePlanClose(chosen);
  const c = sel.data;

  const canNext = c !== undefined && last.data !== undefined && c.period < last.data.period;

  function arrange(of: PeriodClose) {
    const next = shiftPeriod(of.period, 1);
    onClose();
    navigate(`/rencana/budget${next === currentPeriod ? "" : `?periode=${next}`}`);
  }

  return (
    <Sheet title={c ? `Tutup buku ${c.label}` : "Tutup buku"} onClose={onClose}>
      <div className="between">
        <div className="periodnav">
          <button
            type="button"
            className="icon-btn"
            onClick={() => c && setChosen(shiftPeriod(c.period, -1))}
            disabled={!c}
            aria-label="Periode sebelumnya"
          >
            <Icon name="chevron-left" size={18} />
          </button>
          <span className="periodnav-range">{c ? `${shortDate(c.start)} – ${shortDate(c.end)}` : "Periode"}</span>
          <button
            type="button"
            className="icon-btn"
            onClick={() => c && setChosen(shiftPeriod(c.period, 1))}
            disabled={!canNext}
            aria-label="Periode berikutnya"
          >
            <Icon name="chevron-right" size={18} />
          </button>
        </div>
        {c && (
          <button type="button" className="btn btn-primary btn-sm" onClick={() => arrange(c)}>
            Susun periode berikutnya
          </button>
        )}
      </div>

      {sel.isError ? (
        <p className="muted">{sel.error instanceof Error ? sel.error.message : "Belum bisa menampilkan periode ini."}</p>
      ) : !c ? (
        <div className="skeleton skeleton-md" aria-busy="true" aria-label="Memuat tutup buku" />
      ) : (
        <CloseBody c={c} />
      )}
    </Sheet>
  );
}

function CloseBody({ c }: { c: PeriodClose }) {
  const nothing = c.rows.length === 0 && c.income.actual === 0 && c.expense.actual === 0;
  if (nothing) {
    return (
      <div className="empty-state">
        <Tomato size={72} />
        <p>Periode ini tidak punya catatan. Tidak ada yang perlu ditutup.</p>
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="close-kpis">
        <div className="stat">
          <span className="stat-label">Pemasukan masuk</span>
          <span className="stat-value row income tabular">{rupiah(c.income.actual)}</span>
          <span className="hint">Rencana {rupiah(c.income.expected)}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Pengeluaran</span>
          <span className="stat-value row tabular">{rupiah(c.expense.actual)}</span>
          <span className="hint">Rencana {rupiah(c.expense.plan)}</span>
        </div>
      </div>

      {c.highlights && c.highlights.length > 0 && (
        <div className="stack-xs">
          <span className="field-label">Sorotan {c.label}</span>
          <InsightList items={c.highlights} compact />
        </div>
      )}

      <div className="table-box table-box-flow">
        <table className="dtable hist-table">
          <thead>
            <tr>
              <th>Kategori</th>
              <th className="num">Rencana</th>
              <th className="num">Aktual</th>
              <th className="num">Selisih</th>
            </tr>
          </thead>
          <tbody>
            {c.rows.map((r) => (
              <tr key={r.category_id} className="static">
                <td className="cell-main">{r.name}</td>
                <td className="num tabular">{r.plan === null ? "—" : rupiahPlain(r.plan)}</td>
                <td className="num tabular">{rupiahPlain(r.actual)}</td>
                <td className={"num tabular" + (r.diff !== null && r.diff < 0 ? " over-text" : "")}>
                  {r.diff === null ? "—" : rupiahDiff(r.diff)}
                </td>
              </tr>
            ))}
            {c.unbudgeted_actual > 0 && (
              <tr className="static rowfoot">
                <td className="cell-main">Tanpa budget</td>
                <td className="num">—</td>
                <td className="num tabular">{rupiahPlain(c.unbudgeted_actual)}</td>
                <td />
              </tr>
            )}
            <tr className="static rowtotal">
              <td className="cell-main">Total</td>
              <td className="num tabular">{rupiahPlain(c.expense.plan)}</td>
              <td className="num tabular">{rupiahPlain(c.expense.actual)}</td>
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      <p className="hint">Catatan lama tidak dikunci dan tetap bisa diubah kapan saja.</p>
    </div>
  );
}
