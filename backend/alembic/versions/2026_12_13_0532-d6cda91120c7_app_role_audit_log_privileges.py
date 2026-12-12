"""app role audit log privileges

Revision ID: d6cda91120c7
Revises: 44f65d8eb19d
Create Date: 2026-12-13 05:32:57.919692

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd6cda91120c7'
down_revision: Union[str, Sequence[str], None] = '44f65d8eb19d'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# User của app ở production (tạo bởi deploy/db-init/10-app-role.sh). Dev/test không có user này → bỏ qua.
_REVOKE = """
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'giapha_app') THEN
        REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM giapha_app;
    END IF;
END $$;
"""


def upgrade() -> None:
    """Nhật ký chỉ được thêm, không được sửa/xoá — chặn ở cả quyền DB lẫn trigger."""
    op.execute(_REVOKE)


def downgrade() -> None:
    op.execute(_REVOKE.replace("REVOKE UPDATE, DELETE, TRUNCATE", "GRANT UPDATE, DELETE").replace(" FROM giapha_app", " TO giapha_app"))
