from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.dependencies import require_admin
from app.database import get_db
from app.models.entities import User
from app.routers.auth import serialize_user
from app.schemas.auth import AdminUserUpdateRequest, UserPublic

router = APIRouter(
    prefix="/admin/users",
    tags=["admin-users"],
    dependencies=[Depends(require_admin)],
)


@router.get("", response_model=list[UserPublic])
async def list_admin_users(
    q: str | None = Query(default=None),
    is_active: bool | None = Query(default=None),
    is_staff: bool | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> list[UserPublic]:
    stmt = select(User).order_by(desc(User.created_at))
    if is_active is not None:
        stmt = stmt.where(User.is_active == is_active)
    if is_staff is not None:
        stmt = stmt.where(User.is_staff == is_staff)

    users = (await db.execute(stmt)).scalars().all()

    q_lower = q.strip().lower() if q else None
    result: list[UserPublic] = []
    for u in users:
        if q_lower:
            haystack = f"{u.email} {u.username} {u.full_name}".lower()
            if q_lower not in haystack:
                continue
        result.append(serialize_user(u))
    return result


@router.patch("/{user_id}", response_model=UserPublic)
async def update_admin_user(
    user_id: str,
    payload: AdminUserUpdateRequest,
    current_admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> UserPublic:
    target = await db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    if payload.is_active is False and target.id == current_admin.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot deactivate your own account.",
        )

    if payload.is_active is False and target.is_superuser:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot deactivate a superuser account.",
        )

    if payload.is_staff is False and (target.id == current_admin.id or target.is_superuser):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot revoke staff privileges from yourself or a superuser.",
        )

    if payload.is_active is not None:
        target.is_active = payload.is_active
    if payload.is_staff is not None:
        target.is_staff = payload.is_staff
    if payload.full_name is not None:
        target.full_name = payload.full_name.strip()

    await db.commit()
    await db.refresh(target)
    return serialize_user(target)
