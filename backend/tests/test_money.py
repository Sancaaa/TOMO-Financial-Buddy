from decimal import Decimal

import pytest

from app.services.money import MAX_AMOUNT, percent, rupiah, to_whole_rupiah


def test_percent_rounds_down():
    assert percent(1, 3) == 33        # 33.33
    assert percent(2, 3) == 66        # 66.67 is NOT rounded up to 67
    assert percent(699, 1000) == 69   # 69.9
    assert percent(70, 100) == 70
    assert percent(150, 100) == 150   # over 100% is allowed


def test_percent_zero_or_negative_whole():
    assert percent(5, 0) == 0
    assert percent(5, -10) == 0


def test_percent_negative_keeps_sign_and_floors_magnitude():
    assert percent(-1, 3) == -33      # not -34
    assert percent(-50, 100) == -50


def test_to_whole_rupiah_half_up():
    assert to_whole_rupiah(Decimal("1234.5")) == 1235
    assert to_whole_rupiah(Decimal("1234.49")) == 1234
    assert to_whole_rupiah(18000.5) == 18001
    assert to_whole_rupiah("32000") == 32000


@pytest.mark.parametrize(
    "value", [None, 0, -5, 0.4, MAX_AMOUNT + 1, "abc", "NaN", float("inf"), True]
)
def test_to_whole_rupiah_rejects(value):
    assert to_whole_rupiah(value) is None


def test_to_whole_rupiah_cap_is_inclusive():
    assert to_whole_rupiah(MAX_AMOUNT) == MAX_AMOUNT


def test_rupiah_format():
    assert rupiah(0) == "Rp0"
    assert rupiah(15000) == "Rp15.000"
    assert rupiah(1234567) == "Rp1.234.567"
    assert rupiah(10**15) == "Rp1.000.000.000.000.000"
