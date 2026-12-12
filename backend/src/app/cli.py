"""Lệnh quản trị chạy trên máy chủ.

uv run python -m app.cli create-admin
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
from app.services.audit import audit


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


def main() -> None:
    parser = argparse.ArgumentParser(prog="app.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("create-admin", help="Tạo (hoặc nâng quyền) tài khoản admin")
    p.add_argument("--email")
    p.add_argument("--name")
    args = parser.parse_args()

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
