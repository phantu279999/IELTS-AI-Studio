"""Bootstrap an empty DB or adopt a complete, unversioned Classroom 27.1 DB."""
import asyncio
from alembic import command
from alembic.config import Config
from sqlalchemy import inspect
from app import models
from app.database import engine, Base
from app.production import validate, settings


def baseline(conn):
    inspector = inspect(conn)
    names = set(inspector.get_table_names())
    if "alembic_version" in names:
        return False
    if not names:
        Base.metadata.create_all(conn)
    for name, table in Base.metadata.tables.items():
        if not inspect(conn).has_table(name) or set(table.columns.keys()) - {c["name"] for c in inspect(conn).get_columns(name)}:
            raise RuntimeError(f"Incomplete Classroom 27.1 schema: {name}")
    return True


async def prepare():
    async with engine.begin() as conn:
        result = await conn.run_sync(baseline)
    await engine.dispose()
    return result


if __name__ == "__main__":
    validate(settings)
    config = Config("alembic.ini")
    if asyncio.run(prepare()):
        command.stamp(config, "0012_classrooms")
    command.upgrade(config, "head")
