"""Backup database: pg_dump → mã hoá AES-256-GCM → bucket R2 riêng.

Mã hoá theo dòng chảy: không bao giờ ghi bản dump chưa mã hoá ra đĩa.

Chạy độc lập với app (không cần SECRET_KEY), dùng credential R2 *riêng* chỉ ghi được bucket backup —
nếu app chính bị chiếm quyền thì kẻ tấn công cũng không xoá được backup.

  uv run python -m app.backup keygen               # tạo BACKUP_KEY — cất thêm một bản ngoài máy chủ
  uv run python -m app.backup run                  # backup ngay + kiểm tra file đọc lại được
  uv run python -m app.backup list
  uv run python -m app.backup verify <tên>         # tải về, giải mã, pg_restore --list
  uv run python -m app.backup restore <tên> --target-url postgresql://... --yes
  uv run python -m app.backup daemon --at 03:00    # hằng đêm, giờ VN (docker-compose.prod)

Không cấu hình BACKUP_R2_* thì lưu vào thư mục BACKUP_DIR (chỉ dùng khi dev).
Giữ 30 ngày: Lifecycle rule trên bucket R2 (docs/DEPLOY.md).
Thư mục local giữ BACKUP_KEEP_LOCAL bản mới nhất.
"""

import argparse
import base64
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
from collections.abc import Iterator
from datetime import datetime, timedelta
from pathlib import Path
from typing import IO, Any
from zoneinfo import ZoneInfo

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import make_url

MAGIC = b"GPBK1\n"
NONCE_LEN = 12
TAG_LEN = 16
CHUNK = 1024 * 1024
PREFIX = "giapha-"
SUFFIX = ".dump.enc"
VN = ZoneInfo("Asia/Ho_Chi_Minh")


class BackupSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=("../.env", ".env"), extra="ignore")

    database_url: str
    backup_key: str = ""
    backup_r2_account_id: str = ""
    backup_r2_access_key_id: str = ""
    backup_r2_secret_access_key: str = ""
    backup_r2_bucket: str = "giapha-backup"
    backup_dir: str = "backups"
    backup_keep_local: int = 14
    backup_pg_bin_dir: str = ""  # thư mục chứa pg_dump/pg_restore (bản khớp với server)

    def key(self) -> bytes:
        try:
            raw = base64.b64decode(self.backup_key, validate=True)
        except ValueError:
            raw = b""
        if len(raw) != 32:
            raise SystemExit(
                "BACKUP_KEY chưa đặt hoặc sai (cần 32 byte base64). "
                "Tạo bằng: python -m app.backup keygen"
            )
        return raw

    def r2(self) -> bool:
        return bool(
            self.backup_r2_account_id
            and self.backup_r2_access_key_id
            and self.backup_r2_secret_access_key
        )


# ---------- Mã hoá ----------


def encrypt_stream(src: IO[bytes], dst: IO[bytes], key: bytes) -> None:
    """MAGIC | nonce | ciphertext | tag. AAD = MAGIC."""
    nonce = secrets.token_bytes(NONCE_LEN)
    enc = Cipher(algorithms.AES(key), modes.GCM(nonce)).encryptor()
    enc.authenticate_additional_data(MAGIC)
    dst.write(MAGIC + nonce)
    while chunk := src.read(CHUNK):
        dst.write(enc.update(chunk))
    dst.write(enc.finalize())
    dst.write(enc.tag)


def decrypt_stream(path: Path, dst: IO[bytes], key: bytes) -> None:
    """Giải mã file → dst.

    Sai khoá / file bị sửa → InvalidTag; phần đã ghi ra dst phải bỏ đi.
    """
    size = path.stat().st_size
    head = len(MAGIC) + NONCE_LEN
    if size < head + TAG_LEN:
        raise ValueError("File backup quá ngắn / hỏng.")
    with path.open("rb") as f:
        if f.read(len(MAGIC)) != MAGIC:
            raise ValueError("Không phải file backup gia phả.")
        nonce = f.read(NONCE_LEN)
        f.seek(size - TAG_LEN)
        tag = f.read(TAG_LEN)
        f.seek(head)
        dec = Cipher(algorithms.AES(key), modes.GCM(nonce, tag)).decryptor()
        dec.authenticate_additional_data(MAGIC)
        remaining = size - head - TAG_LEN
        while remaining > 0:
            chunk = f.read(min(CHUNK, remaining))
            remaining -= len(chunk)
            dst.write(dec.update(chunk))
        dst.write(dec.finalize())


# ---------- Postgres ----------


def _pg_env(url: str) -> dict[str, str]:
    u = make_url(url)
    env = dict(os.environ)
    env.update(
        PGHOST=u.host or "localhost",
        PGPORT=str(u.port or 5432),
        PGUSER=u.username or "",
        PGPASSWORD=u.password or "",
        PGDATABASE=u.database or "",
    )
    return env


def _bin(s: BackupSettings, name: str) -> str:
    return str(Path(s.backup_pg_bin_dir) / name) if s.backup_pg_bin_dir else name


def dump_encrypted(s: BackupSettings, out: Path) -> None:
    """pg_dump (custom format) → mã hoá trực tiếp vào `out`."""
    cmd = [_bin(s, "pg_dump"), "--format=custom", "--no-owner", "--no-privileges", "--compress=6"]
    with out.open("wb") as dst:
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, env=_pg_env(s.database_url))  # noqa: S603
        assert proc.stdout is not None  # noqa: S101 — luôn có vì stdout=PIPE
        encrypt_stream(proc.stdout, dst, s.key())
        if proc.wait() != 0:
            raise SystemExit(f"pg_dump lỗi (mã {proc.returncode}).")


def _pipe_decrypted(s: BackupSettings, path: Path, cmd: list[str], env: dict[str, str]) -> str:
    """Giải mã `path` rồi đẩy vào stdin của `cmd`. Trả về stdout. Lỗi giải mã → dừng tiến trình."""
    proc = subprocess.Popen(  # noqa: S603
        cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, env=env
    )
    assert proc.stdin is not None and proc.stdout is not None  # noqa: S101
    out: list[bytes] = []
    import threading

    reader = threading.Thread(target=lambda: out.append(proc.stdout.read()))  # type: ignore[union-attr]
    reader.start()
    try:
        decrypt_stream(path, proc.stdin, s.key())
    except Exception:
        proc.kill()
        reader.join()
        raise
    finally:
        try:
            proc.stdin.close()
        except BrokenPipeError:
            pass
    code = proc.wait()
    reader.join()
    if code != 0:
        raise SystemExit(f"{Path(cmd[0]).name} lỗi (mã {code}).")
    return b"".join(out).decode(errors="replace")


def verify_file(s: BackupSettings, path: Path) -> int:
    """Giải mã + pg_restore --list: chắc chắn file khôi phục được. Trả về số mục trong archive."""
    listing = _pipe_decrypted(s, path, [_bin(s, "pg_restore"), "--list"], _pg_env(s.database_url))
    entries = [line for line in listing.splitlines() if line and not line.startswith(";")]
    if not any(" TABLE DATA " in e for e in entries):
        raise SystemExit("Backup không có dữ liệu bảng nào — có gì đó sai.")
    return len(entries)


def restore_file(s: BackupSettings, path: Path, target_url: str) -> None:
    cmd = [
        _bin(s, "pg_restore"),
        "--clean",
        "--if-exists",
        "--no-owner",
        "--no-privileges",
        "--single-transaction",
        "--exit-on-error",
        f"--dbname={make_url(target_url).database}",
    ]
    _pipe_decrypted(s, path, cmd, _pg_env(target_url))


# ---------- Nơi lưu ----------


def _client(s: BackupSettings) -> Any:
    import boto3
    from botocore.config import Config

    return boto3.client(
        "s3",
        endpoint_url=f"https://{s.backup_r2_account_id}.r2.cloudflarestorage.com",
        aws_access_key_id=s.backup_r2_access_key_id,
        aws_secret_access_key=s.backup_r2_secret_access_key,
        region_name="auto",
        config=Config(signature_version="s3v4", retries={"max_attempts": 5}),
    )


def store(s: BackupSettings, path: Path) -> str:
    if s.r2():
        _client(s).upload_file(str(path), s.backup_r2_bucket, path.name)
        return f"r2://{s.backup_r2_bucket}/{path.name}"
    d = Path(s.backup_dir)
    d.mkdir(parents=True, exist_ok=True)
    os.chmod(d, 0o700)
    dest = d / path.name
    shutil.copyfile(path, dest)
    os.chmod(dest, 0o600)
    for old in sorted(d.glob(f"{PREFIX}*{SUFFIX}"))[: -s.backup_keep_local or None]:
        old.unlink()
    return str(dest)


def list_backups(s: BackupSettings) -> list[tuple[str, int]]:
    if s.r2():
        items: list[tuple[str, int]] = []
        pages = (
            _client(s)
            .get_paginator("list_objects_v2")
            .paginate(Bucket=s.backup_r2_bucket, Prefix=PREFIX)
        )
        for page in pages:
            items += [(o["Key"], o["Size"]) for o in page.get("Contents", [])]
        return sorted(items)
    d = Path(s.backup_dir)
    return (
        sorted((p.name, p.stat().st_size) for p in d.glob(f"{PREFIX}*{SUFFIX}"))
        if d.exists()
        else []
    )


def fetch(s: BackupSettings, name: str, into: Path) -> Path:
    if "/" in name or not (name.startswith(PREFIX) and name.endswith(SUFFIX)):
        raise SystemExit("Tên backup không hợp lệ (xem lệnh list).")
    dest = into / name
    if s.r2():
        _client(s).download_file(s.backup_r2_bucket, name, str(dest))
    else:
        shutil.copyfile(Path(s.backup_dir) / name, dest)
    return dest


# ---------- Lệnh ----------


def run(s: BackupSettings) -> str:
    s.key()
    name = f"{PREFIX}{datetime.now(VN):%Y%m%d-%H%M%S}{SUFFIX}"
    with tempfile.TemporaryDirectory(prefix="giapha-backup-") as tmp:
        path = Path(tmp) / name
        dump_encrypted(s, path)
        n = verify_file(s, path)
        where = store(s, path)
        print(
            f"Backup xong: {where} ({path.stat().st_size / 1024:.0f} KB, {n} mục, "
            "đã kiểm tra đọc lại được)."
        )
    return name


def _next_run(at: str, now: datetime) -> datetime:
    h, m = (int(x) for x in at.split(":"))
    nxt = now.replace(hour=h, minute=m, second=0, microsecond=0)
    return nxt if nxt > now else nxt + timedelta(days=1)


def _sleep_until(t: datetime) -> Iterator[None]:
    while (left := (t - datetime.now(VN)).total_seconds()) > 0:
        time.sleep(min(left, 300))
        yield


def daemon(s: BackupSettings, at: str) -> None:
    s.key()
    while True:
        nxt = _next_run(at, datetime.now(VN))
        print(f"Lần backup tới: {nxt:%Y-%m-%d %H:%M} (giờ VN)", flush=True)
        for _ in _sleep_until(nxt):
            pass
        try:
            run(s)
        except (Exception, SystemExit) as e:  # không chết daemon vì một lần lỗi
            print(f"BACKUP LỖI: {e}", file=sys.stderr, flush=True)


def main() -> None:
    ap = argparse.ArgumentParser(prog="python -m app.backup")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("keygen")
    sub.add_parser("run")
    sub.add_parser("list")
    v = sub.add_parser("verify")
    v.add_argument("name")
    r = sub.add_parser("restore")
    r.add_argument("name")
    r.add_argument(
        "--target-url", required=True, help="DB đích. Nên khôi phục thử vào DB trống trước."
    )
    r.add_argument("--yes", action="store_true", help="Xác nhận ghi đè dữ liệu ở DB đích.")
    d = sub.add_parser("daemon")
    d.add_argument("--at", default="03:00")
    args = ap.parse_args()

    if args.cmd == "keygen":
        print(base64.b64encode(secrets.token_bytes(32)).decode())
        return
    s = BackupSettings()  # type: ignore[call-arg]
    if args.cmd == "run":
        run(s)
    elif args.cmd == "list":
        for name, size in list_backups(s):
            print(f"{name}\t{size / 1024:.0f} KB")
    elif args.cmd in ("verify", "restore"):
        with tempfile.TemporaryDirectory(prefix="giapha-restore-") as tmp:
            path = fetch(s, args.name, Path(tmp))
            if args.cmd == "verify":
                print(f"OK: {verify_file(s, path)} mục, giải mã và đọc được.")
                return
            target = make_url(args.target_url)
            if not args.yes:
                raise SystemExit(
                    f"Thêm --yes để xác nhận ghi đè DB '{target.database}' trên {target.host}."
                )
            restore_file(s, path, args.target_url)
            print(f"Đã khôi phục {args.name} vào DB '{target.database}'.")
    elif args.cmd == "daemon":
        daemon(s, args.at)


if __name__ == "__main__":
    try:
        main()
    except InvalidTag:
        raise SystemExit(
            "Giải mã thất bại: sai BACKUP_KEY hoặc file backup đã bị sửa/hỏng."
        ) from None
