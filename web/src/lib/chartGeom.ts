// Chart geometry only: where to put a bar or a point on a canvas. It scales the values it is
// given against the largest one; nothing here is shown as a number (money maths stays on the
// server, CLAUDE.md). Pure, so it is tested without a browser.

/** The largest value, never below 1 (so a chart of zeros does not divide by zero). */
export function maxOf(values: number[]): number {
  return Math.max(1, ...values);
}

/** Heights in 0..chartH, scaled to the largest value. A value above 0 is at least `minPx` tall so it stays visible. */
export function barHeights(values: number[], chartH: number, minPx = 2): number[] {
  const max = maxOf(values);
  return values.map((v) => (v <= 0 ? 0 : Math.max(minPx, (v / max) * chartH)));
}

export interface StackPart {
  key: number; // the account id
  value: number;
}

export interface StackSegment extends StackPart {
  y: number;
  h: number;
}

export interface StackBar {
  label: string;
  x: number;
  width: number;
  segments: StackSegment[];
}

/**
 * Stacked bars, one per period. The tallest bar (the largest stack) fills `chartH`; every other
 * bar is scaled against it, and a segment is its share of that scale. Segments of 0 are left
 * out. The first part sits at the bottom, the next above it, and so on.
 */
export function stackLayout(
  periods: { label: string; parts: StackPart[] }[],
  width: number,
  chartH: number,
  left = 0,
): StackBar[] {
  const totals = periods.map((p) => p.parts.reduce((s, x) => s + x.value, 0)); // scale only
  const max = maxOf(totals);
  const n = Math.max(1, periods.length);
  const slot = (width - left) / n;
  const barW = Math.min(36, slot * 0.6);
  return periods.map((p, i) => {
    let y = chartH;
    const segments: StackSegment[] = [];
    for (const part of p.parts) {
      if (part.value <= 0) continue;
      const h = Math.max(1, (part.value / max) * chartH);
      y -= h;
      segments.push({ ...part, y, h });
    }
    return { label: p.label, x: left + i * slot + (slot - barW) / 2, width: barW, segments };
  });
}

export interface LinePoint {
  x: number;
  y: number;
}

/**
 * Points of a line chart: the first value at the left edge, the last at the right, the lowest
 * value at the bottom and the highest at the top. A flat line runs through the middle.
 * `zeroY` is where 0 falls on that scale (null when 0 is outside the values), for a zero line.
 */
export function linePoints(
  values: number[],
  width: number,
  height: number,
): { points: LinePoint[]; zeroY: number | null } {
  if (values.length === 0) return { points: [], zeroY: null };
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo;
  const yOf = (v: number) => (span === 0 ? height / 2 : height - ((v - lo) / span) * height);
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  return {
    points: values.map((v, i) => ({ x: values.length > 1 ? i * step : width / 2, y: yOf(v) })),
    zeroY: span > 0 && lo < 0 && hi > 0 ? yOf(0) : null,
  };
}

/** The "x,y x,y" text of an SVG polyline. */
export function polyline(points: LinePoint[]): string {
  return points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
}

/** Each value as a fraction 0..1 of the largest, for horizontal bars. */
export function fractions(values: number[]): number[] {
  const max = maxOf(values);
  return values.map((v) => (v <= 0 ? 0 : v / max));
}

export interface ForecastGeom {
  /** the solid part: the past days up to and including today */
  past: LinePoint[];
  /** the dashed part: starts AT today's point so the two parts meet, then the forecast days */
  future: LinePoint[];
  /** every point in order (past, then future), for markers and hover */
  all: LinePoint[];
  zeroY: number | null;
  todayX: number;
}

/**
 * One scale for the past and the forecast, so the line does not jump where they meet. The
 * forecast part repeats today's point as its first point: a solid and a dashed polyline that
 * start and end on the same spot read as one line that turns into a guess (pages.md 6.5).
 */
export function forecastLayout(past: number[], future: number[], width: number, height: number): ForecastGeom {
  const { points, zeroY } = linePoints([...past, ...future], width, height);
  const today = Math.max(0, past.length - 1);
  return {
    past: points.slice(0, past.length),
    future: points.slice(today),
    all: points,
    zeroY,
    todayX: points[today]?.x ?? 0,
  };
}

/** The index of the point nearest to a horizontal position given as a 0..1 fraction of the width. */
export function nearestIndex(fraction: number, count: number): number {
  if (count <= 1) return 0;
  return Math.min(count - 1, Math.max(0, Math.round(fraction * (count - 1))));
}
