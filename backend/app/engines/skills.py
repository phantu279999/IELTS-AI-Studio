"""Versioned prompt files. Only immutable instructions are memoized across learners."""
from functools import lru_cache
from hashlib import sha256
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / "prompts"


@lru_cache(maxsize=4)
def skill(number: int, tutor: bool = False) -> tuple[str, str]:
    if number not in (1, 2):
        raise ValueError("Unknown writing task")
    files = ["tutor"] if tutor else [f"writing_task{number}_system", "feedback"]
    prompt = "\n".join((ROOT / f"{name}.txt").read_text(encoding="utf8").strip() for name in files)
    digest = sha256(prompt.encode()).hexdigest()[:12]
    return prompt, f"writing-{number}-{'tutor' if tutor else 'score'}-v2-{digest}"


async def revisions(db, number: int):
    from sqlalchemy import select
    from app.models.entities import WritingNote

    rows = await db.scalars(select(WritingNote).where(
        WritingNote.kind == f"prompt{number}").order_by(WritingNote.updated_at.desc()))
    default, version = skill(number)
    return [r.content for r in rows] + [dict(text=default, version=version)]


async def active_prompts(db):
    active = {}
    for n in (1, 2):
        row = (await revisions(db, n))[0]
        active[n] = row["text"], row["version"]
    return active
