import os

# Point the application at a separate database and switch off everything external
# before any application module is imported.
_BASE_URL = os.environ.get(
    "DATABASE_URL", "postgresql+asyncpg://collectwise:collectwise@localhost:5433/collectwise"
)
_ADMIN_URL, _, _ = _BASE_URL.rpartition("/")
os.environ.update(
    DATABASE_URL=f"{_ADMIN_URL}/collectwise_test",
    ENVIRONMENT="test",
    RATE_LIMIT_ENABLED="false",
    LLM_PROVIDER="mock",
    STT_PROVIDER="mock",
    TTS_PROVIDER="mock",
    GROQ_API_KEY="",
)

import asyncpg  # noqa: E402
import pytest  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.core.db import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Base  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
async def database():
    admin = await asyncpg.connect(_ADMIN_URL.replace("+asyncpg", "") + "/postgres")
    if not await admin.fetchval("SELECT 1 FROM pg_database WHERE datname = 'collectwise_test'"):
        await admin.execute("CREATE DATABASE collectwise_test")
    await admin.close()
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.drop_all)
        await connection.run_sync(Base.metadata.create_all)
    yield
    await engine.dispose()


@pytest.fixture(autouse=True)
async def clean_tables(database):
    yield
    tables = ", ".join(table.name for table in Base.metadata.sorted_tables)
    async with engine.begin() as connection:
        await connection.execute(text(f"TRUNCATE {tables} CASCADE"))


@pytest.fixture
async def client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test/api/v1") as http:
        yield http


@pytest.fixture
async def db():
    async with SessionLocal() as session:
        yield session
