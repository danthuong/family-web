import re
import unicodedata

_SPACES = re.compile(r"\s+")


def strip_accents(text: str) -> str:
    """Bỏ dấu tiếng Việt: 'Nguyễn Văn Đức' → 'Nguyen Van Duc'."""
    text = text.replace("đ", "d").replace("Đ", "D")
    decomposed = unicodedata.normalize("NFD", text)
    return "".join(c for c in decomposed if unicodedata.category(c) != "Mn")


def normalize_name(*names: str | None) -> str:
    """Chuẩn hoá tên để tìm kiếm / dò trùng: bỏ dấu, chữ thường, gộp khoảng trắng."""
    parts = (_SPACES.sub(" ", strip_accents(n).lower()).strip() for n in names if n)
    return " | ".join(p for p in parts if p)
