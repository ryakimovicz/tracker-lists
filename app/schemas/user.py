import re
from datetime import datetime
from pydantic import BaseModel, EmailStr, Field, field_validator

class UserBase(BaseModel):
    username: str = Field(..., min_length=3, max_length=50)
    email: EmailStr

class UserCreate(UserBase):
    username: str = Field(..., min_length=3, max_length=30)
    password: str = Field(..., min_length=8, max_length=100)
    turnstile_token: str | None = None

    @field_validator("username")
    @classmethod
    def validate_username(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 3 or len(cleaned) > 30:
            raise ValueError("Username must be between 3 and 30 characters")
        if not re.match(r"^[a-zA-Z0-9_]+$", cleaned):
            raise ValueError("Username can only contain letters, numbers and underscores")
        return cleaned

class UserResponse(UserBase):
    id: int
    created_at: datetime
    photo_url: str | None = None
    photo_position: str | None = None
    banner_url: str | None = None
    background_url: str | None = None
    banner_position: str | None = None
    background_position: str | None = None
    banner_category: str | None = None
    background_category: str | None = None
    is_admin: bool = False
    show_nsfw: bool = False
    is_pro: bool = False
    is_pro_cancelled: bool = False
    plan_tier: str = "free"
    billing_cycle: str | None = None
    is_vip: bool = False
    claimed_easter_egg_premium: bool = False
    has_active_subscription: bool = False
    pro_expires_at: datetime | None = None
    is_suspended: bool = False
    suspended_until: datetime | None = None
    suspension_reason: str | None = None
    admin_warning: str | None = None
    admin_warning_at: datetime | None = None
    admin_warning_seen_at: datetime | None = None
    profile_color: str | None = None
    category_order: str | None = None
    lastfm_username: str | None = None
    preferred_language: str = "es"
    auth_provider: str = "local"
    has_password: bool = True
    pending_email: str | None = None
    is_private: bool = False
    blur_unwatched_episodes: bool = False
    blur_unread_comics: bool = False
    notify_releases: bool = True
    followers_count: int = 0
    following_count: int = 0
    is_following: bool = False
    follow_request_pending: bool = False

    class Config:
        from_attributes = True

class Token(BaseModel):
    access_token: str
    token_type: str

class TokenData(BaseModel):
    user_id: int | None = None

from typing import List
from app.schemas.list import ReadingListResponse

class UserDashboardResponse(BaseModel):
    id: int
    username: str
    email: str | None = None
    created_at: datetime
    photo_url: str | None = None
    photo_position: str | None = None
    banner_url: str | None = None
    background_url: str | None = None
    banner_position: str | None = None
    background_position: str | None = None
    banner_category: str | None = None
    background_category: str | None = None
    is_admin: bool = False
    show_nsfw: bool = False
    is_pro: bool = False
    is_pro_cancelled: bool = False
    plan_tier: str = "free"
    billing_cycle: str | None = None
    is_vip: bool = False
    claimed_easter_egg_premium: bool = False
    has_active_subscription: bool = False
    pro_expires_at: datetime | None = None
    is_suspended: bool = False
    suspended_until: datetime | None = None
    suspension_reason: str | None = None
    admin_warning: str | None = None
    admin_warning_at: datetime | None = None
    admin_warning_seen_at: datetime | None = None
    profile_color: str | None = None
    category_order: str | None = None
    lastfm_username: str | None = None
    preferred_language: str = "es"
    auth_provider: str = "local"
    has_password: bool = True
    pending_email: str | None = None
    is_private: bool = False
    blur_unwatched_episodes: bool = False
    blur_unread_comics: bool = False
    notify_releases: bool = True
    followers_count: int = 0
    following_count: int = 0
    is_following: bool = False
    follow_request_pending: bool = False
    is_private_locked: bool = False
    created_lists: List[ReadingListResponse] = []
    saved_lists: List[ReadingListResponse] = []
    completed_guides: List[ReadingListResponse] = []


    class Config:
        from_attributes = True



