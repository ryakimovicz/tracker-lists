import json
import logging
import threading
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Dict, Set, Tuple

from sqlalchemy import or_

from app.core.database import SessionLocal
from app.models.library import UserLibraryItem, UserLibraryStatusEnum
from app.models.social import Notification
from app.models.user import User

logger = logging.getLogger(__name__)

_CHECK_LOCK = threading.Lock()
_LAST_CHECK_BY_USER: Dict[int, Tuple[str, float]] = {}
_IN_FLIGHT_USERS: Set[int] = set()
_COOLDOWN_SECONDS = 6 * 3600  # 6 hours per user per day
_SCHEDULER_STARTED = False


def _run_push_subscribers_release_sweep() -> int:
    """Check releases for all users subscribed to device push with releases enabled."""
    from app.models.push import PushSubscription
    from app.services.push_notifications import should_send_push_for_type

    db = SessionLocal()
    try:
        sub_user_ids = [
            row[0]
            for row in db.query(PushSubscription.user_id).distinct().all()
            if row and row[0]
        ]
        if not sub_user_ids:
            return 0
        users = db.query(User).filter(User.id.in_(sub_user_ids)).all()
        eligible_ids = [
            u.id
            for u in users
            if not getattr(u, "is_suspended", False)
            and getattr(u, "notify_releases", True) is not False
            and should_send_push_for_type(u.push_preferences, "new_release")
        ]
    except Exception as e:
        logger.warning(f"Release push sweep query failed: {e}")
        return 0
    finally:
        db.close()

    total_created = 0
    today_str = datetime.now(timezone.utc).date().isoformat()
    for uid in eligible_ids:
        with _CHECK_LOCK:
            if uid in _IN_FLIGHT_USERS:
                continue
            _IN_FLIGHT_USERS.add(uid)
        try:
            created = check_user_releases(uid)
            total_created += created or 0
            with _CHECK_LOCK:
                _LAST_CHECK_BY_USER[uid] = (today_str, time.time())
        except Exception as e:
            logger.warning(f"Periodic release check failed for user {uid}: {e}")
        finally:
            with _CHECK_LOCK:
                _IN_FLIGHT_USERS.discard(uid)
        time.sleep(1.0)

    if total_created:
        logger.info(f"Periodic release push sweep created {total_created} notification(s) across {len(eligible_ids)} user(s).")
    return total_created


def start_background_release_push_scheduler(
    interval_seconds: int = 6 * 3600,
    initial_delay_seconds: int = 90,
) -> None:
    """Start a single daemon thread that periodically checks releases for push subscribers."""
    global _SCHEDULER_STARTED
    with _CHECK_LOCK:
        if _SCHEDULER_STARTED:
            return
        _SCHEDULER_STARTED = True

    def _loop():
        if initial_delay_seconds > 0:
            time.sleep(initial_delay_seconds)
        while True:
            try:
                _run_push_subscribers_release_sweep()
            except Exception as e:
                logger.warning(f"Release push scheduler loop error: {e}")
            time.sleep(interval_seconds)

    threading.Thread(target=_loop, daemon=True, name="release-push-scheduler").start()

_DONE_STATUSES = {
    UserLibraryStatusEnum.COMPLETED,
    UserLibraryStatusEnum.READ,
}


def schedule_release_check_for_user(user_id: int) -> None:
    """Schedule a non-blocking background release check for a user."""
    if not user_id:
        return
    now_ts = time.time()
    today_str = datetime.now(timezone.utc).date().isoformat()
    with _CHECK_LOCK:
        if user_id in _IN_FLIGHT_USERS:
            return
        prev = _LAST_CHECK_BY_USER.get(user_id)
        if prev and prev[0] == today_str and (now_ts - prev[1]) < _COOLDOWN_SECONDS:
            return
        _IN_FLIGHT_USERS.add(user_id)

    def _runner():
        try:
            check_user_releases(user_id)
            with _CHECK_LOCK:
                _LAST_CHECK_BY_USER[user_id] = (today_str, time.time())
        except Exception as e:
            logger.warning(f"Release check failed for user {user_id}: {e}")
        finally:
            with _CHECK_LOCK:
                _IN_FLIGHT_USERS.discard(user_id)

    threading.Thread(target=_runner, daemon=True).start()


def check_user_releases(user_id: int) -> int:
    """Check followed shelf items for releases in the last 3 days and create deduplicated notifications."""
    db = SessionLocal()
    created_count = 0
    try:
        user = db.query(User).filter(User.id == user_id).first()
        if not user or not getattr(user, "notify_releases", True):
            return 0

        now_dt = datetime.now(timezone.utc)
        today = now_dt.date()
        window_start = today - timedelta(days=2)
        today_str = today.isoformat()
        start_str = window_start.isoformat()

        items = (
            db.query(UserLibraryItem)
            .filter(
                UserLibraryItem.user_id == user.id,
                UserLibraryItem.status != UserLibraryStatusEnum.DROPPED,
                or_(
                    UserLibraryItem.custom_badge.is_(None),
                    UserLibraryItem.custom_badge != "from_guide",
                ),
            )
            .all()
        )
        if not items:
            return 0

        existing_rows = (
            db.query(Notification.extra_data_json)
            .filter(
                Notification.recipient_id == user.id,
                Notification.notification_type == "new_release",
            )
            .all()
        )
        existing_keys: Set[str] = set()
        for (raw_json,) in existing_rows:
            if not raw_json:
                continue
            try:
                parsed = json.loads(raw_json)
                if isinstance(parsed, dict) and parsed.get("release_key"):
                    existing_keys.add(str(parsed["release_key"]))
            except Exception:
                pass

        def _emit(release_key: str, item_type: str, external_id: str, extra: dict) -> None:
            nonlocal created_count
            if release_key in existing_keys:
                return
            payload = {**extra, "release_key": release_key}
            notif = Notification(
                recipient_id=user.id,
                actor_id=user.id,
                notification_type="new_release",
                entity_type="item",
                entity_id=f"{item_type}/{external_id}",
                extra_data_json=json.dumps(payload),
                created_at=now_dt,
            )
            db.add(notif)
            existing_keys.add(release_key)
            created_count += 1

        series_checked = 0
        comics_checked = 0

        for item in items:
            ext_id = str(item.external_id or "").strip()
            if not ext_id:
                continue
            t = (item.item_type or "").lower().strip()
            added_dt = getattr(item, "created_at", None)
            if added_dt is not None and added_dt.tzinfo is None:
                added_dt = added_dt.replace(tzinfo=timezone.utc)
            added_date_str = added_dt.date().isoformat() if added_dt else None

            # 1. Movies, Games, Books, Mangas: release date check
            if t in ("movie", "game", "book", "manga"):
                if item.status in _DONE_STATUSES:
                    continue
                rel = str(item.release_date or "").strip()[:10]
                if len(rel) == 10 and start_str <= rel <= today_str:
                    if added_date_str and rel <= added_date_str:
                        continue
                    _emit(
                        f"work:{t}:{ext_id}:{rel}",
                        t,
                        ext_id,
                        {
                            "release_kind": "work",
                            "item_type": t,
                            "item_title": item.title,
                            "image_url": item.image_url,
                            "release_date": rel,
                        },
                    )

            # 2. Series & Anime: new episodes (grouped as season drop when >= 3 same day)
            elif t in ("series", "anime"):
                if series_checked >= 20:
                    continue
                if not (ext_id.startswith("tvm_") or ext_id.startswith("tvm-") or ext_id.isdigit()):
                    continue
                series_checked += 1
                try:
                    from app.services.tvmaze import TVMazeService
                    episodes = TVMazeService.get_all_episodes(ext_id) or []
                except Exception:
                    continue
                grouped = defaultdict(list)
                season_totals = defaultdict(int)
                for ep in episodes:
                    if ep.get("is_extra"):
                        continue
                    s_num_total = int(ep.get("season_number") or 1)
                    season_totals[s_num_total] += 1
                    air_date = str(ep.get("air_date") or "").strip()[:10]
                    if len(air_date) == 10 and start_str <= air_date <= today_str:
                        if added_dt is not None:
                            astamp = ep.get("airstamp")
                            if astamp:
                                try:
                                    ep_dt = datetime.fromisoformat(str(astamp).replace("Z", "+00:00"))
                                    if ep_dt.tzinfo is None:
                                        ep_dt = ep_dt.replace(tzinfo=timezone.utc)
                                    if ep_dt <= added_dt:
                                        continue
                                except Exception:
                                    if added_date_str and air_date <= added_date_str:
                                        continue
                            elif added_date_str and air_date <= added_date_str:
                                continue
                        s_num = int(ep.get("season_number") or 1)
                        grouped[(s_num, air_date)].append(ep)
                for (s_num, air_date), group_eps in grouped.items():
                    if len(group_eps) >= 3 and (len(group_eps) >= season_totals.get(s_num, 0) or len(group_eps) >= 5):
                        _emit(
                            f"season:{ext_id}:{s_num}:{air_date}",
                            t,
                            ext_id,
                            {
                                "release_kind": "season",
                                "season_number": s_num,
                                "episode_count": len(group_eps),
                                "item_type": t,
                                "item_title": item.title,
                                "image_url": item.image_url,
                                "release_date": air_date,
                            },
                        )
                    elif len(group_eps) >= 2:
                        ep_nums = sorted(
                            int(ep.get("episode_number"))
                            for ep in group_eps
                            if ep.get("episode_number") is not None
                        )
                        first_ep = ep_nums[0] if ep_nums else None
                        last_ep = ep_nums[-1] if ep_nums else None
                        _emit(
                            f"eps:{ext_id}:{s_num}:{first_ep}-{last_ep}:{air_date}",
                            t,
                            ext_id,
                            {
                                "release_kind": "episodes",
                                "season_number": s_num,
                                "episode_count": len(group_eps),
                                "first_episode": first_ep,
                                "last_episode": last_ep,
                                "item_type": t,
                                "item_title": item.title,
                                "image_url": item.image_url,
                                "release_date": air_date,
                            },
                        )
                    else:
                        for ep in group_eps:
                            ep_num = ep.get("episode_number")
                            if ep_num is None:
                                continue
                            _emit(
                                f"ep:{ext_id}:{s_num}:{ep_num}",
                                t,
                                ext_id,
                                {
                                    "release_kind": "episode",
                                    "season_number": s_num,
                                    "episode_number": ep_num,
                                    "episode_name": (ep.get("name") or "").strip(),
                                    "item_type": t,
                                    "item_title": item.title,
                                    "image_url": item.image_url,
                                    "release_date": air_date,
                                },
                            )

            # 3. Comics: new issues in followed volumes
            elif t == "comic":
                if comics_checked >= 15:
                    continue
                if ext_id.startswith("cv_issue_") or ext_id.startswith("metron_issue_"):
                    continue
                if not (
                    ext_id.startswith("metron_series_")
                    or ext_id.startswith("cv_vol_")
                    or ext_id.startswith("cv_volume_")
                    or ext_id.isdigit()
                ):
                    continue
                comics_checked += 1
                try:
                    from app.services.metron import MetronService
                    issues = MetronService.get_comic_volume_issues(ext_id) or []
                except Exception:
                    continue
                for iss in issues:
                    d_str = str(iss.get("store_date") or iss.get("cover_date") or "").strip()[:10]
                    if len(d_str) == 10 and start_str <= d_str <= today_str:
                        if added_date_str and d_str <= added_date_str:
                            continue
                        issue_num = str(iss.get("issue_number") or iss.get("number") or "").strip()
                        if not issue_num:
                            continue
                        _emit(
                            f"issue:{ext_id}:{issue_num}:{d_str}",
                            "comic",
                            ext_id,
                            {
                                "release_kind": "comic_issue",
                                "issue_number": issue_num,
                                "issue_name": (iss.get("name") or "").strip(),
                                "item_type": "comic",
                                "item_title": item.title,
                                "image_url": iss.get("image_url") or item.image_url,
                                "release_date": d_str,
                            },
                        )

        if created_count > 0:
            db.commit()
        return created_count
    except Exception as e:
        db.rollback()
        logger.warning(f"Error in check_user_releases({user_id}): {e}")
        return 0
    finally:
        db.close()
