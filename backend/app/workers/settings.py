"""ARQ worker entry point: `arq app.workers.settings.WorkerSettings`."""

from arq import cron
from arq.connections import RedisSettings

from app.core.config import get_settings
from app.core.logging import configure_logging
from app.workers import jobs


async def startup(ctx: dict) -> None:
    configure_logging(json_logs=get_settings().environment == "production")


class WorkerSettings:
    redis_settings = RedisSettings.from_dsn(get_settings().redis_url)
    on_startup = startup
    functions = [
        jobs.sweep_overdue,
        jobs.check_promises,
        jobs.surface_due_follow_ups,
        jobs.close_stale_conversations,
        jobs.apply_retention,
    ]
    # Hourly rather than daily: organizations sit in different timezones, and each job
    # works out "today" per organization.
    cron_jobs = [
        cron(jobs.sweep_overdue, minute=5),
        cron(jobs.check_promises, minute=10),
        cron(jobs.surface_due_follow_ups, minute=15),
        cron(jobs.close_stale_conversations, minute={0, 10, 20, 30, 40, 50}),
        cron(jobs.apply_retention, hour=3, minute=30),
    ]
