import { useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "react-router-dom";
import { useLayoutPanel } from "../components/Layout";
import { TxList } from "../components/TxList";
import { TxEditSheet } from "../components/TxEditSheet";
import { PageHead } from "../components/PageHead";
import { downloadCsv } from "../lib/api";
import { periodLabel } from "../lib/format";
import { useCategories, useCycle, useSummary, useTransactions } from "../lib/queries";
import { useMediaQuery } from "../lib/useMediaQuery";
import type { Transaction } from "../lib/types";

/**
 * Riwayat: the list is the page; the filters live in the side panel on tablet and desktop
 * (DESIGN.md section 5) and in a card above the list on mobile, where a panel under the
 * list would hide them.
 */
export function History() {
  const { data: categories } = useCategories();
  const [params] = useSearchParams();
  const cycle = useCycle();
  const panelEl = useLayoutPanel();
  const mobile = useMediaQuery("(max-width: 767px)");
  // null = follow the cycle that holds today; "" = the user cleared it (all months).
  const [picked, setPicked] = useState<string | null>(params.get("month"));
  const month = picked ?? cycle.data?.current_period;
  const [categoryId, setCategoryId] = useState(params.get("category_id") ?? "");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(30);
  const [selected, setSelected] = useState<Transaction | null>(null);

  const list = useTransactions(
    {
      month: month || undefined,
      category_id: categoryId ? Number(categoryId) : undefined,
      q: q || undefined,
      limit,
    },
    month !== undefined,
  );
  const range = useSummary(month || undefined); // only for the dates of the cycle, shown below
  const cycleDay = cycle.data?.cycle_start_day ?? 1;

  const total = list.data?.total ?? 0;
  const items = list.data?.items ?? [];

  const filters = (
    <div className="stack">
      <div className="field">
        <label htmlFor="f-month">Bulan</label>
        <input id="f-month" type="month" value={month ?? ""} onChange={(e) => setPicked(e.target.value)} />
        {month && cycleDay !== 1 && range.data && (
          <span className="hint">Siklus {periodLabel(month, cycleDay, range.data)}</span>
        )}
      </div>
      <div className="field">
        <label htmlFor="f-cat">Kategori</label>
        <select id="f-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          <option value="">Semua</option>
          {(categories ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="f-q">Cari</label>
        <input id="f-q" placeholder="kata di deskripsi" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
    </div>
  );

  return (
    <>
      <PageHead
        title="Riwayat"
        right={<button className="btn btn-sm" onClick={() => downloadCsv(month || undefined)}>Export CSV</button>}
      />

      {mobile && <div className="card">{filters}</div>}

      <div className="card">
        <div className="card-head">
          <h2 className="card-title">{total} catatan</h2>
        </div>
        <TxList items={items} onSelect={setSelected} loading={list.isLoading} />
        {items.length < total && (
          <button className="btn btn-block mt-3" onClick={() => setLimit((l) => l + 30)}>
            Muat lebih
          </button>
        )}
      </div>

      {!mobile && panelEl && createPortal(
        <section className="panel-section">
          <h2 className="card-title">Filter</h2>
          {filters}
        </section>,
        panelEl,
      )}

      {selected && <TxEditSheet tx={selected} onClose={() => setSelected(null)} />}
    </>
  );
}
