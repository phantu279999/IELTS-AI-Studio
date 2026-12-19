"""Rotate only the matching, existing administrator. Invoke from a trusted console."""
import asyncio
from sqlalchemy import select, func
from app.auth.security import hash_password
from app.database import AsyncSessionLocal
from app.models.entities import User
from app.production import validate, settings


async def rotate():
    if not settings.production:
        raise RuntimeError("Production only")
    validate(settings)
    async with AsyncSessionLocal() as db:
        user = (await db.execute(select(User).where(
            User.is_superuser, func.lower(User.username)==settings.default_admin_username.lower(),
            func.lower(User.email)==settings.default_admin_email.lower()).with_for_update())).scalar_one()
        user.hashed_password=hash_password(settings.default_admin_password)
        await db.commit()


if __name__=="__main__":
    asyncio.run(rotate())
