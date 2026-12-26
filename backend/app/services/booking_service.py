import logging
from datetime import datetime

from sqlalchemy import and_, or_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from app.core.encryption import decrypt_token
from app.models.availability import Availability
from app.models.booking import Booking, BookingStatus
from app.models.counselor_profile import CounselorProfile
from app.models.payment import Payment, PaymentStatus
from app.services.calendar_service import (
    MANILA_TZ,
    check_google_calendar_busy,
    to_manila,
)

logger = logging.getLogger(__name__)


async def is_counselor_google_calendar_busy(
    db: AsyncSession, counselor_id: str, start_time, end_time
) -> bool:
    """Checks Google Calendar freeBusy outside of any FOR UPDATE lock."""
    start_manila = to_manila(start_time)
    end_manila = to_manila(end_time)
    if end_manila <= start_manila:
        return False

    pre_profile_res = await db.execute(
        select(CounselorProfile).where(CounselorProfile.id == counselor_id)
    )
    pre_profile = pre_profile_res.scalar_one_or_none()
    if not pre_profile or not (pre_profile.is_verified and pre_profile.is_active):
        return False

    if pre_profile.google_calendar_connected and pre_profile.google_refresh_token:
        try:
            refresh_token = decrypt_token(pre_profile.google_refresh_token)
            return await check_google_calendar_busy(refresh_token, start_manila, end_manila)
        except Exception as e:
            logger.error("Failed to check Google Calendar busy status for counselor %s: %s", counselor_id, e)
    return False


async def check_counselor_availability(
    db: AsyncSession,
    counselor_id: str,
    start_time,
    end_time,
    exclude_booking_id: str | None = None,
    check_google_calendar: bool = True,
) -> bool:
    """
    Checks whether a counselor can be booked during [start_time, end_time]:
      1. Optionally checks Google Calendar freeBusy BEFORE acquiring DB row locks.
      2. Acquires a row-level lock on CounselorProfile to serialize concurrent booking checks.
      3. Verifies the requested window falls inside the counselor's configured Availability blocks.
      4. Checks for overlapping pending_payment/confirmed bookings.
    """
    start_manila = to_manila(start_time)
    end_manila = to_manila(end_time)
    if end_manila <= start_manila:
        return False

    if check_google_calendar:
        if await is_counselor_google_calendar_busy(db, counselor_id, start_manila, end_manila):
            return False

    # Acquire row-level lock on counselor profile to serialize concurrent booking attempts
    profile_result = await db.execute(
        select(CounselorProfile)
        .where(CounselorProfile.id == counselor_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    profile = profile_result.scalar_one_or_none()
    if not profile or not (profile.is_verified and profile.is_active):
        return False

    # Verify requested time falls within an availability block for this Manila date
    target_date = start_manila.date()
    target_dow = target_date.weekday()
    avail_result = await db.execute(
        select(Availability).where(
            Availability.counselor_id == counselor_id,
            or_(
                and_(
                    Availability.is_recurring == True,
                    Availability.day_of_week == target_dow,
                ),
                and_(
                    Availability.is_recurring == False,
                    Availability.specific_date == target_date,
                ),
            ),
        )
    )
    avail_blocks = avail_result.scalars().all()
    merged_intervals: list[tuple[datetime, datetime]] = []
    for block in sorted(avail_blocks, key=lambda b: (b.start_time, b.end_time)):
        b_start = datetime.combine(target_date, block.start_time, tzinfo=MANILA_TZ)
        b_end = datetime.combine(target_date, block.end_time, tzinfo=MANILA_TZ)
        if merged_intervals and b_start <= merged_intervals[-1][1]:
            merged_intervals[-1] = (
                merged_intervals[-1][0],
                max(merged_intervals[-1][1], b_end),
            )
        else:
            merged_intervals.append((b_start, b_end))

    within_block = any(
        b_start <= start_manila and end_manila <= b_end
        for b_start, b_end in merged_intervals
    )
    if not within_block:
        return False

    conditions = [
        Booking.counselor_id == counselor_id,
        Booking.status.in_([BookingStatus.pending_payment, BookingStatus.confirmed]),
        and_(
            Booking.scheduled_start < end_manila,
            Booking.scheduled_end > start_manila,
        ),
    ]
    if exclude_booking_id:
        conditions.append(Booking.id != exclude_booking_id)

    overlapping_bookings = await db.execute(select(Booking).where(*conditions))
    for existing in overlapping_bookings.scalars().all():
        if to_manila(existing.scheduled_start) < end_manila and to_manila(existing.scheduled_end) > start_manila:
            return False

    return True



async def cancel_stale_pending_bookings(db: AsyncSession, max_age_minutes: int = 60) -> int:
    """
    Sweeps the database for bookings in 'pending_payment' status that are older
    than max_age_minutes without an uploaded payment proof and cancels them to
    free up the slot.
    Returns the number of cancelled bookings.
    """
    from datetime import datetime, timedelta, timezone

    cutoff_time = datetime.now(timezone.utc) - timedelta(minutes=max_age_minutes)
    now_manila = datetime.now(MANILA_TZ)

    # Lock only Booking rows (skip_locked prevents races with counselor verification/proof upload
    # and avoids Postgres rejecting FOR UPDATE on the nullable side of an outer join).
    result = await db.execute(
        select(Booking)
        .outerjoin(Payment, Payment.booking_id == Booking.id)
        .where(
            and_(
                Booking.status == BookingStatus.pending_payment,
                or_(
                    Booking.scheduled_start <= now_manila,
                    and_(
                        Booking.created_at < cutoff_time,
                        or_(
                            Payment.id.is_(None),
                            and_(
                                Payment.proof_url.is_(None),
                                Payment.provider_payment_id.is_(None),
                            ),
                        ),
                    ),
                ),
            )
        )
        .with_for_update(of=Booking, skip_locked=True)
    )
    stale_bookings = result.scalars().all()

    count = 0
    for booking in stale_bookings:
        if booking.status != BookingStatus.pending_payment:
            continue
        is_past_due = to_manila(booking.scheduled_start) <= now_manila
        pay_res = await db.execute(
            select(Payment)
            .where(Payment.booking_id == booking.id)
            .with_for_update(skip_locked=True)
        )
        payment = pay_res.scalar_one_or_none()
        if not is_past_due and payment and (payment.proof_url or payment.provider_payment_id):
            continue
        booking.status = BookingStatus.cancelled
        if payment:
            payment.status = PaymentStatus.failed
        count += 1

    if count > 0:
        await db.commit()
        logger.info("Swept and cancelled %d stale pending_payment bookings.", count)

    return count
