import { describe, expect, it } from "vitest";
import { deltaShort, deltaText, parseCompare, ratioLabel, scopeQuery, tabFromPath, tabPath } from "./analytics";

describe("analitik tabs", () => {
  it("resolves the 3 active tabs and rejects removed or unknown paths", () => {
    expect(tabFromPath("/analitik/ringkasan")).toBe("ringkasan");
    expect(tabFromPath("/analitik/kategori")).toBe("kategori");
    expect(tabFromPath("/analitik/arus-kas/")).toBe("arus-kas");
    expect(tabFromPath("/analitik/akun")).toBeNull();
    expect(tabFromPath("/analitik/pola")).toBeNull();
    expect(tabFromPath("/analitik/tahunan")).toBeNull();
    expect(tabFromPath("/analitik")).toBeNull();
    expect(tabFromPath("/analitik/tidak-ada")).toBeNull();
    expect(tabPath("arus-kas")).toBe("/analitik/arus-kas");
  });
});

describe("deltaText", () => {
  it("formats neutral signed deltas with optional same-day cutoff", () => {
    expect(deltaText(12, "avg3", 3)).toBe("+12% dari biasanya");
    expect(deltaText(-5, "prev", 1)).toBe("−5% dari periode lalu");
    expect(deltaText(0, "avg3", 2)).toBe("Sama dengan rata-rata 2 periode");
    expect(deltaText(20, "avg3", 3, 10)).toBe("+20% dari biasanya (s.d. hari ke-10)");
    expect(deltaText(null, "avg3", 3)).toBeNull();
    expect(deltaText(10, "avg3", 0)).toBeNull();
    expect(deltaShort(12, 3)).toBe("+12%");
    expect(deltaShort(-5, 1)).toBe("−5%");
    expect(deltaShort(0, 2)).toBe("0%");
    expect(deltaShort(12, 0)).toBeNull();
  });
});

describe("ratioLabel and parseCompare", () => {
  it("formats integer tenths as Indonesian ratios", () => {
    expect(ratioLabel(30)).toBe("3×");
    expect(ratioLabel(35)).toBe("3,5×");
    expect(ratioLabel(102)).toBe("10,2×");
  });

  it("defaults invalid compare strings to avg3", () => {
    expect(parseCompare("prev")).toBe("prev");
    expect(parseCompare("last_year")).toBe("last_year");
    expect(parseCompare("bogus")).toBe("avg3");
    expect(parseCompare(null)).toBe("avg3");
  });
});

describe("scopeQuery", () => {
  it("omits month when a custom range is active", () => {
    expect(scopeQuery({ month: "2026-05", from: "2026-05-01", to: "2026-05-15", accountIds: [1, 2] })).toBe(
      "?from=2026-05-01&to=2026-05-15&account_id=1&account_id=2",
    );
    expect(scopeQuery({ month: "2026-05", compare: "prev" }, { by: "week" })).toBe(
      "?month=2026-05&compare=prev&by=week",
    );
  });
});
