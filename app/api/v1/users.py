import re
import time
from typing import List, Dict, Any, Optional
from pydantic import BaseModel
from fastapi import APIRouter, Depends, Query, HTTPException, status, Request, Response, BackgroundTasks
from app.core.limiter import limiter
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import text, func, or_
from sqlalchemy.orm import Session


from app.core.database import get_db
from app.api.deps import get_current_user, get_current_user_optional, get_current_user_allow_suspended

from app.models.user import User
from app.models.list import ReadingList, VisibilityEnum
from app.models.list_item import ListItem
from app.models.saved_list import SavedList
from app.models.item_progress import ItemProgress
from app.models.library import UserLibraryItem
from app.models.addition import ListAddition, UserAdoptedAddition
from app.models.social import Follow
from app.core.security import verify_password, get_password_hash
from app.services.lastfm import LastFMService
from app.services.tvmaze import TVMazeService
from app.models.activity import UserActivityLog
from app.schemas.user import UserResponse, UserDashboardResponse
from app.schemas.list import ReadingListResponse
from app.schemas.social import UpNextResponse, UpNextItemResponse
import logging
from datetime import datetime, timezone, timedelta
from app.schemas.auth import PasswordChangeRequest, UsernameUpdateRequest, EmailChangeRequest

logger = logging.getLogger(__name__)
router = APIRouter()
tvmaze_service = TVMazeService()

_cache_music_rankings: Dict[str, tuple] = {}
RANKINGS_CACHE_TTL = 300  # 5 minutes cache for Pathd community rankings

def check_user_is_pro(user: User) -> bool:
    if not user:
        return False
    if getattr(user, 'is_admin', False) or getattr(user, 'is_vip', False):
        return True
    now = datetime.now(timezone.utc)
    if getattr(user, 'pro_expires_at', None):
        exp = user.pro_expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp <= now:
            return False
        return True
    return bool(user.is_pro)


_DEFAULT_CATEGORY_ORDER = ["movie", "series", "anime", "book", "comic", "manga", "game"]
_STREAMING_CATEGORIES = {"movie", "series", "anime"}
_READING_CATEGORIES = {"book", "comic", "manga"}


def get_effective_plan_tier(user: User) -> str:
    if not user:
        return "free"
    if getattr(user, 'is_admin', False) or getattr(user, 'is_vip', False):
        return "premium"
    if not check_user_is_pro(user):
        return "free"
    tier = (getattr(user, 'plan_tier', None) or "").lower().strip()
    if tier in ("streaming", "reading", "premium"):
        return tier
    return "premium"


def _is_category_in_tier(tier: str, category: str | None) -> bool:
    if tier == "premium":
        return True
    if tier == "free":
        return False
    if not category:
        # Legacy banners/backgrounds saved before category tracking remain visible for paid tiers
        return True
    cat = category.lower().strip()
    if tier == "streaming":
        return cat in _STREAMING_CATEGORIES
    if tier == "reading":
        return cat in _READING_CATEGORIES
    return False


def is_category_in_plan(user: User, item_type: object) -> bool:
    tier = get_effective_plan_tier(user)
    if tier == "premium":
        return True
    if tier == "free" or item_type is None:
        return False
    raw = item_type.value if hasattr(item_type, "value") else str(item_type)
    cat = raw.lower().strip()
    if tier == "streaming":
        return cat in _STREAMING_CATEGORIES
    if tier == "reading":
        return cat in _READING_CATEGORIES
    return False


def get_effective_category_order(user: User) -> str | None:
    import json as _json
    tier = get_effective_plan_tier(user)
    raw_order = getattr(user, 'category_order', None)
    if not raw_order or tier == "free":
        return None
    if tier == "premium":
        return raw_order

    allowed = _STREAMING_CATEGORIES if tier == "streaming" else _READING_CATEGORIES
    try:
        parsed = _json.loads(raw_order) if isinstance(raw_order, str) else raw_order
        if not isinstance(parsed, list):
            parsed = [s.strip() for s in str(raw_order).split(",") if s.strip()]
    except Exception:
        parsed = [s.strip() for s in str(raw_order).split(",") if s.strip()]

    saved_allowed = [c.lower().strip() for c in parsed if isinstance(c, str) and c.lower().strip() in allowed]
    seen_allowed = []
    for c in saved_allowed:
        if c not in seen_allowed:
            seen_allowed.append(c)
    for c in _DEFAULT_CATEGORY_ORDER:
        if c in allowed and c not in seen_allowed:
            seen_allowed.append(c)

    # Keep non-plan categories locked in their default positions; fill plan slots with user's relative order
    allowed_iter = iter(seen_allowed)
    effective = [next(allowed_iter) if c in allowed else c for c in _DEFAULT_CATEGORY_ORDER]
    if effective == _DEFAULT_CATEGORY_ORDER:
        return None
    return _json.dumps(effective)


def get_effective_customizations(user: User) -> dict:
    tier = get_effective_plan_tier(user)
    banner_cat = getattr(user, 'banner_category', None)
    bg_cat = getattr(user, 'background_category', None)
    return {
        "plan_tier": tier,
        "banner_url": user.banner_url if (user.banner_url and _is_category_in_tier(tier, banner_cat)) else None,
        "background_url": user.background_url if (user.background_url and _is_category_in_tier(tier, bg_cat)) else None,
        "profile_color": user.profile_color if tier == "premium" else None,
        "category_order": get_effective_category_order(user),
        "blur_unwatched_episodes": bool(getattr(user, 'blur_unwatched_episodes', False)) if tier in ("premium", "streaming") else False,
        "blur_unread_comics": bool(getattr(user, 'blur_unread_comics', False)) if tier in ("premium", "reading") else False,
    }


def downgrade_user_to_free(user: User, db: Session) -> None:
    """
    Downgrades a user to Free while preserving saved customizations (banner, background,
    profile_color, category_order, favorites) in the DB so they restore automatically if
    the user re-subscribes later. Output endpoints mask unearned customizations by tier.
    """
    user.is_pro = False
    user.is_pro_cancelled = False
    user.plan_tier = "free"
    user.billing_cycle = None
    user.dodo_subscription_id = None
    user.pro_expires_at = None
    user.blur_unwatched_episodes = False
    user.blur_unread_comics = False
    trim_downgraded_user_favorites(db, user.id)


async def reconcile_user_subscription(user: User, db: Session) -> bool:
    """
    Checks if a user's subscription or pro status has expired.
    Auto-downgrades if expiration passed or if Dodo confirms cancellation/expiration.
    Returns True if user remains Pro, False otherwise.
    """
    if not user:
        return False
    if getattr(user, 'is_admin', False) or getattr(user, 'is_vip', False):
        return True

    now = datetime.now(timezone.utc)

    # 1. Check local pro_expires_at
    if user.pro_expires_at:
        exp = user.pro_expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp <= now:
            downgrade_user_to_free(user, db)
            db.commit()
            logger.info(f"User {user.username} (ID: {user.id}) auto-downgraded: pro_expires_at expired.")
            return False
        return True

    # 2. If user is marked is_pro and has a dodo_subscription_id, check Dodo if is_pro_cancelled is True or pro_expires_at is missing
    if user.is_pro and user.dodo_subscription_id and (user.is_pro_cancelled or not user.pro_expires_at):
        try:
            from app.api.v1.payments import get_dodo_client
            from app.core.config import settings
            if settings.DODO_PAYMENTS_API_KEY:
                client = get_dodo_client()
                sub = await client.subscriptions.retrieve(subscription_id=user.dodo_subscription_id)
                status = str(getattr(sub, 'status', '')).lower()
                next_billing = getattr(sub, 'next_billing_date', None) or getattr(sub, 'expires_at', None)
                cancel_at_period_end = getattr(sub, 'cancel_at_next_billing_date', False)

                if status in ['cancelled', 'expired', 'failed']:
                    downgrade_user_to_free(user, db)
                    db.commit()
                    logger.info(f"User {user.username} auto-downgraded after reconciling with Dodo (status={status}).")
                    return False
                elif status in ['active', 'on_hold', 'trialing']:
                    user.is_pro_cancelled = bool(cancel_at_period_end)
                    if next_billing:
                        if isinstance(next_billing, str):
                            exp = datetime.fromisoformat(next_billing.replace("Z", "+00:00"))
                        elif isinstance(next_billing, datetime):
                            exp = next_billing
                        else:
                            exp = None
                        if exp:
                            if exp.tzinfo is None:
                                exp = exp.replace(tzinfo=timezone.utc)
                            user.pro_expires_at = exp
                            if exp <= now and user.is_pro_cancelled:
                                downgrade_user_to_free(user, db)
                                db.commit()
                                return False
                            db.commit()
        except Exception as e:
            logger.warning(f"Failed to reconcile subscription {user.dodo_subscription_id} with Dodo: {e}")

    # Auto-disable blur_unwatched_episodes if user is not pro
    if not check_user_is_pro(user) and (getattr(user, 'blur_unwatched_episodes', False) or getattr(user, 'blur_unread_comics', False)):
        user.blur_unwatched_episodes = False
        user.blur_unread_comics = False
        db.commit()

    return bool(user.is_pro)


def _compute_user_guides_last_used_map(
    db: Session,
    user_id: Optional[int],
    reading_lists: List[ReadingList],
    saved_entries: Optional[List[SavedList]] = None,
) -> Dict[int, datetime]:
    """Return {list_id: last_used_datetime} based on user's latest progress on each guide's items, saved_at, or created_at."""
    if not reading_lists:
        return {}

    def _to_utc_naive(dt: Optional[datetime]) -> Optional[datetime]:
        if not dt:
            return None
        if dt.tzinfo is not None:
            return dt.astimezone(timezone.utc).replace(tzinfo=None)
        return dt

    last_map: Dict[int, datetime] = {}

    def _bump(lid: int, dt: Optional[datetime]):
        norm = _to_utc_naive(dt)
        if not norm:
            return
        cur = last_map.get(lid)
        if cur is None or norm > cur:
            last_map[lid] = norm

    list_ids = []
    for rl in reading_lists:
        if not rl:
            continue
        list_ids.append(rl.id)
        _bump(rl.id, rl.created_at)

    if saved_entries:
        for se in saved_entries:
            if se and se.list_id:
                _bump(se.list_id, getattr(se, "saved_at", None))

    if not user_id or not list_ids:
        return last_map

    try:
        # Use 3 simple single-table queries + O(1) dict lookups instead of unindexed SQL JOINs on external_id
        list_items = (
            db.query(ListItem.id, ListItem.list_id, ListItem.external_id)
            .filter(ListItem.list_id.in_(list_ids))
            .all()
        )
        if not list_items:
            return last_map

        by_item_id: Dict[int, datetime] = {}
        by_ext_id: Dict[str, datetime] = {}

        def _bump_key(d: Dict[Any, datetime], key: Any, dt: Optional[datetime]):
            if key is None or dt is None:
                return
            norm = _to_utc_naive(dt)
            if not norm:
                return
            cur = d.get(key)
            if cur is None or norm > cur:
                d[key] = norm

        prog_rows = (
            db.query(ItemProgress.list_item_id, ItemProgress.external_id, ItemProgress.completed_at)
            .filter(
                ItemProgress.user_id == user_id,
                ItemProgress.completed_at.isnot(None),
            )
            .all()
        )
        for p_item_id, p_ext_id, p_dt in prog_rows:
            if p_item_id is not None:
                _bump_key(by_item_id, p_item_id, p_dt)
            if p_ext_id:
                _bump_key(by_ext_id, p_ext_id, p_dt)

        lib_rows = (
            db.query(UserLibraryItem.external_id, UserLibraryItem.updated_at)
            .filter(
                UserLibraryItem.user_id == user_id,
                UserLibraryItem.external_id.isnot(None),
                UserLibraryItem.updated_at.isnot(None),
            )
            .all()
        )
        for l_ext_id, l_dt in lib_rows:
            _bump_key(by_ext_id, l_ext_id, l_dt)

        for iid, lid, ext_id in list_items:
            dt1 = by_item_id.get(iid)
            if dt1 is not None:
                _bump(lid, dt1)
            if ext_id:
                dt2 = by_ext_id.get(ext_id)
                if dt2 is not None:
                    _bump(lid, dt2)
    except Exception as e:
        logger.warning(f"Error computing guide last_used_at map: {e}")

    return last_map


def _enrich_reading_list_response(
    rl: ReadingList,
    can_edit: bool = True,
    user_progress_pct: Optional[float] = None,
    avg_rating_override: Optional[float] = None,
    user_completed_count: Optional[int] = None,
    user_effective_total: Optional[int] = None,
    full_stats: Optional[dict] = None,
    user_last_used_at: Optional[datetime] = None,
    target_lang: Optional[str] = None,
) -> ReadingListResponse:
    from app.api.v1.lists import _get_guide_visible_items
    from app.services.guide_translation import get_translated_guide_fields
    rl_data = ReadingListResponse.model_validate(rl)
    if target_lang:
        tr_title, tr_desc, _ = get_translated_guide_fields(rl, target_lang)
        rl_data.title = tr_title
        rl_data.description = tr_desc
    rl_data.can_edit = can_edit
    rl_data.user_last_used_at = user_last_used_at
    if full_stats:
        rl_data.user_progress_percentage = full_stats["pct"]
        rl_data.user_completed_count = full_stats["completed"]
        rl_data.user_effective_total = full_stats["effective_total"]
        rl_data.user_is_completed = bool(full_stats["is_completed"])
        rl_data.user_base_total = full_stats["base_total"]
        rl_data.user_base_completed = full_stats["base_completed"]
        rl_data.user_base_skipped = full_stats["base_skipped"]
        rl_data.user_extensions_count = full_stats["extensions_count"]
        rl_data.user_ext_total = full_stats["ext_total"]
        rl_data.user_ext_completed = full_stats["ext_completed"]
        rl_data.user_ext_skipped = full_stats["ext_skipped"]
    else:
        rl_data.user_progress_percentage = user_progress_pct
        rl_data.user_completed_count = user_completed_count
        rl_data.user_effective_total = user_effective_total
    items = _get_guide_visible_items(rl)
    rl_data.items_count = len(items)
    covers = []
    media_type_counts = {}
    for it in items:
        if it.image_url and it.image_url not in covers and len(covers) < 4:
            covers.append(it.image_url)
        if it.item_type:
            m_type = (it.item_type.value if hasattr(it.item_type, 'value') else str(it.item_type)).lower()
            media_type_counts[m_type] = media_type_counts.get(m_type, 0) + 1
    rl_data.covers = covers
    rl_data.media_type_counts = media_type_counts
    if avg_rating_override is not None:
        rl_data.average_rating = avg_rating_override
    else:
        votes = rl.votes or []
        if votes:
            valid_ratings = [v.rating for v in votes if v.rating is not None]
            if valid_ratings:
                rl_data.average_rating = round(sum(valid_ratings) / len(valid_ratings), 1)
    rl_data.saves_count = len(rl.saved_by_users or [])
    if rl.creator:
        rl_data.creator_username = rl.creator.username
        rl_data.creator_photo_url = getattr(rl.creator, 'photo_url', None) or getattr(rl.creator, 'profile_image_url', None)
        creator_is_pro = check_user_is_pro(rl.creator)
    else:
        rl_data.creator_username = "Comunidad de Pathd"
        rl_data.creator_photo_url = None
        creator_is_pro = False
    sec_desc = rl.section_descriptions if isinstance(rl.section_descriptions, dict) else {}
    if creator_is_pro:
        rl_data.accent_color = sec_desc.get("accent_color")
        rl_data.banner_url = sec_desc.get("banner_url")
        rl_data.banner_position = sec_desc.get("banner_position")
    return rl_data


@router.get("/me", response_model=UserDashboardResponse)
async def get_user_dashboard(
    request: Request,
    current_user: User = Depends(get_current_user_allow_suspended),
    db: Session = Depends(get_db)
):
    from app.services.guide_translation import get_request_lang
    req_lang = get_request_lang(request)
    # Reconcile user pro and subscription status
    is_pro = await reconcile_user_subscription(current_user, db)

    def _build_dashboard() -> UserDashboardResponse:
        # Read-only check first so normal /users/me calls never acquire a SQLite write lock
        needs_repair = db.execute(text("""
            SELECT 1 FROM reading_lists
            WHERE id IN (
                SELECT tracking_list_id
                FROM user_library_items
                WHERE user_id = :uid AND tracking_list_id IS NOT NULL
            ) AND (creator_id IS NULL OR creator_id != :uid)
            LIMIT 1
        """), {"uid": current_user.id}).first()
        if needs_repair:
            db.execute(text("""
                UPDATE reading_lists
                SET creator_id = :uid
                WHERE id IN (
                    SELECT tracking_list_id
                    FROM user_library_items
                    WHERE user_id = :uid AND tracking_list_id IS NOT NULL
                ) AND (creator_id IS NULL OR creator_id != :uid)
            """), {"uid": current_user.id})
            db.commit()

        # Fetch lists created by the user (exclude personal trackers from the dashboard guides)
        tracker_list_ids_query = db.query(UserLibraryItem.tracking_list_id).filter(
            UserLibraryItem.user_id == current_user.id,
            UserLibraryItem.tracking_list_id.isnot(None)
        )

        raw_created_lists = db.query(ReadingList).filter(
            ReadingList.creator_id == current_user.id,
            ~ReadingList.id.in_(tracker_list_ids_query)
        ).order_by(ReadingList.created_at.asc()).all()

        # Fetch lists saved/followed by the user
        saved_entries = db.query(SavedList).join(
            ReadingList, SavedList.list_id == ReadingList.id
        ).filter(
            SavedList.user_id == current_user.id
        ).order_by(SavedList.saved_at.asc()).all()

        from app.api.v1.lists import _compute_user_guide_full_stats_map, _compute_guide_ratings_map
        all_dashboard_rls = list(raw_created_lists) + [se.reading_list for se in saved_entries if se.reading_list]
        user_full_stats_map = _compute_user_guide_full_stats_map(db, current_user.id, all_dashboard_rls)
        user_last_used_map = _compute_user_guides_last_used_map(db, current_user.id, all_dashboard_rls, saved_entries)
        ratings_map = _compute_guide_ratings_map(db, all_dashboard_rls)

        is_premium_tier = (get_effective_plan_tier(current_user) == "premium")
        editable_created_ids = {rl.id for idx, rl in enumerate(raw_created_lists) if is_premium_tier or idx < 2}

        created_lists = []
        for idx, rl in enumerate(raw_created_lists):
            f_stats = user_full_stats_map.get(rl.id)
            created_lists.append(_enrich_reading_list_response(
                rl,
                can_edit=(rl.id in editable_created_ids),
                avg_rating_override=ratings_map.get(rl.id, (None, 0))[0],
                full_stats=f_stats,
                user_last_used_at=user_last_used_map.get(rl.id),
                target_lang=req_lang,
            ))

        saved_lists = []
        completed_guides = []
        saved_count = 0
        for se in saved_entries:
            rl = se.reading_list
            if not rl:
                continue
            if not is_premium_tier and saved_count >= 3:
                break
            is_own = (rl.creator_id == current_user.id)
            f_stats = user_full_stats_map.get(rl.id)
            enriched = _enrich_reading_list_response(
                rl,
                can_edit=(is_own and rl.id in editable_created_ids),
                avg_rating_override=ratings_map.get(rl.id, (None, 0))[0],
                full_stats=f_stats,
                user_last_used_at=user_last_used_map.get(rl.id),
                target_lang=req_lang,
            )
            saved_lists.append(enriched)
            if enriched.user_is_completed:
                completed_guides.append(enriched)
            saved_count += 1

        if (current_user.username or "").strip().lower() == "pathd":
            followers_count = db.query(User).count()
        else:
            followers_count = db.query(Follow).filter(Follow.followed_id == current_user.id).count()
        following_count = db.query(Follow).filter(Follow.follower_id == current_user.id).count()

        eff = get_effective_customizations(current_user)
        return UserDashboardResponse(
            id=current_user.id,
            username=current_user.username,
            email=current_user.email,
            created_at=current_user.created_at,
            photo_url=current_user.photo_url,
            photo_position=current_user.photo_position,
            banner_url=eff["banner_url"],
            background_url=eff["background_url"],
            banner_position=current_user.banner_position,
            background_position=current_user.background_position,
            is_admin=current_user.is_admin,
            show_nsfw=current_user.show_nsfw,
            is_pro=is_pro,
            is_pro_cancelled=bool(current_user.is_pro_cancelled),
            plan_tier=eff["plan_tier"],
            billing_cycle=current_user.billing_cycle,
            is_vip=bool(current_user.is_vip),
            claimed_easter_egg_premium=bool(getattr(current_user, 'claimed_easter_egg_premium', False)),
            has_active_subscription=bool(check_user_is_pro(current_user) and current_user.dodo_subscription_id and not current_user.is_pro_cancelled),
            pro_expires_at=current_user.pro_expires_at,
            is_suspended=bool(current_user.is_suspended),
            suspended_until=(current_user.suspended_until.replace(tzinfo=timezone.utc) if current_user.suspended_until and current_user.suspended_until.tzinfo is None else current_user.suspended_until),
            suspension_reason=current_user.suspension_reason,
            admin_warning=current_user.admin_warning,
            admin_warning_at=current_user.admin_warning_at,
            admin_warning_seen_at=current_user.admin_warning_seen_at,
            profile_color=eff["profile_color"],
            category_order=eff["category_order"],
            lastfm_username=current_user.lastfm_username,
            preferred_language=getattr(current_user, 'preferred_language', 'es') or 'es',
            is_private=bool(getattr(current_user, 'is_private', False)),
            blur_unwatched_episodes=eff["blur_unwatched_episodes"],
            blur_unread_comics=eff["blur_unread_comics"],
            notify_releases=bool(getattr(current_user, 'notify_releases', True)),
            followers_count=followers_count,
            following_count=following_count,
            is_following=False,
            follow_request_pending=False,
            is_private_locked=False,
            created_lists=created_lists,
            saved_lists=saved_lists,
            completed_guides=completed_guides,
        )

    return await run_in_threadpool(_build_dashboard)


@router.post("/me/claim-pathd-gift")
def claim_pathd_easter_egg_gift(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    from app.models.review import MediaReview

    if getattr(current_user, "claimed_easter_egg_premium", False):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ya canjeaste tu mes de regalo de Pathd Premium."
        )

    if check_user_is_pro(current_user) or current_user.is_admin or current_user.is_vip:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ya tienes Pathd Premium activo."
        )

    review = db.query(MediaReview).filter(
        MediaReview.user_id == current_user.id,
        MediaReview.item_type == "app",
        MediaReview.external_id == "pathd",
        MediaReview.parent_id.is_(None),
        MediaReview.is_deleted == False,
        MediaReview.rating.isnot(None),
        MediaReview.rating > 2.5
    ).first()

    if not review:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Califica Pathd con más de 2.5 estrellas para canjear el regalo."
        )

    now = datetime.now(timezone.utc)
    current_user.pro_expires_at = now + timedelta(days=30)
    current_user.is_pro = True
    current_user.is_pro_cancelled = False
    current_user.plan_tier = "premium"
    current_user.claimed_easter_egg_premium = True
    db.commit()
    db.refresh(current_user)

    return {
        "message": "¡1 mes de regalo de Pathd Premium activado!",
        "pro_expires_at": current_user.pro_expires_at,
        "plan_tier": current_user.plan_tier,
        "is_pro": True,
        "claimed_easter_egg_premium": True,
    }



@router.post("/me/lastfm/connect")
def connect_lastfm(
    token: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if LastFMService.DISABLED:
        raise HTTPException(status_code=503, detail="Music integration is currently disabled")
    session_data = LastFMService.get_session(token)
    if not session_data:
        raise HTTPException(status_code=400, detail="Failed to connect to Last.fm")
        
    current_user.lastfm_username = session_data["name"]
    current_user.lastfm_session_key = session_data["key"]
    db.commit()

    from app.services.activity_service import ActivityService
    ActivityService.record_activity(
        db=db,
        user_id=current_user.id,
        activity_type="lastfm_connected",
        details=session_data["name"]
    )

    return {"message": "Last.fm connected successfully", "username": session_data["name"]}

@router.delete("/me/lastfm/disconnect")
def disconnect_lastfm(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    current_user.lastfm_username = None
    current_user.lastfm_session_key = None
    db.commit()

    from app.services.activity_service import ActivityService
    ActivityService.delete_activity(
        db=db,
        user_id=current_user.id,
        activity_type="lastfm_connected"
    )

    return {"message": "Last.fm disconnected successfully"}

@router.get("/me/music/now-playing")
def get_now_playing(current_user: User = Depends(get_current_user)):
    if not current_user.lastfm_username:
        return None
    return LastFMService.get_now_playing(current_user.lastfm_username)

@router.get("/me/music/top-albums")
def get_top_albums(period: str = "7day", current_user: User = Depends(get_current_user)):
    if not current_user.lastfm_username:
        return []
    return LastFMService.get_top_albums(current_user.lastfm_username, period=period)

@router.get("/me/music/top-artists")
def get_top_artists(period: str = "7day", current_user: User = Depends(get_current_user)):
    if not current_user.lastfm_username:
        return []
    return LastFMService.get_top_artists(current_user.lastfm_username, period=period)

@router.get("/me/music/top-tracks")
def get_top_tracks(period: str = "7day", current_user: User = Depends(get_current_user)):
    if not current_user.lastfm_username:
        return []
    return LastFMService.get_top_tracks(current_user.lastfm_username, period=period)

def _can_view_private_profile(db: Session, target_user: User, viewer: Optional[User]) -> bool:
    if not getattr(target_user, "is_private", False):
        return True
    if viewer is not None and (viewer.id == target_user.id or bool(getattr(viewer, "is_admin", False))):
        return True
    if viewer is None:
        return False
    return (
        db.query(Follow)
        .filter(
            Follow.follower_id == viewer.id,
            Follow.followed_id == target_user.id,
        )
        .first()
        is not None
    )

@router.get("/{user_identifier}/music/now-playing")
def get_user_now_playing(
    user_identifier: str,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    if user_identifier.isdigit():
        user = db.query(User).filter(User.id == int(user_identifier)).first()
    else:
        user = db.query(User).filter(func.lower(User.username) == user_identifier.lower()).first()
    if not user or not user.lastfm_username or not _can_view_private_profile(db, user, current_user):
        return None
    return LastFMService.get_now_playing(user.lastfm_username)

@router.get("/{user_identifier}/music/top-albums")
def get_user_top_albums(
    user_identifier: str,
    period: str = "7day",
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    if user_identifier.isdigit():
        user = db.query(User).filter(User.id == int(user_identifier)).first()
    else:
        user = db.query(User).filter(func.lower(User.username) == user_identifier.lower()).first()
    if not user or not user.lastfm_username or not _can_view_private_profile(db, user, current_user):
        return []
    return LastFMService.get_top_albums(user.lastfm_username, period=period)

@router.get("/{user_identifier}/music/top-artists")
def get_user_top_artists(
    user_identifier: str,
    period: str = "7day",
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    if user_identifier.isdigit():
        user = db.query(User).filter(User.id == int(user_identifier)).first()
    else:
        user = db.query(User).filter(func.lower(User.username) == user_identifier.lower()).first()
    if not user or not user.lastfm_username or not _can_view_private_profile(db, user, current_user):
        return []
    return LastFMService.get_top_artists(user.lastfm_username, period=period)

@router.get("/{user_identifier}/music/top-tracks")
def get_user_top_tracks(
    user_identifier: str,
    period: str = "7day",
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    if user_identifier.isdigit():
        user = db.query(User).filter(User.id == int(user_identifier)).first()
    else:
        user = db.query(User).filter(func.lower(User.username) == user_identifier.lower()).first()
    if not user or not user.lastfm_username or not _can_view_private_profile(db, user, current_user):
        return []
    return LastFMService.get_top_tracks(user.lastfm_username, period=period)

@router.get("/music/details")
def get_music_item_details(
    type: str = Query(..., description="Type of music item: 'artist', 'album', or 'track'"),
    artist: str = Query(..., description="Artist name"),
    name: Optional[str] = Query("", description="Album or track name (required for album/track)"),
    period: str = Query("7day", description="Ranking period: '7day', '1month', or 'overall'"),
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    clean_type = type.strip().lower()
    clean_artist = artist.strip()
    clean_name = (name or "").strip()
    clean_period = period if period in {"7day", "1month", "overall"} else "7day"
    if LastFMService.DISABLED:
        raise HTTPException(status_code=503, detail="Music integration is currently disabled")

    # 1. Fetch item metadata
    details = None
    if clean_type == "artist":
        details = LastFMService.get_artist_details(clean_artist)
    elif clean_type == "album":
        details = LastFMService.get_album_details(clean_artist, clean_name)
    elif clean_type == "track":
        details = LastFMService.get_track_details(clean_artist, clean_name)

    if not details:
        # Construct fallback structure if Last.fm had network issue
        details = {
            "type": clean_type,
            "name": clean_name or clean_artist,
            "artist": clean_artist,
            "image": "",
            "bio": "",
            "tags": [],
            "listeners": "0",
            "playcount": "0"
        }

    # 2. Compute or retrieve cached Pathd community listeners rankings for all 3 periods ('7day', '1month', 'overall')
    periods = ["7day", "1month", "overall"]
    artist_norm = clean_artist.lower()
    item_norm = clean_name.lower()
    rank_cache_key = f"{clean_type}_{artist_norm}_{item_norm}"

    now_ts = time.time()
    period_entries_by_period = {}

    if rank_cache_key in _cache_music_rankings:
        cache_ts, cached_entries = _cache_music_rankings[rank_cache_key]
        if now_ts - cache_ts < RANKINGS_CACHE_TTL:
            period_entries_by_period = cached_entries

    if not period_entries_by_period:
        users_with_lastfm = db.query(User).filter(
            User.lastfm_username.isnot(None),
            User.lastfm_username != "",
            User.is_suspended == False
        ).all()

        import concurrent.futures

        def fetch_all_user_data(u: User):
            user_counts = {}
            for p in periods:
                cnt = 0
                if p == "overall":
                    cnt = LastFMService.get_user_item_playcount(u.lastfm_username, clean_type, clean_artist, clean_name)
                else:
                    if clean_type == "artist":
                        top_items = LastFMService.get_top_artists(u.lastfm_username, period=p, limit=50, enrich_images=False)
                        for item in top_items:
                            if item.get("name", "").strip().lower() == artist_norm:
                                cnt = int(item.get("playcount") or 0)
                                break
                    elif clean_type == "album":
                        top_items = LastFMService.get_top_albums(u.lastfm_username, period=p, limit=50, enrich_images=False)
                        for item in top_items:
                            if item.get("name", "").strip().lower() == item_norm and (not artist_norm or item.get("artist", "").strip().lower() == artist_norm):
                                cnt = int(item.get("playcount") or 0)
                                break
                    elif clean_type == "track":
                        top_items = LastFMService.get_top_tracks(u.lastfm_username, period=p, limit=50, enrich_images=False)
                        for item in top_items:
                            if item.get("name", "").strip().lower() == item_norm and (not artist_norm or item.get("artist", "").strip().lower() == artist_norm):
                                cnt = int(item.get("playcount") or 0)
                                break
                user_counts[p] = cnt
            return (u, user_counts)

        user_data_list = []
        if users_with_lastfm:
            with concurrent.futures.ThreadPoolExecutor(max_workers=10) as executor:
                user_data_list = list(executor.map(fetch_all_user_data, users_with_lastfm))

        for p in periods:
            period_entries = []
            for u, counts in user_data_list:
                cnt = counts.get(p, 0)
                if cnt > 0:
                    period_entries.append({
                        "user_id": u.id,
                        "username": u.username,
                        "photo_url": u.photo_url,
                        "profile_color": u.profile_color,
                        "is_pro": check_user_is_pro(u),
                        "is_vip": bool(u.is_vip),
                        "playcount": cnt
                    })

            # Sort descending by playcount
            period_entries.sort(key=lambda x: x["playcount"], reverse=True)
            for idx, entry in enumerate(period_entries):
                entry["rank"] = idx + 1
            period_entries_by_period[p] = period_entries

        _cache_music_rankings[rank_cache_key] = (now_ts, period_entries_by_period)

    rankings_by_period = {}
    for p in periods:
        period_entries = period_entries_by_period.get(p, [])
        top_10 = period_entries[:10]

        current_user_rank_entry = None
        if current_user and current_user.lastfm_username:
            user_in_full = next((e for e in period_entries if e["user_id"] == current_user.id), None)
            if user_in_full:
                if user_in_full["rank"] > 10:
                    current_user_rank_entry = user_in_full
            else:
                current_user_rank_entry = {
                    "user_id": current_user.id,
                    "username": current_user.username,
                    "photo_url": current_user.photo_url,
                    "profile_color": current_user.profile_color,
                    "is_pro": check_user_is_pro(current_user),
                    "is_vip": bool(current_user.is_vip),
                    "playcount": 0,
                    "rank": None
                }

        rankings_by_period[p] = {
            "ranking": top_10,
            "total_listeners": len(period_entries),
            "current_user_rank": current_user_rank_entry
        }

    default_period_data = rankings_by_period.get(clean_period, rankings_by_period["7day"])

    return {
        "details": details,
        "ranking": default_period_data["ranking"],
        "total_listeners": default_period_data["total_listeners"],
        "current_user_rank": default_period_data["current_user_rank"],
        "rankings": rankings_by_period
    }

@router.get("/me/up-next", response_model=UpNextResponse)
def get_user_up_next(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    from app.services.guide_translation import get_request_lang, get_translated_guide_fields, translate_guide_string
    req_lang = get_request_lang(request)
    accept_lang = request.headers.get("Accept-Language", "es")
    parts = accept_lang.split("-")
    client_lang = parts[0].lower() if parts else "es"
    client_country = parts[1].upper() if len(parts) > 1 else ("ES" if client_lang == "es" and "es-es" in accept_lang.lower() else "AR")

    # Fetch all published reading lists associated with the user (both created and saved, excluding unpublished drafts)
    all_user_lists = db.query(ReadingList).filter(
        ReadingList.visibility != VisibilityEnum.DRAFT,
        (
            (ReadingList.creator_id == current_user.id) |
            ReadingList.id.in_(db.query(SavedList.list_id).filter(SavedList.user_id == current_user.id))
        )
    ).all()
    
    # Get IDs of lists linked to user library items (personal trackers)
    personal_tracker_ids = {
        item.tracking_list_id for item in 
        db.query(UserLibraryItem).filter(
            UserLibraryItem.user_id == current_user.id,
            UserLibraryItem.tracking_list_id.isnot(None)
        ).all()
    }
    
    # Fetch active additions for the current user for all lists
    user_additions = db.query(ListAddition).filter(
        ListAddition.user_id == current_user.id
    ).all()
    adopted_additions = db.query(ListAddition).join(
        UserAdoptedAddition, UserAdoptedAddition.addition_id == ListAddition.id
    ).filter(
        UserAdoptedAddition.user_id == current_user.id,
        or_(ListAddition.visibility != "private", ListAddition.user_id == current_user.id),
    ).all()
    all_active_additions = list(set(user_additions + adopted_additions))
    
    additions_by_list = {}
    for add in all_active_additions:
        additions_by_list.setdefault(add.list_id, []).append(add)
    
    guides_up_next = []
    personal_up_next = []
    
    # Pre-fetch completed and skipped item ids for the user
    all_user_progress_rows = db.query(
        ItemProgress.list_item_id,
        ItemProgress.addition_item_id,
        ItemProgress.external_id,
        ItemProgress.is_completed,
        ItemProgress.is_skipped
    ).filter(
        ItemProgress.user_id == current_user.id,
        (ItemProgress.is_completed == True) | (ItemProgress.is_skipped == True)
    ).all()

    completed_item_ids = set()
    skipped_item_ids = set()
    completed_addition_ids = set()
    skipped_addition_ids = set()
    completed_or_skipped_external_ids = set()
    for lid, aid, eid, is_comp, is_skip in all_user_progress_rows:
        if lid is not None:
            if is_comp:
                completed_item_ids.add(lid)
            elif is_skip:
                skipped_item_ids.add(lid)
        if aid is not None:
            if is_comp:
                completed_addition_ids.add(aid)
            elif is_skip:
                skipped_addition_ids.add(aid)
        if eid is not None:
            completed_or_skipped_external_ids.add(eid)

    completed_or_skipped_item_ids = completed_item_ids | skipped_item_ids
    completed_or_skipped_addition_ids = completed_addition_ids | skipped_addition_ids
    
    for rlist in all_user_lists:
        addition_items = []
        for add in additions_by_list.get(rlist.id, []):
            addition_items.extend(add.items)
        addition_items.sort(key=lambda x: x.order_index)
        
        sec_desc = rlist.section_descriptions if isinstance(rlist.section_descriptions, dict) else {}
        flow = sec_desc.get("flow", [])
        flow_importance_by_id = {}
        flow_location_by_id = {}
        flow_episode_config_by_id = {}
        
        def _clean_title(val):
            if isinstance(val, str):
                cleaned = val.strip()
                return cleaned or None
            return None

        def _extract_ep_cfg(it_dict):
            cfg = {}
            if it_dict.get("include_extras"):
                cfg["include_extras"] = True
            if isinstance(it_dict.get("excluded_seasons"), list) and len(it_dict["excluded_seasons"]) > 0:
                cfg["excluded_seasons"] = it_dict["excluded_seasons"]
            if isinstance(it_dict.get("excluded_episode_ids"), list) and len(it_dict["excluded_episode_ids"]) > 0:
                cfg["excluded_episode_ids"] = it_dict["excluded_episode_ids"]
            if isinstance(it_dict.get("book_chapters"), list) and len(it_dict["book_chapters"]) > 0:
                cfg["book_chapters"] = it_dict["book_chapters"]
            if it_dict.get("completes_book"):
                cfg["completes_book"] = True
            return cfg or None

        def extract_flow_item_ids(elements, parent_rank=None, inherited_section=None, inherited_block=None):
            ids = []
            if not elements:
                return ids
            current_section = inherited_section
            for el in elements:
                if not isinstance(el, dict):
                    continue
                el_rank = el.get("importance_rank") if el.get("importance_rank") is not None else parent_rank
                el_type = el.get("type")
                if el_type == "section":
                    sec_title = _clean_title(el.get("title"))
                    current_section = sec_title
                    if el.get("blocks"):
                        ids.extend(extract_flow_item_ids(el.get("blocks", []), el_rank, inherited_section=sec_title))
                elif el_type == "block":
                    blk_title = _clean_title(el.get("title"))
                    for it in el.get("items", []):
                        if isinstance(it, dict) and "id" in it:
                            ids.append(it["id"])
                            flow_location_by_id[it["id"]] = (current_section, blk_title, None)
                            ep_cfg = _extract_ep_cfg(it)
                            if ep_cfg:
                                flow_episode_config_by_id[it["id"]] = ep_cfg
                            if it.get("importance_rank") is not None:
                                flow_importance_by_id[it["id"]] = it["importance_rank"]
                            elif el_rank is not None:
                                flow_importance_by_id[it["id"]] = el_rank
                    ids.extend(extract_flow_item_ids(el.get("subblocks", []), el_rank, inherited_section=current_section, inherited_block=blk_title))
                elif el_type == "subblock":
                    sub_title = _clean_title(el.get("title"))
                    for it in el.get("items", []):
                        if isinstance(it, dict) and "id" in it:
                            ids.append(it["id"])
                            flow_location_by_id[it["id"]] = (current_section, inherited_block, sub_title)
                            ep_cfg = _extract_ep_cfg(it)
                            if ep_cfg:
                                flow_episode_config_by_id[it["id"]] = ep_cfg
                            if it.get("importance_rank") is not None:
                                flow_importance_by_id[it["id"]] = it["importance_rank"]
                            elif el_rank is not None:
                                flow_importance_by_id[it["id"]] = el_rank
                    for it in el.get("after_items", []):
                        if isinstance(it, dict) and "id" in it:
                            ids.append(it["id"])
                            flow_location_by_id[it["id"]] = (current_section, inherited_block, None)
                            ep_cfg = _extract_ep_cfg(it)
                            if ep_cfg:
                                flow_episode_config_by_id[it["id"]] = ep_cfg
                            if it.get("importance_rank") is not None:
                                flow_importance_by_id[it["id"]] = it["importance_rank"]
                            elif parent_rank is not None:
                                flow_importance_by_id[it["id"]] = parent_rank
            return ids
            
        flow_item_ids = extract_flow_item_ids(flow)
        
        base_items_dict = {item.id: item for item in rlist.items}
        ordered_base_items = []
        for item_id in flow_item_ids:
            if item_id in base_items_dict:
                ordered_base_items.append(base_items_dict.pop(item_id))
        
        # Append any remaining items (if flow is out of sync or for personal lists)
        if not flow_item_ids:
            ordered_base_items.extend(sorted(base_items_dict.values(), key=lambda x: x.order_index))
        
        merged_items = []
        for item in ordered_base_items:
            merged_items.append((item.id, item, False, None, None))
            
        for ai in addition_items:
            inserted = False
            if ai.after_item_id:
                for index, (base_id, base_item, is_addition, _, _) in enumerate(merged_items):
                    if not is_addition and base_id == ai.after_item_id:
                        insert_idx = index + 1
                        while insert_idx < len(merged_items) and merged_items[insert_idx][2]:
                            insert_idx += 1
                        merged_items.insert(insert_idx, (ai.id, ai, True, ai.addition_id, ai.id))
                        inserted = True
                        break
            if not inserted:
                merged_items.append((ai.id, ai, True, ai.addition_id, ai.id))
                
        is_personal_tracker = rlist.id in personal_tracker_ids or (rlist.title and rlist.title.startswith("Tracker: "))

        # Compute full guide progress counts & collect up to 10 uncompleted items
        total_items_count = len(merged_items)
        completed_items_count = 0
        skipped_items_count = 0
        uncompleted_queue = []
        for item_id, item, is_addition, add_id, add_item_id in merged_items:
            is_comp = False
            is_skip = False
            if is_addition:
                if item_id in completed_addition_ids:
                    is_comp = True
                elif item_id in skipped_addition_ids:
                    is_skip = True
            else:
                if item_id in completed_item_ids:
                    is_comp = True
                elif item_id in skipped_item_ids:
                    is_skip = True
                    
            if is_personal_tracker and not is_comp and not is_skip and item.external_id and item.external_id in completed_or_skipped_external_ids:
                is_comp = True

            if is_comp:
                completed_items_count += 1
            elif is_skip:
                skipped_items_count += 1
            elif len(uncompleted_queue) < 10:
                uncompleted_queue.append((item, is_addition, add_id, add_item_id))

        effective_total_count = max(0, total_items_count - skipped_items_count)
        guide_progress_pct = round((completed_items_count / effective_total_count) * 100) if effective_total_count > 0 else 0
        creator_is_pro = check_user_is_pro(rlist.creator) if rlist.creator else False
        guide_accent_color = sec_desc.get("accent_color") if (creator_is_pro and not is_personal_tracker) else None

        def resolve_importance(it_obj, is_add_flag):
            if not is_add_flag:
                flow_imp = flow_importance_by_id.get(it_obj.id)
                if flow_imp is not None:
                    return flow_imp
            raw_imp = getattr(it_obj, "importance_rank", None)
            if raw_imp is not None:
                return raw_imp
            return None

        def resolve_location(it_obj, is_add_flag):
            if not is_add_flag:
                loc = flow_location_by_id.get(it_obj.id)
                if loc:
                    return loc
            else:
                after_id = getattr(it_obj, "after_item_id", None)
                if after_id and after_id in flow_location_by_id:
                    return flow_location_by_id[after_id]
            fallback_sec = _clean_title(getattr(it_obj, "section", None))
            return (fallback_sec, None, None)

        tr_list_title = rlist.title if is_personal_tracker else (get_translated_guide_fields(rlist, req_lang)[0] or rlist.title)
                
        first_uncompleted = uncompleted_queue[0] if uncompleted_queue else None
        if first_uncompleted:
            item, is_addition, add_id, add_item_id = first_uncompleted
            next_items_payload = []
            for (nxt_item, nxt_is_add, nxt_add_id, nxt_add_item_id) in uncompleted_queue[1:]:
                nxt_sec_title, nxt_blk_title, nxt_sub_title = resolve_location(nxt_item, nxt_is_add)
                next_items_payload.append({
                    "item_id": nxt_item.id,
                    "list_id": rlist.id,
                    "list_title": tr_list_title,
                    "order_index": nxt_item.order_index,
                    "item_type": nxt_item.item_type,
                    "external_id": nxt_item.external_id,
                    "title": nxt_item.title,
                    "image_url": nxt_item.image_url,
                    "custom_notes": getattr(nxt_item, "custom_notes", None),
                    "section": getattr(nxt_item, "section", None),
                    "section_title": translate_guide_string(rlist, nxt_sec_title, req_lang) if not is_personal_tracker else nxt_sec_title,
                    "block_title": translate_guide_string(rlist, nxt_blk_title, req_lang) if not is_personal_tracker else nxt_blk_title,
                    "subblock_title": translate_guide_string(rlist, nxt_sub_title, req_lang) if not is_personal_tracker else nxt_sub_title,
                    "is_addition": nxt_is_add,
                    "addition_id": nxt_add_id,
                    "addition_item_id": nxt_add_item_id,
                    "importance_rank": resolve_importance(nxt_item, nxt_is_add),
                    "episode_config": None if nxt_is_add else flow_episode_config_by_id.get(nxt_item.id),
                })
            item_title_val = item.title
            list_title_val = tr_list_title
            
            # Localize series title if applicable
            if item.item_type == 'series' or (item.external_id and (item.external_id.startswith('tvm_') or item.external_id.startswith('tvm-ep-'))):
                clean_show_id = None
                if item.external_id:
                    if item.external_id.startswith('tvm_'):
                        clean_show_id = item.external_id.replace('tvm_', '')
                    elif item.external_id.startswith('tvm-ep-'):
                        pass # handled if needed
                if clean_show_id and clean_show_id.isdigit():
                    loc_name = TVMazeService.get_localized_title(int(clean_show_id), item.title or '', lang=client_lang, country_code=client_country)
                    if loc_name:
                        item_title_val = loc_name
            
            # Also check if it is a personal tracker list whose title starts with "Tracker: " or similar
            if list_title_val and list_title_val.startswith("Tracker: "):
                # If the item or tracker corresponds to a series, localize list title too
                if item.item_type == 'series' and item_title_val:
                    list_title_val = f"Tracker: {item_title_val}"

            item_sec_title, item_blk_title, item_sub_title = resolve_location(item, is_addition)
            up_next_item = UpNextItemResponse(
                item_id=item.id,
                list_id=rlist.id,
                list_title=list_title_val,
                order_index=item.order_index,
                item_type=item.item_type,
                external_id=item.external_id,
                title=item_title_val,
                image_url=item.image_url,
                custom_notes=item.custom_notes,
                section=item.section,
                section_title=translate_guide_string(rlist, item_sec_title, req_lang) if not is_personal_tracker else item_sec_title,
                block_title=translate_guide_string(rlist, item_blk_title, req_lang) if not is_personal_tracker else item_blk_title,
                subblock_title=translate_guide_string(rlist, item_sub_title, req_lang) if not is_personal_tracker else item_sub_title,
                is_addition=is_addition,
                addition_id=add_id,
                addition_item_id=add_item_id,
                importance_rank=resolve_importance(item, is_addition),
                episode_config=None if is_addition else flow_episode_config_by_id.get(item.id),
                accent_color=guide_accent_color,
                completed_count=completed_items_count,
                skipped_count=skipped_items_count,
                total_count=total_items_count,
                progress_percentage=float(guide_progress_pct),
                next_items=next_items_payload
            )
            
            if rlist.id in personal_tracker_ids or (rlist.title and rlist.title.startswith("Tracker: ")):
                personal_up_next.append(up_next_item)
            else:
                guides_up_next.append(up_next_item)
                
    return UpNextResponse(
        guides=guides_up_next,
        personal=personal_up_next
    )

@router.get("/search", response_model=List[UserResponse])
def search_users(
    q: str = Query(..., min_length=1, description="Username search query"),
    skip: int = 0,
    limit: int = 20,
    db: Session = Depends(get_db)
):
    search_pattern = f"%{q.strip()}%"
    users = db.query(User).filter(
        User.username.ilike(search_pattern)
    ).offset(skip).limit(limit).all()
    return users


class BatchUserColorsRequest(BaseModel):
    usernames: List[str]

@router.post("/colors")
def get_users_colors(
    req: BatchUserColorsRequest,
    db: Session = Depends(get_db)
):
    clean_usernames = [u.strip().lower() for u in req.usernames if u and u.strip()]
    if not clean_usernames:
        return {}

    # Query matching users
    from sqlalchemy import func
    users = db.query(User).filter(func.lower(User.username).in_(clean_usernames[:100])).all()

    result = {}
    for u in users:
        is_pro = check_user_is_pro(u)
        color = u.profile_color if (get_effective_plan_tier(u) == "premium" and u.profile_color) else None
        result[u.username.lower()] = {
            "username": u.username,
            "profile_color": color,
            "is_pro": is_pro
        }
    return result


@router.put("/me/username", response_model=UserResponse)
def update_username(
    req: UsernameUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    from sqlalchemy import func
    import re
    
    clean_username = req.username.strip()
    if len(clean_username) < 3 or len(clean_username) > 30:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Username must be between 3 and 30 characters"
        )
    if not re.match(r'^[a-zA-Z0-9_]+$', clean_username):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Username can only contain letters, numbers and underscores"
        )

    # Check if username is already taken (case-insensitive)
    existing = db.query(User).filter(func.lower(User.username) == clean_username.lower()).first()
    if existing:
        if existing.id == current_user.id:
            # Case update for same user (e.g. from myuser to MyUser)
            current_user.username = clean_username
            db.commit()
            db.refresh(current_user)
            return current_user
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Username already taken"
        )
        
    old_username = (current_user.username or "").strip()
    current_user.username = clean_username

    if old_username and old_username.lower() != clean_username.lower():
        try:
            import re as _re
            from app.models.social import Comment, ActivityComment
            from app.models.review import MediaReview
            from app.models.addition import AdditionComment

            mention_pattern = _re.compile(
                rf"(?i)(^|[^a-zA-Z0-9_\-.])@{_re.escape(old_username)}(?![a-zA-Z0-9_\-.])"
            )
            for model in (Comment, ActivityComment, MediaReview, AdditionComment):
                rows = db.query(model).filter(model.content.ilike(f"%@{old_username}%")).all()
                for row in rows:
                    if row.content:
                        updated = mention_pattern.sub(rf"\1@{clean_username}", row.content)
                        if updated != row.content:
                            row.content = updated
        except Exception as exc:
            logger.warning("Failed updating @mentions from %s to %s: %s", old_username, clean_username, exc)

    db.commit()
    db.refresh(current_user)

    from app.services.activity_service import ActivityService
    ActivityService.record_activity(
        db=db,
        user_id=current_user.id,
        activity_type="username_changed",
        details=clean_username
    )

    return current_user


def trim_downgraded_user_favorites(db: Session, user_id: int):
    # Retain user favorites in database without deleting so they restore when re-subscribing
    pass

                
class AvatarUpdateRequest(BaseModel):
    photo_url: str | None = None
    photo_position: str | None = None

def _filter_blocked_artwork(db: Session, results: list, text_keys: tuple[str, ...]) -> list:
    from app.models.social import BlockedMediaItem, BlockedFranchise
    try:
        blocked_items = db.query(BlockedMediaItem).all()
        blocked_franchises = db.query(BlockedFranchise).all()
    except Exception:
        return results

    blocked_ext_ids = {str(b.external_id).strip().lower() for b in blocked_items if b.external_id}
    blocked_titles = {str(b.title).strip().lower() for b in blocked_items if b.title and len(str(b.title).strip()) >= 3}
    blocked_names = {str(f.name).strip().lower() for f in blocked_franchises if f.name and len(str(f.name).strip()) >= 3}
    blocked_keywords = blocked_titles | blocked_names

    if not blocked_ext_ids and not blocked_keywords:
        return results

    filtered = []
    for item in results:
        get_val = (lambda k: item.get(k)) if isinstance(item, dict) else (lambda k: getattr(item, k, None))
        ext_id = str(get_val("external_id") or get_val("id") or "").strip().lower()
        if ext_id and ext_id in blocked_ext_ids:
            continue
        is_blocked = False
        for key in text_keys:
            val = str(get_val(key) or "").strip().lower()
            if not val:
                continue
            if any(kw in val for kw in blocked_keywords):
                is_blocked = True
                break
        if not is_blocked:
            filtered.append(item)
    return filtered


@router.get("/characters/search")
def search_characters(
    query: str = Query("", description="Search term for character name"),
    category: str | None = Query(None, description="Category filter (e.g. 'comic')"),
    offset: int = Query(0, description="Offset for pagination"),
    limit: int = Query(4, description="Number of items to fetch"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    from app.core.sfw_filter import is_safe_text
    if not is_safe_text(query):
        return []
    from app.services.characters import CharacterService

    if category and category.lower() == "comic" and offset > 0:
        results = [r.to_dict() for r in CharacterService._search_metron(query, offset=offset, limit=limit)]
    else:
        results = CharacterService.search_all(query)

    clean_results = []
    for c in results:
        name = c.get("name") if isinstance(c, dict) else getattr(c, "name", "")
        if is_safe_text(name):
            clean_results.append(c)
    return _filter_blocked_artwork(db, clean_results, ("name", "source", "media_title", "series"))

@router.put("/me/avatar", response_model=UserResponse)
def update_avatar(
    req: AvatarUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    url_changed = req.photo_url != current_user.photo_url
    current_user.photo_url = req.photo_url
    if not req.photo_url:
        current_user.photo_position = None
    elif req.photo_position is not None:
        current_user.photo_position = req.photo_position[:50]
    elif url_changed:
        current_user.photo_position = "50% 50%"
    db.commit()
    db.refresh(current_user)

    if req.photo_url and url_changed:
        from app.services.activity_service import ActivityService
        ActivityService.record_activity(
            db=db,
            user_id=current_user.id,
            activity_type="avatar_changed",
            image_url=req.photo_url,
            details="avatar_changed"
        )

    return current_user


class BannerUpdateRequest(BaseModel):
    banner_url: str | None = None

@router.get("/banners/search")
def search_banners(
    query: str = Query("", description="Search term for banner wallpaper"),
    type: str = Query("banner", description="Target type: 'banner' or 'background'"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    from app.core.sfw_filter import is_safe_text
    if not is_safe_text(query):
        return []
    from app.services.banners import BannerService
    results = BannerService.search_all(query, target_type=type)
    clean_results = []
    for b in results:
        title = b.get("title") if isinstance(b, dict) else getattr(b, "title", "")
        if is_safe_text(title):
            clean_results.append(b)
    return _filter_blocked_artwork(db, clean_results, ("title", "name", "source", "media_title"))


class UserReportRequest(BaseModel):
    reason: str
    details: str | None = None


@router.post("/{user_id}/report")
def report_user_profile(
    user_id: int,
    req: UserReportRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    from app.models.social import UserReport
    if user_id == current_user.id:
        raise HTTPException(status_code=400, detail="No puedes reportar tu propio perfil")
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")

    clean_reason = (req.reason or "").strip()[:200]
    if not clean_reason:
        raise HTTPException(status_code=400, detail="Debes indicar un motivo")

    existing = db.query(UserReport).filter(
        UserReport.reporter_id == current_user.id,
        UserReport.reported_user_id == user_id,
    ).first()
    if existing:
        existing.reason = clean_reason
        existing.details = (req.details or "").strip()[:500] or None
        db.commit()
        return {"status": "ok", "updated": True}

    report = UserReport(
        reporter_id=current_user.id,
        reported_user_id=user_id,
        reason=clean_reason,
        details=(req.details or "").strip()[:500] or None,
    )
    db.add(report)
    db.commit()
    return {"status": "ok", "created": True}

class BannerUpdateRequest(BaseModel):
    banner_url: str | None = None
    banner_category: str | None = None
    banner_position: str | None = None

@router.put("/me/banner", response_model=UserResponse)
def update_banner(
    req: BannerUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if not (current_user.is_pro or current_user.is_admin):
        raise HTTPException(status_code=403, detail="Setting a custom profile banner is a Pro feature")
    url_changed = req.banner_url != current_user.banner_url
    current_user.banner_url = req.banner_url
    if req.banner_category is not None or not req.banner_url:
        current_user.banner_category = req.banner_category if req.banner_url else None
    if not req.banner_url:
        current_user.banner_position = None
    elif req.banner_position is not None:
        current_user.banner_position = req.banner_position[:50]
    elif url_changed:
        current_user.banner_position = "50% 50%"
    db.commit()
    db.refresh(current_user)

    if req.banner_url and url_changed:
        from app.services.activity_service import ActivityService
        ActivityService.record_activity(
            db=db,
            user_id=current_user.id,
            activity_type="banner_changed",
            image_url=req.banner_url,
            details="banner_changed"
        )

    return current_user


class BackgroundUpdateRequest(BaseModel):
    background_url: str | None = None
    background_category: str | None = None
    background_position: str | None = None

@router.put("/me/background", response_model=UserResponse)
def update_background(
    req: BackgroundUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if not (current_user.is_pro or current_user.is_admin):
        raise HTTPException(status_code=403, detail="Setting a custom profile background is a Pro feature")
    url_changed = req.background_url != current_user.background_url
    current_user.background_url = req.background_url
    if req.background_category is not None or not req.background_url:
        current_user.background_category = req.background_category if req.background_url else None
    if not req.background_url:
        current_user.background_position = None
    elif req.background_position is not None:
        current_user.background_position = req.background_position[:50]
    elif url_changed:
        current_user.background_position = "50% 50%"
    db.commit()
    db.refresh(current_user)

    if req.background_url and url_changed:
        from app.services.activity_service import ActivityService
        ActivityService.record_activity(
            db=db,
            user_id=current_user.id,
            activity_type="background_changed",
            image_url=req.background_url,
            details="background_changed"
        )

    return current_user

class ColorUpdateRequest(BaseModel):
    profile_color: str | None = None

@router.put("/me/color", response_model=UserResponse)
def update_profile_color(
    req: ColorUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if not (current_user.is_pro or current_user.is_admin):
        raise HTTPException(status_code=403, detail="Setting a custom profile color is a Pro feature")
    current_user.profile_color = req.profile_color
    db.commit()
    db.refresh(current_user)
    return current_user

class CategoryOrderUpdateRequest(BaseModel):
    category_order: str | None = None

@router.put("/me/category-order", response_model=UserResponse)
def update_category_order(
    req: CategoryOrderUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if not (current_user.is_pro or current_user.is_admin or current_user.is_vip):
        raise HTTPException(status_code=403, detail="Customizing category order requires a paid pack or Premium.")
    current_user.category_order = req.category_order
    db.commit()
    db.refresh(current_user)
    return current_user



class UserSettingsUpdate(BaseModel):
    show_nsfw: bool | None = None
    is_pro: bool | None = None
    is_private: bool | None = None
    blur_unwatched_episodes: bool | None = None
    blur_unread_comics: bool | None = None
    notify_releases: bool | None = None

@router.put("/me", response_model=UserResponse)
def update_user_settings(
    req: UserSettingsUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if req.show_nsfw is not None:
        current_user.show_nsfw = req.show_nsfw
    
    if req.is_private is not None:
        current_user.is_private = req.is_private

    if req.notify_releases is not None:
        current_user.notify_releases = req.notify_releases

    if req.blur_unwatched_episodes is not None:
        if not check_user_is_pro(current_user):
            raise HTTPException(status_code=403, detail="This feature requires a Premium membership.")
        current_user.blur_unwatched_episodes = req.blur_unwatched_episodes

    if req.blur_unread_comics is not None:
        if not check_user_is_pro(current_user):
            raise HTTPException(status_code=403, detail="This feature requires a Premium membership.")
        current_user.blur_unread_comics = req.blur_unread_comics

    if req.is_pro is not None:
        was_pro = current_user.is_pro
        current_user.is_pro = req.is_pro
        if was_pro and not req.is_pro:
            current_user.blur_unwatched_episodes = False
            current_user.blur_unread_comics = False
            trim_downgraded_user_favorites(db, current_user.id)
        
    db.commit()
    db.refresh(current_user)
    return current_user

class PrivacyUpdateRequest(BaseModel):
    is_private: bool

@router.put("/me/privacy", response_model=UserResponse)
def update_user_privacy(
    req: PrivacyUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    current_user.is_private = req.is_private
    db.commit()
    db.refresh(current_user)
    return current_user

class LanguageUpdateRequest(BaseModel):
    language: str

@router.put("/me/language", response_model=UserResponse)
def update_user_language(
    req: LanguageUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    clean_lang = req.language.strip().lower()[:2]
    if clean_lang not in ("es", "en"):
        clean_lang = "es"
    current_user.preferred_language = clean_lang
    db.commit()
    db.refresh(current_user)
    return current_user



@router.put("/me/password")
def change_password(
    request: Request,
    response: Response,
    req: PasswordChangeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    from datetime import timedelta
    from app.core.config import settings
    from app.core.security import create_access_token
    from app.api.v1.auth import _create_user_session, _revoke_all_user_sessions, set_refresh_cookie

    if getattr(current_user, "has_password", True):
        if not req.current_password or not verify_password(req.current_password, current_user.hashed_password):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Incorrect current password"
            )
    else:
        # Google user setting a password for the first time
        current_user.has_password = True

    current_user.hashed_password = get_password_hash(req.new_password)
    # Revoke all existing sessions & access tokens across devices
    _revoke_all_user_sessions(db, current_user)
    # Keep current device signed in with a fresh session & access token
    new_rf = _create_user_session(db, current_user, request)
    db.commit()

    set_refresh_cookie(response, new_rf)
    access_token = create_access_token(
        subject=current_user.id,
        expires_delta=timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
        token_version=int(getattr(current_user, "token_version", 0) or 0),
    )
    return {
        "message": "Password updated successfully",
        "access_token": access_token,
        "token_type": "bearer",
    }

@router.post("/me/email/request")
@limiter.limit("5/minute")
def request_email_change(
    request: Request,
    req: EmailChangeRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    from datetime import datetime, timezone, timedelta
    from sqlalchemy import func
    from app.core.security import create_email_change_token, hash_token
    from app.services.email import EmailService

    if getattr(current_user, "has_password", True):
        if not req.current_password or not verify_password(req.current_password, current_user.hashed_password):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Incorrect current password"
            )

    new_email = req.new_email.strip().lower()
    if new_email == (current_user.email or "").strip().lower():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New email must be different from your current email"
        )

    existing = db.query(User).filter(
        func.lower(User.email) == new_email,
        User.id != current_user.id
    ).first()
    if existing:
        created_at = existing.created_at
        if created_at and created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=timezone.utc)
        is_stale_unverified = (
            not existing.is_verified
            and created_at
            and created_at < datetime.now(timezone.utc) - timedelta(hours=48)
        )
        if not is_stale_unverified:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Email already registered"
            )

    token = create_email_change_token(current_user.id, new_email)
    current_user.pending_email = new_email
    current_user.pending_email_token = hash_token(token)
    db.commit()

    lang = (request.headers.get("accept-language") or "es")[:2].lower()
    background_tasks.add_task(
        EmailService.send_email_change_verification,
        new_email,
        current_user.username,
        token,
        lang
    )
    return {"message": "Verification email sent to your new address.", "pending_email": new_email}

@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
def delete_account(
    current_user: User = Depends(get_current_user_allow_suspended),
    db: Session = Depends(get_db)
):

    from app.models.library import UserLibraryItem
    from app.models.consumption import ConsumptionHistory
    from app.models.activity import UserActivityLog
    from app.models.social import Follow, Comment, CommentVote, ListVote, ListReport, CommentReport
    from app.models.review import MediaReview, MediaReviewVote, MediaReviewReport
    from app.models.addition import ListAddition, UserAdoptedAddition, AdditionVote, AdditionComment
    from app.models.saved_list import SavedList
    from app.models.item_progress import ItemProgress
    from app.models.session import UserSession
    from app.models.push import PushSubscription

    user_id = current_user.id
    db.query(UserSession).filter(UserSession.user_id == user_id).delete(synchronize_session=False)
    db.query(PushSubscription).filter(PushSubscription.user_id == user_id).delete(synchronize_session=False)

    # 0. Cancel Dodo Payments subscription if active so user is never billed again
    if current_user.dodo_subscription_id:
        try:
            import asyncio
            from app.api.v1.payments import cancel_dodo_subscription_direct
            try:
                loop = asyncio.get_event_loop()
                if loop.is_running():
                    asyncio.create_task(cancel_dodo_subscription_direct(current_user.dodo_subscription_id))
                else:
                    loop.run_until_complete(cancel_dodo_subscription_direct(current_user.dodo_subscription_id))
            except Exception:
                pass
        except Exception:
            pass

    # 1. Delete comments and review votes/reports

    db.query(CommentVote).filter(CommentVote.user_id == user_id).delete()
    db.query(CommentReport).filter(CommentReport.user_id == user_id).delete()
    db.query(Comment).filter(Comment.user_id == user_id).delete()

    db.query(ListVote).filter(ListVote.user_id == user_id).delete()
    db.query(ListReport).filter(ListReport.user_id == user_id).delete()

    db.query(MediaReviewVote).filter(MediaReviewVote.user_id == user_id).delete()
    db.query(MediaReviewReport).filter(MediaReviewReport.user_id == user_id).delete()
    db.query(MediaReview).filter(MediaReview.user_id == user_id).delete()

    # 2. Additions and votes
    db.query(AdditionVote).filter(AdditionVote.user_id == user_id).delete()
    db.query(AdditionComment).filter(AdditionComment.user_id == user_id).delete()
    db.query(UserAdoptedAddition).filter(UserAdoptedAddition.user_id == user_id).delete()
    db.query(ListAddition).filter(ListAddition.user_id == user_id).delete()

    # 3. Follows, activities, progress, library and consumptions
    db.query(Follow).filter((Follow.follower_id == user_id) | (Follow.followed_id == user_id)).delete()
    db.query(UserActivityLog).filter(UserActivityLog.user_id == user_id).delete()
    db.query(ItemProgress).filter(ItemProgress.user_id == user_id).delete()
    db.query(UserLibraryItem).filter(UserLibraryItem.user_id == user_id).delete()
    db.query(ConsumptionHistory).filter(ConsumptionHistory.user_id == user_id).delete()
    db.query(SavedList).filter(SavedList.user_id == user_id).delete()

    # 4. Delete user (which cascades to owned reading lists)
    db.delete(current_user)
    db.commit()
    return None

@router.get("/profile/{user_identifier}", response_model=UserDashboardResponse)
def get_any_user_profile(
    request: Request,
    user_identifier: str,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    from app.services.guide_translation import get_request_lang
    req_lang = get_request_lang(request)
    user = None
    if user_identifier.isdigit():
        user = db.query(User).filter(User.id == int(user_identifier)).first()
    if not user:
        user = db.query(User).filter(User.username.ilike(user_identifier)).first()
        
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
        
    # Exclude tracking lists (personal series/episode trackers)
    tracker_list_ids_query = db.query(UserLibraryItem.tracking_list_id).filter(
        UserLibraryItem.user_id == user.id,
        UserLibraryItem.tracking_list_id.isnot(None)
    )
    
    is_pro = check_user_is_pro(user)
    raw_created_lists = db.query(ReadingList).filter(
        ReadingList.creator_id == user.id,
        ReadingList.visibility == VisibilityEnum.PUBLIC,
        ~ReadingList.id.in_(tracker_list_ids_query)
    ).order_by(ReadingList.created_at.asc()).all()

    saved_entries = db.query(SavedList).join(
        ReadingList, SavedList.list_id == ReadingList.id
    ).filter(
        SavedList.user_id == user.id,
        ReadingList.visibility == VisibilityEnum.PUBLIC
    ).order_by(SavedList.saved_at.asc()).all()

    from app.api.v1.lists import _compute_user_guide_full_stats_map, _compute_guide_ratings_map
    all_profile_rls = list(raw_created_lists) + [se.reading_list for se in saved_entries if se.reading_list]
    # Show the profile owner's progress on their profile Guides tab (not the viewer's own progress)
    owner_full_stats_map = _compute_user_guide_full_stats_map(db, user.id, all_profile_rls)
    owner_last_used_map = _compute_user_guides_last_used_map(db, user.id, all_profile_rls, saved_entries)
    ratings_map = _compute_guide_ratings_map(db, all_profile_rls)

    is_target_premium = (get_effective_plan_tier(user) == "premium")
    editable_created_ids = {rl.id for idx, rl in enumerate(raw_created_lists) if is_target_premium or idx < 2}

    created_lists = []
    for idx, rl in enumerate(raw_created_lists):
        f_stats = owner_full_stats_map.get(rl.id)
        created_lists.append(_enrich_reading_list_response(
            rl,
            can_edit=(rl.id in editable_created_ids),
            avg_rating_override=ratings_map.get(rl.id, (None, 0))[0],
            full_stats=f_stats,
            user_last_used_at=owner_last_used_map.get(rl.id),
            target_lang=req_lang,
        ))

    saved_lists = []
    completed_guides = []
    saved_count = 0
    for se in saved_entries:
        rl = se.reading_list
        if not rl:
            continue
        if not is_target_premium and saved_count >= 3:
            break
        is_own = (rl.creator_id == user.id)
        owner_stats = owner_full_stats_map.get(rl.id)
        saved_lists.append(_enrich_reading_list_response(
            rl,
            can_edit=(is_own and rl.id in editable_created_ids),
            avg_rating_override=ratings_map.get(rl.id, (None, 0))[0],
            full_stats=owner_stats,
            user_last_used_at=owner_last_used_map.get(rl.id),
            target_lang=req_lang,
        ))
        if owner_stats and owner_stats.get("is_completed"):
            completed_guides.append(_enrich_reading_list_response(
                rl,
                can_edit=(is_own and rl.id in editable_created_ids),
                avg_rating_override=ratings_map.get(rl.id, (None, 0))[0],
                full_stats=owner_stats,
                user_last_used_at=owner_last_used_map.get(rl.id),
                target_lang=req_lang,
            ))
        saved_count += 1

    is_following = False
    follow_request_pending = False
    is_own = current_user is not None and current_user.id == user.id
    is_admin = current_user is not None and getattr(current_user, 'is_admin', False)

    from app.models.social import FollowRequest

    if current_user and not is_own:
        is_following = db.query(Follow).filter(
            Follow.follower_id == current_user.id,
            Follow.followed_id == user.id
        ).first() is not None

        if not is_following:
            follow_request_pending = db.query(FollowRequest).filter(
                FollowRequest.requester_id == current_user.id,
                FollowRequest.target_id == user.id
            ).first() is not None

    is_user_private = bool(getattr(user, 'is_private', False))
    is_private_locked = is_user_private and not is_own and not is_admin and not is_following

    if (user.username or "").strip().lower() == "pathd":
        followers_count = db.query(User).count()
    else:
        followers_count = db.query(Follow).filter(Follow.followed_id == user.id).count()
    following_count = db.query(Follow).filter(Follow.follower_id == user.id).count()

    # If the profile is private and locked, hide lists
    final_created_lists = [] if is_private_locked else created_lists
    final_saved_lists = [] if is_private_locked else saved_lists
    final_completed_guides = [] if is_private_locked else completed_guides

    eff = get_effective_customizations(user)
    return UserDashboardResponse(
        id=user.id,
        username=user.username,
        email=user.email if (is_own or is_admin) else None,
        created_at=user.created_at,
        photo_url=user.photo_url,
        photo_position=user.photo_position,
        banner_url=eff["banner_url"] if not is_private_locked else None,
        background_url=eff["background_url"] if not is_private_locked else None,
        banner_position=user.banner_position if not is_private_locked else None,
        background_position=user.background_position if not is_private_locked else None,
        is_admin=user.is_admin,
        show_nsfw=user.show_nsfw,
        is_pro=is_pro,
        is_pro_cancelled=bool(user.is_pro_cancelled),
        plan_tier=eff["plan_tier"],
        billing_cycle=user.billing_cycle,
        is_vip=bool(user.is_vip),
        has_active_subscription=bool(check_user_is_pro(user) and user.dodo_subscription_id and not user.is_pro_cancelled),
        pro_expires_at=user.pro_expires_at,
        is_suspended=bool(user.is_suspended),
        suspended_until=(user.suspended_until.replace(tzinfo=timezone.utc) if user.suspended_until and user.suspended_until.tzinfo is None else user.suspended_until),
        suspension_reason=user.suspension_reason,
        admin_warning=user.admin_warning if (current_user and (current_user.id == user.id or current_user.is_admin)) else None,
        profile_color=eff["profile_color"],
        category_order=eff["category_order"],
        lastfm_username=user.lastfm_username if not is_private_locked else None,
        is_private=is_user_private,
        blur_unwatched_episodes=eff["blur_unwatched_episodes"],
        blur_unread_comics=eff["blur_unread_comics"],
        notify_releases=bool(getattr(user, 'notify_releases', True)),
        followers_count=followers_count,
        following_count=following_count,
        is_following=is_following,
        follow_request_pending=follow_request_pending,
        is_private_locked=is_private_locked,
        created_lists=final_created_lists,
        saved_lists=final_saved_lists,
        completed_guides=final_completed_guides,
    )


@router.post("/me/dismiss-warning")
def dismiss_admin_warning(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    current_user.admin_warning = None
    current_user.admin_warning_at = None
    current_user.admin_warning_seen_at = None
    db.commit()
    return {"message": "Warning dismissed"}


@router.post("/me/acknowledge-warning")
def acknowledge_admin_warning(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    now = datetime.now(timezone.utc)
    current_user.admin_warning_seen_at = now
    db.commit()
    return {"admin_warning_seen_at": now.isoformat()}


@router.get("/me/activity")
def get_my_activity(
    limit: int = 15,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    from app.api.v1.social import _SOCIAL_BASE_EXCLUDED_TYPES, _social_completion_filter
    excluded_types = _SOCIAL_BASE_EXCLUDED_TYPES + ["user_followed"]

    activities = db.query(UserActivityLog).filter(
        UserActivityLog.user_id == current_user.id,
        UserActivityLog.is_hidden == False,
        ~UserActivityLog.activity_type.in_(excluded_types),
        _social_completion_filter()
    ).order_by(UserActivityLog.created_at.desc()).limit(limit).all()
    
    # Pre-collect external_ids and titles missing images to bulk query
    missing_ext_ids = {
        act.external_id for act in activities
        if not act.image_url and act.activity_type.startswith('item_') and act.external_id
    }
    missing_titles = {
        act.item_title.lower() for act in activities
        if not act.image_url and act.activity_type.startswith('item_') and act.item_title
    }

    lib_by_ext = {}
    list_item_by_ext = {}
    lib_by_title = {}

    if missing_ext_ids:
        libs = db.query(UserLibraryItem.external_id, UserLibraryItem.image_url).filter(
            UserLibraryItem.user_id == current_user.id,
            UserLibraryItem.external_id.in_(missing_ext_ids),
            UserLibraryItem.image_url.isnot(None)
        ).all()
        for ext_id, img_url in libs:
            if ext_id and img_url and ext_id not in lib_by_ext:
                lib_by_ext[ext_id] = img_url

        remaining_ext = missing_ext_ids - set(lib_by_ext.keys())
        if remaining_ext:
            list_items = db.query(ListItem.external_id, ListItem.image_url).filter(
                ListItem.external_id.in_(remaining_ext),
                ListItem.image_url.isnot(None)
            ).all()
            for ext_id, img_url in list_items:
                if ext_id and img_url and ext_id not in list_item_by_ext:
                    list_item_by_ext[ext_id] = img_url

    if missing_titles:
        title_libs = db.query(UserLibraryItem.title, UserLibraryItem.image_url).filter(
            UserLibraryItem.user_id == current_user.id,
            UserLibraryItem.image_url.isnot(None)
        ).all()
        for t, img_url in title_libs:
            if t and img_url:
                norm_t = t.strip().lower()
                if norm_t in missing_titles and norm_t not in lib_by_title:
                    lib_by_title[norm_t] = img_url

    def _resolve_guide_list_id(a: UserActivityLog) -> Optional[int]:
        if a.list_id:
            return a.list_id
        if (a.item_type == 'guide' or (a.activity_type or '').startswith('guide_')) and a.external_id and str(a.external_id).isdigit():
            return int(a.external_id)
        return None

    guide_list_ids = {
        lid for act in activities
        if (act.item_type == 'guide' or (act.activity_type or '').startswith('guide_'))
        for lid in [_resolve_guide_list_id(act)] if lid
    }
    guide_accent_by_list: Dict[int, Optional[str]] = {}
    guide_image_by_list: Dict[int, Optional[str]] = {}
    if guide_list_ids:
        rls = db.query(ReadingList).filter(ReadingList.id.in_(guide_list_ids)).all()
        for rl in rls:
            sec_desc = rl.section_descriptions if isinstance(rl.section_descriptions, dict) else {}
            is_creator_pro = bool(rl.creator and check_user_is_pro(rl.creator))
            if is_creator_pro:
                guide_accent_by_list[rl.id] = sec_desc.get("accent_color") or None
            g_img = (sec_desc.get("banner_url") if is_creator_pro else None) or getattr(rl, "cover_image", None)
            if not g_img:
                first_li = db.query(ListItem.image_url).filter(
                    ListItem.list_id == rl.id,
                    ListItem.image_url.isnot(None)
                ).order_by(ListItem.order_index.asc()).first()
                if first_li and first_li[0]:
                    g_img = first_li[0]
            if g_img:
                guide_image_by_list[rl.id] = g_img

    res = []
    for act in activities:
        if (act.details or '').lower() == 'dropped':
            continue
        if act.metadata_json:
            try:
                m = json.loads(act.metadata_json) if isinstance(act.metadata_json, str) else act.metadata_json
                if isinstance(m, dict) and (m.get('status') or '').lower() == 'dropped':
                    continue
            except Exception:
                pass

        final_title = act.item_title
        img = act.image_url

        is_tvm_ep = (act.external_id and str(act.external_id).startswith('tvm-ep-')) or act.item_type == 'episode'
        is_cv_issue = (act.external_id and str(act.external_id).startswith('cv_issue_'))
        has_raw_title = bool(not final_title or (final_title.startswith('Episode (') and final_title.endswith(')')) or (final_title.startswith('Comic (') and final_title.endswith(')')))

        if is_tvm_ep or is_cv_issue:
            li = db.query(ListItem).filter(ListItem.external_id == act.external_id).first()
            if li:
                if has_raw_title and li.title:
                    final_title = li.title
                if li.image_url:
                    img = li.image_url

        if not img and act.activity_type.startswith('item_'):
            if act.external_id:
                img = lib_by_ext.get(act.external_id) or list_item_by_ext.get(act.external_id)
            if not img and final_title:
                img = lib_by_title.get(final_title.strip().lower())

        final_img = img or (guide_image_by_list.get(_resolve_guide_list_id(act)) if _resolve_guide_list_id(act) else None)
        if final_img and "media.trakt.tv/images/movies/" in final_img:
            m_trakt = re.search(r"media\.trakt\.tv/images/movies/(\d+)/(\d+)/(\d+)/posters/", final_img)
            if m_trakt:
                trakt_num = int(f"{m_trakt.group(1)}{m_trakt.group(2)}{m_trakt.group(3)}")
                final_img = f"https://media.trakt.tv/movies/{trakt_num}/medium/poster.webp"

        res.append({
            "id": act.id,
            "activity_type": act.activity_type,
            "item_title": final_title,
            "item_type": act.item_type,
            "external_id": act.external_id,
            "list_id": _resolve_guide_list_id(act),
            "guide_accent_color": guide_accent_by_list.get(_resolve_guide_list_id(act)) if _resolve_guide_list_id(act) else None,
            "image_url": final_img,
            "details": act.details,
            "entity_id": act.entity_id,
            "metadata_json": act.metadata_json,
            "created_at": act.created_at,
            "updated_at": act.updated_at
        })
    return res

@router.get("/me/feed/guides-updates")
def get_guides_updates(
    request: Request,
    limit: int = 15,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    from app.services.guide_translation import get_request_lang, get_translated_guide_fields
    req_lang = get_request_lang(request)
    # Fetch followed list IDs
    followed_list_ids = [
        s.list_id for s in db.query(SavedList.list_id).filter(SavedList.user_id == current_user.id).all()
    ]
    
    if not followed_list_ids:
        return []

    guide_activity_types = [
        'item_added', 'item_removed', 'item_moved', 'block_edited',
        'guide_edited', 'guide_created', 'guide_published'
    ]

    details_patterns = [f"list_id:{lid}" for lid in followed_list_ids]

    activities = db.query(UserActivityLog).filter(
        UserActivityLog.activity_type.in_(guide_activity_types),
        or_(
            UserActivityLog.list_id.in_(followed_list_ids),
            UserActivityLog.details.in_(details_patterns)
        )
    ).order_by(UserActivityLog.created_at.desc()).limit(250).all()

    # Pre-fetch reading lists and creators
    reading_lists = {
        rl.id: rl for rl in db.query(ReadingList).filter(ReadingList.id.in_(followed_list_ids)).all()
    }
    creator_ids = {rl.creator_id for rl in reading_lists.values() if rl.creator_id}
    act_user_ids = {a.user_id for a in activities if a.user_id}
    all_user_ids = creator_ids.union(act_user_ids)
    users_by_id = {
        u.id: u for u in db.query(User).filter(User.id.in_(all_user_ids)).all()
    }

    # Group activities by (user_id, list_id, calendar_day) so bursts of edits collapse into one expandable card
    grouped_map = {}
    grouped_order = []

    for a in activities:
        lid = a.list_id
        if not lid and a.details and "list_id:" in a.details:
            try:
                lid = int(a.details.split("list_id:")[1].strip())
            except Exception:
                pass
        
        rl = reading_lists.get(lid)
        if not rl:
            continue

        uid = a.user_id or rl.creator_id
        user = users_by_id.get(uid)
        username = user.username if user else "Usuario"
        photo_url = user.photo_url if user else None
        day_key = a.created_at.strftime("%Y-%m-%d") if a.created_at else "unknown"
        group_key = (uid, rl.id, day_key)

        if group_key not in grouped_map:
            if len(grouped_order) >= limit:
                continue
            grouped_order.append(group_key)
            creator_obj = users_by_id.get(rl.creator_id)
            creator_is_pro = check_user_is_pro(creator_obj) if creator_obj else False
            sec_desc = rl.section_descriptions if isinstance(rl.section_descriptions, dict) else {}
            guide_accent_color = sec_desc.get("accent_color") if creator_is_pro else None
            actor_profile_color = user.profile_color if (user and check_user_is_pro(user)) else None
            tr_rl_title = get_translated_guide_fields(rl, req_lang)[0] or rl.title
            grouped_map[group_key] = {
                'id': f"group_{uid}_{rl.id}_{day_key}",
                'user_id': uid,
                'username': username,
                'photo_url': photo_url,
                'user_profile_color': actor_profile_color,
                'creator_name': username,
                'creator_photo': photo_url,
                'list_id': rl.id,
                'list_title': tr_rl_title,
                'guide_title': tr_rl_title,
                'accent_color': guide_accent_color,
                'created_at': a.created_at.isoformat() if a.created_at else None,
                'updates': [],
                '_edit_changes': set(),
                '_has_generic_edit': False,
            }

        grp = grouped_map[group_key]
        tr_rl_title = grp['list_title']

        # Parse specific edit tags if present ("edited:title,structure")
        if a.activity_type == "guide_edited":
            grp['_has_generic_edit'] = True
            if a.details and a.details.startswith("edited:"):
                for part in a.details.split("edited:", 1)[1].split(","):
                    cleaned = part.strip()
                    if cleaned:
                        grp['_edit_changes'].add(cleaned)
            continue

        grp['updates'].append({
            'id': a.id,
            'user_id': uid,
            'username': username,
            'photo_url': photo_url,
            'activity_type': a.activity_type,
            'item_title': a.item_title or tr_rl_title,
            'item_type': a.item_type or "guide",
            'list_id': rl.id,
            'list_title': tr_rl_title,
            'details': a.details,
            'created_at': a.created_at.isoformat() if a.created_at else None
        })

    results = []
    for gk in grouped_order:
        grp = grouped_map[gk]
        updates = grp['updates']
        edit_changes = sorted(grp.pop('_edit_changes'))
        has_generic_edit = grp.pop('_has_generic_edit')

        # If there were edit changes (e.g. title/description/appearance) or only generic guide_edited with no item/block events
        if edit_changes:
            updates.append({
                'id': f"{grp['id']}_edit",
                'user_id': grp['user_id'],
                'username': grp['username'],
                'photo_url': grp['photo_url'],
                'activity_type': 'guide_edited',
                'item_title': grp['list_title'],
                'item_type': 'guide',
                'list_id': grp['list_id'],
                'list_title': grp['list_title'],
                'details': 'edited:' + ','.join(edit_changes),
                'created_at': grp['created_at']
            })
        elif has_generic_edit and not updates:
            updates.append({
                'id': f"{grp['id']}_edit",
                'user_id': grp['user_id'],
                'username': grp['username'],
                'photo_url': grp['photo_url'],
                'activity_type': 'guide_edited',
                'item_title': grp['list_title'],
                'item_type': 'guide',
                'list_id': grp['list_id'],
                'list_title': grp['list_title'],
                'details': 'edited',
                'created_at': grp['created_at']
            })

        # Compute summary counts for the collapsed header
        added_cnt = sum(1 for u in updates if u['activity_type'] == 'item_added')
        removed_cnt = sum(1 for u in updates if u['activity_type'] == 'item_removed')
        moved_cnt = sum(1 for u in updates if u['activity_type'] == 'item_moved')
        blocks_cnt = sum(1 for u in updates if u['activity_type'] == 'block_edited')
        published = any(u['activity_type'] == 'guide_published' for u in updates)
        created = any(u['activity_type'] == 'guide_created' for u in updates)

        grp['summary'] = {
            'added': added_cnt,
            'removed': removed_cnt,
            'moved': moved_cnt,
            'blocks_edited': blocks_cnt,
            'published': published,
            'created': created,
            'edit_changes': edit_changes,
            'total': len(updates)
        }
        results.append(grp)

    return results

@router.get("/me/feed/following-updates")
def get_following_updates(
    limit: int = 15,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # Fetch latest guides created by followed users
    followed_user_ids = [
        f.followed_id for f in db.query(Follow.followed_id).filter(Follow.follower_id == current_user.id).all()
    ]
    
    if not followed_user_ids:
        return []
        
    lists = db.query(ReadingList).filter(
        ReadingList.creator_id.in_(followed_user_ids),
        ReadingList.visibility == VisibilityEnum.PUBLIC
    ).order_by(ReadingList.created_at.desc()).limit(limit).all()
    
    results = []
    for l in lists:
        creator = db.query(User).filter(User.id == l.creator_id).first()
        results.append({
            'list_id': l.id,
            'title': l.title,
            'description': l.description,
            'creator_id': l.creator_id,
            'creator_name': creator.username if creator else 'Pathd User',
            'creator_photo': creator.photo_url if creator else None,
            'created_at': l.created_at,
            'items_count': len(l.items)
        })
        
    return results


@router.get("/{user_id}/activity")
def get_user_activity(
    user_id: int,
    request: Request,
    limit: int = 15,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    target_user = db.query(User).filter(User.id == user_id).first()
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found")
    if not _can_view_private_profile(db, target_user, current_user):
        raise HTTPException(status_code=403, detail="This profile is private")

    accept_lang = request.headers.get("Accept-Language", "es")
    parts = accept_lang.split("-")
    client_lang = parts[0].lower() if parts else "es"
    client_country = parts[1].upper() if len(parts) > 1 else ("ES" if client_lang == "es" and "es-es" in accept_lang.lower() else "AR")

    from app.api.v1.social import _SOCIAL_BASE_EXCLUDED_TYPES, _social_completion_filter
    excluded_types = _SOCIAL_BASE_EXCLUDED_TYPES + ["user_followed"]

    activities = db.query(UserActivityLog).filter(
        UserActivityLog.user_id == user_id,
        UserActivityLog.is_hidden == False,
        ~UserActivityLog.activity_type.in_(excluded_types),
        _social_completion_filter()
    ).order_by(UserActivityLog.created_at.desc()).limit(limit).all()
    
    # Pre-collect external_ids and titles missing images to bulk query
    missing_ext_ids = {
        act.external_id for act in activities
        if not act.image_url and act.activity_type.startswith('item_') and act.external_id
    }
    missing_titles = {
        act.item_title.lower() for act in activities
        if not act.image_url and act.activity_type.startswith('item_') and act.item_title
    }

    lib_by_ext = {}
    list_item_by_ext = {}
    lib_by_title = {}

    if missing_ext_ids:
        libs = db.query(UserLibraryItem.external_id, UserLibraryItem.image_url).filter(
            UserLibraryItem.user_id == user_id,
            UserLibraryItem.external_id.in_(missing_ext_ids),
            UserLibraryItem.image_url.isnot(None)
        ).all()
        for ext_id, img_url in libs:
            if ext_id and img_url and ext_id not in lib_by_ext:
                lib_by_ext[ext_id] = img_url

        remaining_ext = missing_ext_ids - set(lib_by_ext.keys())
        if remaining_ext:
            list_items = db.query(ListItem.external_id, ListItem.image_url).filter(
                ListItem.external_id.in_(remaining_ext),
                ListItem.image_url.isnot(None)
            ).all()
            for ext_id, img_url in list_items:
                if ext_id and img_url and ext_id not in list_item_by_ext:
                    list_item_by_ext[ext_id] = img_url

    if missing_titles:
        title_libs = db.query(UserLibraryItem.title, UserLibraryItem.image_url).filter(
            UserLibraryItem.user_id == user_id,
            UserLibraryItem.image_url.isnot(None)
        ).all()
        for t, img_url in title_libs:
            if t and img_url:
                norm_t = t.strip().lower()
                if norm_t in missing_titles and norm_t not in lib_by_title:
                    lib_by_title[norm_t] = img_url

    def _resolve_guide_list_id(a: UserActivityLog) -> Optional[int]:
        if a.list_id:
            return a.list_id
        if (a.item_type == 'guide' or (a.activity_type or '').startswith('guide_')) and a.external_id and str(a.external_id).isdigit():
            return int(a.external_id)
        return None

    guide_list_ids = {
        lid for act in activities
        if (act.item_type == 'guide' or (act.activity_type or '').startswith('guide_'))
        for lid in [_resolve_guide_list_id(act)] if lid
    }
    guide_accent_by_list: Dict[int, Optional[str]] = {}
    guide_image_by_list: Dict[int, Optional[str]] = {}
    if guide_list_ids:
        rls = db.query(ReadingList).filter(ReadingList.id.in_(guide_list_ids)).all()
        for rl in rls:
            sec_desc = rl.section_descriptions if isinstance(rl.section_descriptions, dict) else {}
            is_creator_pro = bool(rl.creator and check_user_is_pro(rl.creator))
            if is_creator_pro:
                guide_accent_by_list[rl.id] = sec_desc.get("accent_color") or None
            g_img = (sec_desc.get("banner_url") if is_creator_pro else None) or getattr(rl, "cover_image", None)
            if not g_img:
                first_li = db.query(ListItem.image_url).filter(
                    ListItem.list_id == rl.id,
                    ListItem.image_url.isnot(None)
                ).order_by(ListItem.order_index.asc()).first()
                if first_li and first_li[0]:
                    g_img = first_li[0]
            if g_img:
                guide_image_by_list[rl.id] = g_img

    res = []
    for act in activities:
        if (act.details or '').lower() == 'dropped':
            continue
        if act.metadata_json:
            try:
                m = json.loads(act.metadata_json) if isinstance(act.metadata_json, str) else act.metadata_json
                if isinstance(m, dict) and (m.get('status') or '').lower() == 'dropped':
                    continue
            except Exception:
                pass

        final_title = act.item_title
        img = act.image_url

        is_tvm_ep = (act.external_id and str(act.external_id).startswith('tvm-ep-')) or act.item_type == 'episode'
        is_cv_issue = (act.external_id and str(act.external_id).startswith('cv_issue_'))
        has_raw_title = bool(not final_title or (final_title.startswith('Episode (') and final_title.endswith(')')) or (final_title.startswith('Comic (') and final_title.endswith(')')))

        if is_tvm_ep or is_cv_issue:
            li = db.query(ListItem).filter(ListItem.external_id == act.external_id).first()
            if li:
                if has_raw_title and li.title:
                    final_title = li.title
                if li.image_url:
                    img = li.image_url

        if act.item_type == 'series' and act.external_id and act.external_id.startswith('tvm_'):
            clean_show_id = act.external_id.replace('tvm_', '')
            if clean_show_id.isdigit():
                loc_name = TVMazeService.get_localized_title(int(clean_show_id), act.item_title or '', lang=client_lang, country_code=client_country)
                if loc_name:
                    final_title = loc_name
        
        if not img and act.activity_type.startswith('item_'):
            if act.external_id:
                img = lib_by_ext.get(act.external_id) or list_item_by_ext.get(act.external_id)
            if not img and final_title:
                img = lib_by_title.get(final_title.strip().lower())

        final_img = img or (guide_image_by_list.get(_resolve_guide_list_id(act)) if _resolve_guide_list_id(act) else None)
        if final_img and "media.trakt.tv/images/movies/" in final_img:
            m_trakt = re.search(r"media\.trakt\.tv/images/movies/(\d+)/(\d+)/(\d+)/posters/", final_img)
            if m_trakt:
                trakt_num = int(f"{m_trakt.group(1)}{m_trakt.group(2)}{m_trakt.group(3)}")
                final_img = f"https://media.trakt.tv/movies/{trakt_num}/medium/poster.webp"

        res.append({
            "id": act.id,
            "activity_type": act.activity_type,
            "item_title": final_title,
            "item_type": act.item_type,
            "external_id": act.external_id,
            "list_id": _resolve_guide_list_id(act),
            "guide_accent_color": guide_accent_by_list.get(_resolve_guide_list_id(act)) if _resolve_guide_list_id(act) else None,
            "image_url": final_img,
            "details": act.details,
            "entity_id": act.entity_id,
            "metadata_json": act.metadata_json,
            "created_at": act.created_at,
            "updated_at": act.updated_at
        })
    return res

class MockProRequest(BaseModel):
    is_pro: bool

@router.post("/me/mock-pro")
def mock_pro_status(
    req: MockProRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    current_user.is_pro = req.is_pro
    db.commit()
    db.refresh(current_user)
    return {"message": f"User is now {'Pro' if req.is_pro else 'Free'}", "is_pro": req.is_pro}




class ColorUpdateRequest(BaseModel):
    color: str | None

@router.put("/me/color")
def update_profile_color(
    req: ColorUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if not current_user.is_pro:
        raise HTTPException(status_code=403, detail="Only Pro users can set profile colors")
    current_user.profile_color = req.color
    db.commit()
    db.refresh(current_user)
    return {"message": "Color updated successfully", "color": req.color}

class BulkCheckRequest(BaseModel):
    external_ids: List[str]
    include_skipped: bool = False
    only_skipped: bool = False

def _expand_progress_id_variants(raw_id: str) -> List[str]:
    s = str(raw_id or "").strip()
    if not s:
        return []
    variants = [s]
    if "tvm-ep-" in s:
        clean = s.replace("tvm-ep-", "")
        if clean:
            for v in (f"tvm-ep-{clean}", clean):
                if v not in variants:
                    variants.append(v)
    elif "cv_issue_" in s or "metron_issue_" in s:
        clean = (
            s.replace("cv_issue_metron_issue_", "")
             .replace("cv_issue_cv_issue_", "")
             .replace("metron_issue_", "")
             .replace("cv_issue_", "")
        )
        if clean:
            for v in (f"metron_issue_{clean}", f"cv_issue_{clean}", f"cv_issue_metron_issue_{clean}"):
                if v not in variants:
                    variants.append(v)
    return variants


@router.post("/me/progress/bulk-check")
def bulk_check_progress(
    req: BulkCheckRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if not req.external_ids:
        return {}

    variant_to_requested: Dict[str, List[str]] = {}
    all_query_ids = set()
    for ext_id in req.external_ids:
        for v in _expand_progress_id_variants(ext_id):
            all_query_ids.add(v)
            variant_to_requested.setdefault(v, []).append(ext_id)

    if req.only_skipped:
        status_filter = ItemProgress.is_skipped == True
    elif req.include_skipped:
        status_filter = or_(ItemProgress.is_completed == True, ItemProgress.is_skipped == True)
    else:
        status_filter = ItemProgress.is_completed == True
    records = db.query(ItemProgress).filter(
        ItemProgress.user_id == current_user.id,
        ItemProgress.external_id.in_(list(all_query_ids)),
        status_filter
    ).all()

    result = {ext_id: False for ext_id in req.external_ids}
    for record in records:
        if record.external_id and record.external_id in variant_to_requested:
            for orig_id in variant_to_requested[record.external_id]:
                result[orig_id] = True

    return result


@router.get("/{user_id}/stats")
def get_user_profile_stats(
    user_id: int,
    range: str = Query("all"),
    year: Optional[int] = Query(None),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    category: str = Query("all"),
    status_filter: str = Query("all", alias="status"),
    min_rating: Optional[float] = Query(None),
    guide_id: Optional[int] = Query(None),
    include_reconsumptions: bool = Query(True),
    for_recap: bool = Query(False),
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    from app.services.profile_stats import compute_user_profile_stats

    target_user = db.query(User).filter(User.id == user_id).first()
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found")

    if not _can_view_private_profile(db, target_user, current_user):
        raise HTTPException(status_code=403, detail="This profile is private")

    RECAP_ENABLED = False
    owner_tier = get_effective_plan_tier(target_user)
    if RECAP_ENABLED and for_recap and current_user and current_user.id == target_user.id and year is not None:
        owner_tier = "premium"
    try:
        result = compute_user_profile_stats(
            db=db,
            target_user=target_user,
            owner_tier=owner_tier,
            range_key=range,
            year=year,
            date_from=date_from,
            date_to=date_to,
            category=category,
            status_filter=status_filter,
            min_rating=min_rating,
            guide_id=guide_id,
            include_reconsumptions=include_reconsumptions,
        )
        if RECAP_ENABLED and for_recap and year is not None and isinstance(result, dict):
            from sqlalchemy import or_, extract
            from app.models.library import UserLibraryItem
            from app.models.review import MediaReview

            year_items = (
                db.query(UserLibraryItem)
                .filter(
                    UserLibraryItem.user_id == target_user.id,
                    UserLibraryItem.image_url != None,
                    UserLibraryItem.image_url != "",
                    UserLibraryItem.item_type != "app",
                    or_(
                        extract("year", UserLibraryItem.completed_at) == year,
                        extract("year", UserLibraryItem.updated_at) == year,
                    ),
                )
                .order_by(UserLibraryItem.completed_at.desc().nullslast(), UserLibraryItem.updated_at.desc())
                .limit(60)
                .all()
            )
            reviews = (
                db.query(MediaReview.item_type, MediaReview.external_id, MediaReview.rating)
                .filter(
                    MediaReview.user_id == target_user.id,
                    MediaReview.parent_id == None,
                    MediaReview.rating != None,
                )
                .all()
            )
            rating_map = {
                (str(r.item_type or "").lower(), str(r.external_id or "")): float(r.rating)
                for r in reviews
            }
            seen_urls = set()
            featured = []
            rated_pool = []
            streaming_posters = []
            for it in year_items:
                img = str(it.image_url or "").strip()
                if not img or img in seen_urls:
                    continue
                seen_urls.add(img)
                itype = str(it.item_type.value if hasattr(it.item_type, "value") else (it.item_type or "")).lower()
                ext_id = str(it.external_id or "")
                rating_val = rating_map.get((itype, ext_id))
                entry = {
                    "title": it.title or "",
                    "item_type": itype,
                    "image_url": img,
                    "rating": rating_val,
                }
                if len(featured) < 6:
                    featured.append(entry)
                if itype in ("movie", "series", "anime") and len(streaming_posters) < 4:
                    streaming_posters.append(entry)
                if rating_val is not None and rating_val >= 4.0:
                    rated_pool.append(entry)
            rated_pool.sort(key=lambda x: x["rating"] or 0, reverse=True)
            result["recap_works"] = {
                "featured_posters": featured,
                "streaming_posters": streaming_posters,
                "top_rated": rated_pool[:5],
            }
        return result
    except Exception as exc:
        logger.exception("Failed computing profile stats for user %s: %s", user_id, exc)
        raise HTTPException(status_code=500, detail=f"Stats error: {type(exc).__name__}: {str(exc)}")


VALID_EASTER_EGG_IDS = (
    "pat",
    "dad",
    "hat",
    "add",
    "haha",
    "tada",
    "aha",
    "php",
    "app",
    "data",
    "ahh",
    "adhd",
    "hd",
    "http",
    "tap",
)


@router.post("/me/easter-eggs/{egg_id}")
def record_easter_egg(
    egg_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    from app.models.easter_egg import UserEasterEgg

    normalized = egg_id.strip().lower()
    if normalized == "tdah":
        normalized = "adhd"
    if normalized not in VALID_EASTER_EGG_IDS:
        raise HTTPException(status_code=400, detail="Invalid easter egg ID")

    existing = (
        db.query(UserEasterEgg)
        .filter(
            UserEasterEgg.user_id == current_user.id,
            UserEasterEgg.easter_egg_id == normalized,
        )
        .first()
    )
    newly_discovered = False
    if not existing:
        db.add(UserEasterEgg(user_id=current_user.id, easter_egg_id=normalized))
        db.commit()
        newly_discovered = True

    discovered_count = (
        db.query(UserEasterEgg)
        .filter(UserEasterEgg.user_id == current_user.id)
        .count()
    )
    return {
        "egg_id": normalized,
        "newly_discovered": newly_discovered,
        "discovered_count": discovered_count,
        "total_count": len(VALID_EASTER_EGG_IDS),
    }


@router.get("/{user_id}/easter-eggs")
def get_user_easter_eggs(
    user_id: int,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    from sqlalchemy import func
    from app.models.easter_egg import UserEasterEgg

    target_user = db.query(User).filter(User.id == user_id).first()
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found")

    if not _can_view_private_profile(db, target_user, current_user):
        raise HTTPException(status_code=403, detail="This profile is private")

    target_rows = (
        db.query(UserEasterEgg.easter_egg_id, UserEasterEgg.discovered_at)
        .filter(UserEasterEgg.user_id == target_user.id)
        .all()
    )
    target_eggs = {row.easter_egg_id: row.discovered_at for row in target_rows}

    if current_user and current_user.id == target_user.id:
        viewer_eggs = set(target_eggs.keys())
    elif current_user:
        viewer_rows = (
            db.query(UserEasterEgg.easter_egg_id)
            .filter(UserEasterEgg.user_id == current_user.id)
            .all()
        )
        viewer_eggs = {row.easter_egg_id for row in viewer_rows}
    else:
        viewer_eggs = set()

    total_users = db.query(func.count(User.id)).filter(User.is_verified == True).scalar() or 0
    if total_users <= 0:
        total_users = db.query(func.count(User.id)).scalar() or 1
    total_users = max(1, total_users)

    global_rows = (
        db.query(UserEasterEgg.easter_egg_id, func.count(UserEasterEgg.user_id))
        .group_by(UserEasterEgg.easter_egg_id)
        .all()
    )
    counts = {eid: int(cnt) for eid, cnt in global_rows}

    items = []
    for idx, eid in enumerate(VALID_EASTER_EGG_IDS):
        unlocked = eid in target_eggs
        revealed = unlocked and (eid in viewer_eggs)
        global_pct = round(min(100.0, (counts.get(eid, 0) / total_users) * 100.0), 1)
        items.append({
            "id": eid if revealed else None,
            "slot_index": idx,
            "unlocked": unlocked,
            "revealed": revealed,
            "discovered_at": target_eggs[eid].isoformat() if unlocked else None,
            "global_pct": global_pct,
        })

    return {
        "total_count": len(VALID_EASTER_EGG_IDS),
        "unlocked_count": len(target_eggs),
        "items": items,
    }



