from datetime import datetime
from typing import Literal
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
        raise HTTPException(409, "Личный лимит на этот месяц исчерпан. Доступные пакеты указаны в разделе «Тариф и лимиты».")


def insert_ignoring_conflicts(session: Session, model):
    factory = postgres_insert if session.get_bind().dialect.name == "postgresql" else sqlite_insert
    return factory(model)


def saved_operation(session: Session, operation_id: str, fingerprint: str) -> str | None:
    event = session.get(UsageEvent, operation_id)
    if event is None:
        return None
    if event.fingerprint != fingerprint:
        raise HTTPException(409, "Запрос с этим ключом уже использован для других параметров.")
    return event.record_id


def debit(session: Session, user: User, kind: Kind, record_id: str,
          operation_id: str, fingerprint: str, duration_ms: int):
    month = current_month()
    limit = PLANS[user.plan][kind]
    column = COUNTERS[kind]
    event = insert_ignoring_conflicts(session, UsageEvent).values(
        id=operation_id, user_id=user.id, month=month, kind=kind, record_id=record_id,
        fingerprint=fingerprint, duration_ms=duration_ms,
    ).on_conflict_do_nothing(index_elements=["id"]).returning(UsageEvent.id)
    # psycopg can report rowcount = -1 for both inserts and conflicts.
    # RETURNING yields a row only for the transaction that owns the new event.
    if session.scalar(event) is None:
        replay = saved_operation(session, operation_id, fingerprint)
        if replay is None:
            raise HTTPException(409, "Не удалось проверить результат операции. Обновите страницу.")
        return replay
    session.execute(insert_ignoring_conflicts(session, UsagePeriod).values(
        user_id=user.id, month=month, ai_used=0, pdf_used=0,
    ).on_conflict_do_nothing(index_elements=["user_id", "month"]))
    query = update(UsagePeriod).where(UsagePeriod.user_id == user.id, UsagePeriod.month == month)
    if limit is not None:
        query = query.where(column < limit)
    if session.execute(query.values({column: column + 1})).rowcount != 1:
        raise HTTPException(409, "Личный лимит на этот месяц исчерпан. Доступные пакеты указаны в разделе «Тариф и лимиты».")
    return None
