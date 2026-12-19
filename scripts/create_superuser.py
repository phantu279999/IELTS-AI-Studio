#!/usr/bin/env python3
"""Django-style `createsuperuser` CLI for AI IELTS Studio.

Usage:
    python scripts/create_superuser.py --email admin@example.com --username admin --password "Secret123!"
    python scripts/create_superuser.py  # interactive prompts
"""
from __future__ import annotations

import argparse
import asyncio
import getpass
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy import func, or_, select  # noqa: E402

from app.auth.security import hash_password  # noqa: E402
from app.database import AsyncSessionLocal, init_db  # noqa: E402
from app.models.entities import User  # noqa: E402


async def create_or_promote_superuser(
    email: str,
    username: str,
    full_name: str,
    password: str,
) -> tuple[User, bool]:
    await init_db()
    email_norm = email.strip().lower()
    username_norm = username.strip()

    async with AsyncSessionLocal() as db:
        existing = (
            await db.execute(
                select(User).where(
                    or_(
                        func.lower(User.email) == email_norm,
                        func.lower(User.username) == username_norm.lower(),
                    )
                )
            )
        ).scalar_one_or_none()

        if existing is not None:
            existing.email = email_norm
            existing.username = username_norm
            if full_name:
                existing.full_name = full_name
            existing.hashed_password = hash_password(password)
            existing.is_active = True
            existing.is_staff = True
            existing.is_superuser = True
            await db.commit()
            await db.refresh(existing)
            return existing, False

        user = User(
            email=email_norm,
            username=username_norm,
            full_name=full_name or username_norm,
            hashed_password=hash_password(password),
            is_active=True,
            is_staff=True,
            is_superuser=True,
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)
        return user, True


def main() -> int:
    parser = argparse.ArgumentParser(description="Create or promote an IELTS Studio superuser.")
    parser.add_argument("--email", help="Superuser email address")
    parser.add_argument("--username", help="Superuser username")
    parser.add_argument("--full-name", dest="full_name", default="", help="Full display name")
    parser.add_argument("--password", help="Superuser password (omit for secure prompt)")
    args = parser.parse_args()

    email = (args.email or input("Email address: ")).strip()
    username = (args.username or input("Username: ")).strip()
    full_name = (args.full_name or input("Full name (optional): ")).strip() if not args.email else args.full_name.strip()

    password = args.password
    if not password:
        password = getpass.getpass("Password: ")
        confirm = getpass.getpass("Password (again): ")
        if password != confirm:
            print("Error: Passwords do not match.", file=sys.stderr)
            return 1

    if not email or "@" not in email:
        print("Error: A valid email address is required.", file=sys.stderr)
        return 1
    if not username:
        print("Error: Username is required.", file=sys.stderr)
        return 1
    if len(password) < 6:
        print("Error: Password must be at least 6 characters.", file=sys.stderr)
        return 1

    user, created = asyncio.run(create_or_promote_superuser(email, username, full_name, password))
    action = "Created" if created else "Updated & promoted"
    print(f"{action} superuser: {user.username} <{user.email}> (id={user.id})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
