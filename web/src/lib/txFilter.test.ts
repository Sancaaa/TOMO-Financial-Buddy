import { describe, expect, it } from "vitest";
import {
  EMPTY_FILTER,
  clearNarrowing,
  filterToApi,
  filterToParams,
  hasActiveFilters,
  parseFilter,
  txQueryString,
} from "./txFilter";

const parse = (qs: string) => parseFilter(new URLSearchParams(qs));

describe("parseFilter", () => {
  it("empty URL is the shared period with no filters", () => {
    expect(parse("")).toEqual(EMPTY_FILTER);
    expect(parse("periode=2026-10")).toEqual(EMPTY_FILTER); // the period itself is usePeriod's job
  });
  it("reads a range, and a range beats the period", () => {
    const f = parse("periode=2026-10&dari=2026-08-01&sampai=2026-11-27");
    expect(f.scope).toBe("range");
    expect(f.from).toBe("2026-08-01");
    expect(f.to).toBe("2026-11-27");
  });
  it("accepts a range with one end only", () => {
    const f = parse("dari=2026-08-01");
    expect(f).toMatchObject({ scope: "range", from: "2026-08-01", to: "" });
  });
  it("swaps a range given backwards", () => {
    expect(parse("dari=2026-11-27&sampai=2026-08-01")).toMatchObject({ from: "2026-08-01", to: "2026-11-27" });
  });
  it("drops impossible dates", () => {
    expect(parse("dari=2026-02-31").scope).toBe("period");
    expect(parse("dari=nope&sampai=2026-13-01").scope).toBe("period");
  });
  it("all time beats everything", () => {
    expect(parse("semua=1&dari=2026-08-01").scope).toBe("all");
  });
  it("reads several categories and the old category_id", () => {
    expect(parse("kategori=3,1,3").categoryIds).toEqual([3, 1]);
    expect(parse("category_id=7").categoryIds).toEqual([7]);
    expect(parse("kategori=2&category_id=7").categoryIds).toEqual([2]);
  });
  it("ignores junk ids and caps the count", () => {
    expect(parse("kategori=a,0,-1,5,1.5").categoryIds).toEqual([5]);
    const many = Array.from({ length: 80 }, (_, i) => i + 1).join(",");
    expect(parse(`akun=${many}`).accountIds).toHaveLength(50);
  });
  it("validates type, source and sort", () => {
    expect(parse("tipe=income").type).toBe("income");
    expect(parse("tipe=hack").type).toBe("");
    expect(parse("sumber=bot,struk,bot,xx").sources).toEqual(["bot", "struk"]);
    expect(parse("urut=amount_desc").sort).toBe("amount_desc");
    expect(parse("urut=DROP").sort).toBe("date_desc");
  });
  it("validates the amount range", () => {
    expect(parse("min=5000&maks=20000")).toMatchObject({ min: 5000, max: 20000 });
    expect(parse("min=20000&maks=5000")).toMatchObject({ min: 5000, max: 20000 });
    expect(parse("min=0&maks=-4").min).toBeNull();
    expect(parse("maks=9999999999999999").max).toBeNull(); // above 10^15
  });
  it("trims and bounds the search text", () => {
    expect(parse("q=%20kopi%20").q).toBe("kopi");
    expect(parse("q=" + "x".repeat(300)).q).toHaveLength(100);
  });
});

describe("filterToParams", () => {
  it("round-trips a full filter", () => {
    const f = parse(
      "dari=2026-08-01&sampai=2026-11-27&kategori=1,4&akun=2&tipe=expense&sumber=bot,web&min=1000&maks=9000&q=kopi&urut=amount_asc",
    );
    expect(parseFilter(filterToParams(f))).toEqual(f);
  });
  it("leaves out defaults and keeps other keys", () => {
    const base = new URLSearchParams("periode=2026-10&kategori=9&q=old");
    const p = filterToParams(EMPTY_FILTER, base);
    expect(p.toString()).toBe("periode=2026-10");
  });
  it("replaces the old category_id", () => {
    const p = filterToParams({ ...EMPTY_FILTER, categoryIds: [3] }, new URLSearchParams("category_id=7"));
    expect(p.get("category_id")).toBeNull();
    expect(p.get("kategori")).toBe("3");
  });
  it("writes all time and clears a range", () => {
    const p = filterToParams({ ...EMPTY_FILTER, scope: "all" }, new URLSearchParams("dari=2026-08-01"));
    expect(p.get("semua")).toBe("1");
    expect(p.get("dari")).toBeNull();
  });
});

describe("filterToApi", () => {
  it("uses the period as `month` and maps the source names", () => {
    const api = filterToApi({ ...EMPTY_FILTER, sources: ["bot", "struk"], categoryIds: [1, 4] }, "2026-11");
    expect(api).toMatchObject({ month: "2026-11", source: ["telegram", "ocr"], category_id: [1, 4], sort: "date_desc" });
  });
  it("knows the adjustment source (M17): URL penyesuaian, API adjustment", () => {
    expect(parseFilter(new URLSearchParams("sumber=penyesuaian")).sources).toEqual(["penyesuaian"]);
    expect(filterToApi({ ...EMPTY_FILTER, sources: ["penyesuaian"] }, "2026-11").source).toEqual(["adjustment"]);
  });
  it("sends a range or nothing, never month with from/to", () => {
    expect(filterToApi({ ...EMPTY_FILTER, scope: "range", from: "2026-08-01" }, "2026-11")).toEqual({
      from: "2026-08-01",
      sort: "date_desc",
    });
    expect(filterToApi({ ...EMPTY_FILTER, scope: "all" }, "2026-11")).toEqual({ sort: "date_desc" });
  });
});

describe("txQueryString", () => {
  it("repeats array keys and skips empty values", () => {
    expect(txQueryString({ month: "2026-11", category_id: [1, 4], source: [], q: "" })).toBe(
      "?month=2026-11&category_id=1&category_id=4",
    );
    expect(txQueryString({})).toBe("");
  });
});

describe("narrowing", () => {
  it("is detected and cleared without touching the dates", () => {
    const f = parse("dari=2026-08-01&q=kopi&tipe=income&urut=date_asc");
    expect(hasActiveFilters(f)).toBe(true);
    const c = clearNarrowing(f);
    expect(hasActiveFilters(c)).toBe(false);
    expect(c).toMatchObject({ scope: "range", from: "2026-08-01", sort: "date_asc" });
  });
});
