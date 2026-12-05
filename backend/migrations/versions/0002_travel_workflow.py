"""Добавить диалоги, заявки, коммерческие предложения и учёт операций."""

import sqlalchemy as sa
from alembic import op

revision = "0002_travel_workflow"
down_revision = "0001_identity"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "conversations",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("owner_id", sa.Integer, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("client", sa.String(160), nullable=False),
        sa.Column("source", sa.String(16), nullable=False),
        sa.Column("messages", sa.JSON, nullable=False),
        sa.Column("created_on", sa.Date, nullable=False),
    )
    op.create_index("ix_conversations_owner_id", "conversations", ["owner_id"])
    op.create_table(
        "travel_requests",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("conversation_id", sa.String(36), sa.ForeignKey("conversations.id"), unique=True, nullable=False),
        sa.Column("fields", sa.JSON, nullable=False),
        sa.Column("missing_fields", sa.JSON, nullable=False),
        sa.Column("questions", sa.JSON, nullable=False),
        sa.Column("provider", sa.String(16), nullable=False),
        sa.Column("confirmed", sa.Boolean, nullable=False),
        sa.Column("revision", sa.Integer, nullable=False),
    )
    op.create_table(
        "proposals",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("request_id", sa.String(36), sa.ForeignKey("travel_requests.id"), nullable=False),
        sa.Column("created_on", sa.Date, nullable=False),
        sa.Column("tour_ids", sa.JSON, nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("comment", sa.Text, nullable=False),
        sa.Column("price", sa.Integer, nullable=False),
        sa.Column("pdf", sa.LargeBinary, nullable=False),
    )
    op.create_index("ix_proposals_request_id", "proposals", ["request_id"])
    op.create_table(
        "usage_periods",
        sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("month", sa.Date, primary_key=True),
        sa.Column("ai_used", sa.Integer, nullable=False),
        sa.Column("pdf_used", sa.Integer, nullable=False),
    )
    op.create_table(
        "usage_events",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("month", sa.Date, nullable=False),
        sa.Column("kind", sa.String(8), nullable=False),
        sa.Column("record_id", sa.String(36), nullable=False),
    )
    op.create_index("ix_usage_events_user_id", "usage_events", ["user_id"])


def downgrade():
    op.drop_table("usage_events")
    op.drop_table("usage_periods")
    op.drop_table("proposals")
    op.drop_table("travel_requests")
    op.drop_table("conversations")
