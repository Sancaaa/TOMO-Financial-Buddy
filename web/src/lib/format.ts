// The one money formatter on this side (D-25). Amounts arrive from the API as whole
// rupiah in JSON integers, so there is nothing to convert or round here. The Python
// twin is `rupiah()` in backend/app/services/money.py and gives the same text.
export function rupiah(value: number | null | undefined): string {
  return "Rp" + (value ?? 0).toLocaleString("id-ID");
}

// Signed form for a balance that may be below zero, with a real minus sign: "−Rp89.000"
// (DESIGN.md section 7). `rupiah()` stays as it is because its Python twin gives the same text.
export function rupiahSigned(value: number | null | undefined): string {
  const v = value ?? 0;
  return v < 0 ? "−" + rupiah(-v) : rupiah(v);
}

// Short form for chart labels and chips, "Rp15 rb" / "Rp1,2 jt" (DESIGN.md section 7);
// display only. A trailing ",0" is dropped, so 1.010.000 reads "Rp1 jt".
export function rupiahShort(n: number): string {
  if (n >= 1_000_000) return "Rp" + (n / 1_000_000).toFixed(1).replace(".", ",").replace(/,0$/, "") + " jt";
  if (n >= 1_000) return "Rp" + Math.round(n / 1000) + " rb";
  return "Rp" + n;
}

const MONTHS = ["", "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

export function monthShort(ym: string): string {
  const [, m] = ym.split("-");
  return MONTHS[Number(m)] ?? ym;
}

export function monthLong(ym: string): string {
  const [y, m] = ym.split("-");
  return `${MONTHS[Number(m)]} ${y}`;
}

export function dateLabel(iso: string): string {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth() + 1]}`;
}

// "2026-11-05" -> "5 Nov". Split by hand: `new Date("2026-11-05")` is UTC midnight and
// can show the day before in a negative-offset browser.
export function shortDate(ymd: string): string {
  const [, m, d] = ymd.split("-");
  return `${Number(d)} ${MONTHS[Number(m)]}`;
}

// The label of a period (D-32, D-40). Cycle day 1 is the calendar month, so the old text
// stays ("Nov 2026"). Any other day shows the real dates the server sent, e.g.
// "5 Okt – 4 Nov 2026"; both years when the cycle crosses New Year. The Python twin is
// `range_label()` in backend/app/services/money.py.
export function periodLabel(
  month: string,
  cycleStartDay: number,
  range?: { start: string; end: string } | null,
): string {
  if (cycleStartDay === 1 || !range) return monthLong(month);
  const [startYear] = range.start.split("-");
  const [endYear] = range.end.split("-");
  const first = startYear === endYear ? shortDate(range.start) : `${shortDate(range.start)} ${startYear}`;
  return `${first} – ${shortDate(range.end)} ${endYear}`;
}

// Heading of a day group in a transaction list: "Hari ini", "Kemarin", else "27 Nov".
// Compared as local calendar days; `now` is a parameter so the test does not depend on today.
export function dayHeading(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const days = Math.round(
    (Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) -
      Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 86_400_000,
  );
  if (days === 0) return "Hari ini";
  if (days === 1) return "Kemarin";
  return dateLabel(iso);
}

// Key that groups transactions by local calendar day.
export function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function todayInput(): string {
  return dateInput(new Date().toISOString());
}

// The local calendar day of an API time, for <input type="date">. The API sends UTC (D-36), so
// slicing the text would give the UTC day: "kemarin" typed at 06.00 WIB would show two days ago.
export function dateInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// A free date range for the period control (pages.md 2.5): "1 Agu – 27 Nov 2026". The year is
// written once when both ends share it, twice when they do not; one open end reads "Sejak …" /
// "Sampai …". Both arguments are YYYY-MM-DD; "" means open.
export function rangeLabel(from: string, to: string): string {
  const year = (d: string) => d.split("-")[0];
  if (from && to) {
    const first = year(from) === year(to) ? shortDate(from) : `${shortDate(from)} ${year(from)}`;
    return `${first} – ${shortDate(to)} ${year(to)}`;
  }
  if (from) return `Sejak ${shortDate(from)} ${year(from)}`;
  if (to) return `Sampai ${shortDate(to)} ${year(to)}`;
  return "Semua waktu";
}

// "28 Nov 14.02" in the browser's local time. A time without an offset (some revision
// timestamps) is UTC, so a "Z" is added before parsing.
export function dateTimeLabel(iso: string): string {
  const d = new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : iso + "Z");
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getDate()} ${MONTHS[d.getMonth() + 1]} ${hh}.${mm}`;
}

// "14.02" for the time column of the table.
export function timeLabel(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}.${String(d.getMinutes()).padStart(2, "0")}`;
}
