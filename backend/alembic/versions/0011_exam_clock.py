from alembic import op
import sqlalchemy as sa
revision="0011_exam_clock"
down_revision="0010_study_decks"


def upgrade():
    names={c["name"] for c in sa.inspect(op.get_bind()).get_columns("exam_sessions")}
    for col in [sa.Column("deadline",sa.DateTime(timezone=True)),sa.Column("exam_mode",sa.String(16))]:
        if col.name not in names:
            op.add_column("exam_sessions",col)


def downgrade():
    for name in ("deadline","exam_mode"):
        op.drop_column("exam_sessions",name)
