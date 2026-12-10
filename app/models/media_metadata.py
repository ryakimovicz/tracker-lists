from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, Text, DateTime, UniqueConstraint
from app.core.database import Base


class MediaMetadataCache(Base):
    """
    Shared lightweight metadata cache per (item_type, external_id) used by
    Profile Statistics (watch time, genres, studios/networks, authors,
    publishers, platforms, volumes/chapters, page counts) without hitting
    external APIs on profile views.
    """
    __tablename__ = "media_metadata_cache"

    id = Column(Integer, primary_key=True, index=True)
    item_type = Column(String(30), nullable=False, index=True)
    external_id = Column(String(100), nullable=False, index=True)

    runtime_minutes = Column(Integer, nullable=True)  # Movie runtime or avg episode duration
    genres = Column(Text, nullable=True)              # JSON list[str]
    creators = Column(Text, nullable=True)            # JSON list[str] (directors / authors)
    studios = Column(Text, nullable=True)             # JSON list[str] (studios / networks / publishers / developers)
    platforms = Column(Text, nullable=True)           # JSON list[str] (game platforms)
    volumes = Column(Integer, nullable=True)
    chapters = Column(Integer, nullable=True)
    page_count = Column(Integer, nullable=True)
    release_year = Column(Integer, nullable=True)

    failed_attempts = Column(Integer, default=0, nullable=False)
    enriched_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)

    __table_args__ = (
        UniqueConstraint("item_type", "external_id", name="uq_media_metadata_item"),
    )
