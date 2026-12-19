"""Chuẩn hoá dữ liệu nhập: tên, số điện thoại, địa danh, ngày tháng."""

import pytest
from pydantic import ValidationError

from app.core.normalize import normalize_name, normalize_phone, normalize_place
from app.schemas.person import PersonData


@pytest.mark.parametrize(
    ("raw", "out"),
    [
        ("ĐÀO  minh tài", "Đào Minh Tài"),
        ("  đào thị lan ", "Đào Thị Lan"),
        ("Nguyễn T. Lan", "Nguyễn T. Lan"),
        ("đào-văn an", "Đào-Văn An"),
    ],
)
def test_name_title_case(raw: str, out: str) -> None:
    assert normalize_name(raw) == out


@pytest.mark.parametrize("bad", ["Đào 123", "Tài@", "<script>", "   "])
def test_name_rejects_junk(bad: str) -> None:
    with pytest.raises(ValueError):
        normalize_name(bad)


@pytest.mark.parametrize(
    ("raw", "out"),
    [
        ("0912.345.678", "0912345678"),
        ("+84 912 345 678", "0912345678"),
        ("84912345678", "0912345678"),
        ("(024) 3825 1234", "02438251234"),
        ("+1 415 555 0100", "+14155550100"),
        ("0049 30 123456", "+4930123456"),
    ],
)
def test_phone(raw: str, out: str) -> None:
    assert normalize_phone(raw) == out


@pytest.mark.parametrize("bad", ["12345", "0912abc", "091234567890"])
def test_phone_rejects(bad: str) -> None:
    with pytest.raises(ValueError):
        normalize_phone(bad)


def test_place() -> None:
    assert (
        normalize_place("thôn đông ,  xã an lạc,TP hải phòng")
        == "Thôn Đông, Xã An Lạc, TP Hải Phòng"
    )


def test_person_data_normalizes_and_checks_dates() -> None:
    p = PersonData.model_validate(
        {
            "full_name": "đào  văn  khang",
            "phone": "+84 912 345 678",
            "death_y": 1990,
            "birth_y": 1920,
        }
    )
    assert p.full_name == "Đào Văn Khang"
    assert p.phone == "0912345678"
    assert p.is_living is False  # có năm mất → đã mất
    for bad in (
        {"birth_y": 1950, "birth_m": 2, "birth_d": 30},  # 30/2
        {"birth_y": 1950, "birth_m": 4, "birth_d": 30, "birth_lunar": True, "death_y": 1940},
        {"birth_y": 2999},
        {"death_y": 1990, "is_living": True},
        {"birth_m": 5, "birth_d": 31, "birth_lunar": True},  # tháng âm tối đa 30 ngày
    ):
        with pytest.raises(ValidationError):
            PersonData.model_validate(bad)
    # 29/2 khi chưa rõ năm vẫn hợp lệ.
    PersonData.model_validate({"birth_m": 2, "birth_d": 29})


def test_place_keeps_parenthesized_note() -> None:
    assert (
        normalize_place("xã an lạc, TP Hải Phòng (Hải Dương cũ)")
        == "Xã An Lạc, TP Hải Phòng (Hải Dương cũ)"
    )
