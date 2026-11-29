import { describe, expect, it } from "vitest";
import { barHeights, forecastLayout, nearestIndex, fractions, linePoints, maxOf, polyline, stackLayout } from "./chartGeom";

describe("barHeights", () => {
  it("scales to the largest value", () => {
    expect(barHeights([50, 100, 0], 100)).toEqual([50, 100, 0]);
  });
  it("keeps a tiny value visible and a zero flat", () => {
    expect(barHeights([1, 1000], 100)).toEqual([2, 100]);
    expect(barHeights([0, 0], 100)).toEqual([0, 0]);
  });
});

describe("maxOf and fractions", () => {
  it("never returns less than 1", () => {
    expect(maxOf([])).toBe(1);
    expect(maxOf([0, 0])).toBe(1);
  });
  it("is relative to the largest", () => {
    expect(fractions([25, 100, 0])).toEqual([0.25, 1, 0]);
  });
});

describe("stackLayout", () => {
  const periods = [
    { label: "a", parts: [{ key: 1, value: 30 }, { key: 2, value: 70 }] },
    { label: "b", parts: [{ key: 1, value: 25 }, { key: 2, value: 0 }] },
  ];
  const bars = stackLayout(periods, 200, 100);
  it("fills the height with the tallest stack, first part at the bottom", () => {
    const [seg1, seg2] = bars[0].segments;
    expect(seg1).toMatchObject({ key: 1, y: 70, h: 30 });
    expect(seg2).toMatchObject({ key: 2, y: 0, h: 70 });
  });
  it("scales other bars against it and skips zero parts", () => {
    expect(bars[1].segments).toHaveLength(1);
    expect(bars[1].segments[0]).toMatchObject({ key: 1, y: 75, h: 25 });
  });
  it("puts one bar per slot, inside the width", () => {
    expect(bars[0].x).toBeLessThan(bars[1].x);
    expect(bars[1].x + bars[1].width).toBeLessThanOrEqual(200);
  });
  it("copes with nothing to draw", () => {
    expect(stackLayout([{ label: "a", parts: [] }], 100, 50)[0].segments).toEqual([]);
    expect(stackLayout([], 100, 50)).toEqual([]);
  });
});

describe("linePoints", () => {
  it("runs from the left edge to the right, lowest value at the bottom", () => {
    const { points, zeroY } = linePoints([10, 20, 30], 100, 50);
    expect(points[0]).toEqual({ x: 0, y: 50 });
    expect(points[2]).toEqual({ x: 100, y: 0 });
    expect(zeroY).toBeNull();
  });
  it("finds the zero line when the values cross it", () => {
    expect(linePoints([-10, 10], 100, 100).zeroY).toBe(50);
  });
  it("draws a flat line through the middle and a single value in the centre", () => {
    expect(linePoints([5, 5], 100, 40).points.map((p) => p.y)).toEqual([20, 20]);
    expect(linePoints([5], 100, 40).points).toEqual([{ x: 50, y: 20 }]);
    expect(linePoints([], 100, 40).points).toEqual([]);
  });
  it("writes a polyline", () => {
    expect(polyline([{ x: 0, y: 1 }, { x: 2.25, y: 3 }])).toBe("0.0,1.0 2.3,3.0");
  });
});

describe("forecastLayout", () => {
  it("splits the line into a solid past and a dashed forecast that meet at today", () => {
    const g = forecastLayout([100, 80, 60], [50, 40], 400, 100);
    expect(g.all).toHaveLength(5);
    expect(g.past).toHaveLength(3);
    expect(g.future).toHaveLength(3); // today again, then the two forecast days
    expect(g.future[0]).toEqual(g.past[2]);
    expect(g.todayX).toBe(g.past[2].x);
  });
  it("uses one scale: the first value is the top, the last the bottom of a falling line", () => {
    const g = forecastLayout([100, 50], [0], 200, 100);
    expect(g.all[0].y).toBe(0);
    expect(g.all[2].y).toBe(100);
  });
  it("draws a zero line only when the balance crosses it", () => {
    expect(forecastLayout([100], [50, -50], 200, 100).zeroY).not.toBeNull();
    expect(forecastLayout([100], [50, 20], 200, 100).zeroY).toBeNull();
  });
  it("copes with no past", () => {
    const g = forecastLayout([], [10, 20], 100, 50);
    expect(g.past).toHaveLength(0);
    expect(g.future).toHaveLength(2);
  });
});

describe("nearestIndex", () => {
  it("maps a fraction of the width to the nearest point", () => {
    expect(nearestIndex(0, 5)).toBe(0);
    expect(nearestIndex(0.5, 5)).toBe(2);
    expect(nearestIndex(1, 5)).toBe(4);
    expect(nearestIndex(1.4, 5)).toBe(4);
    expect(nearestIndex(-1, 5)).toBe(0);
    expect(nearestIndex(0.5, 1)).toBe(0);
  });
});
