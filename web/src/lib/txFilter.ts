// Everything about the Riwayat filter that is plain data: the URL <-> filter conversion and
// the query string for GET /transactions and GET /export (pages.md 3.3). No React here, so it
// is tested like lib/period.ts. The shared period stays in `?periode=` (lib/period.ts); this
// file adds the rest. Nothing here adds amounts up: totals come from the server.

export type TxSort = "date_desc" | "date_asc" | "amount_desc" | "amount_asc";
export type TxTypeFilter = "" | "expense" | "income" | "transfer";

// What the page asks the server for. Arrays are sent as repeated keys (?category_id=1&category_id=4).
export interface TxFilters {
  month?: string;
  from?: string;
  to?: string;
  category_id?: number | number[];
  account_id?: number | number[];
  type?: string;
  source?: string[];
  q?: string;
  amount_min?: number;
  amount_max?: number;
  sort?: TxSort;
  limit?: number;
  offset?: number;
}

// The URL says "bot", the API says "telegram": the owner's words stay in the address bar.
export const SOURCES = [
  { key: "bot", api: "telegram", label: "Bot" },
  { key: "web", api: "web", label: "Web" },
  { key: "struk", api: "ocr", label: "Struk" },
  { key: "berulang", api: "recurring", label: "Berulang" },
  { key: "penyesuaian", api: "adjustment", label: "Penyesuaian" },
] as const;

export const SORTS: TxSort[] = ["date_desc", "date_asc", "amount_desc", "amount_asc"];

export type Scope = "period" | "range" | "all";

export interface HistoryFilter {
  /** which dates: the shared period, a free range (`from` / `to`), or all time */
  scope: Scope;
  from: string; // YYYY-MM-DD, "" = open
  to: string;
  categoryIds: number[];
  accountIds: number[];
  type: TxTypeFilter;
  sources: string[]; // URL keys from SOURCES
  min: number | null;
  max: number | null;
  q: string;
  sort: TxSort;
}

export const EMPTY_FILTER: HistoryFilter = {
  scope: "period",
  from: "",
  to: "",
  categoryIds: [],
  accountIds: [],
  type: "",
  sources: [],
  min: null,
  max: null,
  q: "",
  sort: "date_desc",
};

// the URL keys this file owns (the old `category_id` is read, never written)
const KEYS = ["dari", "sampai", "semua", "kategori", "category_id", "akun", "tipe", "sumber", "min", "maks", "q", "urut"];

const MAX_IDS = 50; // the API refuses more
const MAX_AMOUNT = 10 ** 15;

function validDate(s: string | null): string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  // 2026-02-31 would roll over to March: reject what does not survive the round trip
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? s : "";
}

function ids(raw: string | null): number[] {
  if (!raw) return [];
  const out: number[] = [];
  for (const part of raw.split(",")) {
    if (!/^\d{1,9}$/.test(part)) continue;
    const n = Number(part);
    if (n > 0 && !out.includes(n)) out.push(n);
  }
  return out.slice(0, MAX_IDS);
}

function amount(raw: string | null): number | null {
  if (!raw || !/^\d{1,16}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 && n <= MAX_AMOUNT ? n : null;
}

/** A hand-edited URL must never reach the API: every value is checked, bad ones are dropped. */
export function parseFilter(params: URLSearchParams): HistoryFilter {
  let from = validDate(params.get("dari"));
  let to = validDate(params.get("sampai"));
  if (from && to && from > to) [from, to] = [to, from]; // ISO dates compare as text
  const scope: Scope = params.get("semua") === "1" ? "all" : from || to ? "range" : "period";

  const tipe = params.get("tipe");
  const sort = params.get("urut") as TxSort | null;
  const sources = (params.get("sumber") ?? "")
    .split(",")
    .filter((k, i, all) => SOURCES.some((s) => s.key === k) && all.indexOf(k) === i);
  let min = amount(params.get("min"));
  let max = amount(params.get("maks"));
  if (min !== null && max !== null && min > max) [min, max] = [max, min];

  return {
    scope,
    from: scope === "range" ? from : "",
    to: scope === "range" ? to : "",
    // `category_id` is what Beranda and Analitik sent before M16; keep old links working
    categoryIds: ids(params.get("kategori") ?? params.get("category_id")),
    accountIds: ids(params.get("akun")),
    type: tipe === "expense" || tipe === "income" || tipe === "transfer" ? tipe : "",
    sources,
    min,
    max,
    q: (params.get("q") ?? "").trim().slice(0, 100),
    sort: sort && SORTS.includes(sort) ? sort : "date_desc",
  };
}

/** The filter written over `base` (other keys, like `periode`, stay). Defaults are left out. */
export function filterToParams(f: HistoryFilter, base: URLSearchParams = new URLSearchParams()): URLSearchParams {
  const p = new URLSearchParams(base);
  for (const k of KEYS) p.delete(k);
  if (f.scope === "all") p.set("semua", "1");
  if (f.scope === "range") {
    if (f.from) p.set("dari", f.from);
    if (f.to) p.set("sampai", f.to);
  }
  if (f.categoryIds.length) p.set("kategori", f.categoryIds.join(","));
  if (f.accountIds.length) p.set("akun", f.accountIds.join(","));
  if (f.type) p.set("tipe", f.type);
  if (f.sources.length) p.set("sumber", f.sources.join(","));
  if (f.min !== null) p.set("min", String(f.min));
  if (f.max !== null) p.set("maks", String(f.max));
  if (f.q) p.set("q", f.q);
  if (f.sort !== "date_desc") p.set("urut", f.sort);
  return p;
}

/** The API filter for a HistoryFilter; `period` is the shared period (used when scope is "period"). */
export function filterToApi(f: HistoryFilter, period: string | undefined): TxFilters {
  const api: TxFilters = {};
  if (f.scope === "period") api.month = period;
  if (f.scope === "range") {
    if (f.from) api.from = f.from;
    if (f.to) api.to = f.to;
  }
  if (f.categoryIds.length) api.category_id = f.categoryIds;
  if (f.accountIds.length) api.account_id = f.accountIds;
  if (f.type) api.type = f.type;
  if (f.sources.length) api.source = f.sources.map((k) => SOURCES.find((s) => s.key === k)!.api);
  if (f.min !== null) api.amount_min = f.min;
  if (f.max !== null) api.amount_max = f.max;
  if (f.q) api.q = f.q;
  api.sort = f.sort;
  return api;
}

/** "?a=1&b=2" (or "") with arrays as repeated keys; undefined and empty values are skipped. */
export function txQueryString(filters: TxFilters): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) {
    if (v === undefined || v === "") continue;
    if (Array.isArray(v)) for (const item of v) p.append(k, String(item));
    else p.set(k, String(v));
  }
  const qs = p.toString();
  return qs ? "?" + qs : "";
}

/** Anything narrower than "everything in the dates": decides the empty-state text and "Hapus filter". */
export function hasActiveFilters(f: HistoryFilter): boolean {
  return (
    f.categoryIds.length > 0 || f.accountIds.length > 0 || f.type !== "" || f.sources.length > 0 ||
    f.min !== null || f.max !== null || f.q !== ""
  );
}

/** The filter without its narrowing parts; the dates and the sort stay. */
export function clearNarrowing(f: HistoryFilter): HistoryFilter {
  return { ...EMPTY_FILTER, scope: f.scope, from: f.from, to: f.to, sort: f.sort };
}
