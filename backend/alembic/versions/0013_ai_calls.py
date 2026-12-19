from alembic import op
import sqlalchemy as sa

revision = "0013_ai_calls"
down_revision = "0012_classrooms"


def upgrade():
    op.create_table("ai_calls", sa.Column("day", sa.Date(), primary_key=True),
                    sa.Column("used", sa.Integer(), nullable=False))


def downgrade():
    op.drop_table("ai_calls")
