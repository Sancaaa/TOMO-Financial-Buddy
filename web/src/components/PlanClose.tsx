import { useNavigate, useSearchParams } from "react-router-dom";
import { Icon } from "./Icon";
import { InsightList } from "./InsightList";
import { Tomato } from "./Tomato";
import { rupiah, rupiahDiff, rupiahPlain, shortDate } from "../lib/format";
import { incomeSourceNote } from "../lib/plan";
import { parsePeriod, shiftPeriod, usePeriod } from "../lib/period";
import { usePlanClose } from "../lib/queries";
import type { PeriodClose } from "../lib/types";

/**
 * Tutup buku (pages.md 6.7): a view of a finished period, nothing is locked or stored. By default
 * the last finished period; ‹ › step to earlier ones (`?tutup=YYYY-MM`). Plan against actual per
 * category, expected against actual income, what the goals asked and got. The highlights of 5.6
 * are not here yet (M19). "Susun periode berikutnya" opens the Budget tab on the period after
 * the one shown: that is never later than today's cycle, so the shared period can carry it.
 */
export function PlanClose() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { currentPeriod } = usePeriod();
  const chosen = parsePeriod(params.get("tutup"));
  const last = usePlanClose(); // the default; also tells how far › may go
  const sel = usePlanClose(chosen ?? undefined); // same query as `last` while nothing is chosen
  const c = sel.data;

  function go(label: string) {
    setParams(
      (old) => {
        const p = new URLSearchParams(old);
        if (last.data && label === last.data.period) p.delete("tutup");
        else p.set("tutup", label);
        return p;
      },
      { replace: true },
    );
  }

  function arrange(of: PeriodClose) {
    const next = shiftPeriod(of.period, 1);
    // today's cycle is the default period of the other pages, so it is left out of the URL
    navigate(`/rencana/budget${next === currentPeriod ? "" : `?periode=${next}`}`);
  }

  const canNext = c !== undefined && last.data !== undefined && c.period < last.data.period;

  return (
    <>
      <div className="toolbar">
        <div className="periodnav">
          <button type="button" className="icon-btn" onClick={() => c && go(shiftPeriod(c.period, -1))} disabled={!c} aria-label="Periode sebelumnya">
            <Icon name="chevron-left" size={20} />
          </button>
          <span className="periodnav-range">{c ? c.label : "Periode"}</span>
          <button type="button" className="icon-btn" onClick={() => c && go(shiftPeriod(c.period, 1))} disabled={!canNext} aria-label="Periode berikutnya">
            <Icon name="chevron-right" size={20} />
          </button>
        </div>
        <span className="grow-space" />
        {c && <button className="btn btn-primary btn-sm" onClick={() => arrange(c)}>Susun periode berikutnya</button>}
      </div>

      {sel.isError ? (
        <div className="card">
          <p className="muted">{sel.error instanceof Error ? sel.error.message : "Belum bisa menampilkan periode ini."}</p>
        </div>
      ) : !c ? (
        <div className="skeleton skeleton-md" aria-busy="true" aria-label="Memuat tutup buku" />
      ) : (
        <CloseView c={c} />
      )}
    </>
  );
}

function CloseView({ c }: { c: PeriodClose }) {
  const nothing = c.rows.length === 0 && c.income.actual === 0 && c.expense.actual === 0 && c.goals.length === 0;

  return (
    <>
      <div className="card closehero">
        <Tomato size={72} />
        <div className="stack-xs">
          <h2 className="card-title">Tutup buku {c.label}</h2>
          <p className="muted">
            {nothing
              ? "Periode ini tidak punya catatan. Tidak ada yang perlu ditutup."
              : "Ini rangkuman periode yang sudah selesai. Tidak ada yang dikunci, catatan lama tetap bisa kamu ubah."}
          </p>
          <span className="hint">{shortDate(c.start)} – {shortDate(c.end)}</span>
        </div>
      </div>

      {!nothing && (
        <>
          <div className="card-grid">
            <Figure label="Pemasukan yang diharapkan" value={rupiah(c.income.expected)} caption={incomeSourceNote(c.income.expected_source)} />
            <Figure label="Pemasukan yang masuk" value={rupiah(c.income.actual)} />
            <Figure label="Rencana pengeluaran" value={rupiah(c.expense.plan)} />
            <Figure label="Pengeluaran sebenarnya" value={rupiah(c.expense.actual)} />
          </div>

          {c.highlights && c.highlights.length > 0 && (
            <div className="card">
              <h2 className="card-title">Sorotan periode {c.label}</h2>
              <InsightList items={c.highlights} compact />
            </div>
          )}

          <div className="card">
            <h2 className="card-title">Rencana dan kenyataan per kategori</h2>
            <div className="table-box">
              <table className="dtable">
                <thead>
                  <tr>
                    <th>Kategori</th>
                    <th className="num">Rencana (Rp)</th>
                    <th className="num">Sebenarnya (Rp)</th>
                    <th className="num">Selisih (Rp)</th>
                  </tr>
                </thead>
                <tbody>
                  {c.rows.map((r) => (
                    <tr key={r.category_id} className="static">
                      <td className="cell-main">{r.name}</td>
                      <td className="num tabular">{r.plan === null ? "—" : rupiahPlain(r.plan)}</td>
                      <td className="num tabular">{rupiahPlain(r.actual)}</td>
                      {/* colour only where it is a real status: spending above the plan */}
                      <td className={"num tabular" + (r.diff !== null && r.diff < 0 ? " over-text" : "")}>{r.diff === null ? "—" : rupiahDiff(r.diff)}</td>
                    </tr>
                  ))}
                  <tr className="static rowfoot">
                    <td className="cell-main">Tanpa budget</td>
                    <td className="num">—</td>
                    <td className="num tabular">{rupiahPlain(c.unbudgeted_actual)}</td>
                    <td />
                  </tr>
                  <tr className="static rowtotal">
                    <td className="cell-main">Total</td>
                    <td className="num tabular">{rupiahPlain(c.expense.plan)}</td>
                    <td className="num tabular">{rupiahPlain(c.expense.actual)}</td>
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="hint mt-2">Selisih = rencana dikurangi yang sebenarnya; tanda minus berarti melewati rencana.</p>
          </div>

          {c.goals.length > 0 && (
            <div className="card">
              <h2 className="card-title">Target dan dana sisihan</h2>
              <div className="table-box">
                <table className="dtable">
                  <thead>
                    <tr>
                      <th>Nama</th>
                      <th className="num">Perlu per periode (Rp)</th>
                      <th className="num">Disetor di periode ini (Rp)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {c.goals.map((g) => (
                      <tr key={g.goal_id} className="static">
                        <td className="cell-main">
                          {g.name}
                          <span className="hint cell-sub">{g.kind === "sisihan" ? "Dana sisihan" : "Tabungan"}</span>
                        </td>
                        <td className="num tabular">{rupiahPlain(g.need)}</td>
                        <td className="num tabular">{rupiahPlain(g.deposited)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="hint mt-2">"Perlu" dihitung dari keadaan hari ini, karena jumlah tabungan saat itu tidak disimpan.</p>
            </div>
          )}
        </>
      )}
    </>
  );
}

function Figure({ label, value, caption }: { label: string; value: string; caption?: string }) {
  return (
    <div className="card card-s">
      <div className="stat">
        <div className="stat-label">{label}</div>
        <div className="stat-value mid">{value}</div>
        {caption && <div className="stat-caption">{caption}</div>}
      </div>
    </div>
  );
}

/**
 * The close as three sentences, for Rencana ringan. Each uses the server's numbers as they are;
 * the goal sentence counts goals (a count, not an amount).
 */
export function closeSentences(c: PeriodClose): string[] {
  const funded = c.goals.filter((g) => g.deposited > 0).length;
  return [
    `Rencana pengeluaran ${rupiah(c.expense.plan)}, yang terpakai ${rupiah(c.expense.actual)}.`,
    `Pemasukan yang diharapkan ${rupiah(c.income.expected)}, yang masuk ${rupiah(c.income.actual)}.`,
    c.goals.length === 0
      ? "Belum ada target atau dana sisihan di periode ini."
      : `${funded} dari ${c.goals.length} target dan dana sisihan mendapat setoran.`,
  ];
}
