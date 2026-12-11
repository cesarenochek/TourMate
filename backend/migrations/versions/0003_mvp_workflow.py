"""Track request progress and reuse the result of a retried operation."""

from alembic import op
import sqlalchemy as sa

revision = "0003_mvp_workflow"
down_revision = "0002_travel_workflow"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("conversations", sa.Column("created_at", sa.BigInteger))
    op.add_column("conversations", sa.Column("import_key", sa.String(64)))
    op.create_index("ix_conversations_import_key", "conversations", ["import_key"], unique=True)
    for name in ("updated_at", "searched_at", "closed_at"):
        op.add_column("travel_requests", sa.Column(name, sa.BigInteger))
    op.add_column("proposals", sa.Column("request_revision", sa.Integer))
    op.add_column("usage_events", sa.Column("fingerprint", sa.String(64)))
    op.add_column("usage_events", sa.Column("duration_ms", sa.Integer))


def downgrade():
    op.drop_column("usage_events", "duration_ms")
    op.drop_column("usage_events", "fingerprint")
    op.drop_column("proposals", "request_revision")
    for name in ("closed_at", "searched_at", "updated_at"):
        op.drop_column("travel_requests", name)
    op.drop_index("ix_conversations_import_key", table_name="conversations")
    op.drop_column("conversations", "import_key")
    op.drop_column("conversations", "created_at")
