import { describe, expect, it } from "vitest";
import { dateLabel, dayHeading, dayKey, monthLong, monthShort, periodLabel, rupiah, rupiahShort, rupiahSigned, shortDate } from "./format";

describe("rupiah", () => {
  it("format ribuan gaya Indonesia", () => {
    expect(rupiah(1500000)).toBe("Rp1.500.000");
  });
  it("menangani null/undefined dan nol", () => {
    expect(rupiah(null)).toBe("Rp0");
    expect(rupiah(undefined)).toBe("Rp0");
    expect(rupiah(0)).toBe("Rp0");
  });
  it("angka kecil dan saldo negatif", () => {
    expect(rupiah(500)).toBe("Rp500");
    expect(rupiah(-5000)).toBe("Rp-5.000");
  });
  it("batas atas 10^15 tetap utuh", () => {
    expect(rupiah(10 ** 15)).toBe("Rp1.000.000.000.000.000");
  });
});

describe("rupiahShort", () => {
  it("juta dengan satu desimal bila perlu", () => {
    expect(rupiahShort(1500000)).toBe("Rp1,5 jt");
    expect(rupiahShort(2000000)).toBe("Rp2 jt");
    expect(rupiahShort(1010000)).toBe("Rp1 jt");
  });
  it("ribuan dibulatkan", () => {
    expect(rupiahShort(18000)).toBe("Rp18 rb");
  });
  it("nilai kecil apa adanya", () => {
    expect(rupiahShort(500)).toBe("Rp500");
  });
});

describe("label bulan", () => {
  it("monthShort & monthLong", () => {
    expect(monthShort("2026-07")).toBe("Jul");
    expect(monthLong("2026-07")).toBe("Jul 2026");
  });
});

describe("dateLabel", () => {
  it("tanggal + bulan singkat", () => {
    expect(dateLabel("2026-07-05T12:00:00Z")).toMatch(/^\d{1,2} [A-Za-z]{3}$/);
  });
});

describe("periodLabel", () => {
  it("cycle day 1 keeps the calendar month text", () => {
    expect(periodLabel("2026-11", 1, { start: "2026-11-01", end: "2026-11-30" })).toBe("Nov 2026");
  });
  it("another cycle day shows the real dates", () => {
    expect(periodLabel("2026-10", 5, { start: "2026-10-05", end: "2026-11-04" })).toBe("5 Okt – 4 Nov 2026");
  });
  it("shows both years when the cycle crosses New Year", () => {
    expect(periodLabel("2026-12", 5, { start: "2026-12-05", end: "2027-01-04" })).toBe("5 Des 2026 – 4 Jan 2027");
  });
  it("falls back to the month while the dates are not known yet", () => {
    expect(periodLabel("2026-10", 5, undefined)).toBe("Okt 2026");
  });
});

describe("shortDate", () => {
  it("day and short month, no time zone shift", () => {
    expect(shortDate("2026-11-05")).toBe("5 Nov");
    expect(shortDate("2026-01-31")).toBe("31 Jan");
  });
});

describe("rupiahSigned", () => {
  it("memakai tanda minus asli untuk saldo di bawah nol", () => {
    expect(rupiahSigned(-89000)).toBe("−Rp89.000");
  });
  it("angka positif dan nol sama dengan rupiah()", () => {
    expect(rupiahSigned(1250000)).toBe("Rp1.250.000");
    expect(rupiahSigned(0)).toBe("Rp0");
    expect(rupiahSigned(null)).toBe("Rp0");
  });
});

describe("dayHeading", () => {
  const now = new Date(2026, 10, 29, 15, 0); // 29 Nov 2026, local
  it("hari ini dan kemarin", () => {
    expect(dayHeading(new Date(2026, 10, 29, 8, 0).toISOString(), now)).toBe("Hari ini");
    expect(dayHeading(new Date(2026, 10, 28, 23, 0).toISOString(), now)).toBe("Kemarin");
  });
  it("hari lain memakai tanggal dan bulan", () => {
    expect(dayHeading(new Date(2026, 10, 27, 10, 0).toISOString(), now)).toBe("27 Nov");
  });
  it("dayKey menyatukan satu hari lokal", () => {
    expect(dayKey(new Date(2026, 10, 27, 1, 0).toISOString())).toBe(
      dayKey(new Date(2026, 10, 27, 23, 0).toISOString()),
    );
  });
});
