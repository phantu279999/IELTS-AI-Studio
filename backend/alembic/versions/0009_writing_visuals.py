"""Immutable writing images and per-session snapshot."""
import sqlalchemy as sa
from alembic import op
from app.models.entities import WritingVisual

revision = "0009_writing_visuals"
down_revision = "0008_writing_notes"


def upgrade():
    conn = op.get_bind()
    WritingVisual.__table__.create(bind=conn, checkfirst=True)
    for table, key, dtype in (("exam_tests", "visual_id", sa.String(36)),
                              ("exam_sessions", "writing_snapshot", sa.JSON())):
        if key not in {c["name"] for c in sa.inspect(conn).get_columns(table)}:
            op.add_column(table, sa.Column(key, dtype, nullable=True))


def downgrade():
    op.drop_column("exam_sessions", "writing_snapshot")
    op.drop_column("exam_tests", "visual_id")
    op.drop_table("writing_visuals")
