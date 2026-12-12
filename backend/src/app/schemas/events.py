from datetime import date

from pydantic import BaseModel

from app.schemas.person import PersonSummary


class TodayOut(BaseModel):
    solar: date
    lunar_day: int
    lunar_month: int
    lunar_year: int
    leap: bool
    year_name: str


class MemorialOut(BaseModel):
    person: PersonSummary
    lunar_day: int
    lunar_month: int
    derived: bool
    date: date
    days_until: int
    year_name: str
    anniversary: int | None


class MemorialPage(BaseModel):
    items: list[MemorialOut]
    total: int
