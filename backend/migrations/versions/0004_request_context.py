"""Keep field provenance and order proposals generated on the same day."""

from alembic import op
import sqlalchemy as sa

revision = "0004_request_context"
down_revision = "0003_mvp_workflow"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("travel_requests", sa.Column("ai_fields", sa.JSON()))
    op.add_column("proposals", sa.Column("created_at", sa.BigInteger()))


def downgrade():
    op.drop_column("proposals", "created_at")
    op.drop_column("travel_requests", "ai_fields")
