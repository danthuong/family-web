"""Lệnh quản trị chạy trên máy chủ.

uv run python -m app.cli create-admin
uv run python -m app.cli reset-2fa --email ai@example.com   # khi mất điện thoại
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
from app.services import totp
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


def main() -> None:
    parser = argparse.ArgumentParser(prog="app.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("create-admin", help="Tạo (hoặc nâng quyền) tài khoản admin")
    p.add_argument("--email")
    p.add_argument("--name")
    r = sub.add_parser("reset-2fa", help="Tắt 2FA của một tài khoản (người đó thiết lập lại)")
    r.add_argument("--email", required=True)
    args = parser.parse_args()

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
