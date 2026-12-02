from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey
from sqlalchemy.orm import Session
from app.core.database import Base


class AdminAuditLog(Base):
    __tablename__ = "admin_audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    admin_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    admin_username = Column(String(100), nullable=False)
    action = Column(String(64), nullable=False, index=True)
    target_type = Column(String(40), nullable=True)  # user, list, comment, activity_comment, review, media, franchise
    target_id = Column(String(100), nullable=True)
    target_label = Column(String(255), nullable=True)
    details = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False, index=True)


class WebhookEventLog(Base):
    __tablename__ = "webhook_event_logs"

    id = Column(Integer, primary_key=True, index=True)
    provider = Column(String(40), nullable=False, default="dodo")
    event_type = Column(String(100), nullable=False, index=True)
    status = Column(String(30), nullable=False, default="ok")  # ok, ignored, error
    user_id = Column(Integer, nullable=True, index=True)
    username = Column(String(100), nullable=True)
    subscription_id = Column(String(120), nullable=True)
    plan_tier = Column(String(30), nullable=True)
    detail = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False, index=True)


def record_admin_action(
    db: Session,
    admin_user,
    action: str,
    target_type: str | None = None,
    target_id: str | int | None = None,
    target_label: str | None = None,
    details: str | None = None,
):
    try:
        entry = AdminAuditLog(
            admin_id=getattr(admin_user, "id", None),
            admin_username=getattr(admin_user, "username", None) or "admin",
            action=action,
            target_type=target_type,
            target_id=str(target_id) if target_id is not None else None,
            target_label=(target_label or "")[:255] if target_label else None,
            details=details,
        )
        db.add(entry)
        db.commit()
    except Exception:
        try:
            db.rollback()
        except Exception:
            pass


def record_webhook_event(
    db: Session,
    event_type: str,
    status: str = "ok",
    provider: str = "dodo",
    user_id: int | None = None,
    username: str | None = None,
    subscription_id: str | None = None,
    plan_tier: str | None = None,
    detail: str | None = None,
):
    try:
        entry = WebhookEventLog(
            provider=provider,
            event_type=event_type or "unknown",
            status=status,
            user_id=user_id,
            username=username,
            subscription_id=subscription_id,
            plan_tier=plan_tier,
            detail=detail,
        )
        db.add(entry)
        db.commit()
    except Exception:
        try:
            db.rollback()
        except Exception:
            pass
