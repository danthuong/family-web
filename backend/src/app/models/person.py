import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, Timestamps, UUIDPk, utcnow
from app.models.enums import EducationLevel, Gender, ParentKind, UnionStatus, pg_enum


class ClanSettings(Base):
    """Thông tin dòng họ — chỉ có một dòng (id = 1)."""

    __tablename__ = "clan_settings"
    __table_args__ = (CheckConstraint("id = 1", name="singleton"),)

    id: Mapped[int] = mapped_column(SmallInteger, primary_key=True, default=1)
    name: Mapped[str] = mapped_column(String(200))
    intro_md: Mapped[str | None] = mapped_column(Text)
    ancestral_hall_address: Mapped[str | None] = mapped_column(Text)
    tagline: Mapped[str | None] = mapped_column(String(200))  # vd. "Uống nước nhớ nguồn"
    origin_place: Mapped[str | None] = mapped_column(Text)  # quê gốc
    ancestor_memorial: Mapped[str | None] = mapped_column(
        String(200)
    )  # vd. "Mùng 10 tháng 3 âm lịch"
    contact_name: Mapped[str | None] = mapped_column(String(200))  # trưởng họ / người liên hệ
    contact_phone: Mapped[str | None] = mapped_column(String(50))
    founder_person_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("persons.id", ondelete="SET NULL")
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), default=utcnow, onupdate=utcnow
    )


class Branch(UUIDPk, Timestamps, Base):
    """Chi / phái."""

    __tablename__ = "branches"

    name: Mapped[str] = mapped_column(String(200))
    parent_branch_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("branches.id"))
    founder_person_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("persons.id", ondelete="SET NULL", use_alter=True)
    )


def _date_checks(prefix: str) -> list[CheckConstraint]:
    return [
        CheckConstraint(f"{prefix}_m BETWEEN 1 AND 12", name=f"{prefix}_month"),
        CheckConstraint(f"{prefix}_d BETWEEN 1 AND 31", name=f"{prefix}_day"),
    ]


class Person(UUIDPk, Timestamps, Base):
    __tablename__ = "persons"
    __table_args__ = (
        *_date_checks("birth"),
        *_date_checks("death"),
        *_date_checks("memorial_lunar"),
        CheckConstraint("generation >= 1", name="generation_positive"),
        Index(
            "ix_persons_name_trgm",
            "name_normalized",
            postgresql_using="gin",
            postgresql_ops={"name_normalized": "gin_trgm_ops"},
        ),
    )

    full_name: Mapped[str] = mapped_column(String(200))
    nickname: Mapped[str | None] = mapped_column(String(200))
    taboo_name: Mapped[str | None] = mapped_column(String(200))  # tên húy
    alt_names: Mapped[list[str]] = mapped_column(
        ARRAY(String(200)), default=list, server_default="{}"
    )
    # Tên đã bỏ dấu + chữ thường (gồm cả tên khác) → tìm kiếm & dò trùng.
    name_normalized: Mapped[str] = mapped_column(Text)

    gender: Mapped[Gender] = mapped_column(pg_enum(Gender, "gender"))
    in_clan: Mapped[bool] = mapped_column(Boolean)  # false = dâu/rể
    # Người "Chưa rõ tên": giữ đúng số đời khi biết ông mà chưa biết cha (điền sau).
    is_placeholder: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    generation: Mapped[int | None] = mapped_column(Integer, index=True)
    branch_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("branches.id"), index=True)
    birth_order: Mapped[int | None] = mapped_column(SmallInteger)

    birth_y: Mapped[int | None] = mapped_column(SmallInteger)
    birth_m: Mapped[int | None] = mapped_column(SmallInteger)
    birth_d: Mapped[int | None] = mapped_column(SmallInteger)
    birth_lunar: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    birth_approx: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    death_y: Mapped[int | None] = mapped_column(SmallInteger)
    death_m: Mapped[int | None] = mapped_column(SmallInteger)
    death_d: Mapped[int | None] = mapped_column(SmallInteger)
    death_lunar: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    death_approx: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    is_living: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    memorial_lunar_m: Mapped[int | None] = mapped_column(SmallInteger)
    memorial_lunar_d: Mapped[int | None] = mapped_column(SmallInteger)

    birth_place: Mapped[str | None] = mapped_column(String(300))
    hometown: Mapped[str | None] = mapped_column(String(300))
    residence: Mapped[str | None] = mapped_column(String(300))
    burial_place: Mapped[str | None] = mapped_column(String(300))
    occupation: Mapped[str | None] = mapped_column(String(200))

    phone: Mapped[str | None] = mapped_column(String(50))
    email: Mapped[str | None] = mapped_column(String(320))
    address: Mapped[str | None] = mapped_column(String(500))

    bio_md: Mapped[str | None] = mapped_column(Text)
    avatar_media_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("media.id", ondelete="SET NULL", use_alter=True)
    )

    descendant_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # Khoá lạc quan: SQLAlchemy tự tăng và báo lỗi nếu bản ghi đã bị người khác sửa.
    version: Mapped[int] = mapped_column(Integer, default=1, server_default="1")
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    merged_into_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("persons.id"))

    __mapper_args__ = {"version_id_col": version}


class PersonEducation(UUIDPk, Base):
    __tablename__ = "person_education"

    person_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("persons.id", ondelete="CASCADE"), index=True
    )
    level: Mapped[EducationLevel] = mapped_column(pg_enum(EducationLevel, "education_level"))
    school: Mapped[str | None] = mapped_column(String(300))
    major: Mapped[str | None] = mapped_column(String(200))
    from_y: Mapped[int | None] = mapped_column(SmallInteger)
    to_y: Mapped[int | None] = mapped_column(SmallInteger)
    note: Mapped[str | None] = mapped_column(Text)
    sort_order: Mapped[int] = mapped_column(SmallInteger, default=0, server_default="0")


class PersonDescription(UUIDPk, Base):
    """Các dòng mô tả: nhãn tuỳ chọn + nội dung."""

    __tablename__ = "person_descriptions"

    person_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("persons.id", ondelete="CASCADE"), index=True
    )
    label: Mapped[str | None] = mapped_column(String(100))
    content: Mapped[str] = mapped_column(Text)
    sort_order: Mapped[int] = mapped_column(SmallInteger, default=0, server_default="0")


class ParentChild(Base):
    __tablename__ = "parent_child"
    __table_args__ = (CheckConstraint("parent_id <> child_id", name="not_self"),)

    parent_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("persons.id", ondelete="CASCADE"), primary_key=True
    )
    child_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("persons.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    kind: Mapped[ParentKind] = mapped_column(
        pg_enum(ParentKind, "parent_kind"), default=ParentKind.BIOLOGICAL
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), default=utcnow
    )


class Union(UUIDPk, Timestamps, Base):
    """Hôn nhân."""

    __tablename__ = "unions"
    __table_args__ = (
        CheckConstraint("partner_a_id <> partner_b_id", name="not_self"),
        UniqueConstraint("partner_a_id", "partner_b_id", name="uq_unions_partners"),
    )

    partner_a_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("persons.id", ondelete="CASCADE"), index=True
    )
    partner_b_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("persons.id", ondelete="CASCADE"), index=True
    )
    ordinal: Mapped[int | None] = mapped_column(SmallInteger)  # vợ cả, vợ hai…
    status: Mapped[UnionStatus] = mapped_column(
        pg_enum(UnionStatus, "union_status"), default=UnionStatus.MARRIED
    )
    start_y: Mapped[int | None] = mapped_column(SmallInteger)
    end_y: Mapped[int | None] = mapped_column(SmallInteger)
