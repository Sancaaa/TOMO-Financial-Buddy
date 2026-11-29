import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./Icon";
import { Sheet } from "./Sheet";
import { rupiah } from "../lib/format";
import {
  SOURCES,
  clearNarrowing,
  hasActiveFilters,
  type HistoryFilter,
  type TxTypeFilter,
} from "../lib/txFilter";
import type { Account, Category } from "../lib/types";

type Change = (patch: Partial<HistoryFilter>) => void;

const TYPES: { value: TxTypeFilter; label: string }[] = [
  { value: "", label: "Semua" },
  { value: "expense", label: "Pengeluaran" },
  { value: "income", label: "Pemasukan" },
  { value: "transfer", label: "Transfer" },
];

const toggle = <T,>(list: T[], item: T): T[] => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

// --- pieces ---------------------------------------------------------------

/** Type chips: Semua / Pengeluaran / Pemasukan / Transfer. */
function TypeChips({ filter, onChange }: { filter: HistoryFilter; onChange: Change }) {
  return (
    <div className="chips" role="group" aria-label="Jenis transaksi">
      {TYPES.map((t) => (
        <button
          key={t.value}
          type="button"
          className={"chip fchip" + (filter.type === t.value ? " active" : "")}
          aria-pressed={filter.type === t.value}
          onClick={() => onChange({ type: t.value })}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/**
 * The search box. It keeps its own text and sends it to the URL after a short pause, so the
 * list is not asked again for every letter; when the URL changes from outside ("Hapus filter")
 * the text follows.
 */
function SearchBox({ value, onCommit }: { value: string; onCommit: (q: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  useEffect(() => {
    if (text.trim() === value) return;
    const t = setTimeout(() => onCommit(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text, value, onCommit]);
  return (
    <div className="field fsearch">
      <label className="sr-only" htmlFor="f-q">Cari transaksi</label>
      <input
        id="f-q"
        type="search"
        maxLength={100}
        placeholder="Cari di deskripsi atau catatan"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
    </div>
  );
}

function Checks<T extends number | string>({
  options,
  selected,
  onToggle,
  label,
}: {
  options: { value: T; label: string }[];
  selected: T[];
  onToggle: (v: T) => void;
  label: string;
}) {
  return (
    <div className="checks" role="group" aria-label={label}>
      {options.map((o) => (
        <label key={o.value} className="check">
          <input type="checkbox" checked={selected.includes(o.value)} onChange={() => onToggle(o.value)} />
          {o.label}
        </label>
      ))}
    </div>
  );
}

function DateFields({ filter, onChange }: { filter: HistoryFilter; onChange: Change }) {
  const range = filter.scope === "range";
  const set = (from: string, to: string) =>
    // both ends empty is the shared period again, not an open range
    onChange(from || to ? { scope: "range", from, to } : { scope: "period", from: "", to: "" });
  return (
    <div className="stack-xs">
      <div className="row">
        <div className="field">
          <label htmlFor="f-from">Dari tanggal</label>
          <input id="f-from" type="date" value={range ? filter.from : ""} onChange={(e) => set(e.target.value, range ? filter.to : "")} />
        </div>
        <div className="field">
          <label htmlFor="f-to">Sampai tanggal</label>
          <input id="f-to" type="date" value={range ? filter.to : ""} onChange={(e) => set(range ? filter.from : "", e.target.value)} />
        </div>
      </div>
      <button
        type="button"
        className={"btn btn-sm self-start" + (filter.scope === "all" ? " btn-on" : "")}
        onClick={() => onChange({ scope: "all", from: "", to: "" })}
      >
        Semua waktu
      </button>
    </div>
  );
}

// Typed amounts are committed on Enter or when leaving the box, not on every digit.
function AmountFields({ filter, onChange }: { filter: HistoryFilter; onChange: Change }) {
  const [min, setMin] = useState(filter.min === null ? "" : String(filter.min));
  const [max, setMax] = useState(filter.max === null ? "" : String(filter.max));
  useEffect(() => setMin(filter.min === null ? "" : String(filter.min)), [filter.min]);
  useEffect(() => setMax(filter.max === null ? "" : String(filter.max)), [filter.max]);
  const commit = () => {
    // 0 and empty both mean "no limit"; the URL parser enforces the real bounds
    const lo = min ? Number(min) : null;
    const hi = max ? Number(max) : null;
    onChange({ min: lo && lo > 0 ? lo : null, max: hi && hi > 0 ? hi : null });
  };
  const key = (e: React.KeyboardEvent) => e.key === "Enter" && commit();
  return (
    <div className="row">
      <div className="field">
        <label htmlFor="f-min">Nominal dari (Rp)</label>
        <input id="f-min" inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ""))} onBlur={commit} onKeyDown={key} />
      </div>
      <div className="field">
        <label htmlFor="f-max">Sampai (Rp)</label>
        <input id="f-max" inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value.replace(/\D/g, ""))} onBlur={commit} onKeyDown={key} />
      </div>
    </div>
  );
}

/** A filter chip that opens a small panel under it; closes on a click outside or Esc. */
function FilterMenu({ label, count, children }: { label: string; count: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div className="fmenu" ref={ref}>
      <button
        type="button"
        className={"chip fchip" + (count > 0 ? " active" : "")}
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((o) => !o)}
      >
        {label}{count > 0 ? ` (${count})` : ""}
      </button>
      {open && <div className="fmenu-pop">{children}</div>}
    </div>
  );
}

// --- active filters as removable chips ----------------------------------------

function amountText(f: HistoryFilter): string | null {
  if (f.min !== null && f.max !== null) return `${rupiah(f.min)} – ${rupiah(f.max)}`;
  if (f.min !== null) return `Mulai ${rupiah(f.min)}`;
  if (f.max !== null) return `Sampai ${rupiah(f.max)}`;
  return null;
}

function ActiveChips({
  filter, categories, accounts, onChange,
}: { filter: HistoryFilter; categories: Category[]; accounts: Account[]; onChange: Change }) {
  const chips: { key: string; text: string; remove: () => void }[] = [];
  for (const id of filter.categoryIds) {
    chips.push({
      key: `c${id}`,
      text: categories.find((c) => c.id === id)?.name ?? "Kategori",
      remove: () => onChange({ categoryIds: filter.categoryIds.filter((x) => x !== id) }),
    });
  }
  for (const id of filter.accountIds) {
    chips.push({
      key: `a${id}`,
      text: accounts.find((a) => a.id === id)?.name ?? "Akun",
      remove: () => onChange({ accountIds: filter.accountIds.filter((x) => x !== id) }),
    });
  }
  for (const k of filter.sources) {
    chips.push({
      key: `s${k}`,
      text: `Sumber: ${SOURCES.find((s) => s.key === k)?.label ?? k}`,
      remove: () => onChange({ sources: filter.sources.filter((x) => x !== k) }),
    });
  }
  const amt = amountText(filter);
  if (amt) chips.push({ key: "amt", text: amt, remove: () => onChange({ min: null, max: null }) });
  if (filter.q) chips.push({ key: "q", text: `“${filter.q}”`, remove: () => onChange({ q: "" }) });

  const clearable = hasActiveFilters(filter);
  if (chips.length === 0 && !clearable) return null;
  return (
    <div className="chips fchips" aria-label="Filter yang aktif">
      {chips.map((c) => (
        <button key={c.key} type="button" className="chip fchip active removable" onClick={c.remove} aria-label={`Hapus filter ${c.text}`}>
          {c.text} <Icon name="close" size={12} />
        </button>
      ))}
      {clearable && (
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => onChange(clearNarrowing(filter))}>
          Hapus filter
        </button>
      )}
    </div>
  );
}

// --- the two bars -----------------------------------------------------------

interface Props {
  filter: HistoryFilter;
  categories: Category[];
  accounts: Account[];
  /** replace the whole filter in the URL */
  onChange: Change;
}

/** Desktop: type chips and search on top, a menu per kind of filter, active ones as chips. */
export function FilterBar({ filter, categories, accounts, onChange }: Props) {
  const catOptions = categories.map((c) => ({ value: c.id, label: c.name }));
  const accOptions = accounts.map((a) => ({ value: a.id, label: a.name }));
  const srcOptions = SOURCES.map((s) => ({ value: s.key as string, label: s.label }));
  return (
    <div className="fbar">
      <div className="fbar-row">
        <TypeChips filter={filter} onChange={onChange} />
        <SearchBox value={filter.q} onCommit={(q) => onChange({ q })} />
      </div>
      <div className="fbar-row">
        <FilterMenu label="Kategori" count={filter.categoryIds.length}>
          <Checks label="Kategori" options={catOptions} selected={filter.categoryIds} onToggle={(v) => onChange({ categoryIds: toggle(filter.categoryIds, v) })} />
        </FilterMenu>
        <FilterMenu label="Akun" count={filter.accountIds.length}>
          <Checks label="Akun" options={accOptions} selected={filter.accountIds} onToggle={(v) => onChange({ accountIds: toggle(filter.accountIds, v) })} />
        </FilterMenu>
        <FilterMenu label="Tanggal" count={filter.scope === "period" ? 0 : 1}>
          <DateFields filter={filter} onChange={onChange} />
        </FilterMenu>
        <FilterMenu label="Nominal" count={filter.min !== null || filter.max !== null ? 1 : 0}>
          <AmountFields filter={filter} onChange={onChange} />
        </FilterMenu>
        <FilterMenu label="Sumber" count={filter.sources.length}>
          <Checks label="Sumber" options={srcOptions} selected={filter.sources} onToggle={(v) => onChange({ sources: toggle(filter.sources, v) })} />
        </FilterMenu>
      </div>
      <ActiveChips filter={filter} categories={categories} accounts={accounts} onChange={onChange} />
    </div>
  );
}

/** Mobile and tablet: search and type chips stay on top, the rest is in a sheet ("Filter"). */
export function FilterBarCompact({ filter, categories, accounts, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const catOptions = categories.map((c) => ({ value: c.id, label: c.name }));
  const accOptions = accounts.map((a) => ({ value: a.id, label: a.name }));
  const srcOptions = SOURCES.map((s) => ({ value: s.key as string, label: s.label }));
  // a count of filters, not of money
  const inSheet =
    filter.categoryIds.length + filter.accountIds.length + filter.sources.length +
    (filter.min !== null || filter.max !== null ? 1 : 0) + (filter.scope === "period" ? 0 : 1);
  return (
    <div className="fbar">
      <div className="fbar-row">
        <SearchBox value={filter.q} onCommit={(q) => onChange({ q })} />
        <button type="button" className={"btn" + (inSheet > 0 ? " btn-on" : "")} onClick={() => setOpen(true)}>
          Filter{inSheet > 0 ? ` (${inSheet})` : ""}
        </button>
      </div>
      <div className="fscroll"><TypeChips filter={filter} onChange={onChange} /></div>
      <ActiveChips filter={filter} categories={categories} accounts={accounts} onChange={onChange} />
      {open && (
        <Sheet title="Filter" onClose={() => setOpen(false)}>
          <div className="field"><label>Kategori</label>
            <Checks label="Kategori" options={catOptions} selected={filter.categoryIds} onToggle={(v) => onChange({ categoryIds: toggle(filter.categoryIds, v) })} />
          </div>
          <div className="field"><label>Akun</label>
            <Checks label="Akun" options={accOptions} selected={filter.accountIds} onToggle={(v) => onChange({ accountIds: toggle(filter.accountIds, v) })} />
          </div>
          <DateFields filter={filter} onChange={onChange} />
          <AmountFields filter={filter} onChange={onChange} />
          <div className="field"><label>Sumber</label>
            <Checks label="Sumber" options={srcOptions} selected={filter.sources} onToggle={(v) => onChange({ sources: toggle(filter.sources, v) })} />
          </div>
          <div className="row">
            <button type="button" className="btn" onClick={() => onChange(clearNarrowing(filter))}>Hapus filter</button>
            <button type="button" className="btn btn-primary" onClick={() => setOpen(false)}>Selesai</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
