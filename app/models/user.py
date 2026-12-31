from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, DateTime, Boolean, JSON
from sqlalchemy.orm import relationship
from app.core.database import Base

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(50), unique=True, index=True, nullable=False)
    email = Column(String(100), unique=True, index=True, nullable=False)
    hashed_password = Column(String(100), nullable=False)
    is_verified = Column(Boolean, default=False, nullable=False)
    verification_token = Column(String(250), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    reset_token = Column(String(250), nullable=True)
    reset_token_expires = Column(DateTime(timezone=True), nullable=True)
    refresh_token = Column(String(250), nullable=True)
    token_version = Column(Integer, default=0, nullable=False)
    has_password = Column(Boolean, default=True, nullable=False)
    pending_email = Column(String(100), nullable=True)
    pending_email_token = Column(String(250), nullable=True)
    auth_provider = Column(String(20), default="local", nullable=False)

    lastfm_username = Column(String(100), nullable=True)
    lastfm_session_key = Column(String(100), nullable=True)
    preferred_language = Column(String(10), default="es", nullable=False)
    is_admin = Column(Boolean, default=False, nullable=False)
    is_private = Column(Boolean, default=False, nullable=False)
    show_nsfw = Column(Boolean, default=False, nullable=False)
    blur_unwatched_episodes = Column(Boolean, default=False, nullable=False)
    blur_unread_comics = Column(Boolean, default=False, nullable=False)
    notify_releases = Column(Boolean, default=True, nullable=False)
    push_preferences = Column(JSON, nullable=True)
    is_pro = Column(Boolean, default=False, nullable=False)
    is_pro_cancelled = Column(Boolean, default=False, nullable=False)
    plan_tier = Column(String(30), default="free", nullable=False)  # 'free', 'streaming', 'reading', 'premium'
    billing_cycle = Column(String(20), nullable=True)  # 'monthly', 'annual'
    is_vip = Column(Boolean, default=False, nullable=False)
    claimed_easter_egg_premium = Column(Boolean, default=False, nullable=False)
    pro_expires_at = Column(DateTime(timezone=True), nullable=True)
    is_suspended = Column(Boolean, default=False, nullable=False)
    suspended_until = Column(DateTime(timezone=True), nullable=True)
    suspension_reason = Column(String(500), nullable=True)
    admin_warning = Column(String(500), nullable=True)
    admin_warning_at = Column(DateTime(timezone=True), nullable=True)
    admin_warning_seen_at = Column(DateTime(timezone=True), nullable=True)
    dodo_subscription_id = Column(String(100), nullable=True)
    dodo_customer_id = Column(String(100), nullable=True)
    profile_color = Column(String(20), nullable=True)
    category_order = Column(String(200), nullable=True)
    custom_photo_url = Column(String(500), nullable=True)

    custom_banner_url = Column(String(500), nullable=True)
    custom_background_url = Column(String(500), nullable=True)
    banner_position = Column(String(50), nullable=True)
    background_position = Column(String(50), nullable=True)
    photo_position = Column(String(50), nullable=True)
    banner_category = Column(String(50), nullable=True)
    background_category = Column(String(50), nullable=True)
    notifications_seen_at = Column(DateTime(timezone=True), nullable=True)

    # Relationships

    lists = relationship("ReadingList", back_populates="creator", cascade="all, delete")
    saved_lists = relationship("SavedList", back_populates="user", cascade="all, delete-orphan")
    progress_records = relationship("ItemProgress", back_populates="user", cascade="all, delete-orphan")

    @property
    def photo_url(self) -> str:
        if self.custom_photo_url:
            return self.custom_photo_url
        if (self.username or "").strip().lower() == "pathd":
            return "/icon-512.png"
        import hashlib
        email_hash = hashlib.md5(self.email.strip().lower().encode("utf-8")).hexdigest()
        return f"https://www.gravatar.com/avatar/{email_hash}?d=identicon&f=y"

    @photo_url.setter
    def photo_url(self, value: str | None):
        self.custom_photo_url = value

    @property
    def banner_url(self) -> str | None:
        return self.custom_banner_url

    @banner_url.setter
    def banner_url(self, value: str | None):
        self.custom_banner_url = value

    @property
    def background_url(self) -> str | None:
        return self.custom_background_url

    @background_url.setter
    def background_url(self, value: str | None):
        self.custom_background_url = value



