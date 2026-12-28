from typing import List, Optional
from datetime import datetime, timedelta, timezone
import logging
import threading
import time
from fastapi import APIRouter, Depends, HTTPException, status, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.database import get_db, SessionLocal
from app.core.limiter import limiter
from app.api.deps import get_current_user
from app.models.user import User
from app.models.social import Notification
from app.models.push import PushSubscription
from app.schemas.social import NotificationResponse
from app.services.push_notifications import (
    get_or_create_vapid_keys,
    normalize_push_preferences,
    send_test_push,
)

logger = logging.getLogger(__name__)
router = APIRouter()

_PRUNE_LOCK = threading.Lock()
_LAST_PRUNE_TS: float = 0.0
_PRUNE_INTERVAL_SECONDS = 24 * 3600
_PRUNE_RETENTION_DAYS = 90


def _schedule_old_notifications_prune() -> None:
    global _LAST_PRUNE_TS
    now_ts = time.time()
    with _PRUNE_LOCK:
        if now_ts - _LAST_PRUNE_TS < _PRUNE_INTERVAL_SECONDS:
            return
        _LAST_PRUNE_TS = now_ts

    def _runner():
        db = SessionLocal()
        try:
            cutoff = datetime.now(timezone.utc) - timedelta(days=_PRUNE_RETENTION_DAYS)
            deleted = (
                db.query(Notification)
                .filter(
                    Notification.created_at < cutoff,
                    or_(
                        Notification.notification_type != "follow_request",
                        Notification.is_read.isnot(None),
                    ),
                )
                .delete(synchronize_session=False)
            )
            if deleted:
                db.commit()
                logger.info(f"Pruned {deleted} notifications older than {_PRUNE_RETENTION_DAYS} days")
        except Exception as e:
            db.rollback()
            logger.warning(f"Failed to prune old notifications: {e}")
        finally:
            db.close()

    threading.Thread(target=_runner, daemon=True).start()

@router.get("/unread-count")
def get_unread_notification_count(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    from app.services.release_notifications import schedule_release_check_for_user
    schedule_release_check_for_user(current_user.id)
    query = db.query(Notification).filter(
        Notification.recipient_id == current_user.id,
        Notification.is_read.is_(None)
    )
    if current_user.notifications_seen_at is not None:
        query = query.filter(Notification.created_at > current_user.notifications_seen_at)
    unread_count = query.count()
    return {"unread": unread_count}

@router.put("/mark-seen", status_code=status.HTTP_200_OK)
def mark_notifications_as_seen(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    current_user.notifications_seen_at = datetime.now(timezone.utc)
    db.commit()
    return {"unread": 0}

@router.get("/", response_model=List[NotificationResponse])
def get_notifications(
    skip: int = Query(0, ge=0),
    limit: int = Query(30, ge=1, le=100),
    unread_only: bool = False,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    _schedule_old_notifications_prune()
    query = db.query(Notification).filter(Notification.recipient_id == current_user.id)
    if unread_only:
        query = query.filter(Notification.is_read.is_(None))

    notifs = query.order_by(Notification.created_at.desc()).offset(skip).limit(limit).all()

    results = []
    for n in notifs:
        actor = db.query(User).filter(User.id == n.actor_id).first()
        results.append(
            NotificationResponse(
                id=n.id,
                recipient_id=n.recipient_id,
                actor_id=n.actor_id,
                actor_username=actor.username if actor else "Usuario",
                actor_photo_url=actor.photo_url if actor else None,
                notification_type=n.notification_type,
                entity_type=n.entity_type,
                entity_id=n.entity_id,
                extra_data_json=n.extra_data_json,
                is_read=n.is_read,
                created_at=n.created_at
            )
        )
    return results

@router.put("/{notification_id}/read", status_code=status.HTTP_200_OK)
def mark_notification_as_read(
    notification_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    notif = db.query(Notification).filter(
        Notification.id == notification_id,
        Notification.recipient_id == current_user.id
    ).first()
    if not notif:
        raise HTTPException(status_code=404, detail="Notification not found")

    if not notif.is_read:
        notif.is_read = datetime.now(timezone.utc)
        db.commit()

    return {"message": "Notification marked as read"}

@router.put("/read-all", status_code=status.HTTP_200_OK)
def mark_all_notifications_as_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    now = datetime.now(timezone.utc)
    db.query(Notification).filter(
        Notification.recipient_id == current_user.id,
        Notification.is_read.is_(None)
    ).update({"is_read": now}, synchronize_session=False)
    db.commit()
    return {"message": "All notifications marked as read"}

@router.delete("/{notification_id}", status_code=status.HTTP_200_OK)
def delete_notification(
    notification_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    notif = db.query(Notification).filter(
        Notification.id == notification_id,
        Notification.recipient_id == current_user.id
    ).first()
    if not notif:
        raise HTTPException(status_code=404, detail="Notification not found")

    db.delete(notif)
    db.commit()
    return {"message": "Notification deleted"}


class PushKeysPayload(BaseModel):
    p256dh: str = Field(..., min_length=10, max_length=250)
    auth: str = Field(..., min_length=5, max_length=150)


class PushSubscribeRequest(BaseModel):
    endpoint: str = Field(..., min_length=10, max_length=600)
    keys: PushKeysPayload


class PushUnsubscribeRequest(BaseModel):
    endpoint: Optional[str] = None


class PushPreferencesUpdate(BaseModel):
    enabled: Optional[bool] = None
    mode: Optional[str] = None
    releases: Optional[bool] = None
    social_likes: Optional[bool] = None
    social_comments: Optional[bool] = None
    social_mentions: Optional[bool] = None
    social_follows: Optional[bool] = None


@router.get("/push/vapid-public-key")
def get_vapid_public_key(db: Session = Depends(get_db)):
    pub, _ = get_or_create_vapid_keys(db)
    return {"public_key": pub}


@router.get("/push/status")
def get_push_status(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    count = db.query(PushSubscription).filter(PushSubscription.user_id == current_user.id).count()
    return {
        "preferences": normalize_push_preferences(current_user.push_preferences),
        "subscriptions_count": count,
    }


@router.post("/push/subscribe")
def subscribe_push(
    request: Request,
    payload: PushSubscribeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ua = (request.headers.get("user-agent") or "")[:300] or None
    now = datetime.now(timezone.utc)
    existing = db.query(PushSubscription).filter(PushSubscription.endpoint == payload.endpoint).first()
    if existing:
        existing.user_id = current_user.id
        existing.p256dh = payload.keys.p256dh
        existing.auth = payload.keys.auth
        existing.user_agent = ua
        existing.last_used_at = now
    else:
        db.add(PushSubscription(
            user_id=current_user.id,
            endpoint=payload.endpoint,
            p256dh=payload.keys.p256dh,
            auth=payload.keys.auth,
            user_agent=ua,
            created_at=now,
            last_used_at=now,
        ))

    prefs = normalize_push_preferences(current_user.push_preferences)
    if not prefs.get("enabled"):
        prefs["enabled"] = True
        current_user.push_preferences = prefs
    db.commit()

    count = db.query(PushSubscription).filter(PushSubscription.user_id == current_user.id).count()
    return {"preferences": prefs, "subscriptions_count": count}


@router.post("/push/unsubscribe")
def unsubscribe_push(
    payload: PushUnsubscribeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(PushSubscription).filter(PushSubscription.user_id == current_user.id)
    if payload.endpoint:
        q = q.filter(PushSubscription.endpoint == payload.endpoint)
    q.delete(synchronize_session=False)
    db.commit()
    count = db.query(PushSubscription).filter(PushSubscription.user_id == current_user.id).count()
    return {
        "preferences": normalize_push_preferences(current_user.push_preferences),
        "subscriptions_count": count,
    }


@router.put("/push/preferences")
def update_push_preferences(
    payload: PushPreferencesUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    prefs = normalize_push_preferences(current_user.push_preferences)
    updates = payload.model_dump(exclude_none=True)
    for k, v in updates.items():
        if k in prefs:
            prefs[k] = v
    prefs = normalize_push_preferences(prefs)
    current_user.push_preferences = prefs
    db.commit()
    return {"preferences": prefs}


@router.post("/push/test")
@limiter.limit("5/minute")
def test_push_notification(
    request: Request,
    current_user: User = Depends(get_current_user),
):
    return send_test_push(current_user.id, current_user.preferred_language or "es")
