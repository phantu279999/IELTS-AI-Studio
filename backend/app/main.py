from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app import production
from app.database import AsyncSessionLocal, init_db
from app.redis_client import redis_client
from app.routers import (
    admin_users,
    decks,
    study,
    imports,
    rooms,
    classroom,
    evaluation,
    notebook,
    skills,
    auth,
    health,
    library,
    me,
    sessions,
    speaking,
    tests,
    vocabulary,
)
from app.seed import seed_database
from app.workers import retry_worker


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    production.validate(settings)
    if not settings.production:
        await init_db()
    async with AsyncSessionLocal() as db:
        await seed_database(db)
    if settings.production:
        await production.check_admin()
    await redis_client.connect()
    import asyncio
    from app.workers.deadlines import watch
    timer=asyncio.create_task(watch())
    from app.workers.classroom import worker, deadlines
    class_clock=asyncio.create_task(deadlines())
    grades=asyncio.create_task(worker())
    if settings.enable_retry_worker:
        retry_worker.start()
    try:
        yield
    finally:
        timer.cancel()
        class_clock.cancel()
        grades.cancel()
        await asyncio.gather(grades,class_clock,return_exceptions=True)
        await asyncio.gather(timer,return_exceptions=True)
        if settings.enable_retry_worker:
            await retry_worker.stop()
        await redis_client.close()


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    lifespan=lifespan,
    openapi_url=None if settings.production else '/openapi.json',
)

if settings.production:
    app.middleware('http')(production.guard)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(decks.router, prefix=settings.api_v1_prefix)
app.include_router(health.router, prefix=settings.api_v1_prefix)
app.include_router(auth.router, prefix=settings.api_v1_prefix)
app.include_router(skills.router, prefix=settings.api_v1_prefix)
app.include_router(notebook.router, prefix=settings.api_v1_prefix)
app.include_router(me.router, prefix=settings.api_v1_prefix)
app.include_router(admin_users.router, prefix=settings.api_v1_prefix)
app.include_router(library.router, prefix=settings.api_v1_prefix)
app.include_router(library.admin_router, prefix=settings.api_v1_prefix)
if hasattr(library, "admin_reviews_router"):
    app.include_router(library.admin_reviews_router, prefix=settings.api_v1_prefix)
if hasattr(library, "my_materials_router"):
    app.include_router(library.my_materials_router, prefix=settings.api_v1_prefix)
app.include_router(tests.router, prefix=settings.api_v1_prefix)
app.include_router(sessions.router, prefix=settings.api_v1_prefix)
app.include_router(speaking.router, prefix=settings.api_v1_prefix)
app.include_router(vocabulary.router, prefix=settings.api_v1_prefix)
if hasattr(vocabulary, "flashcards_router"):
    app.include_router(vocabulary.flashcards_router, prefix=settings.api_v1_prefix)
app.include_router(study.router,prefix=settings.api_v1_prefix)
app.include_router(imports.router,prefix=settings.api_v1_prefix)
app.include_router(rooms.router,prefix=settings.api_v1_prefix)
app.include_router(evaluation.router,prefix=settings.api_v1_prefix)
app.include_router(classroom.router,prefix=settings.api_v1_prefix)
