from contextlib import asynccontextmanager

import structlog
from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api import auth, collections, conversations, customers, dashboard, invoices, organization
from app.core.config import get_settings
from app.core.db import engine
from app.core.errors import AppError, register_error_handlers
from app.core.logging import RequestContextMiddleware, configure_logging
from app.core.redis import get_redis
from app.voice.providers.factory import get_providers

log = structlog.get_logger()


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings = get_settings()
    configure_logging(json_logs=settings.environment == "production")
    if settings.environment == "production" and settings.jwt_secret == "change-me-in-production":
        raise RuntimeError("JWT_SECRET must be set to a private value in production.")
    providers = get_providers()
    log.info("providers_ready", llm=providers.llm.name, stt=providers.stt.name, tts=providers.tts.name)
    yield
    await engine.dispose()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="CollectWise API", version="0.1.0", lifespan=lifespan)
    app.add_middleware(RequestContextMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
    )
    register_error_handlers(app)

    api = APIRouter(prefix="/api/v1")
    for module in (auth, organization, customers, invoices, collections, conversations, dashboard):
        api.include_router(module.router)

    @api.get("/health", tags=["health"])
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    @api.get("/health/ready", tags=["health"])
    async def ready() -> dict[str, str]:
        try:
            async with engine.connect() as connection:
                await connection.execute(text("SELECT 1"))
            await get_redis().ping()
        except Exception as exc:
            log.error("readiness_failed", error=str(exc))
            raise AppError("A dependency is not reachable.", code="not_ready") from exc
        return {"status": "ready"}

    app.include_router(api)
    return app


app = create_app()
