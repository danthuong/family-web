"""Mã hoá file backup (không cần pg_dump)."""

import base64
import io
import secrets
from datetime import datetime
from pathlib import Path

import pytest
from cryptography.exceptions import InvalidTag

from app import backup


def _enc(tmp_path: Path, data: bytes, key: bytes) -> Path:
    path = tmp_path / "giapha-x.dump.enc"
    with path.open("wb") as f:
        backup.encrypt_stream(io.BytesIO(data), f, key)
    return path


def test_roundtrip_large(tmp_path: Path) -> None:
    key = secrets.token_bytes(32)
    data = secrets.token_bytes(backup.CHUNK * 2 + 123)
    path = _enc(tmp_path, data, key)
    raw = path.read_bytes()
    assert raw.startswith(backup.MAGIC) and data[:64] not in raw
    out = io.BytesIO()
    backup.decrypt_stream(path, out, key)
    assert out.getvalue() == data


def test_wrong_key_and_tamper(tmp_path: Path) -> None:
    key = secrets.token_bytes(32)
    path = _enc(tmp_path, b"du lieu gia pha" * 1000, key)
    with pytest.raises(InvalidTag):
        backup.decrypt_stream(path, io.BytesIO(), secrets.token_bytes(32))
    raw = bytearray(path.read_bytes())
    raw[len(backup.MAGIC) + backup.NONCE_LEN + 5] ^= 1
    path.write_bytes(bytes(raw))
    with pytest.raises(InvalidTag):
        backup.decrypt_stream(path, io.BytesIO(), key)
    path.write_bytes(b"not a backup file at all, nope")
    with pytest.raises(ValueError):
        backup.decrypt_stream(path, io.BytesIO(), key)


def test_key_validation_and_names(tmp_path: Path) -> None:
    s = backup.BackupSettings(
        database_url="postgresql://x/y", backup_key="short", backup_dir=str(tmp_path)
    )
    with pytest.raises(SystemExit):
        s.key()
    s.backup_key = base64.b64encode(secrets.token_bytes(32)).decode()
    assert len(s.key()) == 32
    for bad in ("../etc/passwd", "giapha-1.dump.enc/../../x", "other.sql"):
        with pytest.raises(SystemExit):
            backup.fetch(s, bad, tmp_path)


def test_next_run() -> None:
    now = datetime(2026, 12, 13, 2, 0, tzinfo=backup.VN)
    assert backup._next_run("03:00", now) == now.replace(hour=3)
    later = now.replace(hour=4)
    assert backup._next_run("03:00", later) == datetime(2026, 12, 14, 3, 0, tzinfo=backup.VN)


def test_local_retention(tmp_path: Path) -> None:
    s = backup.BackupSettings(
        database_url="postgresql://x/y", backup_dir=str(tmp_path / "b"), backup_keep_local=2
    )
    for i in range(4):
        f = tmp_path / f"giapha-2026010{i}-000000.dump.enc"
        f.write_bytes(b"x")
        backup.store(s, f)
    assert [n for n, _ in backup.list_backups(s)] == [
        "giapha-20260102-000000.dump.enc",
        "giapha-20260103-000000.dump.enc",
    ]
