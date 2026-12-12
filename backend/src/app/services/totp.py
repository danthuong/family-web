"""Xác thực 2 lớp bằng mã 6 số (TOTP, RFC 6238) + mã khôi phục dùng một lần."""

import hmac
import secrets
import time

import pyotp

from app.core.crypto import decrypt, encrypt
from app.core.security import hash_token
from app.models import User

ISSUER = "Gia pha dong ho"
STEP = 30
RECOVERY_COUNT = 10
_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"  # bỏ ký tự dễ nhầm (0/o, 1/l/i)


def new_secret() -> str:
    return pyotp.random_base32()


def provisioning_uri(secret: str, email: str) -> str:
    return pyotp.TOTP(secret).provisioning_uri(name=email, issuer_name=ISSUER)


def set_pending_secret(user: User, secret: str) -> None:
    user.totp_secret_enc = encrypt(secret)
    user.totp_enabled_at = None
    user.totp_last_step = None
    user.totp_recovery_hashes = None


def _secret(user: User) -> str | None:
    return decrypt(user.totp_secret_enc) if user.totp_secret_enc else None


def _clean(code: str) -> str:
    return "".join(ch for ch in code.lower() if ch.isalnum())


def verify_code(user: User, code: str, now: float | None = None) -> bool:
    """Đúng mã trong cửa sổ ±1 bước (±30 giây) và chưa từng dùng (chống phát lại)."""
    secret = _secret(user)
    code = _clean(code)
    if not secret or len(code) != 6 or not code.isdigit():
        return False
    totp = pyotp.TOTP(secret)
    current = int((now or time.time()) // STEP)
    for step in (current - 1, current, current + 1):
        if user.totp_last_step is not None and step <= user.totp_last_step:
            continue
        if hmac.compare_digest(totp.at(step * STEP), code):
            user.totp_last_step = step
            return True
    return False


def new_recovery_codes(user: User) -> list[str]:
    codes = [
        "".join(secrets.choice(_ALPHABET) for _ in range(5))
        + "-"
        + "".join(secrets.choice(_ALPHABET) for _ in range(5))
        for _ in range(RECOVERY_COUNT)
    ]
    user.totp_recovery_hashes = [hash_token(_clean(c)) for c in codes]
    return codes


def use_recovery_code(user: User, code: str) -> bool:
    cleaned = _clean(code)
    if len(cleaned) != 10:
        return False
    target = hash_token(cleaned)
    hashes = list(user.totp_recovery_hashes or [])
    for h in hashes:
        if hmac.compare_digest(h, target):
            hashes.remove(h)
            user.totp_recovery_hashes = hashes
            return True
    return False


def verify_any(user: User, code: str) -> tuple[bool, bool]:
    """(hợp lệ, có phải mã khôi phục không)."""
    if verify_code(user, code):
        return True, False
    if use_recovery_code(user, code):
        return True, True
    return False, False


def disable(user: User) -> None:
    user.totp_secret_enc = None
    user.totp_enabled_at = None
    user.totp_last_step = None
    user.totp_recovery_hashes = None
