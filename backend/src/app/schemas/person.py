"""Schema hồ sơ người & quan hệ, dùng chung cho API xem và payload đề xuất."""

import uuid
from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, Field, model_validator

from app.models.enums import EducationLevel, Gender, ParentKind, UnionStatus
from app.schemas.auth import StrictModel

Year = Annotated[int, Field(ge=1, le=2200)]
Month = Annotated[int, Field(ge=1, le=12)]
Day = Annotated[int, Field(ge=1, le=31)]
Short = Annotated[str, Field(max_length=200)]
Place = Annotated[str, Field(max_length=300)]


class EducationIn(StrictModel):
    level: EducationLevel
    school: Place | None = None
    major: Short | None = None
    from_y: Year | None = None
    to_y: Year | None = None
    note: Annotated[str, Field(max_length=1000)] | None = None


class DescriptionIn(StrictModel):
    label: Annotated[str, Field(max_length=100)] | None = None
    content: Annotated[str, Field(min_length=1, max_length=2000)]


# Các trường được phép sửa qua đề xuất (thứ tự = thứ tự hiển thị trong so sánh).
EDITABLE_FIELDS = (
    "full_name",
    "nickname",
    "taboo_name",
    "alt_names",
    "gender",
    "birth_order",
    "birth_y",
    "birth_m",
    "birth_d",
    "birth_lunar",
    "birth_approx",
    "is_living",
    "death_y",
    "death_m",
    "death_d",
    "death_lunar",
    "death_approx",
    "memorial_lunar_m",
    "memorial_lunar_d",
    "birth_place",
    "hometown",
    "residence",
    "burial_place",
    "occupation",
    "phone",
    "email",
    "address",
    "bio_md",
    "avatar_media_id",
    "education",
    "descriptions",
)


class PersonData(StrictModel):
    """Dữ liệu hồ sơ. Khi sửa, chỉ những trường được gửi lên mới bị thay đổi."""

    full_name: Annotated[str, Field(min_length=1, max_length=200)] | None = None
    nickname: Short | None = None
    taboo_name: Short | None = None
    alt_names: Annotated[list[Short], Field(max_length=10)] | None = None
    gender: Gender | None = None
    birth_order: Annotated[int, Field(ge=1, le=50)] | None = None

    birth_y: Year | None = None
    birth_m: Month | None = None
    birth_d: Day | None = None
    birth_lunar: bool | None = None
    birth_approx: bool | None = None
    is_living: bool | None = None
    death_y: Year | None = None
    death_m: Month | None = None
    death_d: Day | None = None
    death_lunar: bool | None = None
    death_approx: bool | None = None
    memorial_lunar_m: Month | None = None
    memorial_lunar_d: Annotated[int, Field(ge=1, le=30)] | None = None

    birth_place: Place | None = None
    hometown: Place | None = None
    residence: Place | None = None
    burial_place: Place | None = None
    occupation: Short | None = None
    phone: Annotated[str, Field(max_length=50)] | None = None
    email: Annotated[str, Field(max_length=320)] | None = None
    address: Annotated[str, Field(max_length=500)] | None = None
    bio_md: Annotated[str, Field(max_length=20000)] | None = None
    avatar_media_id: uuid.UUID | None = None

    education: Annotated[list[EducationIn], Field(max_length=20)] | None = None
    descriptions: Annotated[list[DescriptionIn], Field(max_length=50)] | None = None

    @model_validator(mode="after")
    def _dates(self) -> "PersonData":
        for prefix in ("birth", "death"):
            d, m = getattr(self, f"{prefix}_d"), getattr(self, f"{prefix}_m")
            if d is not None and m is None:
                raise ValueError(f"{prefix}: có ngày thì phải có tháng")
        return self


RelationType = Literal["root", "child_of", "spouse_of", "parent_of"]


class NewPersonRelation(StrictModel):
    """Người mới được gắn vào cây thế nào."""

    type: RelationType
    person_id: uuid.UUID | None = None  # người đã có trong cây (bắt buộc trừ khi type = root)
    other_parent_id: uuid.UUID | None = None  # child_of: cha/mẹ còn lại (vợ/chồng của person_id)
    parent_kind: ParentKind = ParentKind.BIOLOGICAL
    union_ordinal: Annotated[int, Field(ge=1, le=20)] | None = None
    union_status: UnionStatus = UnionStatus.MARRIED

    @model_validator(mode="after")
    def _need_person(self) -> "NewPersonRelation":
        if self.type != "root" and self.person_id is None:
            raise ValueError("Cần chọn người liên quan trong cây.")
        return self


class PersonCreatePayload(StrictModel):
    person: PersonData
    relation: NewPersonRelation

    @model_validator(mode="after")
    def _required(self) -> "PersonCreatePayload":
        if not self.person.full_name or self.person.gender is None:
            raise ValueError("Cần họ tên và giới tính.")
        return self


class PersonUpdatePayload(StrictModel):
    person_id: uuid.UUID
    changes: PersonData


class PersonDeletePayload(StrictModel):
    person_id: uuid.UUID
    reason: Annotated[str, Field(min_length=3, max_length=1000)]


class PersonMergePayload(StrictModel):
    """Gộp hai hồ sơ trùng: giữ `keep_id`, chuyển mọi quan hệ của `remove_id` sang rồi ẩn nó."""

    keep_id: uuid.UUID
    remove_id: uuid.UUID
    reason: Annotated[str, Field(min_length=3, max_length=1000)]


class ParentChildRel(StrictModel):
    type: Literal["parent_child"]
    parent_id: uuid.UUID
    child_id: uuid.UUID
    kind: ParentKind = ParentKind.BIOLOGICAL


class UnionRel(StrictModel):
    type: Literal["union"]
    partner_a_id: uuid.UUID
    partner_b_id: uuid.UUID
    ordinal: Annotated[int, Field(ge=1, le=20)] | None = None
    status: UnionStatus = UnionStatus.MARRIED
    start_y: Year | None = None
    end_y: Year | None = None


Relation = Annotated[ParentChildRel | UnionRel, Field(discriminator="type")]


class RelationPayload(StrictModel):
    relation: Relation


# ---------- Đầu ra ----------


class PersonSummary(BaseModel):
    id: uuid.UUID
    full_name: str
    nickname: str | None
    gender: Gender
    birth_y: int | None
    death_y: int | None
    is_living: bool
    generation: int | None
    in_clan: bool
    avatar_url: str | None = None
    # Để phân biệt người trùng tên trong kết quả tìm kiếm.
    birth_m: int | None = None
    birth_d: int | None = None
    context: str | None = None  # "Con ông A và bà B" / "Vợ ông X"
    namesake_count: int = 0  # số người khác có cùng họ tên (không dấu)


class EducationOut(EducationIn):
    pass


class DescriptionOut(DescriptionIn):
    pass


class PersonOut(PersonSummary):
    next_memorial: date | None = None  # ngày dương lịch của lần giỗ tới
    memorial_derived: bool = False
    memorial_lunar: str | None = None  # "10/3" (ngày/tháng âm)
    taboo_name: str | None
    alt_names: list[str]
    birth_order: int | None
    birth_m: int | None
    birth_d: int | None
    birth_lunar: bool
    birth_approx: bool
    death_m: int | None
    death_d: int | None
    death_lunar: bool
    death_approx: bool
    memorial_lunar_m: int | None
    memorial_lunar_d: int | None
    birth_place: str | None
    hometown: str | None
    residence: str | None
    burial_place: str | None
    occupation: str | None
    phone: str | None
    email: str | None
    address: str | None
    bio_md: str | None
    avatar_media_id: uuid.UUID | None
    education: list[EducationOut]
    descriptions: list[DescriptionOut]
    version: int
    descendant_count: int
    linked_user_name: str | None = None


class ParentOut(BaseModel):
    person: PersonSummary
    kind: ParentKind


class SpouseOut(BaseModel):
    person: PersonSummary
    union_id: uuid.UUID
    ordinal: int | None
    status: UnionStatus
    start_y: int | None
    end_y: int | None


class ChildOut(BaseModel):
    person: PersonSummary
    kind: ParentKind
    other_parent_id: uuid.UUID | None


class RelativesOut(BaseModel):
    parents: list[ParentOut]
    spouses: list[SpouseOut]
    children: list[ChildOut]
    siblings: list[PersonSummary]


class PersonPage(BaseModel):
    items: list[PersonSummary]
    total: int


class TreeNode(PersonSummary):
    child_count: int


class TreeEdge(BaseModel):
    parent_id: uuid.UUID
    child_id: uuid.UUID
    kind: ParentKind


class TreeUnion(BaseModel):
    id: uuid.UUID
    partner_a_id: uuid.UUID
    partner_b_id: uuid.UUID
    ordinal: int | None
    status: UnionStatus


class TreeOut(BaseModel):
    root_id: uuid.UUID | None
    persons: list[TreeNode]
    parent_child: list[TreeEdge]
    unions: list[TreeUnion]
