from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, Text, Boolean
from sqlalchemy.sql import func
from app.core.database import Base


class ImportJob(Base):
    __tablename__ = "import_jobs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    source = Column(String(64), nullable=False)  # tvtime, trakt, letterboxd, imdb, mal, anilist, goodreads, storygraph, locg, clz, backloggd, generic_csv
    conflict_mode = Column(String(24), default="skip", nullable=False)  # skip | merge
    status = Column(String(24), default="pending", nullable=False, index=True)  # pending | running | completed | cancelled | failed

    total_items = Column(Integer, default=0, nullable=False)
    processed_items = Column(Integer, default=0, nullable=False)
    imported_count = Column(Integer, default=0, nullable=False)
    updated_count = Column(Integer, default=0, nullable=False)
    skipped_count = Column(Integer, default=0, nullable=False)
    failed_count = Column(Integer, default=0, nullable=False)

    current_item_title = Column(String(300), nullable=True)
    cancel_requested = Column(Boolean, default=False, nullable=False)
    error_message = Column(Text, nullable=True)

    # JSON summary of category counts and unmatched/failed items for user review
    summary_json = Column(Text, nullable=True)
    failed_items_json = Column(Text, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    finished_at = Column(DateTime(timezone=True), nullable=True)
