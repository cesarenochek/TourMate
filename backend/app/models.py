from datetime import date

from sqlalchemy import JSON, BigInteger, Boolean, CheckConstraint, ForeignKey, LargeBinary, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Agency(Base):
    __tablename__ = "agencies"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    email: Mapped[str] = mapped_column(String(254))
    phone: Mapped[str] = mapped_column(String(32))


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("role IN ('manager', 'admin')", name="valid_role"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    agency_id: Mapped[int] = mapped_column(ForeignKey("agencies.id"), index=True)
    name: Mapped[str] = mapped_column(String(160))
    email: Mapped[str] = mapped_column(String(254), unique=True)
    role: Mapped[str] = mapped_column(String(16))
    plan: Mapped[str] = mapped_column(String(16))
    password_hash: Mapped[str] = mapped_column(String(255))
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False)
    demo_seed_digest: Mapped[str | None] = mapped_column(String(64))


class LoginSession(Base):
    __tablename__ = "login_sessions"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    expires_at: Mapped[int] = mapped_column(BigInteger, index=True)


class Conversation(Base):
    __tablename__ = "conversations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    client: Mapped[str] = mapped_column(String(160))
    source: Mapped[str] = mapped_column(String(16))
    messages: Mapped[list] = mapped_column(JSON)
    created_at: Mapped[int | None] = mapped_column(BigInteger)
    import_key: Mapped[str | None] = mapped_column(String(64), unique=True, index=True)
    created_on: Mapped[date]


class TravelRequest(Base):
    __tablename__ = "travel_requests"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    conversation_id: Mapped[str] = mapped_column(ForeignKey("conversations.id"), unique=True)
    fields: Mapped[dict] = mapped_column(JSON)
    ai_fields: Mapped[dict | None] = mapped_column(JSON)
    pending_update: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    missing_fields: Mapped[list] = mapped_column(JSON)
    questions: Mapped[list] = mapped_column(JSON)
    provider: Mapped[str] = mapped_column(String(16))
    confirmed: Mapped[bool] = mapped_column(Boolean)
    revision: Mapped[int]
    updated_at: Mapped[int | None] = mapped_column(BigInteger)
    searched_at: Mapped[int | None] = mapped_column(BigInteger)
    closed_at: Mapped[int | None] = mapped_column(BigInteger)


class Proposal(Base):
    __tablename__ = "proposals"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    request_id: Mapped[str | None] = mapped_column(ForeignKey("travel_requests.id"), index=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", name="fk_proposals_owner"), index=True)
    client: Mapped[str] = mapped_column(String(160))
    created_on: Mapped[date]
    created_at: Mapped[int | None] = mapped_column(BigInteger)
    request_revision: Mapped[int | None]
    tour_ids: Mapped[list] = mapped_column(JSON)
    title: Mapped[str] = mapped_column(String(200))
    comment: Mapped[str] = mapped_column(Text)
    price: Mapped[int]
    pdf: Mapped[bytes] = mapped_column(LargeBinary)


class UsagePeriod(Base):
    __tablename__ = "usage_periods"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    month: Mapped[date] = mapped_column(primary_key=True)
    ai_used: Mapped[int]
    pdf_used: Mapped[int]


class UsageEvent(Base):
    __tablename__ = "usage_events"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    month: Mapped[date]
    kind: Mapped[str] = mapped_column(String(8))
    record_id: Mapped[str] = mapped_column(String(36))
    fingerprint: Mapped[str | None] = mapped_column(String(64))
    duration_ms: Mapped[int | None]
