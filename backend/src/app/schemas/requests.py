import uuid
from datetime import datetime
from typing import Annotated, Any

from pydantic import BaseModel, Field

from app.models.enums import RequestKind, RequestStatus
from app.schemas.auth import StrictModel


class SubmitIn(StrictModel):
    kind: RequestKind
    payload: dict[str, Any]
    note: Annotated[str, Field(max_length=2000)] | None = None
    acknowledged: Annotated[list[Annotated[str, Field(max_length=300)]], Field(max_length=50)] = []
    resubmit_of: uuid.UUID | None = None  # gửi lại đề xuất đã bị từ chối (sau khi sửa)


class CheckIn(StrictModel):
    kind: RequestKind
    payload: dict[str, Any]


class IssueOut(BaseModel):
    code: str
    severity: str
    message: str
    person_ids: list[str]
    key: str


class CandidateOut(BaseModel):
    id: str
    full_name: str
    birth_y: int | None
    death_y: int | None
    generation: int | None
    score: int
    reasons: list[str]
    placeholder: bool = False  # người "Chưa rõ tên" có thể chính là người đang nhập
    context: str | None = None  # "Con ông A · cha của B"


class CheckOut(BaseModel):
    issues: list[IssueOut]
    candidates: list[CandidateOut]


class RequestOut(BaseModel):
    id: uuid.UUID
    kind: RequestKind
    status: RequestStatus
    payload: dict[str, Any]
    target_person_id: uuid.UUID | None
    target_name: str | None
    submitter_note: str | None
    submitted_by_name: str | None
    submitted_at: datetime
    reviewed_by_name: str | None
    reviewed_at: datetime | None
    review_note: str | None
    resubmitted_from_id: uuid.UUID | None = None
    issue_count: int
    warning_count: int


class DiffRow(BaseModel):
    field: str
    base: Any = None  # giá trị lúc gửi đề xuất
    current: Any = None  # giá trị hiện tại
    proposed: Any = None
    changed_since: bool  # đã bị người khác sửa sau khi gửi


class RelatedPerson(BaseModel):
    id: uuid.UUID
    full_name: str
    birth_y: int | None
    death_y: int | None
    generation: int | None


class RequestDetail(RequestOut):
    issues: list[IssueOut]
    candidates: list[CandidateOut]
    diff: list[DiffRow]
    acknowledged_issues: list[str]
    related_pending: list[uuid.UUID]
    persons: list[RelatedPerson]
    previous: RequestOut | None = None  # lần gửi trước (nếu đây là bản gửi lại)
    resubmitted_as_id: uuid.UUID | None = None  # bản gửi lại của đề xuất này (nếu có)


class ReviewIn(StrictModel):
    note: Annotated[str, Field(max_length=2000)] | None = None
    acknowledged: Annotated[list[Annotated[str, Field(max_length=300)]], Field(max_length=50)] = []
    payload: dict[str, Any] | None = None  # admin chỉnh lại đề xuất trước khi duyệt


class RequestPage(BaseModel):
    items: list[RequestOut]
    total: int
