"""Personal decks, card schedules and reusable lexical data."""
from alembic import op
from app.models.entities import StudyDeck, StudyCard, DictionaryEntry

revision = "0010_study_decks"
down_revision = "0009_writing_visuals"
tables = [StudyDeck, StudyCard, DictionaryEntry]


def upgrade():
    for model in tables:
        model.__table__.create(op.get_bind(), checkfirst=True)


def downgrade():
    for model in reversed(tables):
        model.__table__.drop(op.get_bind(), checkfirst=True)
