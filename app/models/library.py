import enum
from sqlalchemy import Column, Integer, String, Text, ForeignKey, Enum, UniqueConstraint, Boolean, DateTime
from sqlalchemy.orm import relationship
from app.core.database import Base
from datetime import datetime, timezone

class UserLibraryStatusEnum(str, enum.Enum):
    PLAN_TO_WATCH = "plan_to_watch"
    WATCHING = "watching"
    COMPLETED = "completed"
    DROPPED = "dropped"
    PLAN_TO_READ = "plan_to_read"
    READING = "reading"
    READ = "read"
    PLAN_TO_PLAY = "plan_to_play"
    PLAYING = "playing"
    ENDLESS = "endless"

class UserLibraryItem(Base):
    __tablename__ = "user_library_items"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    item_type = Column(String(50), nullable=False)  # comic, manga, book, movie, series, custom
    external_id = Column(String(100), nullable=False)
    imdb_id = Column(String(100), nullable=True)
    title = Column(String(250), nullable=False)
    image_url = Column(String(500), nullable=True)
    status = Column(Enum(UserLibraryStatusEnum), default=UserLibraryStatusEnum.PLAN_TO_READ, nullable=False)
    is_favorite = Column(Boolean, default=False, nullable=False)
    favorited_at = Column(DateTime(timezone=True), nullable=True)
    favorite_order = Column(Integer, default=0, nullable=True)
    is_hundred_percent = Column(Boolean, default=False, nullable=False)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    last_seen_episode = Column(String(250), nullable=True)
    custom_badge = Column(String(50), nullable=True)
    release_date = Column(String(50), nullable=True)
    pages_read = Column(Integer, default=0, nullable=False)
    total_pages = Column(Integer, nullable=True)
    tracking_list_id = Column(Integer, ForeignKey("reading_lists.id", ondelete="SET NULL"), nullable=True)

    # Relationships
    user = relationship("User", backref="library_items")
    tracking_list = relationship("ReadingList", backref="library_association")

    __table_args__ = (
        UniqueConstraint("user_id", "item_type", "external_id", name="uq_user_media_item"),
    )


class UserItemNote(Base):
    __tablename__ = "user_item_notes"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    item_type = Column(String(50), nullable=False)
    external_id = Column(String(100), nullable=False)
    content = Column(Text, nullable=False, default="")
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc), nullable=False)

    user = relationship("User", backref="item_notes")

    __table_args__ = (
        UniqueConstraint("user_id", "item_type", "external_id", name="uq_user_item_note"),
    )
