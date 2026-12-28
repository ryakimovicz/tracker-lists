import base64
import json
import logging
import os
import struct
import threading
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse

import jwt
import requests
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from sqlalchemy import event
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import SessionLocal
from app.models.push import PushSubscription, PushVapidConfig
from app.models.social import Notification
from app.models.user import User

logger = logging.getLogger(__name__)

DEFAULT_PUSH_PREFS: Dict[str, Any] = {
    "enabled": False,
    "mode": "all",  # "all" | "releases" | "social" | "custom"
    "releases": True,
    "social_likes": True,
    "social_comments": True,
    "social_mentions": True,
    "social_follows": True,
}

_VAPID_CACHE_LOCK = threading.Lock()
_CACHED_VAPID_KEYS: Optional[Tuple[str, str]] = None


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * ((4 - len(data) % 4) % 4)
    return base64.urlsafe_b64decode(data + padding)


def normalize_push_preferences(raw: Any) -> Dict[str, Any]:
    base = dict(DEFAULT_PUSH_PREFS)
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except Exception:
            raw = None
    if isinstance(raw, dict):
        for k in ("enabled", "releases", "social_likes", "social_comments", "social_mentions", "social_follows"):
            if k in raw and raw[k] is not None:
                base[k] = bool(raw[k])
        mode = str(raw.get("mode") or "").lower().strip()
        if mode in ("all", "releases", "social", "custom"):
            base["mode"] = mode
    return base


def should_send_push_for_type(prefs: Dict[str, Any], notification_type: str) -> bool:
    p = normalize_push_preferences(prefs)
    if not p.get("enabled"):
        return False
    ntype = (notification_type or "").lower().strip()
    if ntype == "new_release":
        return bool(p.get("releases"))
    if ntype == "activity_like":
        return bool(p.get("social_likes"))
    if ntype in ("activity_comment", "comment_reply"):
        return bool(p.get("social_comments"))
    if ntype == "mention":
        return bool(p.get("social_mentions"))
    if ntype in ("new_follower", "follow_request"):
        return bool(p.get("social_follows"))
    if ntype in ("admin_warning", "gift_received"):
        return True
    return True


def _generate_vapid_keypair() -> Tuple[str, str]:
    private_key = ec.generate_private_key(ec.SECP256R1())
    priv_bytes = private_key.private_numbers().private_value.to_bytes(32, "big")
    pub_bytes = private_key.public_key().public_bytes(
        serialization.Encoding.X962,
        serialization.PublicFormat.UncompressedPoint,
    )
    return _b64url_encode(pub_bytes), _b64url_encode(priv_bytes)


def get_or_create_vapid_keys(db: Session) -> Tuple[str, str]:
    global _CACHED_VAPID_KEYS
    env_pub = (getattr(settings, "VAPID_PUBLIC_KEY", "") or "").strip()
    env_priv = (getattr(settings, "VAPID_PRIVATE_KEY", "") or "").strip()
    if env_pub and env_priv:
        return env_pub, env_priv

    with _VAPID_CACHE_LOCK:
        if _CACHED_VAPID_KEYS:
            return _CACHED_VAPID_KEYS
        row = db.query(PushVapidConfig).filter(PushVapidConfig.id == 1).first()
        if row and row.public_key and row.private_key:
            _CACHED_VAPID_KEYS = (row.public_key, row.private_key)
            return _CACHED_VAPID_KEYS
        pub, priv = _generate_vapid_keypair()
        row = PushVapidConfig(id=1, public_key=pub, private_key=priv)
        db.add(row)
        db.commit()
        _CACHED_VAPID_KEYS = (pub, priv)
        return _CACHED_VAPID_KEYS


def _build_vapid_header(endpoint: str, pub_b64: str, priv_b64: str) -> str:
    parsed = urlparse(endpoint)
    aud = f"{parsed.scheme}://{parsed.netloc}"
    priv_int = int.from_bytes(_b64url_decode(priv_b64), "big")
    priv_key = ec.derive_private_key(priv_int, ec.SECP256R1())
    claims = {
        "aud": aud,
        "exp": int(time.time()) + 12 * 3600,
        "sub": getattr(settings, "VAPID_SUBJECT", "mailto:contact@pathd.net") or "mailto:contact@pathd.net",
    }
    token = jwt.encode(claims, priv_key, algorithm="ES256")
    return f"vapid t={token}, k={pub_b64}"


def encrypt_web_push_payload(plaintext: bytes, p256dh_b64: str, auth_b64: str) -> bytes:
    """Encrypt payload according to RFC 8291 (aes128gcm content encoding)."""
    ua_pub_bytes = _b64url_decode(p256dh_b64)
    auth_secret = _b64url_decode(auth_b64)
    ua_pub_key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_pub_bytes)

    as_priv_key = ec.generate_private_key(ec.SECP256R1())
    as_pub_bytes = as_priv_key.public_key().public_bytes(
        serialization.Encoding.X962,
        serialization.PublicFormat.UncompressedPoint,
    )
    ecdh_secret = as_priv_key.exchange(ec.ECDH(), ua_pub_key)

    ikm_info = b"WebPush: info\x00" + ua_pub_bytes + as_pub_bytes
    ikm = HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=auth_secret,
        info=ikm_info,
    ).derive(ecdh_secret)

    salt = os.urandom(16)
    cek = HKDF(
        algorithm=hashes.SHA256(),
        length=16,
        salt=salt,
        info=b"Content-Encoding: aes128gcm\x00",
    ).derive(ikm)
    nonce = HKDF(
        algorithm=hashes.SHA256(),
        length=12,
        salt=salt,
        info=b"Content-Encoding: nonce\x00",
    ).derive(ikm)

    padded = plaintext + b"\x02"
    ciphertext = AESGCM(cek).encrypt(nonce, padded, None)
    header = salt + struct.pack(">IB", 4096, len(as_pub_bytes)) + as_pub_bytes
    return header + ciphertext


def _send_to_subscription(
    db: Session,
    sub: PushSubscription,
    payload: Dict[str, Any],
    pub_b64: str,
    priv_b64: str,
) -> bool:
    try:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        encrypted = encrypt_web_push_payload(raw, sub.p256dh, sub.auth)
        auth_header = _build_vapid_header(sub.endpoint, pub_b64, priv_b64)
        resp = requests.post(
            sub.endpoint,
            data=encrypted,
            headers={
                "TTL": "86400",
                "Content-Type": "application/octet-stream",
                "Content-Encoding": "aes128gcm",
                "Authorization": auth_header,
            },
            timeout=10,
        )
        if resp.status_code in (200, 201, 202, 204):
            sub.last_used_at = datetime.now(timezone.utc)
            return True
        if resp.status_code in (404, 410):
            logger.info(f"Removing expired push subscription id={sub.id} (status={resp.status_code})")
            db.delete(sub)
            return False
        logger.warning(f"Push delivery failed status={resp.status_code} sub_id={sub.id}")
        return False
    except Exception as e:
        logger.warning(f"Push delivery error sub_id={sub.id}: {e}")
        return False


def _format_notification_payload(
    notif_data: Dict[str, Any],
    actor_username: str,
    lang: str,
) -> Dict[str, Any]:
    is_en = not str(lang or "es").lower().startswith("es")
    ntype = str(notif_data.get("notification_type") or "")
    extra = {}
    raw_extra = notif_data.get("extra_data_json")
    if raw_extra:
        try:
            extra = json.loads(raw_extra) if isinstance(raw_extra, str) else raw_extra
        except Exception:
            extra = {}

    title = "Pathd"
    body = "Tienes una nueva notificación." if not is_en else "You have a new notification."
    url = "/"

    if ntype == "new_release":
        item_title = extra.get("title") or extra.get("item_title") or ("Nueva obra" if not is_en else "New release")
        ep_label = extra.get("episode_label") or extra.get("subtitle") or ""
        title = item_title
        if ep_label:
            body = f"¡Ya disponible! {ep_label}" if not is_en else f"Now available! {ep_label}"
        else:
            body = "¡Nuevo estreno disponible!" if not is_en else "New release available!"
        entity_id = notif_data.get("entity_id") or ""
        if entity_id:
            url = f"/item/{entity_id}"
    elif ntype == "activity_like":
        body = (
            f"A @{actor_username} le gustó tu actividad."
            if not is_en
            else f"@{actor_username} liked your activity."
        )
        url = f"/post/{notif_data.get('entity_id')}" if notif_data.get("entity_id") else "/social"
    elif ntype == "activity_comment":
        body = (
            f"@{actor_username} comentó en tu actividad."
            if not is_en
            else f"@{actor_username} commented on your activity."
        )
        url = f"/post/{notif_data.get('entity_id')}" if notif_data.get("entity_id") else "/social"
    elif ntype == "comment_reply":
        body = (
            f"@{actor_username} respondió a tu comentario."
            if not is_en
            else f"@{actor_username} replied to your comment."
        )
        entity_type = notif_data.get("entity_type") or ""
        entity_id = notif_data.get("entity_id") or ""
        if entity_type == "activity" and entity_id:
            url = f"/post/{entity_id}"
        elif entity_type == "item" and entity_id:
            url = f"/item/{entity_id}"
        elif entity_type == "list" and entity_id:
            url = f"/guides/{entity_id}"
        else:
            url = "/social"
    elif ntype == "mention":
        body = (
            f"@{actor_username} te mencionó."
            if not is_en
            else f"@{actor_username} mentioned you."
        )
        entity_type = notif_data.get("entity_type") or ""
        entity_id = notif_data.get("entity_id") or ""
        if entity_type == "activity" and entity_id:
            url = f"/post/{entity_id}"
        elif entity_type == "item" and entity_id:
            url = f"/item/{entity_id}"
        else:
            url = "/social"
    elif ntype == "new_follower":
        body = (
            f"@{actor_username} comenzó a seguirte."
            if not is_en
            else f"@{actor_username} started following you."
        )
        url = f"/profile/{actor_username}"
    elif ntype == "follow_request":
        body = (
            f"@{actor_username} quiere seguirte."
            if not is_en
            else f"@{actor_username} requested to follow you."
        )
        url = "/social"
    elif ntype == "admin_warning":
        title = "Aviso de Pathd" if not is_en else "Pathd Notice"
        body = extra.get("reason") or ("Tienes una advertencia en tu cuenta." if not is_en else "You have an account warning.")
        url = "/settings"

    return {
        "title": title,
        "body": body,
        "icon": "/icon-192.png",
        "badge": "/notification-badge.png",
        "url": url,
        "tag": f"pathd-{ntype}-{notif_data.get('id') or ''}",
    }


def _dispatch_batch(items: List[Dict[str, Any]]) -> None:
    if not items:
        return
    db = SessionLocal()
    try:
        pub, priv = get_or_create_vapid_keys(db)
        user_ids = {int(it["recipient_id"]) for it in items if it.get("recipient_id")}
        actor_ids = {int(it["actor_id"]) for it in items if it.get("actor_id")}
        all_ids = user_ids | actor_ids
        users_by_id = {
            u.id: u for u in db.query(User).filter(User.id.in_(all_ids)).all()
        } if all_ids else {}
        subs_by_user: Dict[int, List[PushSubscription]] = {}
        if user_ids:
            for s in db.query(PushSubscription).filter(PushSubscription.user_id.in_(user_ids)).all():
                subs_by_user.setdefault(s.user_id, []).append(s)

        dirty = False
        for it in items:
            rec_id = it.get("recipient_id")
            if not rec_id:
                continue
            recipient = users_by_id.get(int(rec_id))
            if not recipient:
                continue
            subs = subs_by_user.get(recipient.id) or []
            if not subs:
                continue
            if not should_send_push_for_type(recipient.push_preferences, it.get("notification_type", "")):
                continue
            actor = users_by_id.get(int(it["actor_id"])) if it.get("actor_id") else None
            actor_name = actor.username if actor else "Pathd"
            payload = _format_notification_payload(it, actor_name, recipient.preferred_language or "es")
            for sub in list(subs):
                _send_to_subscription(db, sub, payload, pub, priv)
                dirty = True
        if dirty:
            db.commit()
    except Exception as e:
        db.rollback()
        logger.warning(f"Push batch dispatch error: {e}")
    finally:
        db.close()


def send_test_push(user_id: int, lang: str = "es") -> Dict[str, int]:
    is_en = not str(lang or "es").lower().startswith("es")
    db = SessionLocal()
    try:
        pub, priv = get_or_create_vapid_keys(db)
        subs = db.query(PushSubscription).filter(PushSubscription.user_id == user_id).all()
        payload = {
            "title": "Pathd",
            "body": (
                "Push notifications are working on this device!"
                if is_en
                else "¡Las notificaciones en este dispositivo están funcionando!"
            ),
            "icon": "/icon-192.png",
            "badge": "/notification-badge.png",
            "url": "/settings",
            "tag": "pathd-test-push",
        }
        sent = 0
        failed = 0
        for sub in list(subs):
            if _send_to_subscription(db, sub, payload, pub, priv):
                sent += 1
            else:
                failed += 1
        db.commit()
        return {"sent": sent, "failed": failed, "total": len(subs)}
    finally:
        db.close()


@event.listens_for(Session, "after_flush")
def _collect_new_notifications(session: Session, flush_context: Any) -> None:
    pending = session.info.setdefault("_pending_push", [])
    for obj in session.new:
        if isinstance(obj, Notification):
            pending.append({
                "id": obj.id,
                "recipient_id": obj.recipient_id,
                "actor_id": obj.actor_id,
                "notification_type": obj.notification_type,
                "entity_type": obj.entity_type,
                "entity_id": obj.entity_id,
                "extra_data_json": obj.extra_data_json,
            })


@event.listens_for(Session, "after_commit")
def _dispatch_after_commit(session: Session) -> None:
    pending = session.info.pop("_pending_push", None)
    if pending:
        threading.Thread(target=_dispatch_batch, args=(pending,), daemon=True).start()


@event.listens_for(Session, "after_rollback")
def _clear_on_rollback(session: Session) -> None:
    session.info.pop("_pending_push", None)
