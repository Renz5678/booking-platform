import asyncio
import base64
import html
import logging
import urllib.parse
from datetime import datetime, timezone
from email.message import EmailMessage

from google.auth.exceptions import GoogleAuthError
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError

from app.config import settings
from app.services.calendar_service import to_manila

# Use Python's standard logger instead of print() for production-grade logging.
# This allows log level filtering, file output, and structured logging in the future.
logger = logging.getLogger(__name__)

# The Google OAuth2 token endpoint — this is a public, well-known constant URL,
# not a secret. Bandit may flag it as a "hardcoded password" but it is safe to suppress.
GOOGLE_TOKEN_URI = "https://oauth2.googleapis.com/token"  # nosec B106


def _get_gmail_service():
    """
    Builds and returns an authenticated Gmail API service client.

    Returns None if the GOOGLE_REFRESH_TOKEN is not configured,
    allowing the app to start and function without email sending (e.g., in testing).
    """
    if not settings.GOOGLE_REFRESH_TOKEN:
        logger.warning(
            "GOOGLE_REFRESH_TOKEN is not configured. Email sending is disabled."
        )
        return None

    # Construct OAuth2 credentials using our stored refresh token.
    # The access token (first arg) is None because we rely on the refresh token
    # to automatically obtain a new access token when needed.
    creds = Credentials(
        token=None,
        refresh_token=settings.GOOGLE_REFRESH_TOKEN,
        token_uri=GOOGLE_TOKEN_URI,
        client_id=settings.GOOGLE_CLIENT_ID,
        client_secret=settings.GOOGLE_CLIENT_SECRET,
    )
    return build("gmail", "v1", credentials=creds)


def _send_email_sync(to_email: str, subject: str, html_body: str) -> bool:
    """
    Synchronously sends an HTML email via the Gmail API.

    This is a blocking function intentionally designed to be run inside
    asyncio.to_thread() so it doesn't block the async event loop.

    Returns True on success, False on failure.
    """
    service = _get_gmail_service()
    if not service:
        return False

    # Build a MIME message with a plain-text fallback for email clients
    # that do not support HTML (e.g., some corporate email readers).
    message = EmailMessage()
    message.set_content("Please enable HTML to view this email.")
    message.add_alternative(html_body, subtype="html")
    message["To"] = to_email
    message["From"] = "Alaga Counseling <no-reply@alaga.ph>"
    message["Subject"] = subject

    # Gmail API requires the message to be base64url-encoded before sending.
    encoded_message = base64.urlsafe_b64encode(message.as_bytes()).decode()

    try:
        service.users().messages().send(
            userId="me", body={"raw": encoded_message}
        ).execute()
        logger.info("Email sent successfully to %s", to_email)
        return True
    except HttpError as e:
        # Catch specific Gmail API HTTP errors (e.g., quota exceeded, invalid recipient)
        logger.error("Gmail API HttpError sending to %s: %s", to_email, e)
        return False
    except GoogleAuthError as e:
        # Catch specific Google authentication errors (e.g., refresh token revoked)
        logger.error("Google Auth error sending to %s: %s", to_email, e)
        return False


def _render_email(heading: str, body_html: str) -> str:
    """Wraps email body HTML in the Alaga Quiet Room layout."""
    safe_heading = html.escape(heading)
    return f"""<!DOCTYPE html>
<html lang="en">
  <body style="margin:0;padding:0;background-color:#f3f1ec;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111a22;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f3f1ec;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border:1px solid #d8d4ca;border-radius:4px;overflow:hidden;">
            <tr>
              <td style="padding:24px 32px;border-bottom:1px solid #e2dfd6;background-color:#111a22;">
                <span style="font-family:Georgia,'Times New Roman',serif;font-size:24px;letter-spacing:-0.02em;color:#ffffff;">Alaga</span>
                <span style="display:block;font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#a9c7bc;margin-top:4px;">Online Counseling</span>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;">
                <h1 style="margin:0 0 16px;font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:400;line-height:1.25;color:#111a22;">{safe_heading}</h1>
                <div style="font-size:15px;line-height:1.6;color:#3c464f;">
                  {body_html}
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px;border-top:1px solid #e2dfd6;background-color:#eae7e0;font-size:12px;line-height:1.5;color:#525d66;">
                Alaga Counseling &middot; Manila, Philippines<br />
                Questions? Reply or email <a href="mailto:counseling858@gmail.com" style="color:#175946;text-decoration:underline;">counseling858@gmail.com</a>.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>"""


def _email_button(label: str, url: str) -> str:
    safe_url = html.escape(url, quote=True)
    safe_label = html.escape(label)
    return (
        f'<p style="margin:24px 0 16px;">'
        f'<a href="{safe_url}" style="display:inline-block;padding:12px 24px;background-color:#111a22;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;border-radius:999px;">'
        f"{safe_label}</a></p>"
    )


async def send_verification_email(user_email: str, otp: str) -> None:
    """
    Sends an account verification email containing a 6-digit OTP to a newly registered user.
    """
    subject = "Verify your Alaga account"
    safe_otp = html.escape(otp)

    html_body = _render_email(
        "Verify your email",
        f"""
        <p style="margin:0 0 16px;">Welcome to Alaga Counseling. Enter this 6-digit code in the app to verify your account:</p>
        <div style="margin:20px 0;padding:18px 24px;background-color:#f3f1ec;border:1px solid #d8d4ca;border-radius:4px;text-align:center;">
          <span style="font-family:Georgia,'Times New Roman',serif;font-size:32px;letter-spacing:8px;color:#111a22;">{safe_otp}</span>
        </div>
        <p style="margin:0 0 12px;font-size:13px;color:#525d66;">This code expires in 15 minutes.</p>
        <p style="margin:0;font-size:12px;color:#6c767e;">If you did not create an account, you can safely ignore this email.</p>
        """,
    )
    await asyncio.to_thread(_send_email_sync, user_email, subject, html_body)


async def send_booking_confirmation(
    user_email: str, 
    booking_id: str, 
    counselor_name: str, 
    session_start: datetime, 
    meeting_link: str
) -> None:
    """
    Sends a booking confirmation email after a payment is successfully processed.
    """
    subject = "Your Alaga session is confirmed"

    start_str = to_manila(session_start).strftime("%b %d, %Y · %I:%M %p")
    safe_counselor = html.escape(counselor_name)
    safe_booking_id = html.escape(booking_id)

    if meeting_link:
        safe_link = html.escape(meeting_link, quote=True)
        meeting_block = (
            _email_button("Join Google Meet", meeting_link)
            + f'<p style="margin:0;font-size:12px;color:#525d66;word-break:break-all;">Or copy this link: <a href="{safe_link}" style="color:#175946;">{safe_link}</a></p>'
        )
    else:
        meeting_block = '<p style="margin:16px 0 0;font-size:13px;color:#525d66;">Your meeting link will be provided by your counselor before the session.</p>'

    html_body = _render_email(
        "Your session is confirmed",
        f"""
        <p style="margin:0 0 16px;">Your payment has been verified and your counseling session is confirmed.</p>
        <div style="margin:16px 0;padding:16px 20px;background-color:#f3f1ec;border:1px solid #d8d4ca;border-radius:4px;">
          <p style="margin:0 0 8px;"><strong>Counselor:</strong> {safe_counselor}</p>
          <p style="margin:0 0 8px;"><strong>Session Time:</strong> {start_str}</p>
          <p style="margin:0;"><strong>Booking ID:</strong> <span style="font-family:monospace;">{safe_booking_id}</span></p>
        </div>
        {meeting_block}
        """,
    )
    await asyncio.to_thread(_send_email_sync, user_email, subject, html_body)


async def send_cancellation_email(
    user_email: str, booking_id: str, refund_issued: bool, was_paid: bool = True
) -> None:
    """
    Sends a booking cancellation confirmation email to the client.
    """
    subject = "Your Alaga booking has been cancelled"
    safe_booking_id = html.escape(booking_id)
    if not was_paid:
        refund_note = "<p style=\"margin:0 0 12px;\">Your unpaid reservation has been cancelled and no payment was charged.</p>"
    elif refund_issued:
        refund_note = "<p style=\"margin:0 0 12px;\">Your cancellation qualifies for a full refund. Manual refunds are processed within 3–7 business days.</p>"
    else:
        refund_note = "<p style=\"margin:0 0 12px;\">Per our cancellation policy, no refund applies to cancellations made less than 24 hours before the session.</p>"

    html_body = _render_email(
        "Booking cancelled",
        f"""
        <p style="margin:0 0 12px;">Your counseling session booking has been cancelled.</p>
        <p style="margin:0 0 16px;"><strong>Booking ID:</strong> <span style="font-family:monospace;">{safe_booking_id}</span></p>
        {refund_note}
        <p style="margin:0;font-size:13px;color:#525d66;">If you have any questions, contact us at <a href="mailto:counseling858@gmail.com" style="color:#175946;">counseling858@gmail.com</a>.</p>
        """,
    )
    await asyncio.to_thread(_send_email_sync, user_email, subject, html_body)


async def send_payment_rejected_email(user_email: str, booking_id: str) -> None:
    """
    Notifies a client that their uploaded payment proof was rejected and asks
    them to re-upload a valid receipt.
    """
    subject = "Action needed: Re-upload your payment receipt"
    booking_url = f"{settings.FRONTEND_URL.rstrip('/')}/dashboard/bookings/{urllib.parse.quote(booking_id)}"
    safe_booking_id = html.escape(booking_id)

    html_body = _render_email(
        "Payment receipt needs attention",
        f"""
        <p style="margin:0 0 12px;">Your counselor could not verify the payment receipt uploaded for your booking.</p>
        <p style="margin:0 0 16px;"><strong>Booking ID:</strong> <span style="font-family:monospace;">{safe_booking_id}</span></p>
        <p style="margin:0 0 8px;">Your slot is held for the next 60 minutes. Please upload a clear, valid receipt:</p>
        {_email_button("Re-upload Receipt", booking_url)}
        """,
    )
    await asyncio.to_thread(_send_email_sync, user_email, subject, html_body)


async def send_counselor_cancellation_notification(
    client_email: str, booking_id: str, was_paid: bool = True, refund_issued: bool = True
) -> None:
    """
    Notifies a client that their counselor has cancelled the session.
    """
    subject = "Important: Your counselor cancelled your session"
    safe_booking_id = html.escape(booking_id)
    if was_paid and refund_issued:
        refund_note = '<p style="margin:0 0 12px;">A full refund is applicable and will be coordinated within 3–7 business days.</p>'
    elif was_paid and not refund_issued:
        refund_note = '<p style="margin:0 0 12px;">Your refund could not be processed automatically. Our team will follow up shortly.</p>'
    else:
        refund_note = '<p style="margin:0 0 12px;">Since payment had not been verified yet, no charge was finalized.</p>'

    html_body = _render_email(
        "Session cancelled by counselor",
        f"""
        <p style="margin:0 0 12px;">We are sorry to let you know that your counselor had to cancel your upcoming session.</p>
        <p style="margin:0 0 16px;"><strong>Booking ID:</strong> <span style="font-family:monospace;">{safe_booking_id}</span></p>
        {refund_note}
        {_email_button("Book Another Session", f"{settings.FRONTEND_URL.rstrip('/')}/counselors")}
        """,
    )
    await asyncio.to_thread(_send_email_sync, client_email, subject, html_body)


async def send_admin_cancellation_alert(
    booking_id: str, counselor_name: str, client_name: str
) -> None:
    """
    Notifies the admin when a counselor cancels a session.
    """
    if not settings.ADMIN_EMAIL:
        return
        
    subject = "Alert: Counselor cancelled session"
    safe_counselor = html.escape(counselor_name)
    safe_client = html.escape(client_name)
    safe_booking_id = html.escape(booking_id)

    html_body = _render_email(
        "Counselor cancellation alert",
        f"""
        <p style="margin:0 0 12px;">Counselor <strong>{safe_counselor}</strong> cancelled a session with client <strong>{safe_client}</strong>.</p>
        <p style="margin:0;"><strong>Booking ID:</strong> <span style="font-family:monospace;">{safe_booking_id}</span></p>
        """,
    )
    await asyncio.to_thread(_send_email_sync, settings.ADMIN_EMAIL, subject, html_body)


async def send_session_reminder(
    user_email: str, booking_id: str, hours_before: int
) -> bool:
    """
    Sends a session reminder email to a client N hours before their session.

    Returns True on success, False if delivery failed.
    """
    time_label = "24 hours" if hours_before >= 24 else "1 hour"
    subject = f"Reminder: Your counseling session is in {time_label}"
    safe_booking_id = html.escape(booking_id)
    booking_url = f"{settings.FRONTEND_URL.rstrip('/')}/dashboard/bookings/{urllib.parse.quote(booking_id)}"

    html_body = _render_email(
        f"Your session is in {time_label}",
        f"""
        <p style="margin:0 0 12px;">This is a friendly reminder that your counseling session begins in <strong>{time_label}</strong>.</p>
        <p style="margin:0 0 16px;"><strong>Booking ID:</strong> <span style="font-family:monospace;">{safe_booking_id}</span></p>
        <p style="margin:0 0 8px;">Find a quiet, private space before joining. Open your booking to view your Google Meet link:</p>
        {_email_button("View Booking", booking_url)}
        """,
    )
    return await asyncio.to_thread(_send_email_sync, user_email, subject, html_body)


def _escape_ics_text(value: str) -> str:
    return (
        value.replace("\\", "\\\\")
        .replace("\r\n", "\\n")
        .replace("\n", "\\n")
        .replace("\r", "")
        .replace(";", "\\;")
        .replace(",", "\\,")
    )


def generate_ics_content(
    title: str,
    start: datetime,
    end: datetime,
    location: str,
    description: str,
    booking_id: str | None = None,
) -> str:
    """Generates RFC 5545 .ics calendar content with CRLF line endings and stable UID."""
    start_utc = to_manila(start).astimezone(timezone.utc)
    end_utc = to_manila(end).astimezone(timezone.utc)
    dtstart = start_utc.strftime("%Y%m%dT%H%M%SZ")
    dtend = end_utc.strftime("%Y%m%dT%H%M%SZ")
    dtstamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    uid = f"{booking_id}@alaga.com" if booking_id else f"{dtstamp}-{start_utc.strftime('%Y%m%d')}@alaga.com"

    safe_title = _escape_ics_text(title)
    safe_desc = _escape_ics_text(description)
    safe_loc = _escape_ics_text(location)

    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Alaga Counseling//EN",
        "BEGIN:VEVENT",
        f"UID:{uid}",
        f"DTSTAMP:{dtstamp}",
        f"DTSTART:{dtstart}",
        f"DTEND:{dtend}",
        f"SUMMARY:{safe_title}",
        f"DESCRIPTION:{safe_desc}",
        f"LOCATION:{safe_loc}",
        "END:VEVENT",
        "END:VCALENDAR",
    ]
    return "\r\n".join(lines)


async def send_counselor_invite_email(email: str, invite_token: str) -> None:
    subject = "You've been invited to Alaga Counseling"
    link = (
        f"{settings.FRONTEND_URL.rstrip('/')}/counselor/setup"
        f"?token={urllib.parse.quote(invite_token)}&email={urllib.parse.quote(email)}"
    )
    safe_link = html.escape(link, quote=True)
    html_body = _render_email(
        "Counselor invitation",
        f"""
        <p style="margin:0 0 12px;">You have been invited to join Alaga Counseling as a verified counselor.</p>
        <p style="margin:0 0 8px;">Click the button below to set your password and complete your account setup:</p>
        {_email_button("Accept Invitation", link)}
        <p style="margin:0;font-size:12px;color:#525d66;word-break:break-all;">Or copy this link: <a href="{safe_link}" style="color:#175946;">{safe_link}</a></p>
        """,
    )
    await asyncio.to_thread(_send_email_sync, email, subject, html_body)


async def send_password_reset_email(user_email: str, reset_token: str) -> None:
    """Sends a password reset link containing a single-use cryptographic token."""
    subject = "Reset your Alaga password"
    link = f"{settings.FRONTEND_URL.rstrip('/')}/reset-password?token={urllib.parse.quote(reset_token)}"
    safe_link = html.escape(link, quote=True)
    html_body = _render_email(
        "Reset your password",
        f"""
        <p style="margin:0 0 12px;">We received a request to reset the password for your Alaga Counseling account.</p>
        <p style="margin:0 0 8px;">Click the button below to choose a new password (valid for 15 minutes):</p>
        {_email_button("Reset Password", link)}
        <p style="margin:0 0 12px;font-size:12px;color:#525d66;word-break:break-all;">Or copy this link: <a href="{safe_link}" style="color:#175946;">{safe_link}</a></p>
        <p style="margin:0;font-size:12px;color:#6c767e;">If you did not request a password reset, you can safely ignore this email.</p>
        """,
    )
    await asyncio.to_thread(_send_email_sync, user_email, subject, html_body)
