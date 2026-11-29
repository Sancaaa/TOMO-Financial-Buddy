"""D-32 / D-40: one definition of "period" (the budget cycle) everywhere."""

import csv
import io
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.bot.dispatcher import handle_update
from app.core.clock import LOCAL_TZ
from app.models import Category, Receipt, Transaction, User
from app.services import period as period_mod
from app.services.budget import set_cycle_start_day
from app.services.money import range_label
from app.services.period import current_period, cycle_length, period_bounds, prev_period

# --- the functions themselves -------------------------------------------------


def test_day_one_is_the_calendar_month():
    start, end = period_bounds("2026-02", 1)
    assert start == datetime(2026, 2, 1, tzinfo=LOCAL_TZ)
    assert end == datetime(2026, 3, 1, tzinfo=LOCAL_TZ) - timedelta(microseconds=1)
    assert end.date() == date(2026, 2, 28)
    assert cycle_length("2026-02", 1) == 28
    assert cycle_length("2028-02", 1) == 29  # leap year


def test_day_five_runs_to_the_fourth_of_next_month():
    start, end = period_bounds("2026-10", 5)
    assert start == datetime(2026, 10, 5, 0, 0, 0, tzinfo=LOCAL_TZ)
    assert end == datetime(2026, 11, 4, 23, 59, 59, 999999, tzinfo=LOCAL_TZ)
    assert cycle_length("2026-10", 5) == 31


def test_december_cycle_wraps_into_january():
    for day in (1, 5):
        start, end = period_bounds("2026-12", day)
        assert start.date() == date(2026, 12, day)
        # the cycle ends a microsecond before the same day of next January
        assert end + timedelta(microseconds=1) == datetime(2027, 1, day, tzinfo=LOCAL_TZ)
    assert period_bounds("2026-12", 5)[1].date() == date(2027, 1, 4)


def test_cycles_do_not_overlap_or_leave_gaps():
    for day in (1, 5, 28):
        _, end = period_bounds("2026-09", day)
        nxt_start, _ = period_bounds("2026-10", day)
        assert nxt_start - end == timedelta(microseconds=1)


def test_prev_period_wraps_the_year():
    assert prev_period("2026-03") == "2026-02"
    assert prev_period("2026-01") == "2025-12"


def _freeze(monkeypatch, year, month, day):
    monkeypatch.setattr(
        period_mod, "now_local", lambda: datetime(year, month, day, 12, 0, tzinfo=LOCAL_TZ)
    )


def test_current_period_day_one_is_the_calendar_month(monkeypatch):
    _freeze(monkeypatch, 2026, 11, 29)
    assert current_period(1) == "2026-11"
    assert current_period() == "2026-11"


def test_current_period_before_the_cycle_day_is_the_previous_label(monkeypatch):
    _freeze(monkeypatch, 2026, 11, 4)
    assert current_period(5) == "2026-10"  # the 4th still belongs to the cycle begun 5 Oct
    _freeze(monkeypatch, 2026, 11, 5)
    assert current_period(5) == "2026-11"
    _freeze(monkeypatch, 2027, 1, 3)
    assert current_period(5) == "2026-12"  # wraps back over New Year


def test_range_label():
    assert range_label(date(2026, 10, 5), date(2026, 11, 4)) == "5 Okt – 4 Nov 2026"
    assert range_label(date(2026, 12, 5), date(2027, 1, 4)) == "5 Des 2026 – 4 Jan 2027"


# --- one scenario through every reader -----------------------------------------


def _local(y, m, d, hh=0, mm=0):
    return datetime(y, m, d, hh, mm, tzinfo=LOCAL_TZ)


@pytest.fixture()
def cycle5(auth_client, db, uid):
    """Cycle day 5 and expenses around the 4 Nov / 5 Nov boundary.

    2026-09: D  3.000  (4 Oct 23:59)
    2026-10: C  7.000  (5 Oct 00:00, first instant)   A 10.000 (4 Nov 23:30, Indomaret)
    2026-11: B 25.000  (5 Nov 00:30, Alfamart)        income 500.000 (10 Nov)
    """
    assert auth_client.put("/budgets/cycle", json={"cycle_start_day": 5}).status_code == 204
    makan = db.scalar(select(Category).where(Category.user_id == uid, Category.name == "Makan"))
    r1 = Receipt(user_id=uid, file_path="a", ocr_status="done", merchant="Indomaret")
    r2 = Receipt(user_id=uid, file_path="b", ocr_status="done", merchant="Alfamart")
    db.add_all([r1, r2])
    db.flush()

    def tx(amount, when, ttype="expense", receipt=None):
        return Transaction(
            user_id=uid, amount=amount, type=ttype, occurred_at=when,
            category_id=makan.id if ttype == "expense" else None,
            receipt_id=receipt.id if receipt else None,
        )

    db.add_all([
        tx(3000, _local(2026, 10, 4, 23, 59)),
        tx(7000, _local(2026, 10, 5, 0, 0)),
        tx(10000, _local(2026, 11, 4, 23, 30), receipt=r1),
        tx(25000, _local(2026, 11, 5, 0, 30), receipt=r2),
        tx(500000, _local(2026, 11, 10, 9, 0), ttype="income"),
    ])
    db.commit()
    return auth_client


def test_summary_splits_at_the_cycle_boundary(cycle5):
    oct_ = cycle5.get("/analytics/summary", params={"month": "2026-10"}).json()
    nov = cycle5.get("/analytics/summary", params={"month": "2026-11"}).json()
    assert (oct_["start"], oct_["end"]) == ("2026-10-05", "2026-11-04")
    assert (nov["start"], nov["end"]) == ("2026-11-05", "2026-12-04")
    assert (oct_["total_expense"], oct_["count"]) == (17000, 2)
    assert (nov["total_expense"], nov["total_income"], nov["count"]) == (25000, 500000, 2)


def test_history_and_export_use_the_same_window(cycle5):
    for month, expected in (("2026-10", [7000, 10000]), ("2026-11", [25000, 500000])):
        hist = cycle5.get("/transactions", params={"month": month}).json()
        assert sorted(t["amount"] for t in hist["items"]) == expected
        assert hist["total"] == len(expected)

        resp = cycle5.get("/export", params={"month": month})
        rows = list(csv.reader(io.StringIO(resp.text)))[1:]
        assert sorted(int(r[5]) for r in rows) == expected


def test_comparison_compares_two_cycles(cycle5):
    c = cycle5.get("/analytics/comparison", params={"month": "2026-11"}).json()
    assert (c["month"], c["prev_month"]) == ("2026-11", "2026-10")
    assert (c["start"], c["end"]) == ("2026-11-05", "2026-12-04")
    assert (c["prev_start"], c["prev_end"]) == ("2026-10-05", "2026-11-04")
    assert (c["total_expense"], c["prev_total_expense"]) == (25000, 17000)
    assert c["up"] is True
    assert c["pct"] == 47  # 8.000 / 17.000, rounded down
    assert c["driver_category"] == "Makan" and c["driver_delta"] == 8000


def test_trend_points_are_cycles(cycle5):
    pts = cycle5.get("/analytics/trend", params={"months": 3, "month": "2026-11"}).json()["points"]
    assert [p["month"] for p in pts] == ["2026-09", "2026-10", "2026-11"]
    assert [p["expense"] for p in pts] == [3000, 17000, 25000]
    assert (pts[1]["start"], pts[1]["end"]) == ("2026-10-05", "2026-11-04")
    assert pts[2]["income"] == 500000


def test_heatmap_shows_real_dates_across_two_months(cycle5):
    h = cycle5.get("/analytics/heatmap", params={"month": "2026-10"}).json()
    assert (h["start"], h["end"]) == ("2026-10-05", "2026-11-04")
    assert h["first_weekday"] == 0  # 5 Oct 2026 is a Monday
    dates = [d["date"] for d in h["days"]]
    assert dates[0] == "2026-10-05" and dates[-1] == "2026-11-04" and len(dates) == 31
    assert dates[dates.index("2026-10-31") + 1] == "2026-11-01"
    by_date = {d["date"]: d["total"] for d in h["days"]}
    assert by_date["2026-10-05"] == 7000
    assert by_date["2026-11-04"] == 10000
    assert sum(by_date.values()) == 17000  # 4 Oct and 5 Nov are outside
    nov = cycle5.get("/analytics/heatmap", params={"month": "2026-11"}).json()
    assert {d["date"]: d["total"] for d in nov["days"]}["2026-11-05"] == 25000


def test_top_merchants_follow_the_cycle(cycle5):
    for month, merchant, total in (("2026-10", "Indomaret", 10000), ("2026-11", "Alfamart", 25000)):
        res = cycle5.get("/analytics/top-merchants", params={"month": month}).json()
        assert [(m["merchant"], m["total"]) for m in res["merchants"]] == [(merchant, total)]
        assert "start" in res and "end" in res


def test_budget_overview_spending_matches(cycle5):
    oct_ = cycle5.get("/budgets", params={"period": "2026-10"}).json()
    nov = cycle5.get("/budgets", params={"period": "2026-11"}).json()
    assert (oct_["total_spent"], oct_["days_in_month"]) == (17000, 31)
    assert nov["total_spent"] == 25000


def test_month_window_consistent_with_cycle_day_five(cycle5):
    """Same as test_api's calendar test, on the cycle boundary (4 Nov 23:30 vs 5 Nov)."""
    for month in ("2026-10", "2026-11"):
        hist = cycle5.get("/transactions", params={"month": month, "limit": 200}).json()
        hist_expense = sum(t["amount"] for t in hist["items"] if t["type"] == "expense")
        summary = cycle5.get("/analytics/summary", params={"month": month}).json()
        budget = cycle5.get("/budgets", params={"period": month}).json()
        assert summary["total_expense"] == hist_expense == budget["total_spent"]


def test_month_omitted_means_the_current_cycle(cycle5):
    expected = current_period(5)
    for path in ("summary", "comparison", "heatmap", "top-merchants"):
        assert cycle5.get(f"/analytics/{path}").json()["month"] == expected
    assert cycle5.get("/analytics/trend").json()["points"][-1]["month"] == expected


def test_cycle_endpoint_tells_the_current_period(auth_client):
    c = auth_client.get("/budgets/cycle").json()
    assert c["cycle_start_day"] == 1
    assert c["current_period"] == current_period(1)
    start, end = period_bounds(c["current_period"], 1)
    assert (c["start"], c["end"]) == (str(start.date()), str(end.date()))

    auth_client.put("/budgets/cycle", json={"cycle_start_day": 5})
    c = auth_client.get("/budgets/cycle").json()
    assert c["cycle_start_day"] == 5
    assert c["current_period"] == current_period(5)
    assert c["start"].endswith("-05")
    assert date.fromisoformat(c["end"]) - date.fromisoformat(c["start"]) == timedelta(
        days=cycle_length(c["current_period"], 5) - 1
    )


@pytest.mark.parametrize("bad", ["2026-13", "2026-00", "26-01", "abc", "2026-1", "2026-01-01"])
@pytest.mark.parametrize(
    "path,param",
    [
        ("/analytics/summary", "month"),
        ("/analytics/trend", "month"),
        ("/analytics/comparison", "month"),
        ("/analytics/heatmap", "month"),
        ("/analytics/top-merchants", "month"),
        ("/transactions", "month"),
        ("/export", "month"),
        ("/budgets", "period"),
    ],
)
def test_bad_period_label_is_422(auth_client, path, param, bad):
    assert auth_client.get(path, params={param: bad}).status_code == 422


# --- the bot -----------------------------------------------------------------


class _FakeTG:
    def __init__(self):
        self.sent = []

    def send_message(self, chat_id, text, reply_markup=None):
        self.sent.append(text)
        return {"ok": True}


def test_bulan_command_uses_the_cycle(db, uid):
    user = db.get(User, uid)
    user.telegram_chat_id = "321"
    db.commit()
    set_cycle_start_day(db, uid, 5)

    period = current_period(5)
    start, end = period_bounds(period, 5)
    prev_start, _ = period_bounds(prev_period(period), 5)
    db.add_all([
        Transaction(user_id=uid, amount=25000, type="expense", occurred_at=start + timedelta(hours=1)),
        Transaction(user_id=uid, amount=10000, type="expense", occurred_at=prev_start + timedelta(days=1)),
        Transaction(user_id=uid, amount=99000, type="expense", occurred_at=end + timedelta(hours=1)),
        Transaction(user_id=uid, amount=77000, type="expense", occurred_at=start - timedelta(days=40)),
    ])
    db.commit()

    tg = _FakeTG()
    handle_update({"message": {"chat": {"id": 321}, "text": "/bulan", "message_id": 1}}, db, tg)
    text = tg.sent[-1]
    assert range_label(start.date(), end.date()) in text  # the title names the real dates
    assert "Rp25.000" in text
    assert "Rp99.000" not in text and "Rp77.000" not in text
    assert "150% lebih boros dari bulan lalu" in text  # 25.000 vs 10.000, previous cycle


def test_bulan_command_day_one_keeps_its_title(db, uid):
    user = db.get(User, uid)
    user.telegram_chat_id = "321"
    db.commit()
    tg = _FakeTG()
    handle_update({"message": {"chat": {"id": 321}, "text": "/bulan", "message_id": 1}}, db, tg)
    assert "<b>Bulan ini</b>" in tg.sent[-1]


def test_utc_storage_does_not_shift_the_boundary(db, uid):
    """A row stored in UTC at 4 Nov 17:30 UTC is 5 Nov 00:30 local: next cycle."""
    set_cycle_start_day(db, uid, 5)
    db.add(Transaction(
        user_id=uid, amount=1000, type="expense",
        occurred_at=datetime(2026, 11, 4, 17, 30, tzinfo=timezone.utc),
    ))
    db.commit()
    from app.services.summary import period_summary

    s_oct = period_summary(db, *period_bounds("2026-10", 5), uid)
    s_nov = period_summary(db, *period_bounds("2026-11", 5), uid)
    assert (s_oct.total_expense, s_nov.total_expense) == (0, 1000)
