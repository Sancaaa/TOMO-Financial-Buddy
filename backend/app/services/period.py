"""The one definition of a period (D-32, D-40): the user's budget cycle.

A label `YYYY-MM` means "the cycle that STARTS in that month". With cycle day 5,
`2026-10` runs from 5 Oct 00:00 to 4 Nov 23:59:59.999999 (local time). With day 1
this is the calendar month. Dashboard, analytics, history, export, budgets and the
bot all take their dates from here, so two screens can never disagree about
"this month".

Plain functions on purpose. This module must not import `budget.py` (which
imports it); the cycle day is passed in by the caller.
"""

from datetime import date, datetime, timedelta

from app.core.clock import LOCAL_TZ, now_local

# For FastAPI `Query(pattern=...)` and Pydantic `Field(pattern=...)`: a bad label is
# refused at the edge with 422, so nothing below has to parse defensively.
PERIOD_PATTERN = r"^\d{4}-(0[1-9]|1[0-2])$"


def _parts(period: str) -> tuple[int, int]:
    year, mon = (int(x) for x in period.split("-"))
    return year, mon


def _label(year: int, mon: int) -> str:
    return f"{year:04d}-{mon:02d}"


def current_period(day: int = 1) -> str:
    """Label of the cycle that holds today."""
    n = now_local()
    year, mon = n.year, n.month
    if n.day < day:  # the cycle of this month has not begun: still last month's cycle
        mon -= 1
        if mon == 0:
            mon = 12
            year -= 1
    return _label(year, mon)


def prev_period(period: str) -> str:
    year, mon = _parts(period)
    mon -= 1
    if mon == 0:
        mon = 12
        year -= 1
    return _label(year, mon)


def period_bounds(period: str, day: int = 1) -> tuple[datetime, datetime]:
    """(start, end) of the cycle, both inclusive, in local time.

    The cycle runs from (period month, `day`) to a microsecond before the same day
    of the next month. `day` is 1..28, so that date exists in every month.
    """
    year, mon = _parts(period)
    start = datetime(year, mon, day, 0, 0, 0, tzinfo=LOCAL_TZ)
    ny, nm = (year, mon + 1) if mon < 12 else (year + 1, 1)
    end = datetime(ny, nm, day, 0, 0, 0, tzinfo=LOCAL_TZ) - timedelta(microseconds=1)
    return start, end


def cycle_length(period: str, day: int = 1) -> int:
    """Number of days in the cycle."""
    start, end = period_bounds(period, day)
    return (end.date() - start.date()).days + 1


def period_of(d: date, day: int = 1) -> str:
    """Label of the cycle that holds the calendar date `d`."""
    year, mon = d.year, d.month
    if d.day < day:  # before the cycle of its own month began: still last month's cycle
        mon -= 1
        if mon == 0:
            mon = 12
            year -= 1
    return _label(year, mon)


def add_periods(period: str, n: int) -> str:
    """The label `n` cycles after `period` (negative: before)."""
    year, mon = _parts(period)
    index = year * 12 + (mon - 1) + n
    return _label(index // 12, index % 12 + 1)


def periods_between(first: str, last: str) -> int:
    """How many cycles from `first` through `last`, both counted; 0 or less when `last` is earlier."""
    (y1, m1), (y2, m2) = _parts(first), _parts(last)
    return (y2 * 12 + m2) - (y1 * 12 + m1) + 1
