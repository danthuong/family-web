"""Lệnh quản trị chạy trên máy chủ.

uv run python -m app.cli create-admin
uv run python -m app.cli reset-2fa --email ai@example.com   # khi mất điện thoại
uv run python -m app.cli new-push-key                       # tạo khoá cho thông báo đẩy
uv run python -m app.cli normalize-data [--apply]           # chuẩn hoá tên, SĐT, địa danh đã nhập
"""

import argparse
import asyncio
import getpass
import sys

from sqlalchemy import select

from app.core.security import hash_password, password_problem
from app.db.base import utcnow
from app.db.session import SessionLocal
from app.models import User
from app.models.enums import UserRole, UserStatus
from app.services import normalize_data, push, totp
from app.services.audit import audit
from app.services.sessions import revoke_all


async def create_admin(email: str, full_name: str, password: str) -> None:
    async with SessionLocal() as db:
        existing = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()
        now = utcnow()
        if existing:
            existing.role = UserRole.ADMIN
            existing.status = UserStatus.ACTIVE
            existing.email_verified_at = existing.email_verified_at or now
            user = existing
            print(f"Đã nâng tài khoản {email} lên admin.")
        else:
            user = User(
                email=email,
                full_name=full_name,
                password_hash=hash_password(password),
                role=UserRole.ADMIN,
                status=UserStatus.ACTIVE,
                email_verified_at=now,
                approved_at=now,
                password_changed_at=now,
            )
            db.add(user)
            await db.flush()
            print(f"Đã tạo admin {email}.")
        audit(db, action="user.admin_created_cli", entity="user", entity_id=user.id)
        await db.commit()


async def reset_2fa(email: str) -> bool:
    async with SessionLocal() as db:
        user = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()
        if user is None:
            return False
        totp.disable(user)
        await revoke_all(db, user.id)
        audit(db, action="user.totp_reset_cli", entity="user", entity_id=user.id)
        await db.commit()
        return True


async def normalize(apply_changes: bool) -> None:
    async with SessionLocal() as db:
        changes = await normalize_data.plan(db)
        fixable = [c for c in changes if c.error is None]
        manual = [c for c in changes if c.error is not None]
        for c in fixable:
            print(f"  [{c.entity}] {c.label} · {c.field}: {c.old!r} → {c.new!r}")
        if manual:
            print("\nCần sửa tay (không tự chuẩn hoá được):")
            for c in manual:
                print(f"  [{c.entity}] {c.label} · {c.field}: {c.old!r} — {c.error}")
        print(f"\n{len(fixable)} thay đổi tự động, {len(manual)} chỗ cần sửa tay.")
        if not apply_changes or not fixable:
            if fixable:
                print("Chạy lại với --apply để áp dụng.")
            return
        if input("Áp dụng các thay đổi trên? [y/N] ").strip().lower() != "y":
            sys.exit("Đã huỷ.")
        n = normalize_data.apply(fixable)
        audit(db, action="data.normalized", entity="system", after={"changes": n})
        await db.commit()
        print(f"Đã áp dụng {n} thay đổi.")


def main() -> None:
    parser = argparse.ArgumentParser(prog="app.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("create-admin", help="Tạo (hoặc nâng quyền) tài khoản admin")
    p.add_argument("--email")
    p.add_argument("--name")
    r = sub.add_parser("reset-2fa", help="Tắt 2FA của một tài khoản (người đó thiết lập lại)")
    r.add_argument("--email", required=True)
    n = sub.add_parser("normalize-data", help="Chuẩn hoá tên, số điện thoại, địa danh đã nhập")
    n.add_argument("--apply", action="store_true", help="Áp dụng (mặc định chỉ xem trước)")
    sub.add_parser("new-push-key", help="Tạo khoá cho thông báo đẩy (in ra màn hình)")
    args = parser.parse_args()

    if args.command == "new-push-key":
        print(f"VAPID_PRIVATE_KEY={push.new_private_key()}")
        return

    if args.command == "normalize-data":
        asyncio.run(normalize(args.apply))
        return

    if args.command == "reset-2fa":
        email = args.email.strip().lower()
        if input(f"Tắt 2FA và đăng xuất mọi thiết bị của {email}? [y/N] ").strip().lower() != "y":
            sys.exit("Đã huỷ.")
        if not asyncio.run(reset_2fa(email)):
            sys.exit("Không tìm thấy tài khoản.")
        print("Đã tắt 2FA. Người dùng cần thiết lập lại sau khi đăng nhập.")
        return

    if args.command == "create-admin":
        email = (args.email or input("Email: ")).strip().lower()
        name = (args.name or input("Họ tên: ")).strip()
        password = getpass.getpass("Mật khẩu: ")
        if getpass.getpass("Nhập lại mật khẩu: ") != password:
            sys.exit("Mật khẩu nhập lại không khớp.")
        if problem := password_problem(password, email=email, full_name=name):
            sys.exit(problem)
        print(f"\n  Email:  {email}\n  Họ tên: {name}\n")
        if input("Kiểm tra kỹ email (dùng để đăng nhập). Tạo admin? [y/N] ").strip().lower() != "y":
            sys.exit("Đã huỷ.")
        asyncio.run(create_admin(email, name, password))


if __name__ == "__main__":
    main()
