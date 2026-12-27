import argparse
import asyncio
import sys

from sqlalchemy import func
from sqlalchemy.future import select

from app.db.session import AsyncSessionLocal
from app.models.counselor_profile import CounselorProfile
from app.models.user import RoleEnum, User

VALID_ROLES = ("admin", "counselor")


async def promote(email: str, role: str, *, confirm: bool = False) -> bool:
    """Safely promote an existing, verified user to admin or counselor.

    Returns True if the user holds the target role after the call, False otherwise.
    """
    normalized_email = email.strip().lower()
    normalized_role = role.strip().lower()

    if not normalized_email:
        print("Error: Email cannot be empty.", file=sys.stderr)
        return False

    if normalized_role not in VALID_ROLES:
        print(
            f"Error: Invalid role '{role}'. Allowed roles: {', '.join(VALID_ROLES)}.",
            file=sys.stderr,
        )
        return False

    if normalized_role == "admin" and not confirm:
        print(
            "Error: Refusing to grant admin role without --confirm flag.",
            file=sys.stderr,
        )
        return False

    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(User).where(func.lower(User.email) == normalized_email)
        )
        user = result.scalars().first()

        if not user:
            print(f"Error: User with email '{normalized_email}' not found.", file=sys.stderr)
            return False

        if not user.is_verified:
            print(
                f"Error: Refusing to promote '{normalized_email}' because the email is not verified.",
                file=sys.stderr,
            )
            return False

        if normalized_role == "admin":
            if user.role == RoleEnum.admin:
                print(f"No change: '{normalized_email}' is already an admin.")
                return True
            user.role = RoleEnum.admin
            await db.commit()
            print(f"Promoted '{normalized_email}' to admin.")
            return True

        # normalized_role == "counselor"
        changed = False
        if user.role != RoleEnum.counselor:
            user.role = RoleEnum.counselor
            changed = True

        profile_res = await db.execute(
            select(CounselorProfile).where(CounselorProfile.user_id == user.id)
        )
        if not profile_res.scalars().first():
            db.add(CounselorProfile(user_id=user.id, is_active=True, is_verified=True))
            changed = True

        if changed:
            await db.commit()
            print(f"Promoted '{normalized_email}' to counselor.")
        else:
            print(f"No change: '{normalized_email}' is already a counselor with a profile.")
        return True


def _parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Safely promote an existing verified user to admin or counselor."
    )
    parser.add_argument("email", help="Email address of the verified user.")
    parser.add_argument("role", choices=VALID_ROLES, help="Target role.")
    parser.add_argument(
        "--confirm",
        action="store_true",
        help="Required confirmation flag when granting the admin role.",
    )
    return parser.parse_args(argv)


if __name__ == "__main__":
    args = _parse_args()
    ok = asyncio.run(promote(args.email, args.role, confirm=args.confirm))
    sys.exit(0 if ok else 1)
