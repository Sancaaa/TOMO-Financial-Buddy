import { describe, expect, it } from "vitest";
import {
  accountSlots,
  accountLink,
  adjustmentAccountName,
  adjustmentDirection,
  adjustmentSign,
  daysLeftText,
  parseCatatParams,
  riwayatLink,
} from "./accounts";

const q = (s: string) => new URLSearchParams(s);

describe("adjustmentDirection", () => {
  it("is up when only the destination is set, down when only the source is", () => {
    expect(adjustmentDirection({ source: "adjustment", account_id: null, dest_account_id: 3 })).toBe("up");
    expect(adjustmentDirection({ source: "adjustment", account_id: 3, dest_account_id: null })).toBe("down");
  });
  it("is null for any other row", () => {
    expect(adjustmentDirection({ source: "web", account_id: null, dest_account_id: 3 })).toBeNull();
    expect(adjustmentDirection({ source: "adjustment", account_id: 1, dest_account_id: 3 })).toBeNull();
  });
  it("gives the sign and the account name", () => {
    expect(adjustmentSign({ source: "adjustment", account_id: null, dest_account_id: 3 })).toBe("+");
    expect(adjustmentSign({ source: "adjustment", account_id: 3, dest_account_id: null })).toBe("−");
    expect(adjustmentSign({ source: "web", account_id: 3, dest_account_id: null })).toBe("");
    const acc = { id: 3, name: "BCA", type: "bank" as const };
    expect(adjustmentAccountName({ account: null, dest_account: acc })).toBe("BCA");
    expect(adjustmentAccountName({ account: acc, dest_account: null })).toBe("BCA");
  });
});

describe("parseCatatParams", () => {
  it("reads the tab and the account ids", () => {
    expect(parseCatatParams(q("tab=transfer&dari=4&ke=7"))).toEqual({ tab: "transfer", accountId: null, from: 4, to: 7 });
    expect(parseCatatParams(q("akun=2"))).toEqual({ tab: null, accountId: 2, from: null, to: null });
  });
  it("drops what is not a plain id or a known tab", () => {
    expect(parseCatatParams(q("tab=batch&akun=-1&dari=abc&ke=0"))).toEqual({ tab: null, accountId: null, from: null, to: null });
    expect(parseCatatParams(q("akun=1e3"))).toMatchObject({ accountId: null });
  });
});

describe("accountSlots", () => {
  it("is by id, so the order of the list does not matter", () => {
    expect([...accountSlots([9, 2, 5])]).toEqual([[2, 1], [5, 2], [9, 3]]);
    expect(accountSlots([5, 9, 2]).get(9)).toBe(3);
  });
  it("repeats after eight", () => {
    const slots = accountSlots([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(slots.get(8)).toBe(8);
    expect(slots.get(9)).toBe(1);
  });
});

describe("daysLeftText", () => {
  it("says nothing without days_left", () => {
    expect(daysLeftText(null)).toBeNull();
  });
  it("writes the number the server sent", () => {
    expect(daysLeftText(9)).toBe("Saldo cukup ±9 hari dengan pola sekarang");
    expect(daysLeftText(0)).toMatch(/kurang dari sehari/);
  });
});

describe("links that carry the period", () => {
  it("keeps a valid periode and drops a bad one", () => {
    expect(accountLink(3, q("periode=2026-10"))).toBe("/akun/3?periode=2026-10");
    expect(accountLink(3, q(""))).toBe("/akun/3");
    expect(accountLink(3, q("periode=oops"))).toBe("/akun/3");
  });
  it("opens Riwayat on the account and the category with txFilter's names", () => {
    expect(riwayatLink(3, 7, q("periode=2026-10"))).toBe("/riwayat?periode=2026-10&kategori=7&akun=3");
    expect(riwayatLink(3, null, q(""))).toBe("/riwayat?akun=3");
  });
});
