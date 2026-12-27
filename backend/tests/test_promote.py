from contextlib import asynccontextmanager

import pytest
from sqlalchemy.future import select

import promote as promote_module
from app.models.counselor_profile import CounselorProfile
from app.models.user import RoleEnum, User


def _session_factory(session):
    @asynccontextmanager
    async def _ctx():
        yield session

    return _ctx


@pytest.mark.asyncio
async def test_promote_rejects_invalid_role(db, monkeypatch):
    monkeypatch.setattr(promote_module, "AsyncSessionLocal", _session_factory(db))
    ok = await promote_module.promote("user@example.com", "super_admin", confirm=True)
    assert ok is False


@pytest.mark.asyncio
async def test_promote_admin_requires_confirm(db, monkeypatch):
    monkeypatch.setattr(promote_module, "AsyncSessionLocal", _session_factory(db))
    ok = await promote_module.promote("user@example.com", "admin", confirm=False)
    assert ok is False


@pytest.mark.asyncio
async def test_promote_missing_user(db, monkeypatch):
    monkeypatch.setattr(promote_module, "AsyncSessionLocal", _session_factory(db))
    ok = await promote_module.promote("missing@example.com", "admin", confirm=True)
    assert ok is False


@pytest.mark.asyncio
async def test_promote_rejects_unverified_user(db, monkeypatch):
    monkeypatch.setattr(promote_module, "AsyncSessionLocal", _session_factory(db))
    user = User(
        email="unverified@example.com",
        password_hash="hashed",
        full_name="Unverified User",
        role=RoleEnum.client,
        is_verified=False,
    )
    db.add(user)
    await db.commit()

    ok = await promote_module.promote("unverified@example.com", "admin", confirm=True)
    assert ok is False

    await db.refresh(user)
    assert user.role == RoleEnum.client


@pytest.mark.asyncio
async def test_promote_verified_admin_normalizes_email_and_is_idempotent(
    db, monkeypatch
):
    monkeypatch.setattr(promote_module, "AsyncSessionLocal", _session_factory(db))
    user = User(
        email="counseling858@gmail.com",
        password_hash="hashed",
        full_name="Admin User",
        role=RoleEnum.client,
        is_verified=True,
    )
    db.add(user)
    await db.commit()

    ok_first = await promote_module.promote(
        "  Counseling858@GMAIL.com  ", "admin", confirm=True
    )
    assert ok_first is True
    await db.refresh(user)
    assert user.role == RoleEnum.admin

    ok_second = await promote_module.promote(
        "counseling858@gmail.com", "admin", confirm=True
    )
    assert ok_second is True
    await db.refresh(user)
    assert user.role == RoleEnum.admin


@pytest.mark.asyncio
async def test_promote_verified_counselor_creates_profile_once(db, monkeypatch):
    monkeypatch.setattr(promote_module, "AsyncSessionLocal", _session_factory(db))
    user = User(
        email="newcounselor@example.com",
        password_hash="hashed",
        full_name="Counselor User",
        role=RoleEnum.client,
        is_verified=True,
    )
    db.add(user)
    await db.commit()

    ok_first = await promote_module.promote("newcounselor@example.com", "counselor")
    assert ok_first is True

    ok_second = await promote_module.promote("newcounselor@example.com", "counselor")
    assert ok_second is True

    await db.refresh(user)
    assert user.role == RoleEnum.counselor
    profiles = (
        await db.execute(
            select(CounselorProfile).where(CounselorProfile.user_id == user.id)
        )
    ).scalars().all()
    assert len(profiles) == 1
