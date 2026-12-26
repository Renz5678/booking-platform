from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from app.core.rate_limit import limiter
from app.core.security import require_role, resolve_authenticated_user
from app.db.session import get_db
from app.models.booking import Booking
from app.models.user import User
from app.schemas.availability import AvailabilityCreate, AvailabilityResponse
from app.services import availability_service, counselor_service

router = APIRouter(prefix="/availability", tags=["availability"])


async def _authorize_exclude_booking_id(
    request: Request, db: AsyncSession, booking_id: str | None
) -> str | None:
    """Only honor exclude_booking_id if the caller is authenticated and owns/manages the booking."""
    if not booking_id:
        return None
    user = await resolve_authenticated_user(request.cookies.get("access_token"), db)
    if not user:
        return None

    booking_res = await db.execute(
        select(Booking)
        .options(selectinload(Booking.counselor))
        .where(Booking.id == booking_id)
    )
    booking = booking_res.scalar_one_or_none()
    if not booking:
        return None

    is_owner = booking.client_id == user.id
    is_admin = user.role.value == "admin"
    is_counselor = bool(booking.counselor and booking.counselor.user_id == user.id)
    return booking_id if (is_owner or is_admin or is_counselor) else None


@router.get("/{counselor_id}", response_model=list[AvailabilityResponse])
@limiter.limit("60/minute")
async def get_availability(request: Request, counselor_id: str, db: AsyncSession = Depends(get_db)):
    """Public endpoint to view a counselor's availability blocks."""
    # First verify the counselor exists and is active
    counselor = await counselor_service.get_counselor_by_id(db, counselor_id)
    if not counselor or not (counselor.is_verified and counselor.is_active):
        raise HTTPException(status_code=404, detail="Counselor not found or inactive")

    return await availability_service.get_counselor_availability(db, counselor_id)


@router.get("/{counselor_id}/slots")
@limiter.limit("30/minute")
async def get_counselor_slots(
    request: Request,
    counselor_id: str,
    start_date: str,
    end_date: str,
    duration: int = 60,
    exclude_booking_id: str | None = None,
    db: AsyncSession = Depends(get_db),
):
    """Public endpoint to get available slots for a counselor on a specific date range with a given duration."""
    counselor = await counselor_service.get_counselor_by_id(db, counselor_id)
    if not counselor or not (counselor.is_verified and counselor.is_active):
        raise HTTPException(status_code=404, detail="Counselor not found or inactive")

    safe_exclude_id = await _authorize_exclude_booking_id(request, db, exclude_booking_id)

    try:
        slots = await availability_service.get_available_slots(
            db, counselor_id, start_date, end_date, duration, safe_exclude_id
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return slots



@router.get("/me/blocks", response_model=list[AvailabilityResponse])
async def get_my_availability(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role(["counselor"])),
):
    """Counselor-only endpoint to view their own availability blocks."""
    counselor = await counselor_service.get_counselor_by_user_id(db, current_user.id)
    if not counselor:
        raise HTTPException(status_code=404, detail="Counselor profile not found")

    return await availability_service.get_counselor_availability(db, counselor.id)


@router.post(
    "/me/blocks",
    response_model=AvailabilityResponse,
    status_code=status.HTTP_201_CREATED,
)
@limiter.limit("20/minute")
async def create_my_availability(
    request: Request,
    avail_data: AvailabilityCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role(["counselor"])),
):
    """Counselor-only endpoint to add a new availability block."""
    counselor = await counselor_service.get_counselor_by_user_id(db, current_user.id)
    if not counselor:
        raise HTTPException(status_code=404, detail="Counselor profile not found")

    existing = await availability_service.get_counselor_availability(db, counselor.id)
    if len(existing) >= 50:
        raise HTTPException(status_code=400, detail="Cannot configure more than 50 availability blocks")

    return await availability_service.add_availability_block(
        db, counselor.id, avail_data
    )


@router.put("/me/blocks", response_model=list[AvailabilityResponse])
@limiter.limit("20/minute")
async def replace_my_availability(
    request: Request,
    blocks: list[AvailabilityCreate],
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role(["counselor"])),
):
    """Counselor-only endpoint to replace all recurring availability blocks in one transaction."""
    if len(blocks) > 50:
        raise HTTPException(status_code=400, detail="Cannot configure more than 50 availability blocks")
    if any(not b.is_recurring for b in blocks):
        raise HTTPException(status_code=400, detail="Only recurring blocks can be saved via this endpoint")
    counselor = await counselor_service.get_counselor_by_user_id(db, current_user.id)
    if not counselor:
        raise HTTPException(status_code=404, detail="Counselor profile not found")

    return await availability_service.replace_recurring_availability_blocks(
        db, counselor.id, blocks
    )


@router.delete("/me/blocks/{availability_id}", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("20/minute")
async def delete_my_availability(
    request: Request,
    availability_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_role(["counselor"])),
):
    """Counselor-only endpoint to remove an availability block."""
    counselor = await counselor_service.get_counselor_by_user_id(db, current_user.id)
    if not counselor:
        raise HTTPException(status_code=404, detail="Counselor profile not found")

    success = await availability_service.remove_availability_block(
        db, counselor.id, availability_id
    )
    if not success:
        raise HTTPException(status_code=404, detail="Availability block not found")
