from datetime import datetime
from typing import Literal
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import update
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from .models import UsageEvent, UsagePeriod, User

PLANS = {
    "Basic": {"price": 4900, "ai": 1100, "pdf": 0},
    "Pro": {"price": 7900, "ai": 2200, "pdf": 100},
    "Maximum": {"price": 11900, "ai": 4400, "pdf": 300},
    "Enterprise": {"price": 14900, "ai": None, "pdf": None},
}
Kind = Literal["ai", "pdf"]
COUNTERS = {"ai": UsagePeriod.ai_used, "pdf": UsagePeriod.pdf_used}


def current_date():
    return datetime.now(ZoneInfo("Europe/Moscow")).date()


def current_month():
    return current_date().replace(day=1)


def quota_for(user: User, period: UsagePeriod | None) -> dict:
    plan = PLANS[user.plan]
    return {"plan": user.plan, "price": plan["price"], "ai_limit": plan["ai"],
            "pdf_limit": plan["pdf"], "ai_used": period.ai_used if period else 0,
            "pdf_used": period.pdf_used if period else 0}


def check_quota(session: Session, user: User, kind: Kind):
    limit = PLANS[user.plan][kind]
    if limit == 0:
        raise HTTPException(403, "Генерация КП доступна начиная с тарифа Pro.")
    period = session.get(UsagePeriod, (user.id, current_month()))
    used = getattr(period, COUNTERS[kind].key) if period else 0
    if limit is not None and used >= limit:
        raise HTTPException(409, "Личный лимит на этот месяц исчерпан.")


def debit(session: Session, user: User, kind: Kind, record_id: str):
    month = current_month()
    limit = PLANS[user.plan][kind]
    column = COUNTERS[kind]
    insert = postgres_insert if session.get_bind().dialect.name == "postgresql" else sqlite_insert
    session.execute(insert(UsagePeriod).values(user_id=user.id, month=month, ai_used=0, pdf_used=0)
                    .on_conflict_do_nothing(index_elements=["user_id", "month"]))
    query = update(UsagePeriod).where(UsagePeriod.user_id == user.id, UsagePeriod.month == month)
    if limit is not None:
        query = query.where(column < limit)
    if session.execute(query.values({column: column + 1})).rowcount != 1:
        raise HTTPException(409, "Личный лимит на этот месяц исчерпан.")
    session.add(UsageEvent(id=str(uuid4()), user_id=user.id, month=month, kind=kind, record_id=record_id))
