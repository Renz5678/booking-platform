import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
import logging

from sqlalchemy import pool
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from app.celery_app import celery_app
from app.config import settings
from app.db.url import normalize_database_url
from app.services.email_service import send_session_reminder

logger = logging.getLogger(__name__)


@asynccontextmanager
async def _task_session_scope():
    """Creates a task-local NullPool async engine so concurrent worker threads stay isolated."""
    db_url, connect_args = normalize_database_url(settings.DATABASE_URL)
    kwargs: dict = {"echo": False, "poolclass": pool.NullPool}
    if connect_args:
        kwargs["connect_args"] = connect_args
    local_engine = create_async_engine(db_url, **kwargs)
    session_factory = async_sessionmaker(
        bind=local_engine,
        autocommit=False,
        autoflush=False,
        expire_on_commit=False,
    )
    try:
        async with session_factory() as session:
            yield session
    finally:
        await local_engine.dispose()


async def send_due_session_reminders(db) -> int:
    """Atomically claims and sends 24h and 1h reminders for due confirmed bookings."""
    from app.models.booking import Booking, BookingStatus
    from app.services.calendar_service import MANILA_TZ, to_manila

    now_manila = datetime.now(MANILA_TZ)
    now_utc = datetime.now(timezone.utc)
    windows = (
        (24, "reminder_24h_sent_at", now_manila + timedelta(hours=23), now_manila + timedelta(hours=24, minutes=30)),
        (1, "reminder_1h_sent_at", now_manila + timedelta(minutes=30), now_manila + timedelta(hours=1, minutes=15)),
    )

    to_send: list[tuple[str, str, str, int]] = []
    for hours_before, col_name, window_start, window_end in windows:
        col = getattr(Booking, col_name)
        result = await db.execute(
            select(Booking)
            .options(selectinload(Booking.client))
            .where(
                Booking.status == BookingStatus.confirmed,
                col.is_(None),
                Booking.scheduled_start >= window_start,
                Booking.scheduled_start <= window_end,
            )
            .with_for_update(skip_locked=True)
        )
        for booking in result.scalars().all():
            start_manila = to_manila(booking.scheduled_start)
            if window_start <= start_manila <= window_end and booking.client:
                setattr(booking, col_name, now_utc)
                to_send.append((booking.client.email, booking.id, col_name, hours_before))

    if to_send:
        await db.commit()

    sent_count = 0
    failed_claims: list[tuple[str, str]] = []
    for user_email, booking_id, col_name, hours_before in to_send:
        try:
            delivered = await send_session_reminder(user_email, booking_id, hours_before)
            if delivered:
                sent_count += 1
            else:
                failed_claims.append((booking_id, col_name))
        except Exception as exc:
            logger.error("Failed to send %dh reminder for booking %s: %s", hours_before, booking_id, type(exc).__name__)
            failed_claims.append((booking_id, col_name))

    if failed_claims:
        for booking_id, col_name in failed_claims:
            res = await db.execute(select(Booking).where(Booking.id == booking_id).with_for_update())
            booking = res.scalar_one_or_none()
            if booking:
                setattr(booking, col_name, None)
        await db.commit()

    return sent_count


@celery_app.task(name="app.tasks.reminders.send_due_session_reminders_task")
def send_due_session_reminders_task():
    """Periodic task that sends 24h and 1h reminders without long-lived Redis ETAs."""
    async def _run():
        async with _task_session_scope() as db:
            return await send_due_session_reminders(db)

    try:
        sent = asyncio.run(_run())
        return f"Sent {sent} reminders"
    except Exception as exc:
        logger.error("Failed to run due reminders task: %s", type(exc).__name__)
        raise


@celery_app.task(name="app.tasks.reminders.expire_stale_bookings_task")
def expire_stale_bookings_task():
    """Periodic task to sweep and cancel stale pending_payment bookings."""
    from app.services.booking_service import cancel_stale_pending_bookings

    async def _sweep():
        async with _task_session_scope() as db:
            return await cancel_stale_pending_bookings(db, max_age_minutes=60)

    try:
        count = asyncio.run(_sweep())
        return f"Swept {count} bookings"
    except Exception as exc:
        logger.error("Failed to run stale bookings sweeper: %s", type(exc).__name__)
        raise
