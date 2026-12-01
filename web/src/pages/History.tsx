import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { BulkBar } from "../components/BulkBar";
import { FilterBar, FilterBarCompact } from "../components/HistoryFilters";
import { Icon } from "../components/Icon";
import { PageHead } from "../components/PageHead";
import { useToast } from "../components/Toast";
import { Tomato } from "../components/Tomato";
import { TxEditForm } from "../components/TxEditForm";
import { TxEditSheet } from "../components/TxEditSheet";
import { TxList } from "../components/TxList";
import { MAX_SELECT, TxTable } from "../components/TxTable";
import { downloadCsv } from "../lib/api";
import { accountSlots, isAdjustment } from "../lib/accounts";
import { dateTimeLabel, rangeLabel, rupiah, rupiahSigned } from "../lib/format";
import { usePeriod } from "../lib/period";
import { useAccountsAll, useCategories, useTransactions } from "../lib/queries";
import {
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

const PAGE_SIZE = 25;

/** Compact page numbers with ellipsis, e.g. [1, "…", 4, 5, 6, "…", 12]. */
function pageNumbers(current: number, total: number): (number | "…")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const out: (number | "…")[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) out.push("…");
  for (let p = start; p <= end; p++) out.push(p);
  if (end < total - 1) out.push("…");
  out.push(total);
  return out;
}

/**
 * Riwayat (pages.md 3.3): clear three-tier hierarchy:
 *   1. Header (Riwayat + PeriodNav + Export CSV)
 *   2. Summary KPI bar (Masuk · Keluar · Selisih · Transaksi — all server-computed)
 *   3. Unified ledger card (toolbar + 5-column table / mobile day-grouped list + pagination)
 *      with a contextual sticky detail card on desktop that fits in 100vh.
 */
export function History() {
  const { data: categories } = useCategories();
  const { data: accounts } = useAccountsAll();
  const [params, setParams] = useSearchParams();
  const wide = useMediaQuery("(min-width: 1280px)");
  const { period } = usePeriod();
  const toast = useToast();
  const bulk = useBulkTx();
  const searchRef = useRef<HTMLInputElement>(null);

  const filter = useMemo(() => parseFilter(params), [params]);
  const change = useCallback(
    (patch: Partial<HistoryFilter>) =>
      setParams((old) => filterToParams({ ...parseFilter(old), ...patch }, old), { replace: true }),
    [setParams],
  );

  const apiFilter = useMemo(() => filterToApi(filter, period), [filter, period]);
  const filterKey = JSON.stringify(apiFilter);
  const [page, setPage] = useState(1);

  const pagedFilter = useMemo(
    () => ({ ...apiFilter, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
    [apiFilter, page],
  );
  const list = useTransactions(pagedFilter, filter.scope !== "period" || period !== undefined);
  const items = list.data?.items ?? [];
  const total = list.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const slots = useMemo(() => accountSlots((accounts ?? []).map((a) => a.id)), [accounts]);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [sheetTx, setSheetTx] = useState<Transaction | null>(null);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [bulkErr, setBulkErr] = useState("");

  useEffect(() => {
    setPage(1);
    setChecked(new Set());
    setBulkErr("");
  }, [filterKey]);

  useEffect(() => {
    setChecked(new Set());
    setBulkErr("");
  }, [page]);

  // If deleting rows shrinks totalPages below the current page, step back cleanly.
  useEffect(() => {
    if (!list.isFetching && page > totalPages) setPage(totalPages);
  }, [list.isFetching, page, totalPages]);

  function goPage(next: number) {
    const clamped = Math.min(Math.max(1, next), totalPages);
    if (clamped === page) return;
    setPage(clamped);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // "/" focuses search; Esc clears multi-select or closes the detail card
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector(".overlay")) return;
      const el = e.target as HTMLElement | null;
      const typing = el?.tagName === "INPUT" || el?.tagName === "TEXTAREA" || el?.tagName === "SELECT" || el?.isContentEditable;
      if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (e.key === "Escape") {
        if (checked.size > 0) setChecked(new Set());
        else if (selectedId !== null) setSelectedId(null);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [checked.size, selectedId]);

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

  const bar = {
    filter,
    categories: categories ?? [],
    accounts: accounts ?? [],
    accountSlots: slots,
    searchRef,
    onChange: change,
  };

  return (
    <>
      <PageHead
        title="Riwayat"
        period
        periodAlign="right"
        range={range}
        right={
          <button className="btn btn-sm" onClick={exportCsv}>
            <Icon name="download" size={16} />
            <span>Export CSV</span>
          </button>
        }
      />

      {list.data && <ResultStrip data={list.data} />}

      <div className={"hist-split" + (wide && selected ? " has-detail" : "")}>
        <section className="card histcard" aria-label="Daftar transaksi">
          {wide ? <FilterBar {...bar} /> : <FilterBarCompact {...bar} />}

          {wide && checked.size > 0 && (
            <BulkBar
              count={checked.size}
              categories={categories ?? []}
              accounts={accounts ?? []}
              accountSlots={slots}
              busy={busy}
              error={bulkErr}
              hasAdjustment={rowsChecked.some(isAdjustment)}
              hasTransfer={rowsChecked.some((t) => t.type === "transfer")}
              selectedTypes={new Set(rowsChecked.map((t) => t.type))}
              onCategory={(id) => run(() => bulk.setCategory(rowsChecked, id))}
              onAccount={(id) => run(() => bulk.setAccount(rowsChecked, id))}
              onDelete={() => run(() => bulk.remove(rowsChecked))}
              onCancel={() => setChecked(new Set())}
            />
          )}

          {empty ? (
            <div className="empty-state">
              <Tomato size={96} />
              <p>{narrowed ? "Belum ada catatan yang cocok dengan filter ini." : "Belum ada catatan di periode ini."}</p>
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
              accountSlots={slots}
              onSelect={(tx) => setSelectedId((cur) => (cur === tx.id ? null : tx.id))}
              onToggle={toggle}
              onToggleAll={toggleAll}
              onSort={(sort) => change({ sort })}
            />
          ) : (
            <TxList items={items} onSelect={setSheetTx} loading={loading} showAccount accountSlots={slots} />
          )}

          {total > 0 && items.length > 0 && (
            <div className="hist-foot">
              <span className="hint tabular">
                Menampilkan {(page - 1) * PAGE_SIZE + 1}–{Math.min(total, (page - 1) * PAGE_SIZE + items.length)} dari {total} transaksi
              </span>
              {totalPages > 1 && (
                <nav className="pager" aria-label="Halaman riwayat">
                  <button
                    type="button"
                    className="pager-btn"
                    aria-label="Halaman sebelumnya"
                    disabled={page <= 1}
                    onClick={() => goPage(page - 1)}
                  >
                    <Icon name="chevron-left" size={16} />
                  </button>
                  {pageNumbers(page, totalPages).map((n, i) =>
                    n === "…" ? (
                      <span key={`e${i}`} className="pager-gap" aria-hidden="true">…</span>
                    ) : (
                      <button
                        key={n}
                        type="button"
                        className={"pager-btn tabular" + (n === page ? " active" : "")}
                        aria-current={n === page ? "page" : undefined}
                        onClick={() => goPage(n)}
                      >
                        {n}
                      </button>
                    ),
                  )}
                  <button
                    type="button"
                    className="pager-btn"
                    aria-label="Halaman berikutnya"
                    disabled={page >= totalPages}
                    onClick={() => goPage(page + 1)}
                  >
                    <Icon name="chevron-right" size={16} />
                  </button>
                </nav>
              )}
            </div>
          )}
          {list.isError && <div className="err mt-2">Belum bisa memuat riwayat. Coba lagi ya.</div>}
        </section>

        {wide && selected && (
          <aside className="card hist-detail" aria-label="Detail transaksi">
            <div className="hist-detail-head">
              <div>
                <h2 className="card-title">Detail transaksi</h2>
                <span className="hint">{dateTimeLabel(selected.occurred_at)}</span>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Tutup detail"
                onClick={() => setSelectedId(null)}
              >
                <Icon name="close" size={18} />
              </button>
            </div>
            <TxEditForm
              key={[selected.id, selected.amount, selected.category_id, selected.account_id, selected.dest_account_id, selected.description, selected.note, selected.occurred_at, selected.type].join("|")}
              tx={selected}
              onDone={(reason) => {
                if (reason === "delete") setSelectedId(null);
              }}
            />
          </aside>
        )}
      </div>

      {!wide && sheetTx && <TxEditSheet tx={sheetTx} onClose={() => setSheetTx(null)} />}
    </>
  );
}

/** Pure KPI overview bar: clear primary money figures separated by hairlines, count subordinate. */
function ResultStrip({
  data,
}: {
  data: { total: number; total_in: number; total_out: number; net: number };
}) {
  const net = data.net > 0 ? "+" + rupiah(data.net) : rupiahSigned(data.net);
  return (
    <div className="rstrip" aria-label="Ringkasan hasil filter">
      <div className="stat rstrip-cell">
        <span className="stat-label">Pemasukan</span>
        <span className="stat-value mid income tabular">
          {data.total_in > 0 ? `+${rupiah(data.total_in)}` : rupiah(0)}
        </span>
      </div>
      <div className="stat rstrip-cell">
        <span className="stat-label">Pengeluaran</span>
        <span className="stat-value mid tabular">{rupiah(data.total_out)}</span>
      </div>
      <div className="stat rstrip-cell">
        <span className="stat-label">Selisih</span>
        <span className={"stat-value mid tabular" + (data.net < 0 ? " neg" : data.net > 0 ? " income" : "")}>
          {net}
        </span>
      </div>
      <div className="stat rstrip-cell rstrip-count">
        <span className="stat-label">Transaksi</span>
        <span className="stat-value row tabular">{data.total}</span>
      </div>
    </div>
  );
}
