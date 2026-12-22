"""Chuẩn hoá dữ liệu người dùng nhập (tên, số điện thoại, địa danh, chữ một dòng).

Backend là chốt chặn chính: mọi payload đều đi qua đây, dù frontend đã kiểm tra trước.
Dùng qua các kiểu Annotated ở cuối file (PersonName, Phone, PlaceText, LineText…).
"""

import re
import unicodedata
from typing import Annotated

from pydantic import AfterValidator, Field

_SPACES = re.compile(r"\s+")
# Chữ cái (mọi ngôn ngữ, gồm chữ có dấu), dấu cách, gạch nối, nháy đơn, dấu chấm viết tắt.
_NAME_OK = re.compile(r"^[^\W\d_]+(?:\.?[ \-'][^\W\d_]+)*\.?$")


def clean_line(s: str) -> str:
    """NFC, bỏ ký tự điều khiển, gộp khoảng trắng, cắt hai đầu."""
    s = unicodedata.normalize("NFC", s)
    s = "".join(ch for ch in s if unicodedata.category(ch)[0] != "C" or ch in "\t\n ")
    return _SPACES.sub(" ", s).strip()


# Ký tự đảo chiều chữ: có thể dùng để giả nội dung hiển thị.
_BIDI = set("\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069")


def clean_lines(s: str) -> str:
    """Chữ nhiều dòng (bình luận): giữ xuống dòng và emoji ghép, bỏ ký tự điều khiển,
    tối đa một dòng trống liền nhau."""
    s = unicodedata.normalize("NFC", s).replace("\r\n", "\n").replace("\r", "\n")
    s = "".join(
        ch for ch in s if ch == "\n" or (unicodedata.category(ch) != "Cc" and ch not in _BIDI)
    )
    return re.sub(r"\s*\n\s*\n\s*", "\n\n", s).strip()


def _cap(word: str) -> str:
    return word[:1].upper() + word[1:].lower() if word else word


def title_name(s: str) -> str:
    """'ĐÀO  minh-tài' → 'Đào Minh-Tài': viết hoa chữ đầu mỗi từ, phần còn lại viết thường."""
    out = []
    for word in s.split(" "):
        out.append("-".join(_cap(part) for part in word.split("-")))
    return " ".join(out)


def normalize_name(s: str) -> str:
    s = clean_line(s)
    if not s:
        raise ValueError("Tên không được để trống.")
    if not _NAME_OK.match(s):
        raise ValueError("Tên chỉ gồm chữ cái, dấu cách, dấu gạch nối (-) hoặc nháy đơn (').")
    return title_name(s)


def _cap_first(word: str) -> str:
    # Giữ nguyên chữ viết tắt như "TP", "TX"; chỉ viết hoa chữ cái đầu.
    return word[:1].upper() + word[1:] if word else word


def normalize_place(s: str) -> str:
    """'thôn đông ,  xã an lạc,TP hải phòng' → 'Thôn Đông, Xã An Lạc, TP Hải Phòng'."""
    s = clean_line(s)
    out = []
    for part in (p.strip() for p in s.split(",")):
        if not part:
            continue
        words, depth = [], 0
        for w in part.split(" "):
            # Phần trong ngoặc là ghi chú ("(Hải Dương cũ)"): giữ nguyên cách viết.
            words.append(w if depth > 0 or w.startswith("(") else _cap_first(w))
            depth += w.count("(") - w.count(")")
        out.append(" ".join(words))
    return ", ".join(out)


def normalize_phone(s: str) -> str:
    """Số Việt Nam → 0xxxxxxxxx (10–11 số); số nước ngoài → +<mã nước><số> (8–15 số)."""
    raw = clean_line(s)
    if not raw:
        raise ValueError("Số điện thoại trống.")
    if re.search(r"[^\d+\s.\-()]", raw):
        raise ValueError("Số điện thoại chỉ gồm chữ số (có thể có dấu +, cách, chấm, gạch).")
    plus = raw.startswith("+") or raw.startswith("00")
    digits = re.sub(r"\D", "", raw)
    if raw.startswith("00"):
        digits = digits[2:]
    if plus or (digits.startswith("84") and len(digits) in (11, 12)):
        if digits.startswith("84"):
            digits = "0" + digits[2:]
        else:
            if not 8 <= len(digits) <= 15:
                raise ValueError("Số nước ngoài cần mã quốc gia và 8–15 chữ số.")
            return "+" + digits
    if not digits.startswith("0") or len(digits) not in (10, 11):
        raise ValueError("Số Việt Nam gồm 10–11 chữ số, bắt đầu bằng 0 (hoặc +84).")
    return digits


def opt(fn):
    """Áp dụng fn; chuỗi rỗng sau khi làm sạch thì thành None."""

    def run(v: str | None) -> str | None:
        if v is None:
            return None
        if not clean_line(v):
            return None
        return fn(v)

    return run


def _cap_first_only(s: str) -> str:
    return s[:1].upper() + s[1:]


_S200 = Annotated[str, Field(max_length=200)]
_S300 = Annotated[str, Field(max_length=300)]
_S50 = Annotated[str, Field(max_length=50)]

PersonName = Annotated[str, Field(max_length=200), AfterValidator(normalize_name)]
OptPersonName = Annotated[_S200 | None, AfterValidator(opt(normalize_name))]
NickText = Annotated[_S200 | None, AfterValidator(opt(lambda v: _cap_first_only(clean_line(v))))]
Phone = Annotated[_S50 | None, AfterValidator(opt(normalize_phone))]
PlaceText = Annotated[_S300 | None, AfterValidator(opt(normalize_place))]
LineText = Annotated[_S200 | None, AfterValidator(opt(clean_line))]
# Tên trường, tổ chức: chỉ viết hoa chữ đầu ("Đại học Bách khoa"), giữ nguyên phần còn lại.
CapLine300 = Annotated[_S300 | None, AfterValidator(opt(lambda v: _cap_first_only(clean_line(v))))]
