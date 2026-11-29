import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useSearchParams } from "react-router-dom";
import { BulkBar } from "../components/BulkBar";
import { FilterBar, FilterBarCompact } from "../components/HistoryFilters";
import { useLayoutPanel } from "../components/Layout";
import { PageHead } from "../components/PageHead";
import { useToast } from "../components/Toast";
import { TxEditForm } from "../components/TxEditForm";
import { TxEditSheet } from "../components/TxEditSheet";
import { TxList } from "../components/TxList";
import { MAX_SELECT, TxTable } from "../components/TxTable";
import { downloadCsv } from "../lib/api";
import { isAdjustment } from "../lib/accounts";
import { rangeLabel, rupiah, rupiahSigned } from "../lib/format";
import { usePeriod } from "../lib/period";
import { useAccounts, useCategories, useTransactionPages } from "../lib/queries";
import {
  EMPTY_FILTER,
  clearNarrowing,
  filterToApi,
  filterToParams,
  hasActiveFilters,
  parseFilter,
  type HistoryFilter,
} from "../lib/txFilter";
import { useBulkTx } from "../lib/useBulkTx";
import { useMediaQuery } from "../lib/useMediaQuery";
import type { Transaction } from "../lib/types";

/**
 * Riwayat (pages.md 3.3): find and tidy up. The whole filter lives in the URL (lib/txFilter.ts),
 * so a link from Beranda, Analitik or Akun, a reload and a shared link all show the same rows.
 * From 1280 px it is a table with a side panel (the selected row's edit form, its receipt
 * photo and its kept versions) and multi-select; below that it is the day-grouped list, the
 * filters in a sheet, and a tap opens the edit sheet.
 * Every number in the result strip is the server's: the page does no money maths.
 */
export function History() {
  const { data: categories } = useCategories();
  const { data: accounts } = useAccounts();
  const [params, setParams] = useSearchParams();
  const panelEl = useLayoutPanel();
  const wide = useMediaQuery("(min-width: 1280px)");
  const { period } = usePeriod();
  const toast = useToast();
  const bulk = useBulkTx();

  const filter = useMemo(() => parseFilter(params), [params]);
  // replace, not push: tweaking a filter should not fill the Back button
  const change = useCallback(
    (patch: Partial<HistoryFilter>) =>
      setParams((old) => filterToParams({ ...parseFilter(old), ...patch }, old), { replace: true }),
    [setParams],
  );

  const apiFilter = useMemo(() => filterToApi(filter, period), [filter, period]);
  const list = useTransactionPages(apiFilter, filter.scope !== "period" || period !== undefined);
  const items = useMemo(() => (list.data?.pages ?? []).flatMap((p) => p.items), [list.data]);
  const first = list.data?.pages[0];

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [sheetTx, setSheetTx] = useState<Transaction | null>(null);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [bulkErr, setBulkErr] = useState("");

  // a different set of rows starts a fresh selection
  const filterKey = JSON.stringify(apiFilter);
  useEffect(() => {
    setChecked(new Set());
    setBulkErr("");
  }, [filterKey]);

  // Esc clears the selection (pages.md 8.6), unless a sheet is open: then Esc is for the sheet
  useEffect(() => {
    if (checked.size === 0) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector(".overlay")) setChecked(new Set());
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [checked.size]);

  const selected = items.find((t) => t.id === selectedId) ?? null;
  const rowsChecked = items.filter((t) => checked.has(t.id));

  function toggle(id: number) {
    setChecked((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id);
      else if (next.size < MAX_SELECT) next.add(id);
      return next;
    });
  }
  function toggleAll() {
    const loaded = items.slice(0, MAX_SELECT);
    setChecked((old) => (old.size >= loaded.length ? new Set() : new Set(loaded.map((t) => t.id))));
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setBulkErr("");
    try {
      await action();
      setChecked(new Set());
    } catch (e) {
      setBulkErr(e instanceof Error ? e.message : "Belum berhasil. Coba lagi ya.");
    } finally {
      setBusy(false);
    }
  }

  async function exportCsv() {
    try {
      await downloadCsv(apiFilter);
    } catch (e) {
      toast({ message: e instanceof Error ? e.message : "Belum bisa export. Coba lagi ya." });
    }
  }

  const range =
    filter.scope === "period"
      ? undefined
      : {
          text: filter.scope === "all" ? "Semua waktu" : rangeLabel(filter.from, filter.to),
          onReset: () => change({ scope: "period", from: "", to: "" }),
        };

  const narrowed = hasActiveFilters(filter);
  const loading = list.isLoading || (filter.scope === "period" && period === undefined);
  const empty = !loading && items.length === 0;

  const bar = { filter, categories: categories ?? [], accounts: accounts ?? [], onChange: change };

  return (
    <>
      <PageHead
        title="Riwayat"
        period
        range={range}
        strip
        right={<button className="btn btn-sm" onClick={exportCsv}>Export CSV</button>}
      />

      {wide ? <FilterBar {...bar} /> : <FilterBarCompact {...bar} />}

      {first && <ResultStrip data={first} filter={filter} onType={(type) => change({ type })} />}

      {wide && checked.size > 0 && (
        <BulkBar
          count={checked.size}
          categories={categories ?? []}
          accounts={accounts ?? []}
          busy={busy}
          error={bulkErr}
          hasAdjustment={rowsChecked.some(isAdjustment)}
          onCategory={(id) => run(() => bulk.setCategory(rowsChecked, id))}
          onAccount={(id) => run(() => bulk.setAccount(rowsChecked, id))}
          onDelete={() => run(() => bulk.remove(rowsChecked))}
          onCancel={() => setChecked(new Set())}
        />
      )}

      <div className="card histcard">
        {empty ? (
          <div className="empty-state">
            <p>Belum ada catatan di sini.</p>
            {narrowed ? (
              <button className="btn btn-primary" onClick={() => change(clearNarrowing(filter))}>Hapus filter</button>
            ) : (
              <Link className="btn btn-primary" to="/catat">Catat yang pertama</Link>
            )}
          </div>
        ) : wide ? (
          <TxTable
            items={items}
            selectedId={selectedId}
            checked={checked}
            sort={filter.sort}
            loading={loading}
            onSelect={(tx) => setSelectedId(tx.id)}
            onToggle={toggle}
            onToggleAll={toggleAll}
            onSort={(sort) => change({ sort })}
          />
        ) : (
          <TxList items={items} onSelect={setSheetTx} loading={loading} />
        )}
        {list.hasNextPage && (
          <button className="btn btn-block mt-3" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
            {list.isFetchingNextPage ? "Memuat…" : "Muat lebih"}
          </button>
        )}
        {list.isError && <div className="err mt-2">Belum bisa memuat riwayat. Coba lagi ya.</div>}
      </div>

      {wide && panelEl && createPortal(
        <section className="panel-section">
          <h2 className="card-title">{selected ? "Transaksi terpilih" : "Detail"}</h2>
          {selected ? (
            <div className="stack">
              <TxEditForm
                // new values from outside (a bulk change, a refetch) start the form over
                key={[selected.id, selected.amount, selected.category_id, selected.account_id, selected.description, selected.note, selected.occurred_at, selected.type].join("|")}
                tx={selected}
                onDone={() => {}}
              />
            </div>
          ) : (
            <p className="hint">Pilih satu baris di tabel untuk melihat, mengubah, atau menghapusnya. Foto struk dan riwayat perubahannya ada di sini juga.</p>
          )}
        </section>,
        panelEl,
      )}

      {!wide && sheetTx && <TxEditSheet tx={sheetTx} onClose={() => setSheetTx(null)} />}
    </>
  );
}

// "23 transaksi", "Masuk", "Keluar", "Selisih": four separate blocks in the text system of
// pages.md 8.1. The numbers are what the server summed over the whole filter. Masuk and Keluar
// are buttons that narrow the list to that type (and back).
function ResultStrip({
  data,
  filter,
  onType,
}: {
  data: { total: number; total_in: number; total_out: number; net: number };
  filter: HistoryFilter;
  onType: (type: HistoryFilter["type"]) => void;
}) {
  const net = data.net > 0 ? "+" + rupiah(data.net) : rupiahSigned(data.net);
  return (
    <div className="rstrip" aria-label="Hasil filter">
      <div className="stat">
        <span className="stat-label">Transaksi</span>
        <span className="stat-value row tabular">{data.total}</span>
      </div>
      <button
        type="button"
        className={"stat stat-btn" + (filter.type === "income" ? " on" : "")}
        aria-pressed={filter.type === "income"}
        onClick={() => onType(filter.type === "income" ? EMPTY_FILTER.type : "income")}
      >
        <span className="stat-label">Masuk</span>
        <span className="stat-value row income tabular">{rupiah(data.total_in)}</span>
      </button>
      <button
        type="button"
        className={"stat stat-btn" + (filter.type === "expense" ? " on" : "")}
        aria-pressed={filter.type === "expense"}
        onClick={() => onType(filter.type === "expense" ? EMPTY_FILTER.type : "expense")}
      >
        <span className="stat-label">Keluar</span>
        <span className="stat-value row tabular">{rupiah(data.total_out)}</span>
      </button>
      <div className="stat">
        <span className="stat-label">Selisih</span>
        <span className="stat-value row tabular">{net}</span>
      </div>
    </div>
  );
}
