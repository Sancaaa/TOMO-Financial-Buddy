import { describe, expect, it } from "vitest";
import { parsePeriod, shiftPeriod } from "./period";

describe("parsePeriod", () => {
  it("accepts YYYY-MM", () => {
    expect(parsePeriod("2026-11")).toBe("2026-11");
  });
  it("rejects anything else", () => {
    expect(parsePeriod("2026-13")).toBeNull();
    expect(parsePeriod("2026-1")).toBeNull();
    expect(parsePeriod("2026-11-01")).toBeNull();
    expect(parsePeriod("")).toBeNull();
    expect(parsePeriod(null)).toBeNull();
  });
});

describe("shiftPeriod", () => {
  it("moves one month back and forward", () => {
    expect(shiftPeriod("2026-11", -1)).toBe("2026-10");
    expect(shiftPeriod("2026-11", 1)).toBe("2026-12");
  });
  it("crosses New Year in both directions", () => {
    expect(shiftPeriod("2026-01", -1)).toBe("2025-12");
    expect(shiftPeriod("2026-12", 1)).toBe("2027-01");
  });
  it("moves several months", () => {
    expect(shiftPeriod("2026-03", -14)).toBe("2025-01");
  });
  it("leaves a malformed label alone", () => {
    expect(shiftPeriod("nope", 1)).toBe("nope");
  });
});
