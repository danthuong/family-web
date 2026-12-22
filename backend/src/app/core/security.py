import asyncio
import hashlib
import hmac
import re
import secrets
from concurrent.futures import ThreadPoolExecutor

from pwdlib import PasswordHash

from app.core.config import get_settings
from app.core.text import strip_accents

_hasher = PasswordHash.recommended()  # Argon2id

# Dùng khi email không tồn tại: vẫn tốn thời gian verify như bình thường
# → kẻ tấn công không đoán được email nào đã đăng ký qua thời gian phản hồi.
_DUMMY_HASH = _hasher.hash(secrets.token_urlsafe(16))

# Mỗi lần băm tốn ~50ms CPU và 64MB RAM. Chạy ở luồng riêng để không chặn các request khác,
# và giới hạn số lần băm cùng lúc để nhiều người đăng nhập một lượt không làm hết RAM.
_HASH_THREADS = 2
_hash_pool = ThreadPoolExecutor(max_workers=_HASH_THREADS, thread_name_prefix="argon2")

PASSWORD_MIN = 10
PASSWORD_MAX = 128

# Danh sách rút gọn các mật khẩu phổ biến (offline, không gọi dịch vụ ngoài).
_COMMON_PASSWORDS = frozenset(
    {
        "1234567890",
        "12345678910",
        "0123456789",
        "1111111111",
        "0000000000",
        "1234512345",
        "1122334455",
        "9876543210",
        "123456789a",
        "a123456789",
        "qwertyuiop",
        "asdfghjkl1",
        "password12",
        "password123",
        "password1234",
        "iloveyou12",
        "abc1234567",
        "abcd123456",
        "qwerty1234",
        "qwerty12345",
        "matkhau123",
        "matkhau1234",
        "anhyeuem123",
        "emyeuanh123",
        "giapha1234",
        "giapha12345",
        "admin12345",
        "admin123456",
        "welcome123",
        "changeme123",
    }
)


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str | None) -> tuple[bool, str | None]:
    """Trả về (đúng?, hash mới nếu cần băm lại theo tham số mới)."""
    if password_hash is None:
        _hasher.verify(password, _DUMMY_HASH)
        return False, None
    return _hasher.verify_and_update(password, password_hash)


async def hash_password_async(password: str) -> str:
    """Dùng trong API. Gọi khi KHÔNG giữ kết nối database (có thể phải xếp hàng chờ)."""
    return await asyncio.get_running_loop().run_in_executor(_hash_pool, hash_password, password)


async def verify_password_async(
    password: str, password_hash: str | None
) -> tuple[bool, str | None]:
    """Như `verify_password`, dùng trong API. Gọi khi KHÔNG giữ kết nối database."""
    return await asyncio.get_running_loop().run_in_executor(
        _hash_pool, verify_password, password, password_hash
    )


def _alnum(text: str) -> str:
    """Bỏ dấu, chữ thường, chỉ giữ chữ và số: 'Nguyễn-Văn An' → 'nguyenvanan'."""
    return re.sub(r"[^a-z0-9]", "", strip_accents(text).lower())


def password_problem(password: str, *, email: str = "", full_name: str = "") -> str | None:
    """Trả về lý do mật khẩu yếu (tiếng Việt), hoặc None nếu đạt."""
    if len(password) < PASSWORD_MIN:
        return f"Mật khẩu phải có ít nhất {PASSWORD_MIN} ký tự."
    if len(password) > PASSWORD_MAX:
        return f"Mật khẩu tối đa {PASSWORD_MAX} ký tự."
    lowered = password.lower()
    if lowered in _COMMON_PASSWORDS or len(set(password)) < 4:
        return "Mật khẩu quá dễ đoán. Hãy dùng một cụm từ dài hơn."
    local = email.split("@")[0].lower()
    if len(local) >= 4 and local in lowered:
        return "Mật khẩu không được chứa email của bạn."
    compact_name = _alnum(full_name)
    if len(compact_name) >= 4 and compact_name in _alnum(password):
        return "Mật khẩu không được chứa họ tên của bạn."
    return None


def new_token() -> tuple[str, str]:
    """Sinh token ngẫu nhiên 256-bit. Trả về (token gốc gửi cho người dùng, bản hash lưu DB)."""
    raw = secrets.token_urlsafe(32)
    return raw, hash_token(raw)


def hash_token(raw: str) -> str:
    key = get_settings().secret_key.encode()
    return hmac.new(key, raw.encode(), hashlib.sha256).hexdigest()
