import re
import unicodedata
from typing import Any

_SPACES = re.compile(r"\s+")
# NUL: Postgres không lưu được trong text/jsonb. Surrogate lẻ (nửa ký tự emoji bị cắt): không
# mã hoá được sang UTF-8. Người dùng bình thường không gõ ra; để lọt xuống thì thành lỗi 500.
_UNSTORABLE = re.compile("[\\x00\\ud800-\\udfff]")


def has_unstorable_text(value: Any) -> bool:
    """Có chuỗi nào (kể cả khoá, lồng trong dict/list) chứa ký tự không lưu được không."""
    stack = [value]  # không đệ quy: dữ liệu lồng quá sâu cũng không làm tràn stack
    while stack:
        v = stack.pop()
        if isinstance(v, str):
            if _UNSTORABLE.search(v):
                return True
        elif isinstance(v, dict):
            stack.extend(v.keys())
            stack.extend(v.values())
        elif isinstance(v, list | tuple):
            stack.extend(v)
    return False


def strip_accents(text: str) -> str:
    """Bỏ dấu tiếng Việt: 'Nguyễn Văn Đức' → 'Nguyen Van Duc'."""
    text = text.replace("đ", "d").replace("Đ", "D")
    decomposed = unicodedata.normalize("NFD", text)
    return "".join(c for c in decomposed if unicodedata.category(c) != "Mn")


def normalize_name(*names: str | None) -> str:
    """Chuẩn hoá tên để tìm kiếm / dò trùng: bỏ dấu, chữ thường, gộp khoảng trắng."""
    parts = (_SPACES.sub(" ", strip_accents(n).lower()).strip() for n in names if n)
    return " | ".join(p for p in parts if p)
