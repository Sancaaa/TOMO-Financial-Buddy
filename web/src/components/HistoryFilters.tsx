import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Icon } from "./Icon";
import { Sheet } from "./Sheet";
import { rangeLabel, rupiah } from "../lib/format";
import {
  clearNarrowing,
  hasActiveFilters,
  type HistoryFilter,
  type TxSort,
  type TxTypeFilter,
} from "../lib/txFilter";
import type { Account, Category } from "../lib/types";

type Change = (patch: Partial<HistoryFilter>) => void;

const TYPES: { value: TxTypeFilter; label: string }[] = [
  { value: "", label: "Semua" },
  { value: "expense", label: "Keluar" },
  { value: "income", label: "Masuk" },
  { value: "transfer", label: "Transfer" },
];

const SORT_OPTIONS: { value: TxSort; label: string }[] = [
  { value: "date_desc", label: "Terbaru" },
  { value: "date_asc", label: "Terlama" },
  { value: "amount_desc", label: "Terbesar" },
  { value: "amount_asc", label: "Terkecil" },
];

const toggle = <T,>(list: T[], item: T): T[] =>
  list.includes(item) ? list.filter((x) => x !== item) : [...list, item];

// --- shared filter controls -------------------------------------------------

/** Single segmented switcher instead of four separate pill bubbles. */
function TypeSwitch({ filter, onChange }: { filter: HistoryFilter; onChange: Change }) {
  return (
    <div className="seg seg-sm ftype" role="group" aria-label="Jenis transaksi">
      {TYPES.map((t) => (
        <button
          key={t.value}
          type="button"
          className={filter.type === t.value ? "active" : ""}
          aria-pressed={filter.type === t.value}
          onClick={() => onChange({ type: t.value })}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Debounced search box; syncs when cleared from outside. */
function SearchBox({
  value,
  onCommit,
  inputRef,
  placeholder,
}: {
  value: string;
  onCommit: (q: string) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  placeholder: string;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  useEffect(() => {
    if (text.trim() === value) return;
    const t = setTimeout(() => onCommit(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text, value, onCommit]);
  return (
    <div className="fsearch">
      <label className="sr-only" htmlFor="f-q">Cari transaksi</label>
      <Icon name="search" size={15} className="fsearch-ic" />
      <input
        ref={inputRef}
        id="f-q"
        type="search"
        maxLength={100}
        placeholder={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
    </div>
  );
}

function CategoryChecks({
  categories,
  typeFilter,
  selected,
  onToggle,
}: {
  categories: Category[];
  typeFilter: TxTypeFilter;
  selected: number[];
  onToggle: (id: number) => void;
}) {
  const groups = [
    { show: typeFilter !== "income", label: "Pengeluaran", list: categories.filter((c) => c.type === "expense") },
    { show: typeFilter !== "expense", label: "Pemasukan", list: categories.filter((c) => c.type === "income") },
  ].filter((g) => g.show && g.list.length > 0);

  return (
    <div className="checks" role="group" aria-label="Kategori">
      {groups.map((g) => (
        <div key={g.label} className="fmenu-group">
          {groups.length > 1 && <span className="fmenu-head">{g.label}</span>}
          {g.list.map((c) => (
            <label key={c.id} className="check">
              <input type="checkbox" checked={selected.includes(c.id)} onChange={() => onToggle(c.id)} />
              <span>{c.name}</span>
            </label>
          ))}
        </div>
      ))}
    </div>
  );
}

function AccountChecks({
  accounts,
  slots,
  selected,
  onToggle,
}: {
  accounts: Account[];
  slots: Map<number, number>;
  selected: number[];
  onToggle: (id: number) => void;
}) {
  const ordered = [...accounts.filter((a) => !a.archived), ...accounts.filter((a) => a.archived)];
  return (
    <div className="checks" role="group" aria-label="Akun">
      {ordered.map((a) => {
        const slot = slots.get(a.id);
        return (
          <label key={a.id} className={"check" + (a.archived ? " check-muted" : "")}>
            <input type="checkbox" checked={selected.includes(a.id)} onChange={() => onToggle(a.id)} />
            {slot !== undefined && (
              <span className="acc-dot" style={{ background: `var(--chart-${slot})` }} aria-hidden="true" />
            )}
            <span>{a.archived ? `${a.name} (arsip)` : a.name}</span>
          </label>
        );
      })}
    </div>
  );
}

function DateFields({ filter, onChange }: { filter: HistoryFilter; onChange: Change }) {
  const range = filter.scope === "range";
  const set = (from: string, to: string) =>
    onChange(from || to ? { scope: "range", from, to } : { scope: "period", from: "", to: "" });
  return (
    <div className="stack-xs">
      <div className="row">
        <button
          type="button"
          className={"btn btn-sm" + (filter.scope === "period" ? " btn-on" : "")}
          onClick={() => onChange({ scope: "period", from: "", to: "" })}
        >
          Periode ini
        </button>
        <button
          type="button"
          className={"btn btn-sm" + (filter.scope === "all" ? " btn-on" : "")}
          onClick={() => onChange({ scope: "all", from: "", to: "" })}
        >
          Semua waktu
        </button>
      </div>
      <div className="row">
        <div className="field">
          <label htmlFor="f-from">Dari</label>
          <input id="f-from" type="date" value={range ? filter.from : ""} onChange={(e) => set(e.target.value, range ? filter.to : "")} />
        </div>
        <div className="field">
          <label htmlFor="f-to">Sampai</label>
          <input id="f-to" type="date" value={range ? filter.to : ""} onChange={(e) => set(range ? filter.from : "", e.target.value)} />
        </div>
      </div>
    </div>
  );
}

function AmountFields({ filter, onChange }: { filter: HistoryFilter; onChange: Change }) {
  const [min, setMin] = useState(filter.min === null ? "" : String(filter.min));
  const [max, setMax] = useState(filter.max === null ? "" : String(filter.max));
  useEffect(() => setMin(filter.min === null ? "" : String(filter.min)), [filter.min]);
  useEffect(() => setMax(filter.max === null ? "" : String(filter.max)), [filter.max]);
  const commit = () => {
    const lo = min ? Number(min) : null;
    const hi = max ? Number(max) : null;
    onChange({ min: lo && lo > 0 ? lo : null, max: hi && hi > 0 ? hi : null });
  };
  return (
    <div className="row">
      <div className="field">
        <label htmlFor="f-min">Dari (Rp)</label>
        <input id="f-min" inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value.replace(/\D/g, ""))} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />
      </div>
      <div className="field">
        <label htmlFor="f-max">Sampai (Rp)</label>
        <input id="f-max" inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value.replace(/\D/g, ""))} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />
      </div>
    </div>
  );
}

function FilterMenu({ label, count, alignRight = false, children }: { label: string; count: number; alignRight?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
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
        className={"fdrop" + (count > 0 ? " active" : "")}
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((o) => !o)}
      >
        {label}{count > 0 ? ` (${count})` : ""}
      </button>
      {open && <div className={"fmenu-pop" + (alignRight ? " right" : "")}>{children}</div>}
    </div>
  );
}

function ActiveChips({
  filter, categories, accounts, onChange,
}: { filter: HistoryFilter; categories: Category[]; accounts: Account[]; onChange: Change }) {
  const chips: { key: string; text: string; remove: () => void }[] = [];
  if (filter.scope !== "period") {
    chips.push({
      key: "scope",
      text: filter.scope === "all" ? "Semua waktu" : rangeLabel(filter.from, filter.to),
      remove: () => onChange({ scope: "period", from: "", to: "" }),
    });
  }
  for (const id of filter.categoryIds) {
    const cat = categories.find((c) => c.id === id);
    const dup = cat && categories.some((o) => o.id !== cat.id && o.name.toLowerCase() === cat.name.toLowerCase());
    const text = cat ? (dup ? `${cat.name} (${cat.type === "income" ? "Masuk" : "Keluar"})` : cat.name) : "Kategori";
    chips.push({ key: `c${id}`, text, remove: () => onChange({ categoryIds: filter.categoryIds.filter((x) => x !== id) }) });
  }
  for (const id of filter.accountIds) {
    const acc = accounts.find((a) => a.id === id);
    chips.push({
      key: `a${id}`,
      text: acc ? (acc.archived ? `${acc.name} (arsip)` : acc.name) : "Akun",
      remove: () => onChange({ accountIds: filter.accountIds.filter((x) => x !== id) }),
    });
  }
  if (filter.min !== null || filter.max !== null) {
    const text =
      filter.min !== null && filter.max !== null
        ? `${rupiah(filter.min)} – ${rupiah(filter.max)}`
        : filter.min !== null
          ? `Mulai ${rupiah(filter.min)}`
          : `Sampai ${rupiah(filter.max!)}`;
    chips.push({ key: "amt", text, remove: () => onChange({ min: null, max: null }) });
  }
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
          Reset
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
  accountSlots: Map<number, number>;
  searchRef?: RefObject<HTMLInputElement | null>;
  onChange: Change;
}

/** Desktop: lives as the top toolbar inside the Riwayat ledger card. */
export function FilterBar({ filter, categories, accounts, accountSlots, searchRef, onChange }: Props) {
  return (
    <div className="hist-toolbar">
      <div className="hist-toolbar-row">
        <TypeSwitch filter={filter} onChange={onChange} />
        <SearchBox value={filter.q} onCommit={(q) => onChange({ q })} inputRef={searchRef} placeholder="Cari transaksi (/)" />
        <div className="fmenus">
          <FilterMenu label="Kategori" count={filter.categoryIds.length}>
            <CategoryChecks categories={categories} typeFilter={filter.type} selected={filter.categoryIds} onToggle={(v) => onChange({ categoryIds: toggle(filter.categoryIds, v) })} />
          </FilterMenu>
          <FilterMenu label="Akun" count={filter.accountIds.length}>
            <AccountChecks accounts={accounts} slots={accountSlots} selected={filter.accountIds} onToggle={(v) => onChange({ accountIds: toggle(filter.accountIds, v) })} />
          </FilterMenu>
          <FilterMenu label="Tanggal" count={filter.scope === "period" ? 0 : 1} alignRight>
            <DateFields filter={filter} onChange={onChange} />
          </FilterMenu>
          <FilterMenu label="Nominal" count={filter.min !== null || filter.max !== null ? 1 : 0} alignRight>
            <AmountFields filter={filter} onChange={onChange} />
          </FilterMenu>
        </div>
      </div>
      <ActiveChips filter={filter} categories={categories} accounts={accounts} onChange={onChange} />
    </div>
  );
}

/** Mobile & tablet: compact search + filter sheet + type switcher + sort dropdown. */
export function FilterBarCompact({ filter, categories, accounts, accountSlots, searchRef, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const inSheet =
    filter.categoryIds.length + filter.accountIds.length +
    (filter.min !== null || filter.max !== null ? 1 : 0) + (filter.scope === "period" ? 0 : 1);
  return (
    <div className="hist-toolbar">
      <div className="fbar-row">
        <SearchBox value={filter.q} onCommit={(q) => onChange({ q })} inputRef={searchRef} placeholder="Cari transaksi" />
        <div className="fbar-actions">
          <button type="button" className={"btn btn-sm" + (inSheet > 0 ? " btn-on" : "")} onClick={() => setOpen(true)}>
            <Icon name="sliders" size={15} />
            <span>Filter{inSheet > 0 ? ` (${inSheet})` : ""}</span>
          </button>
          <select
            className="fsort"
            aria-label="Urutkan transaksi"
            value={filter.sort}
            onChange={(e) => onChange({ sort: e.target.value as TxSort })}
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="fbar-compact-sub">
        <div className="fscroll"><TypeSwitch filter={filter} onChange={onChange} /></div>
      </div>
      <ActiveChips filter={filter} categories={categories} accounts={accounts} onChange={onChange} />
      {open && (
        <Sheet title="Filter" onClose={() => setOpen(false)}>
          <div className="field">
            <label>Kategori</label>
            <CategoryChecks categories={categories} typeFilter={filter.type} selected={filter.categoryIds} onToggle={(v) => onChange({ categoryIds: toggle(filter.categoryIds, v) })} />
          </div>
          <div className="field">
            <label>Akun</label>
            <AccountChecks accounts={accounts} slots={accountSlots} selected={filter.accountIds} onToggle={(v) => onChange({ accountIds: toggle(filter.accountIds, v) })} />
          </div>
          <DateFields filter={filter} onChange={onChange} />
          <AmountFields filter={filter} onChange={onChange} />
          <div className="row">
            <button type="button" className="btn" onClick={() => onChange(clearNarrowing(filter))}>Reset</button>
            <button type="button" className="btn btn-primary" onClick={() => setOpen(false)}>Selesai</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
