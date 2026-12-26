import logging
from datetime import datetime, timezone

from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from app.core.encryption import decrypt_token
from app.models.booking import Booking, BookingStatus
from app.models.counselor_profile import CounselorProfile
from app.models.payment import Payment, PaymentMethod, PaymentStatus
from app.models.user import User
from app.services.calendar_service import (
    add_event_to_calendar,
    create_google_meet_event,
)
from app.services.email_service import send_booking_confirmation

logger = logging.getLogger(__name__)


async def refund_payment(booking_id: str, db: AsyncSession, commit: bool = True) -> bool:
    """
    Marks a paid manual payment as refunded upon eligible cancellation.
    Returns True if refunded (or already refunded), False otherwise.
    """
    payment_result = await db.execute(
        select(Payment).where(Payment.booking_id == booking_id).with_for_update()
    )
    payment = payment_result.scalar_one_or_none()

    if not payment:
        logger.error("refund_payment: No payment record found for booking %s", booking_id)
        return False

    if payment.status == PaymentStatus.refunded:
        logger.info("refund_payment: Payment for booking %s already refunded.", booking_id)
        return True

    if payment.status != PaymentStatus.paid:
        logger.warning(
            "refund_payment: Cannot refund booking %s — payment status is %s",
            booking_id,
            payment.status,
        )
        return False

    payment.status = PaymentStatus.refunded
    if commit:
        await db.commit()
    else:
        await db.flush()
    logger.info("refund_payment: Manual refund recorded for booking %s", booking_id)
    return True


async def process_successful_payment(
    booking_id: str,
    db: AsyncSession,
    provider_payment_id: str | None = None,
    payment_method: PaymentMethod | None = None,
) -> str:
    """
    Processes a verified payment, confirming the booking and generating a Meet link.

    Args:
        booking_id: The booking to confirm.
        db: Async DB session.
        provider_payment_id: Reference number provided by the client for manual verification.
        payment_method: The payment method used (gcash, maya, card).
    """
    # Lock the booking and payment rows to prevent duplicate verification / cancel races
    booking_result = await db.execute(
        select(Booking).where(Booking.id == booking_id).with_for_update()
    )
    booking = booking_result.scalar_one_or_none()

    payment_result = await db.execute(
        select(Payment).where(Payment.booking_id == booking_id).with_for_update()
    )
    payment = payment_result.scalar_one_or_none()

    if not booking or not payment:
        raise ValueError("Booking or Payment not found")

    if payment.status == PaymentStatus.paid:
        return "Already paid"

    if booking.status != BookingStatus.pending_payment:
        raise ValueError(f"Cannot confirm booking with status '{booking.status.value}'")

    # Mark as paid and store provider details for future refunds
    payment.status = PaymentStatus.paid
    payment.paid_at = datetime.now(timezone.utc)
    if provider_payment_id:
        payment.provider_payment_id = provider_payment_id
    if payment_method:
        payment.payment_method = payment_method

    # Confirm booking
    booking.status = BookingStatus.confirmed

    # Fetch counselor profile & client info before committing so row locks are released
    # before calling external Google Calendar HTTP APIs.
    profile_result = await db.execute(
        select(CounselorProfile)
        .options(selectinload(CounselorProfile.user))
        .where(CounselorProfile.id == booking.counselor_id)
    )
    profile = profile_result.scalar_one_or_none()
    client_result = await db.execute(select(User).where(User.id == booking.client_id))
    client = client_result.scalar_one_or_none()

    # Commit paid/confirmed state first so slow Google API calls never hold DB row locks.
    await db.commit()

    refresh_token = None
    if profile and profile.google_calendar_connected and profile.google_refresh_token:
        try:
            refresh_token = decrypt_token(profile.google_refresh_token)
        except Exception as e:
            logger.error("Failed to decrypt counselor refresh token for booking %s: %s", booking_id, e)

    meet_link: str | None = None
    calendar_event_id: str | None = None
    try:
        meet_link, calendar_event_id = await create_google_meet_event(
            summary="Counseling Session",
            start_time=booking.scheduled_start,
            end_time=booking.scheduled_end,
            booking_id=booking.id,
            refresh_token=refresh_token,
        )
    except Exception as e:
        logger.error("Failed to create calendar event for booking %s: %s", booking_id, e)

    client_event_id: str | None = None
    if client and client.google_calendar_connected and client.google_refresh_token:
        try:
            client_refresh_token = decrypt_token(client.google_refresh_token)
            client_event_id = await add_event_to_calendar(
                summary="Counseling Session",
                start_time=booking.scheduled_start,
                end_time=booking.scheduled_end,
                booking_id=booking.id,
                meet_link=meet_link,
                refresh_token=client_refresh_token,
            )
        except Exception as e:
            logger.error("Failed to add event to client calendar for booking %s: %s", booking_id, e)

    # Re-lock booking after external HTTP calls so mid-flight cancellations never keep orphan events.
    fresh_res = await db.execute(
        select(Booking)
        .where(Booking.id == booking_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    fresh_booking = fresh_res.scalar_one_or_none()
    if not fresh_booking or fresh_booking.status != BookingStatus.confirmed:
        from app.services.calendar_service import delete_calendar_event

        if calendar_event_id:
            try:
                await delete_calendar_event(refresh_token, calendar_event_id)
            except Exception as e:
                logger.error("Failed to delete orphan calendar event for %s: %s", booking_id, e)
        if client_event_id and client and client.google_refresh_token:
            try:
                await delete_calendar_event(decrypt_token(client.google_refresh_token), client_event_id)
            except Exception as e:
                logger.error("Failed to delete orphan client calendar event for %s: %s", booking_id, e)
        logger.info("Booking %s was no longer confirmed after calendar sync; skipped confirmation email.", booking_id)
        return "Booking status changed during payment confirmation"

    if meet_link is not None or calendar_event_id or client_event_id:
        fresh_booking.meeting_link = meet_link
        if calendar_event_id:
            fresh_booking.google_calendar_event_id = calendar_event_id
        if client_event_id:
            fresh_booking.client_google_calendar_event_id = client_event_id
        await db.commit()

    # Send confirmation email; 24h/1h reminders are handled by the periodic Beat sweeper.
    if client:
        counselor_name = "Your Counselor"
        if profile and profile.user:
            counselor_name = profile.user.full_name

        try:
            await send_booking_confirmation(
                client.email,
                fresh_booking.id,
                counselor_name,
                fresh_booking.scheduled_start,
                fresh_booking.meeting_link or "",
            )
        except Exception as e:
            logger.error("Failed to send booking confirmation email for %s: %s", booking_id, e)
    else:
        logger.warning("Could not send confirmation email: client not found for booking %s", booking_id)

    return "Payment successful and booking confirmed"
