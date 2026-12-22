"""Schema hồ sơ người & quan hệ, dùng chung cho API xem và payload đề xuất."""

import uuid
from datetime import date
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, EmailStr, Field, model_validator

from app.core.normalize import (
    CapLine300,
    LineText,
    NickText,
    OptPersonName,
    PersonName,
    Phone,
    PlaceText,
    clean_line,
    opt,
)
from app.models.enums import EducationLevel, Gender, ParentKind, UnionStatus
from app.schemas.auth import StrictModel

Year = Annotated[int, Field(ge=1, le=2200)]
Month = Annotated[int, Field(ge=1, le=12)]
Day = Annotated[int, Field(ge=1, le=31)]


class EducationIn(StrictModel):
    level: EducationLevel
    school: CapLine300 = None
    major: LineText = None
    from_y: Year | None = None
    to_y: Year | None = None
    note: Annotated[str, Field(max_length=1000)] | None = None


class DescriptionIn(StrictModel):
    label: Annotated[
        Annotated[str, Field(max_length=100)] | None, AfterValidator(opt(clean_line))
    ] = None
    content: Annotated[str, Field(min_length=1, max_length=2000), AfterValidator(str.strip)]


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

    full_name: OptPersonName = None
    nickname: NickText = None
    taboo_name: OptPersonName = None
    alt_names: Annotated[list[PersonName], Field(max_length=10)] | None = None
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

    birth_place: PlaceText = None
    hometown: PlaceText = None
    residence: PlaceText = None
    burial_place: PlaceText = None
    occupation: LineText = None
    phone: Phone = None
    email: Annotated[EmailStr | None, AfterValidator(lambda v: v.lower() if v else v)] = None
    address: Annotated[
        Annotated[str, Field(max_length=500)] | None,
        AfterValidator(lambda v: clean_line(v) or None if v else v),
    ] = None
    bio_md: Annotated[str, Field(max_length=20000)] | None = None
    avatar_media_id: uuid.UUID | None = None

    education: Annotated[list[EducationIn], Field(max_length=20)] | None = None
    descriptions: Annotated[list[DescriptionIn], Field(max_length=50)] | None = None

    @model_validator(mode="after")
    def _dates(self) -> "PersonData":
        today = date.today()
        label = {"birth": "Ngày sinh", "death": "Ngày mất"}
        for prefix in ("birth", "death"):
            y, m, d = (getattr(self, f"{prefix}_{k}") for k in "ymd")
            lunar = bool(getattr(self, f"{prefix}_lunar"))
            if d is not None and m is None:
                raise ValueError(f"{label[prefix]}: có ngày thì phải có tháng.")
            if y is not None and y > today.year:
                raise ValueError(f"{label[prefix]}: năm {y} chưa tới.")
            if d is not None and m is not None:
                if lunar:
                    if d > 30:
                        raise ValueError(f"{label[prefix]}: tháng âm lịch chỉ có tối đa 30 ngày.")
                else:
                    try:
                        real = date(
                            y or 2000, m, d
                        )  # 2000 là năm nhuận: chấp nhận 29/2 khi chưa rõ năm
                    except ValueError:
                        raise ValueError(f"{label[prefix]}: ngày {d}/{m} không tồn tại.") from None
                    if y is not None and real > today:
                        raise ValueError(f"{label[prefix]}: ngày {d}/{m}/{y} chưa tới.")
        by, dy = self.birth_y, self.death_y
        if by is not None and dy is not None:
            if dy < by:
                raise ValueError("Năm mất không thể trước năm sinh.")
            if dy - by > 120:
                raise ValueError("Sống hơn 120 năm: kiểm tra lại năm sinh và năm mất.")
        has_death = dy is not None or self.death_m is not None
        if has_death and self.is_living:
            raise ValueError("Đã có ngày mất thì không thể đánh dấu còn sống.")
        if has_death and self.is_living is None:
            self.is_living = False  # nhập ngày mất = đã mất (được tính là trường đã gửi)
        return self


RelationType = Literal["root", "child_of", "spouse_of", "parent_of", "descendant_of", "unattached"]
PLACEHOLDER_NAME = "Chưa rõ tên"


class NewPersonRelation(StrictModel):
    """Người mới được gắn vào cây thế nào.

    - descendant_of: thuộc nhánh của `person_id`, cách `gap` đời (biết ông mà chưa biết cha):
      các đời ở giữa được tạo thành người "Chưa rõ tên" để số đời và xưng hô vẫn đúng.
    - unattached: chưa biết nối vào đâu — vào danh sách "Nhánh chờ nối" để admin nối sau.
    """

    type: RelationType
    person_id: uuid.UUID | None = None  # người đã có trong cây (trừ root/unattached)
    other_parent_id: uuid.UUID | None = None  # child_of: cha/mẹ còn lại (vợ/chồng của person_id)
    parent_kind: ParentKind = ParentKind.BIOLOGICAL
    union_ordinal: Annotated[int, Field(ge=1, le=20)] | None = None
    union_status: UnionStatus = UnionStatus.MARRIED
    gap: Annotated[int, Field(ge=2, le=6)] | None = None  # descendant_of: 2 = cháu, 3 = chắt...
    # Giới tính những người "Chưa rõ tên" ở giữa (con trai → bên nội, con gái → bên ngoại).
    placeholder_gender: Gender = Gender.UNKNOWN

    @model_validator(mode="after")
    def _need_person(self) -> "NewPersonRelation":
        if self.type in ("root", "unattached"):
            if self.person_id is not None:
                raise ValueError("Không cần chọn người liên quan cho kiểu quan hệ này.")
        elif self.person_id is None:
            raise ValueError("Cần chọn người liên quan trong cây.")
        if self.type == "descendant_of":
            if self.gap is None:
                raise ValueError("Cần chọn cách mấy đời.")
        elif self.gap is not None:
            raise ValueError("Chỉ chọn số đời khi người này là cháu/chắt của người đã chọn.")
        if self.other_parent_id is not None and self.type != "child_of":
            raise ValueError("Chỉ chọn cha/mẹ còn lại khi thêm con.")
        return self


class PersonCreatePayload(StrictModel):
    person: PersonData
    relation: NewPersonRelation
    link_me: bool = False  # "đây là tôi": duyệt xong thì gắn hồ sơ này vào tài khoản người gửi

    @model_validator(mode="after")
    def _required(self) -> "PersonCreatePayload":
        if not self.person.full_name or self.person.gender is None:
            raise ValueError("Cần họ tên và giới tính.")
        return self


class AccountLinkPayload(StrictModel):
    """ "Tôi là người này trong cây": duyệt xong thì gắn hồ sơ vào tài khoản người gửi."""

    person_id: uuid.UUID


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
    # Nối làm cháu/chắt: parent_id là ông/bà/cụ, các đời ở giữa tạo thành người "Chưa rõ tên".
    gap: Annotated[int, Field(ge=1, le=6)] = 1
    placeholder_gender: Gender = Gender.UNKNOWN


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
    is_placeholder: bool = False  # người "Chưa rõ tên" giữ chỗ một đời chưa biết
    # Con thứ mấy: cùng một khoá với kinship.senior() để cây xếp anh/chị bên trái, em bên phải.
    birth_order: int | None = None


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
    pending_count: int = 0  # số đề xuất đang chờ duyệt liên quan tới hồ sơ này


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


class LooseBranch(BaseModel):
    """Một nhánh chưa nối vào cây chính (người đứng đầu nhánh + số người trong nhánh)."""

    person: PersonSummary
    size: int


class TreeNode(PersonSummary):
    child_count: int


class BookPerson(TreeNode):
    """Một người trong cuốn gia phả in ra. Người còn sống: chỉ có phần tóm tắt."""

    taboo_name: str | None = None
    alt_names: list[str] = []
    birth_lunar: bool = False
    birth_approx: bool = False
    death_m: int | None = None
    death_d: int | None = None
    death_lunar: bool = False
    death_approx: bool = False
    memorial_lunar: str | None = None  # "10/3" (ngày/tháng âm)
    birth_place: str | None = None
    hometown: str | None = None
    burial_place: str | None = None
    occupation: str | None = None
    bio_md: str | None = None
    education: list[EducationOut] = []
    descriptions: list[DescriptionOut] = []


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


class BookOut(BaseModel):
    root_id: uuid.UUID | None
    persons: list[BookPerson]
    parent_child: list[TreeEdge]
    unions: list[TreeUnion]
