import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Icon, type IconName } from "./Icon";
import { TxEditSheet } from "./TxEditSheet";
import { TxList } from "./TxList";
import { rupiah, shortDate } from "../lib/format";
import { usePeriod } from "../lib/period";
import { useGoals, useRecurring, useTransactions } from "../lib/queries";
import type { Transaction } from "../lib/types";

interface Upcoming {
  key: string;
  date: string; // YYYY-MM-DD, the server's own date
  title: string;
  sub: string;
  icon: IconName;
}

/**
 * The right panel of Beranda (DESIGN.md section 5): "Terbaru" and "Mendatang".
 * Rendered into the shell's panel column; on tablet the shell puts it under the content in
 * two columns. "Mendatang" is the next recurring transactions and the saving goals that have
 * a target date, soonest first. Dates come from the server; nothing is calculated here.
 */
export function HomePanel() {
  const navigate = useNavigate();
  const { period: month } = usePeriod();
  const recent = useTransactions({ month, limit: 8 }, month !== undefined);
  const recurring = useRecurring();
  const goals = useGoals();
  const [selected, setSelected] = useState<Transaction | null>(null);

  const upcoming: Upcoming[] = [
    ...(recurring.data ?? [])
      .filter((r) => r.active)
      .map((r) => ({
        key: "r" + r.id,
        date: r.next_run,
        title: r.description || "Transaksi berulang",
        sub: rupiah(r.amount),
        icon: "refresh" as IconName,
      })),
    ...(goals.data ?? [])
      .filter((g) => g.target_date && !g.achieved)
      .map((g) => ({
        key: "g" + g.id,
        date: g.target_date as string,
        title: g.name,
        sub: "Target " + rupiah(g.target_amount),
        icon: "target" as IconName,
      })),
  ]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 5);

  return (
    <>
      <section className="panel-section">
        <div className="between">
          <h2 className="card-title">Terbaru</h2>
          <button className="btn btn-sm" onClick={() => navigate("/riwayat")}>Semua</button>
        </div>
        <TxList items={recent.data?.items ?? []} onSelect={setSelected} loading={recent.isLoading} />
      </section>

      <section className="panel-section">
        <h2 className="card-title">Mendatang</h2>
        {upcoming.length === 0 ? (
          <p className="hint">
            Belum ada tagihan berulang atau target bertanggal. Atur di <Link to="/rencana/tagihan">Rencana</Link>.
          </p>
        ) : (
          <div className="txlist">
            {upcoming.map((u) => (
              <div key={u.key} className="tx">
                <span className="cat-badge neutral">
                  <Icon name={u.icon} size={20} />
                </span>
                <span className="body">
                  <span className="desc">{u.title}</span>
                  <span className="meta">{u.sub}</span>
                </span>
                <span className="amt">{shortDate(u.date)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {selected && <TxEditSheet tx={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
