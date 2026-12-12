"""Keep previously issued proposals accessible independently of their requests."""

from alembic import op
import sqlalchemy as sa

revision = "0006_preserve_proposals"
down_revision = "0005_follow_up"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("users", sa.Column("demo_seed_digest", sa.String(64)))
    op.add_column("proposals", sa.Column("owner_id", sa.Integer()))
    op.add_column("proposals", sa.Column("client", sa.String(160)))
    op.execute("""
        UPDATE proposals SET (owner_id, client) = (
            SELECT c.owner_id, c.client FROM travel_requests r
            JOIN conversations c ON c.id = r.conversation_id WHERE r.id = proposals.request_id
        )
    """)
    with op.batch_alter_table("proposals") as batch:
        batch.alter_column("owner_id", existing_type=sa.Integer(), nullable=False)
        batch.alter_column("client", existing_type=sa.String(160), nullable=False)
        batch.alter_column("request_id", existing_type=sa.String(36), nullable=True)
        batch.create_foreign_key("fk_proposals_owner", "users", ["owner_id"], ["id"])
        batch.create_index("ix_proposals_owner_id", ["owner_id"])


def downgrade():
    if op.get_bind().scalar(sa.text("SELECT COUNT(*) FROM proposals WHERE request_id IS NULL")):
        raise RuntimeError("Нельзя откатить схему с КП без связанной заявки.")
    with op.batch_alter_table("proposals") as batch:
        batch.drop_index("ix_proposals_owner_id")
        batch.drop_constraint("fk_proposals_owner", type_="foreignkey")
        batch.alter_column("request_id", existing_type=sa.String(36), nullable=False)
        batch.drop_column("owner_id")
        batch.drop_column("client")
    op.drop_column("users", "demo_seed_digest")
