"""Store the start and proposed changes of an unreviewed follow-up."""

import sqlalchemy as sa
from alembic import op

revision = "0005_follow_up"
down_revision = "0004_request_context"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("travel_requests", sa.Column("pending_update", sa.JSON()))


def downgrade():
    op.drop_column("travel_requests", "pending_update")
