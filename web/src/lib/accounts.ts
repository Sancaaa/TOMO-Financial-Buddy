import { parsePeriod } from "./period";
import { EMPTY_FILTER, filterToParams } from "./txFilter";
import type { Account, Transaction } from "./types";

// Plain helpers for the account pages (M17). No React and no amounts added up: every number
// shown comes from the server (D-48), so this file is only labels, colours and URL reading.

export const TYPE_LABEL: Record<Account["type"], string> = { cash: "Cash", bank: "Bank", ewallet: "E-wallet" };

export function accountTypeLabel(type: string): string {
  return TYPE_LABEL[type as Account["type"]] ?? type;
}

const SLOTS = 8; // --chart-1 .. --chart-8

/**
 * One palette slot per account, in a STABLE order: by id, not by spending. The overview sorts
 * by spending, which changes from period to period, so a colour taken from that order would
 * jump around. With more than eight accounts the colours repeat; names are always written
 * beside the marks, so no account depends on its colour alone.
 */
export function accountSlots(ids: number[]): Map<number, number> {
  const out = new Map<number, number>();
  [...new Set(ids)].sort((a, b) => a - b).forEach((id, i) => out.set(id, (i % SLOTS) + 1));
  return out;
}

// --- adjustment rows (D-48): a transfer with one side empty and source "adjustment" ---

export function isAdjustment(tx: Pick<Transaction, "source">): boolean {
  return tx.source === "adjustment";
}

/** "up": money arrived from outside (only `dest_account_id` set); "down": it left (only `account_id`). */
export function adjustmentDirection(
  tx: Pick<Transaction, "source" | "account_id" | "dest_account_id">,
): "up" | "down" | null {
  if (tx.source !== "adjustment") return null;
  if (tx.dest_account_id !== null && tx.account_id === null) return "up";
  if (tx.account_id !== null && tx.dest_account_id === null) return "down";
  return null;
}

/** The account an adjustment row belongs to: the side that is set. */
export function adjustmentAccountName(tx: Pick<Transaction, "account" | "dest_account">): string {
  return tx.dest_account?.name ?? tx.account?.name ?? "?";
}

/** "+" for a raise, "−" (a real minus sign) for a lowering, "" when the row is not an adjustment. */
export function adjustmentSign(tx: Pick<Transaction, "source" | "account_id" | "dest_account_id">): string {
  const d = adjustmentDirection(tx);
  return d === "up" ? "+" : d === "down" ? "−" : "";
}

// --- /catat?akun=…&tab=transfer&dari=…&ke=… (links from the account page) ---

export type CatatTab = "quick" | "form" | "ocr" | "transfer";

export interface CatatParams {
  tab: CatatTab | null;
  /** the account to preset in Cepat and Form */
  accountId: number | null;
  /** Transfer: source and destination account */
  from: number | null;
  to: number | null;
}

const TABS: CatatTab[] = ["quick", "form", "ocr", "transfer"];

function id(raw: string | null): number | null {
  if (!raw || !/^\d{1,9}$/.test(raw)) return null;
  const n = Number(raw);
  return n > 0 ? n : null;
}

/** A hand-edited URL never gets further than here: anything that is not a plain id or known tab is dropped. */
export function parseCatatParams(params: URLSearchParams): CatatParams {
  const tab = params.get("tab") as CatatTab | null;
  return {
    tab: tab && TABS.includes(tab) ? tab : null,
    accountId: id(params.get("akun")),
    from: id(params.get("dari")),
    to: id(params.get("ke")),
  };
}

// --- the "habis dalam" sentence ---

/** One friendly sentence from the server's `days_left`, or null when there is nothing to say. */
export function daysLeftText(daysLeft: number | null): string | null {
  if (daysLeft === null) return null;
  if (daysLeft < 1) return "Saldo kurang dari sehari dengan pola sekarang";
  return `Saldo cukup ±${daysLeft} hari dengan pola sekarang`;
}

/** Pickable thresholds for "Pengeluaran kecil" (the API takes any 1..10^15). */
export const SMALL_OPTIONS = [
  { value: 10000, label: "Rp10 rb" },
  { value: 25000, label: "Rp25 rb" },
  { value: 50000, label: "Rp50 rb" },
  { value: 100000, label: "Rp100 rb" },
] as const;

// --- links between the account pages and Riwayat; the shared period rides along (pages.md 2.5) ---

/** "/akun/3" or "/akun/3?periode=2026-10": the period of the page we come from is kept. */
export function accountLink(id: number, params: URLSearchParams): string {
  const periode = parsePeriod(params.get("periode"));
  return `/akun/${id}${periode ? `?periode=${periode}` : ""}`;
}

/** Riwayat narrowed to one account and, when given, one category. Parameter names are txFilter's. */
export function riwayatLink(accountId: number, categoryId: number | null, params: URLSearchParams): string {
  const base = new URLSearchParams();
  const periode = parsePeriod(params.get("periode"));
  if (periode) base.set("periode", periode);
  const p = filterToParams(
    { ...EMPTY_FILTER, accountIds: [accountId], categoryIds: categoryId === null ? [] : [categoryId] },
    base,
  );
  return `/riwayat?${p.toString()}`;
}
