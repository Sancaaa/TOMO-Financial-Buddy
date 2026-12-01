import { describe, expect, it } from "vitest";
import {
  forecastSentence, frequencyLabel, goalEtaLine, goalNeedLine, incomeSourceNote, installmentLabel, planEdit, planUndo,
  readAmount, recurringBody, recurringFormOf, recurringStatus, sortGoalsByPriority, tabFromPath, tabPath,
} from "./plan";

describe("tabs and URLs", () => {
  it("maps a path to its tab and back", () => {
    expect(tabFromPath("/rencana/budget")).toBe("budget");
    expect(tabFromPath("/rencana/tagihan")).toBe("tagihan");
    expect(tabFromPath("/rencana/target/12")).toBe("target");
    expect(tabPath("tagihan")).toBe("/rencana/tagihan");
  });
  it("has no tab for /rencana or an unknown segment", () => {
    expect(tabFromPath("/rencana")).toBeNull();
    expect(tabFromPath("/rencana/")).toBeNull();
    expect(tabFromPath("/rencana/lain")).toBeNull();
    expect(tabFromPath("/riwayat")).toBeNull();
  });
});

describe("sortGoalsByPriority", () => {
  it("orders high (1) -> medium (2) -> low (3), preserving id order on ties", () => {
    const out = sortGoalsByPriority([
      { id: 4, priority: 3 },
      { id: 2, priority: 1 },
      { id: 3, priority: 2 },
      { id: 1, priority: 1 },
    ]);
    expect(out.map((g) => g.id)).toEqual([1, 2, 3, 4]);
  });
});

describe("frequencyLabel", () => {
  it("weekly names the weekday", () => {
    expect(frequencyLabel({ frequency: "weekly", weekday: 0, month: null, day_of_month: null })).toBe("tiap Senin");
    expect(frequencyLabel({ frequency: "weekly", weekday: 6, month: null, day_of_month: null })).toBe("tiap Minggu");
  });
  it("monthly names the day", () => {
    expect(frequencyLabel({ frequency: "monthly", weekday: null, month: null, day_of_month: 5 })).toBe("tiap tgl 5");
  });
  it("yearly names day and month", () => {
    expect(frequencyLabel({ frequency: "yearly", weekday: null, month: 8, day_of_month: 17 })).toBe("tiap 17 Agu");
  });
  it("interval names the day cadence", () => {
    expect(frequencyLabel({ frequency: "interval", weekday: null, month: null, day_of_month: null, interval_days: 28 })).toBe("tiap 28 hari");
  });
});

describe("installments", () => {
  it("counts the next payment, and says when it is paid off", () => {
    expect(installmentLabel({ runs_done: 2, payments_total: 12, payments_left: 10 })).toBe("ke-3 dari 12");
    expect(installmentLabel({ runs_done: 12, payments_total: 12, payments_left: 0 })).toBe("lunas, 12 dari 12");
    expect(installmentLabel({ runs_done: 4, payments_total: null, payments_left: null })).toBeNull();
  });
  it("tells an installment that finished from a paused item", () => {
    expect(recurringStatus({ active: true, is_installment: false, payments_left: null })).toBe("aktif");
    expect(recurringStatus({ active: false, is_installment: false, payments_left: null })).toBe("jeda");
    expect(recurringStatus({ active: false, is_installment: true, payments_left: 0 })).toBe("selesai");
    expect(recurringStatus({ active: false, is_installment: true, payments_left: 3 })).toBe("jeda");
  });
});

describe("readAmount", () => {
  it("reads digits, dots included", () => {
    expect(readAmount("1.500.000")).toEqual({ ok: true, amount: 1500000 });
  });
  it("empty and 0 mean no plan", () => {
    expect(readAmount("")).toEqual({ ok: true, amount: null });
    expect(readAmount("0")).toEqual({ ok: true, amount: null });
  });
  it("refuses more than the server takes", () => {
    expect(readAmount("1000000000000001").ok).toBe(false);
    expect(readAmount("99999999999999999999").ok).toBe(false);
    expect(readAmount("1000000000000000")).toEqual({ ok: true, amount: 10 ** 15 });
  });
});

const row = (over: Partial<Parameters<typeof planEdit>[0]> = {}) => ({
  category_id: 7,
  plan_source: "default" as const,
  base: 500000 as number | null,
  default: 500000 as number | null,
  ...over,
});

describe("planEdit", () => {
  it("does nothing when the text did not change", () => {
    expect(planEdit(row(), "500000", "forever", "2026-12").kind).toBe("none");
    expect(planEdit(row({ plan_source: "none", base: null, default: null }), "", "forever", "2026-12").kind).toBe("none");
  });
  it("rejects too big a number", () => {
    expect(planEdit(row(), "9".repeat(17), "forever", "2026-12").kind).toBe("invalid");
  });
  it("seterusnya writes the default and can be undone to the old default", () => {
    const r = planEdit(row(), "600000", "forever", "2026-12");
    expect(r).toEqual({
      kind: "save",
      put: { category_id: 7, amount: 600000, period: null },
      undo: { category_id: 7, amount: 500000, period: null },
      note: null,
    });
  });
  it("hanya periode ini writes an override for that period", () => {
    const r = planEdit(row(), "600000", "period", "2026-12");
    expect(r.kind === "save" && r.put).toEqual({ category_id: 7, amount: 600000, period: "2026-12" });
    // there was no override, so undoing it removes the override
    expect(r.kind === "save" && r.undo).toEqual({ category_id: 7, amount: null, period: "2026-12" });
  });
  it("undoing a change over an override writes the old override back", () => {
    const r = planEdit(row({ plan_source: "override", base: 450000 }), "700000", "period", "2026-12");
    expect(r.kind === "save" && r.undo).toEqual({ category_id: 7, amount: 450000, period: "2026-12" });
  });
  it("a row with no plan undoes to no plan", () => {
    const r = planEdit(row({ plan_source: "none", base: null, default: null }), "250000", "forever", "2026-12");
    expect(r.kind === "save" && r.undo).toEqual({ category_id: 7, amount: null, period: null });
  });
  it("clearing a cell removes the plan", () => {
    const r = planEdit(row(), "", "forever", "2026-12");
    expect(r.kind === "save" && r.put.amount).toBeNull();
  });
  it("clearing a row that has no override of its own for one period has nothing to remove", () => {
    expect(planEdit(row(), "", "period", "2026-12").kind).toBe("invalid");
  });
  it("warns when a seterusnya edit hides behind an override, and undoes to the old default", () => {
    const r = planEdit(row({ plan_source: "override", base: 450000, default: 500000 }), "700000", "forever", "2026-12");
    expect(r.kind).toBe("save");
    if (r.kind === "save") {
      expect(r.note).toContain("Hanya periode ini");
      expect(r.undo).toEqual({ category_id: 7, amount: 500000, period: null });
    }
  });
  it("with rollover the cell starts on the typed limit and undoes to it", () => {
    const rolled = row({ base: 500000 }); // plan 650 000 = 500 000 + 150 000 rollover
    expect(planEdit(rolled, "500000", "forever", "2026-12").kind).toBe("none");
    const r = planEdit(rolled, "600000", "forever", "2026-12");
    expect(r.kind === "save" && r.undo).toEqual({ category_id: 7, amount: 500000, period: null });
    // an override for one period, written over a default row, is undone by removing it
    expect(planUndo(rolled, "period", "2026-12")).toEqual({ category_id: 7, amount: null, period: "2026-12" });
  });
});

describe("sentences from the server's numbers", () => {
  it("forecast: below zero first, then the next income, then the horizon", () => {
    expect(forecastSentence({ first_below_zero: "2026-12-25", next_income: "2027-01-01" }, 90)).toBe(
      "Saldo diperkirakan di bawah nol pada 25 Des",
    );
    expect(forecastSentence({ first_below_zero: null, next_income: "2027-01-01" }, 90)).toBe("Saldo cukup sampai gajian 1 Jan");
    expect(forecastSentence({ first_below_zero: null, next_income: null }, 90)).toBe("Saldo cukup sampai 90 hari ke depan");
  });
  it("income source", () => {
    expect(incomeSourceNote("categories")).toBe("dari rencana pemasukan");
    expect(incomeSourceNote("usual", 3)).toBe("perkiraan dari rata-rata 3 periode");
    expect(incomeSourceNote("period", 3)).toContain("khusus");
    expect(incomeSourceNote("usual")).toBe("perkiraan dari rata-rata periode sebelumnya");
    expect(incomeSourceNote("none")).toBe("isi di tabel Pemasukan");
  });
  it("goal lines", () => {
    expect(goalNeedLine({ need_per_period: 350000, achieved: false })).toBe("perlu Rp350.000 per periode");
    expect(goalNeedLine({ need_per_period: null, achieved: false })).toBeNull();
    expect(goalEtaLine({ achieved: false, eta_label: "Maret 2027" })).toBe("perkiraan tercapai: Maret 2027");
    expect(goalEtaLine({ achieved: false, eta_label: null })).toBe("Belum bisa diperkirakan, setor dulu sekali");
    expect(goalEtaLine({ achieved: true, eta_label: null })).toBe("Sudah tercapai");
  });
});

describe("recurringBody", () => {
  const base = recurringFormOf();
  const ok = (f: Parameters<typeof recurringBody>[0]) => {
    const r = recurringBody(f);
    if (!r.ok) throw new Error(r.message);
    return r.body;
  };
  it("monthly: day of month, no weekday or month, no end", () => {
    const b = ok({ ...base, amount: "900000", day: "5", description: " Kos " });
    expect(b).toMatchObject({ amount: 900000, frequency: "monthly", weekday: null, month: null, day_of_month: 5, ends_after: null, end_date: null, description: "Kos" });
  });
  it("weekly: a weekday and no day of month", () => {
    const b = ok({ ...base, amount: "50000", frequency: "weekly", weekday: "2" });
    expect(b.weekday).toBe(2);
    expect("day_of_month" in b).toBe(false);
  });
  it("yearly: a month and a day", () => {
    const b = ok({ ...base, amount: "300000", frequency: "yearly", month: "8", day: "17" });
    expect(b).toMatchObject({ month: 8, day_of_month: 17, weekday: null, interval_days: null });
  });
  it("interval: sends interval_days and optional start_date", () => {
    const b = ok({ ...base, amount: "100000", frequency: "interval", intervalDays: "28", startDate: "2026-12-01" });
    expect(b).toMatchObject({ frequency: "interval", interval_days: 28, start_date: "2026-12-01", weekday: null, month: null });
    expect(recurringBody({ ...base, amount: "100000", frequency: "interval", intervalDays: "0" }).ok).toBe(false);
    expect(recurringBody({ ...base, amount: "100000", frequency: "interval", intervalDays: "400" }).ok).toBe(false);
  });
  it("installment by count sends ends_after only", () => {
    const b = ok({ ...base, amount: "250000", installment: true, endMode: "count", endsAfter: "12" });
    expect(b).toMatchObject({ ends_after: 12, end_date: null });
  });
  it("installment by date sends end_date only", () => {
    const b = ok({ ...base, amount: "250000", installment: true, endMode: "date", endDate: "2027-06-05" });
    expect(b).toMatchObject({ ends_after: null, end_date: "2027-06-05" });
  });
  it("an item that is no longer an installment clears both ends", () => {
    const b = ok({ ...base, amount: "250000", installment: false, endMode: "count", endsAfter: "12" });
    expect(b).toMatchObject({ ends_after: null, end_date: null });
  });
  it("asks for what is missing", () => {
    expect(recurringBody({ ...base, amount: "" }).ok).toBe(false);
    expect(recurringBody({ ...base, amount: "1", installment: true, endsAfter: "" }).ok).toBe(false);
    expect(recurringBody({ ...base, amount: "1", installment: true, endsAfter: "601" }).ok).toBe(false);
    expect(recurringBody({ ...base, amount: "1", installment: true, endMode: "date", endDate: "" }).ok).toBe(false);
  });
  it("clamps the day into 1..28", () => {
    expect(ok({ ...base, amount: "1", day: "31" }).day_of_month).toBe(28);
    expect(ok({ ...base, amount: "1", day: "0" }).day_of_month).toBe(1);
  });
});
