"""Private review records and reusable writing resources."""
from alembic import op
from app.models.entities import WritingNote

revision = "0008_writing_notes"
down_revision = "0007_user_isolation_and_flashcards"


def upgrade():
    WritingNote.__table__.create(bind=op.get_bind(), checkfirst=True)


def downgrade():
    WritingNote.__table__.drop(bind=op.get_bind(), checkfirst=True)
