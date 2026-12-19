from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field, model_validator


class UserPublic(BaseModel):
    id: str
    email: str
    username: str
    full_name: str
    is_active: bool
    is_staff: bool
    is_superuser: bool
    created_at: datetime
    updated_at: datetime


class RegisterRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    username: str = Field(..., min_length=2, max_length=64)
    full_name: str = Field(default="", max_length=255)
    password: str = Field(..., min_length=6, max_length=128)


class LoginRequest(BaseModel):
    identifier: str | None = None
    email: str | None = None
    username: str | None = None
    password: str = Field(..., min_length=1, max_length=128)

    @model_validator(mode="after")
    def _ensure_identifier(self) -> LoginRequest:
        resolved = (self.identifier or self.email or self.username or "").strip()
        if not resolved:
            raise ValueError("identifier (email or username) is required")
        self.identifier = resolved
        return self


class RefreshRequest(BaseModel):
    refresh_token: str = Field(..., min_length=10)


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: UserPublic


class AdminUserUpdateRequest(BaseModel):
    is_active: bool | None = None
    is_staff: bool | None = None
    full_name: str | None = Field(default=None, max_length=255)
