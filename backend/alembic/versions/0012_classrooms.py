from alembic import op
from app.models.classroom import tables

revision="0012_classrooms"
down_revision="0011_exam_clock"


def upgrade():
    for model in tables:
        model.__table__.create(op.get_bind(),checkfirst=True)


def downgrade():
    for model in reversed(tables):
        model.__table__.drop(op.get_bind(),checkfirst=True)
