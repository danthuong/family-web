"""media processing in worker

Revision ID: b7e3a1c95d20
Revises: d4ad0221fe37
Create Date: 2026-12-22 10:00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b7e3a1c95d20'
down_revision: Union[str, Sequence[str], None] = 'd4ad0221fe37'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TYPE media_status ADD VALUE IF NOT EXISTS 'processing' BEFORE 'pending'")
    op.add_column('media', sa.Column('process_error', sa.String(length=300), nullable=True))


def downgrade() -> None:
    # Postgres không bỏ được giá trị enum: đưa file đang xử lý về trạng thái chờ, job để lại vô hại.
    # So sánh qua text: chạy được cả khi enum vừa tạo trong cùng transaction.
    op.execute("UPDATE media SET status = 'quarantine' WHERE status::text = 'processing'")
    op.execute("DELETE FROM jobs WHERE kind = 'process_media' AND done_at IS NULL")
    op.drop_column('media', 'process_error')
