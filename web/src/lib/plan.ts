import { monthShort, rupiah, shortDate } from "./format";
import type { Forecast, Frequency, IncomeSource, PlanStatus, Recurring, SavingGoal, WorkspaceRow } from "./types";

// Plain helpers for Rencana (M18): URLs, labels and the commit rules of the plan cell. No
// React, and no amount is added, subtracted or divided here: every figure is the server's
// (D-49); this file decides which words and which request go with it.

// --- tabs and their URLs (pages.md 3.6) ---

export type RencanaTab = "budget" | "tagihan" | "target";

export const RENCANA_TABS: { key: RencanaTab; label: string }[] = [
  { key: "budget", label: "Budget" },
  { key: "tagihan", label: "Tagihan" },
  { key: "target", label: "Target" },
];

export function tabPath(tab: RencanaTab): string {
  return `/rencana/${tab}`;
}

/** The tab a path belongs to; null for "/rencana" itself and for a segment that is no tab. */
export function tabFromPath(pathname: string): RencanaTab | null {
  const m = /^\/rencana\/([^/]+)/.exec(pathname);
  const hit = m && RENCANA_TABS.find((t) => t.key === m[1]);
  return hit ? hit.key : null;
}

// --- recurring items (pages.md 6.3) ---

export const WEEKDAYS = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];

export const FREQUENCY_LABEL: Record<Frequency, string> = {
  weekly: "Mingguan",
  monthly: "Bulanan",
  yearly: "Tahunan",
  interval: "Tiap N hari",
};

/** "tiap Senin", "tiap tgl 5", "tiap 17 Agu", "tiap 28 hari". */
export function frequencyLabel(
  r: Pick<Recurring, "frequency" | "weekday" | "month" | "day_of_month"> & { interval_days?: number | null },
): string {
  if (r.frequency === "interval") return `tiap ${r.interval_days ?? 28} hari`;
  if (r.frequency === "weekly") return `tiap ${WEEKDAYS[r.weekday ?? 0] ?? "minggu"}`;
  if (r.frequency === "yearly") {
    const mm = String(r.month ?? 1).padStart(2, "0");
    return `tiap ${r.day_of_month ?? 1} ${monthShort(`2000-${mm}`)}`;
  }
  return `tiap tgl ${r.day_of_month ?? 1}`;
}

/** "ke-3 dari 12" for the next payment of an installment; null for an item that never ends. */
export function installmentLabel(r: Pick<Recurring, "runs_done" | "payments_total" | "payments_left">): string | null {
  if (r.payments_total === null) return null;
  if (r.payments_left === 0) return `lunas, ${r.payments_total} dari ${r.payments_total}`;
  // a payment's number is a count (payments made so far, then the next one), not an amount
  return `ke-${r.runs_done + 1} dari ${r.payments_total}`;
}

export function recurringStatus(r: Pick<Recurring, "active" | "is_installment" | "payments_left">): "aktif" | "jeda" | "selesai" {
  if (r.active) return "aktif";
  return r.is_installment && r.payments_left === 0 ? "selesai" : "jeda";
}

// --- the plan cell (pages.md 6.1) ---

export type Scope = "forever" | "period";

/** The body of PUT /budgets for one cell. */
export interface BudgetPut {
  category_id: number;
  amount: number | null; // null removes
  period: string | null; // null = the category default ("seterusnya")
}

export type AmountRead = { ok: true; amount: number | null } | { ok: false; message: string };

const MAX_AMOUNT = 10 ** 15; // the server's bound (api.md, Money)

/**
 * A typed amount: digits only, so "1.500.000" works. Empty and 0 both mean "no plan" (the server
 * does not take 0). This is input parsing, not arithmetic.
 */
export function readAmount(draft: string): AmountRead {
  const digits = draft.replace(/\D/g, "");
  if (digits === "") return { ok: true, amount: null };
  if (digits.length > 16 || Number(digits) > MAX_AMOUNT) {
    return { ok: false, message: "Jumlahnya terlalu besar." };
  }
  const n = Number(digits);
  return { ok: true, amount: n === 0 ? null : n };
}

/** What the cell shows when it is opened: the typed limit (`base`), never the total with rollover. */
export function cellStart(row: Pick<WorkspaceRow, "plan_source" | "base">): string {
  if (row.plan_source === "none" || row.base === null) return "";
  return String(row.base);
}

type CellRow = Pick<WorkspaceRow, "category_id" | "plan_source" | "base" | "default">;

/**
 * The write that puts a cell back as it was. The server sends the typed limit (`base`) and the
 * category default (`default`) next to the plan, so the old value is always known.
 */
export function planUndo(row: CellRow, scope: Scope, period: string | null): BudgetPut {
  if (scope === "period") {
    // an override we are about to write has nothing to go back to but "no override"
    if (row.plan_source !== "override") return { category_id: row.category_id, amount: null, period };
    return { category_id: row.category_id, amount: row.base, period };
  }
  return { category_id: row.category_id, amount: row.default, period: null };
}

export type CellResult =
  | { kind: "none" }
  | { kind: "invalid"; message: string }
  | { kind: "save"; put: BudgetPut; undo: BudgetPut; note: string | null };

/**
 * What to do when the cell is left or Enter is pressed. `scope` is the table's one switch;
 * `period` the label of the period being planned (used by "hanya periode ini").
 */
export function planEdit(row: CellRow, draft: string, scope: Scope, period: string): CellResult {
  const read = readAmount(draft);
  if (!read.ok) return { kind: "invalid", message: read.message };
  const { amount } = read;

  if (draft.trim() === cellStart(row)) return { kind: "none" }; // nothing was changed
  if (amount === null && row.plan_source === "none") return { kind: "none" };
  if (amount === null && scope === "period" && row.plan_source !== "override") {
    return {
      kind: "invalid",
      message: 'Periode ini belum punya angka sendiri. Pilih "Seterusnya" untuk mengosongkannya.',
    };
  }

  const put: BudgetPut = { category_id: row.category_id, amount, period: scope === "period" ? period : null };
  const note =
    scope === "forever" && row.plan_source === "override"
      ? 'Periode ini punya angka sendiri, jadi angka di tabel belum berubah. Pilih "Hanya periode ini" untuk mengubahnya.'
      : null;
  return { kind: "save", put, undo: planUndo(row, scope, scope === "period" ? period : null), note };
}

// --- words for the server's numbers ---

export const STATUS_LABEL: Record<PlanStatus, string> = {
  ok: "Aman",
  warn: "Menipis",
  over: "Lewat",
  none: "—",
};

/** The small note under the expected income (pages.md 6.2). */
export function incomeSourceNote(source: IncomeSource, usualPeriods?: number): string {
  if (source === "categories") return "dari rencana pemasukan";
  if (source === "usual") {
    return usualPeriods === undefined ? "perkiraan dari rata-rata periode sebelumnya" : `perkiraan dari rata-rata ${usualPeriods} periode`;
  }
  if (source === "period") return "khusus periode ini";
  if (source === "default") return "berlaku tiap periode";
  return "isi di tabel Pemasukan";
}

/** One sentence about the forecast, from the server's dates (pages.md 6.5). */
export function forecastSentence(f: Pick<Forecast, "first_below_zero" | "next_income">, days: number): string {
  if (f.first_below_zero) return `Saldo diperkirakan di bawah nol pada ${shortDate(f.first_below_zero)}`;
  if (f.next_income) return `Saldo cukup sampai gajian ${shortDate(f.next_income)}`;
  return `Saldo cukup sampai ${days} hari ke depan`;
}

// --- goals (pages.md 6.4) ---

export const PRIORITY_LABEL: Record<1 | 2 | 3, string> = { 1: "Prioritas tinggi", 2: "Prioritas sedang", 3: "Prioritas rendah" };

export const KIND_LABEL = { tabungan: "Tabungan", sisihan: "Dana sisihan" } as const;

// Stroke icon names from Icon.tsx (no emojis, matching the rest of TOMO's UI).
export const GOAL_ICONS = [
  "target", "wallet", "home", "car", "school", "briefcase",
  "award", "trophy", "star", "spark", "heartbeat", "coffee",
] as const;

/** Sort goals by priority (1 Tinggi -> 2 Sedang -> 3 Rendah), stable by id. */
export function sortGoalsByPriority<T extends Pick<SavingGoal, "priority" | "id">>(list: T[]): T[] {
  return [...list].sort((a, b) => a.priority - b.priority || a.id - b.id);
}

/** "perlu Rp350.000 per periode", or null when the goal has no date or is done. */
export function goalNeedLine(g: Pick<SavingGoal, "need_per_period" | "achieved">): string | null {
  if (g.achieved || g.need_per_period === null) return null;
  return `perlu ${rupiah(g.need_per_period)} per periode`;
}

export function goalEtaLine(g: Pick<SavingGoal, "achieved" | "eta_label">): string {
  if (g.achieved) return "Sudah tercapai";
  if (g.eta_label) return `perkiraan tercapai: ${g.eta_label}`;
  return "Belum bisa diperkirakan, setor dulu sekali";
}

// --- the add / edit form of a recurring item (pages.md 6.3) ---

export interface RecurringForm {
  type: "expense" | "income";
  amount: string;
  description: string;
  categoryId: string;
  accountId: string;
  frequency: Frequency;
  weekday: string; // "0".."6"
  month: string; // "1".."12"
  day: string; // "1".."28"
  intervalDays: string; // "1".."365"
  startDate: string; // YYYY-MM-DD for interval anchor
  installment: boolean;
  endMode: "count" | "date";
  endsAfter: string;
  endDate: string;
}

export type RecurringBodyResult = { ok: true; body: Record<string, unknown> } | { ok: false; message: string };

/**
 * The request body for POST or PATCH /recurring. Fields that do not apply to the chosen frequency
 * are sent as null (weekday, month, interval_days) or left out (day_of_month), and an item that
 * is not an installment clears both ends, so switching the form always saves what is on screen.
 */
export function recurringBody(f: RecurringForm): RecurringBodyResult {
  const amount = readAmount(f.amount);
  if (!amount.ok) return amount;
  if (amount.amount === null) return { ok: false, message: "Isi nominalnya dulu ya." };

  const body: Record<string, unknown> = {
    amount: amount.amount,
    type: f.type,
    description: f.description.trim() || null,
    category_id: f.categoryId ? Number(f.categoryId) : null,
    account_id: f.accountId ? Number(f.accountId) : null,
    frequency: f.frequency,
    weekday: f.frequency === "weekly" ? Number(f.weekday) : null,
    month: f.frequency === "yearly" ? Number(f.month) : null,
    interval_days: null,
    ends_after: null,
    end_date: null,
  };
  if (f.frequency === "interval") {
    const n = Number(f.intervalDays.replace(/\D/g, ""));
    if (!(n >= 1 && n <= 365)) return { ok: false, message: "Isi jarak hari antara 1 dan 365 (mis. 28)." };
    body.interval_days = n;
    if (f.startDate) body.start_date = f.startDate;
  } else if (f.frequency !== "weekly") {
    body.day_of_month = Math.min(28, Math.max(1, Number(f.day) || 1));
  }

  if (f.installment) {
    if (f.endMode === "count") {
      const n = Number(f.endsAfter.replace(/\D/g, ""));
      if (!(n >= 1 && n <= 600)) return { ok: false, message: "Isi berapa kali bayarnya, antara 1 dan 600." };
      body.ends_after = n;
    } else {
      if (!f.endDate) return { ok: false, message: "Pilih tanggal cicilan berakhir." };
      body.end_date = f.endDate;
    }
  }
  return { ok: true, body };
}

/** The form for an existing item (edit) or a blank one (add). */
export function recurringFormOf(r?: Recurring): RecurringForm {
  return {
    type: r?.type ?? "expense",
    amount: r ? String(r.amount) : "",
    description: r?.description ?? "",
    categoryId: r?.category_id != null ? String(r.category_id) : "",
    accountId: r?.account_id != null ? String(r.account_id) : "",
    frequency: r?.frequency ?? "monthly",
    weekday: String(r?.weekday ?? 0),
    month: String(r?.month ?? 1),
    day: String(r?.day_of_month ?? 1),
    intervalDays: String(r?.interval_days ?? 28),
    startDate: r?.next_run ?? "",
    installment: r?.is_installment ?? false,
    endMode: r?.end_date ? "date" : "count",
    endsAfter: r?.ends_after != null ? String(r.ends_after) : "",
    endDate: r?.end_date ?? "",
  };
}
