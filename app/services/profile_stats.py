import re
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from sqlalchemy.orm import Session

from app.models.addition import ListAddition, ListAdditionItem, UserAdoptedAddition
from app.models.consumption import ConsumptionHistory
from app.models.item_progress import ItemProgress
from app.models.library import UserLibraryItem, UserLibraryStatusEnum
from app.models.list import ReadingList
from app.models.list_item import ListItem
from app.models.media_metadata import MediaMetadataCache
from app.models.review import MediaReview
from app.models.saved_list import SavedList
from app.models.user import User
from app.services.stats_metadata import (
    parse_metadata_row,
    schedule_background_enrichment,
    schedule_episode_runtime_backfill,
)

STREAMING_CATEGORIES = {"movie", "series", "anime"}
READING_CATEGORIES = {"book", "comic", "manga"}
ALL_MEDIA_CATEGORIES = ["movie", "series", "anime", "book", "comic", "manga", "game"]

COMPLETED_STATUSES = {"completed", "read"}
IN_PROGRESS_STATUSES = {"watching", "reading", "playing", "endless"}
PLAN_STATUSES = {"plan_to_watch", "plan_to_read", "plan_to_play"}
DROPPED_STATUSES = {"dropped"}


def _status_str(status_val: Any) -> str:
    if hasattr(status_val, "value"):
        return str(status_val.value).lower()
    return str(status_val or "").lower()


def _as_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if not dt:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _extract_year(raw: Any) -> Optional[int]:
    if raw is None:
        return None
    if isinstance(raw, int):
        return raw if 1880 <= raw <= 2100 else None
    m = re.search(r"\b(19\d{2}|20\d{2})\b", str(raw))
    return int(m.group(1)) if m else None


def _resolve_date_bounds(
    range_key: str,
    year: Optional[int],
    date_from: Optional[str],
    date_to: Optional[str],
) -> Tuple[Optional[datetime], Optional[datetime]]:
    now = datetime.now(timezone.utc)
    if range_key == "this_year":
        return datetime(now.year, 1, 1, tzinfo=timezone.utc), now
    if range_key == "last_year":
        y = now.year - 1
        return datetime(y, 1, 1, tzinfo=timezone.utc), datetime(y, 12, 31, 23, 59, 59, tzinfo=timezone.utc)
    if range_key == "last_30_days":
        return now - timedelta(days=30), now
    if range_key == "year" and year and 1990 <= year <= now.year + 1:
        return datetime(year, 1, 1, tzinfo=timezone.utc), datetime(year, 12, 31, 23, 59, 59, tzinfo=timezone.utc)
    if range_key == "custom":
        start_dt: Optional[datetime] = None
        end_dt: Optional[datetime] = None
        if date_from:
            try:
                start_dt = datetime.fromisoformat(date_from[:10]).replace(tzinfo=timezone.utc)
            except Exception:
                start_dt = None
        if date_to:
            try:
                end_dt = datetime.fromisoformat(date_to[:10]).replace(
                    hour=23, minute=59, second=59, tzinfo=timezone.utc
                )
            except Exception:
                end_dt = None
        return start_dt, end_dt
    return None, None


def _count_completed_guides(db: Session, user_id: int) -> Tuple[int, int, List[Dict[str, Any]]]:
    """
    Counts how many guides the user has 100% completed (including adopted extensions)
    and returns the list of user's available guides (created + saved) for Premium filtering.
    """
    saved_ids = [
        r[0]
        for r in db.query(SavedList.list_id)
        .filter(SavedList.user_id == user_id)
        .all()
    ]
    created_guides = (
        db.query(ReadingList)
        .filter(
            ReadingList.creator_id == user_id,
            ~ReadingList.title.like("Tracker:%"),
        )
        .all()
    )
    saved_guides = (
        db.query(ReadingList)
        .filter(
            ReadingList.id.in_(saved_ids),
            ~ReadingList.title.like("Tracker:%"),
        )
        .all()
        if saved_ids
        else []
    )

    guides_by_id: Dict[int, ReadingList] = {}
    for g in created_guides:
        guides_by_id[g.id] = g
    for g in saved_guides:
        guides_by_id[g.id] = g

    available_guides = [
        {"id": g.id, "title": g.title}
        for g in sorted(guides_by_id.values(), key=lambda x: (x.title or "").lower())
    ]

    if not saved_ids:
        return 0, 0, available_guides

    # Load all items of saved guides
    list_items = (
        db.query(ListItem.id, ListItem.list_id)
        .filter(ListItem.list_id.in_(saved_ids))
        .all()
    )
    items_by_guide: Dict[int, Set[int]] = defaultdict(set)
    for li_id, rl_id in list_items:
        items_by_guide[rl_id].add(li_id)

    # Load adopted extension items for saved guides
    adopted_rows = (
        db.query(ListAddition.id, ListAddition.list_id)
        .join(UserAdoptedAddition, UserAdoptedAddition.addition_id == ListAddition.id)
        .filter(
            UserAdoptedAddition.user_id == user_id,
            ListAddition.list_id.in_(saved_ids),
        )
        .all()
    )
    add_ids = [r[0] for r in adopted_rows]
    add_to_guide = {r[0]: r[1] for r in adopted_rows}
    add_items_by_guide: Dict[int, Set[int]] = defaultdict(set)
    if add_ids:
        for ai_id, add_id in (
            db.query(ListAdditionItem.id, ListAdditionItem.addition_id)
            .filter(ListAdditionItem.addition_id.in_(add_ids))
            .all()
        ):
            g_id = add_to_guide.get(add_id)
            if g_id:
                add_items_by_guide[g_id].add(ai_id)

    # Load user's progress on list_items and addition_items
    progress_rows = (
        db.query(ItemProgress.list_item_id, ItemProgress.addition_item_id, ItemProgress.is_completed, ItemProgress.is_skipped)
        .filter(
            ItemProgress.user_id == user_id,
            (ItemProgress.list_item_id.isnot(None)) | (ItemProgress.addition_item_id.isnot(None)),
        )
        .all()
    )
    done_list_items: Set[int] = set()
    done_add_items: Set[int] = set()
    for li_id, ai_id, is_comp, is_skip in progress_rows:
        if is_comp or is_skip:
            if li_id is not None:
                done_list_items.add(li_id)
            if ai_id is not None:
                done_add_items.add(ai_id)

    completed_guides_count = 0
    for g_id in saved_ids:
        base_set = items_by_guide.get(g_id, set())
        ext_set = add_items_by_guide.get(g_id, set())
        total_items = len(base_set) + len(ext_set)
        if total_items == 0:
            continue
        if base_set.issubset(done_list_items) and ext_set.issubset(done_add_items):
            completed_guides_count += 1

    return completed_guides_count, len(saved_guides), available_guides


def _get_guide_external_keys(db: Session, user_id: int, guide_id: int) -> Set[Tuple[str, str]]:
    keys: Set[Tuple[str, str]] = set()
    for it_type, ext_id in (
        db.query(ListItem.item_type, ListItem.external_id)
        .filter(ListItem.list_id == guide_id, ListItem.external_id.isnot(None))
        .all()
    ):
        t = it_type.value if hasattr(it_type, "value") else str(it_type)
        keys.add((t.lower(), str(ext_id)))

    adopted_add_ids = [
        r[0]
        for r in db.query(ListAddition.id)
        .join(UserAdoptedAddition, UserAdoptedAddition.addition_id == ListAddition.id)
        .filter(UserAdoptedAddition.user_id == user_id, ListAddition.list_id == guide_id)
        .all()
    ]
    if adopted_add_ids:
        for it_type, ext_id in (
            db.query(ListAdditionItem.item_type, ListAdditionItem.external_id)
            .filter(ListAdditionItem.addition_id.in_(adopted_add_ids), ListAdditionItem.external_id.isnot(None))
            .all()
        ):
            t = it_type.value if hasattr(it_type, "value") else str(it_type)
            keys.add((t.lower(), str(ext_id)))
    return keys


def compute_user_profile_stats(
    db: Session,
    target_user: User,
    owner_tier: str,
    *,
    range_key: str = "all",
    year: Optional[int] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    category: str = "all",
    status_filter: str = "all",
    min_rating: Optional[float] = None,
    guide_id: Optional[int] = None,
    include_reconsumptions: bool = True,
) -> Dict[str, Any]:
    # 1. Resolve capabilities by profile owner's plan tier
    if owner_tier == "premium":
        advanced_categories = set(ALL_MEDIA_CATEGORIES)
        allowed_ranges = ["all", "this_year", "last_year", "last_30_days", "year", "custom"]
    elif owner_tier == "streaming":
        advanced_categories = set(STREAMING_CATEGORIES)
        allowed_ranges = ["all", "this_year", "last_year", "last_30_days", "year"]
    elif owner_tier == "reading":
        advanced_categories = set(READING_CATEGORIES)
        allowed_ranges = ["all", "this_year", "last_year", "last_30_days", "year"]
    else:
        advanced_categories = set()
        allowed_ranges = ["all"]

    can_filter_status = owner_tier != "free"
    can_filter_rating = owner_tier != "free"
    can_filter_guide = owner_tier == "premium"
    can_toggle_reconsumptions = owner_tier != "free"
    has_cross_media = owner_tier == "premium"
    has_yoy = owner_tier == "premium"

    # Enforce plan limits on incoming query params
    effective_range = range_key if range_key in allowed_ranges else "all"
    effective_status = status_filter if (can_filter_status and status_filter in ("all", "completed", "in_progress", "dropped")) else "all"
    effective_min_rating = min_rating if (can_filter_rating and min_rating is not None and 0.5 <= min_rating <= 5.0) else None
    effective_guide_id = guide_id if (can_filter_guide and guide_id is not None) else None
    effective_include_reconsumptions = bool(include_reconsumptions) if can_toggle_reconsumptions else False
    effective_category = category.lower().strip() if category and category.lower().strip() in ALL_MEDIA_CATEGORIES else "all"

    start_dt, end_dt = _resolve_date_bounds(effective_range, year, date_from, date_to)

    # 2. Fetch user's core tables in minimal queries
    library_items: List[UserLibraryItem] = (
        db.query(UserLibraryItem)
        .filter(
            UserLibraryItem.user_id == target_user.id,
            UserLibraryItem.item_type.in_(ALL_MEDIA_CATEGORIES),
        )
        .all()
    )

    reviews: List[MediaReview] = []
    try:
        reviews = (
            db.query(MediaReview)
            .filter(
                MediaReview.user_id == target_user.id,
                MediaReview.parent_id.is_(None),
                (MediaReview.is_deleted.is_(False)) | (MediaReview.is_deleted.is_(None)),
                MediaReview.rating.isnot(None),
            )
            .all()
        )
    except Exception:
        db.rollback()

    consumptions: List[ConsumptionHistory] = []
    try:
        consumptions = (
            db.query(ConsumptionHistory)
            .filter(
                ConsumptionHistory.user_id == target_user.id,
                ConsumptionHistory.external_id.isnot(None),
            )
            .order_by(ConsumptionHistory.consumed_at.asc())
            .all()
        )
    except Exception:
        db.rollback()

    # Episode / Comic issue progress rows (outerjoin ListItem to map tracking_list_id -> anime vs series accurately;
    # avoid filtering by non-enum strings on ItemProgress.item_type so PostgreSQL enum columns never raise 500)
    unit_progress_rows = []
    try:
        unit_progress_rows = (
            db.query(
                ItemProgress.item_type,
                ItemProgress.external_id,
                ItemProgress.completed_at,
                ListItem.list_id,
                ListItem.runtime_minutes,
            )
            .outerjoin(ListItem, ItemProgress.list_item_id == ListItem.id)
            .filter(
                ItemProgress.user_id == target_user.id,
                ItemProgress.is_completed.is_(True),
                ItemProgress.external_id.isnot(None),
            )
            .all()
        )
    except Exception:
        db.rollback()

    try:
        completed_guides_count, followed_guides_count, available_guides = _count_completed_guides(db, target_user.id)
    except Exception:
        db.rollback()
        completed_guides_count, followed_guides_count, available_guides = 0, 0, []

    # Build maps
    rating_by_key: Dict[Tuple[str, str], float] = {}
    for rev in reviews:
        t = (rev.item_type or "").lower()
        if t in ALL_MEDIA_CATEGORIES and rev.external_id and rev.rating is not None:
            rating_by_key[(t, str(rev.external_id))] = float(rev.rating)

    # Group consumption history per (item_type, external_id)
    consumptions_by_key: Dict[Tuple[str, str], List[datetime]] = defaultdict(list)
    available_years_set: Set[int] = set()
    for c in consumptions:
        t = (c.item_type or "").lower()
        dt = _as_utc(c.consumed_at)
        if not dt:
            continue
        available_years_set.add(dt.year)
        if t in ALL_MEDIA_CATEGORIES and c.external_id:
            consumptions_by_key[(t, str(c.external_id))].append(dt)

    for li in library_items:
        dt = _as_utc(li.completed_at) or _as_utc(li.updated_at)
        if dt:
            available_years_set.add(dt.year)

    # Optional guide filter (Premium)
    guide_keys: Optional[Set[Tuple[str, str]]] = None
    if effective_guide_id is not None:
        guide_keys = _get_guide_external_keys(db, target_user.id, effective_guide_id)

    # 3. Load cached metadata in 1 SQL query & schedule background enrichment for missing items
    ext_ids = list({str(li.external_id) for li in library_items if li.external_id})
    meta_map: Dict[Tuple[str, str], Dict[str, Any]] = {}
    cached_pairs: Set[Tuple[str, str]] = set()
    if ext_ids:
        try:
            meta_rows = (
                db.query(MediaMetadataCache)
                .filter(MediaMetadataCache.external_id.in_(ext_ids))
                .all()
            )
            for row in meta_rows:
                pair = (row.item_type.lower(), str(row.external_id))
                cached_pairs.add(pair)
                if (row.failed_attempts or 0) == 0:
                    meta_map[pair] = parse_metadata_row(row)
        except Exception:
            db.rollback()
            try:
                MediaMetadataCache.__table__.create(bind=db.get_bind(), checkfirst=True)
            except Exception:
                pass

    missing_pairs: List[Tuple[str, str]] = []
    if owner_tier != "free":
        for li in library_items:
            t = (li.item_type or "").lower()
            if t not in advanced_categories:
                continue
            pair = (t, str(li.external_id))
            if pair not in cached_pairs:
                missing_pairs.append(pair)
    enrichment_pending = schedule_background_enrichment(missing_pairs) if missing_pairs else 0

    # 4. Filter library items
    def _in_date_bounds(dt: Optional[datetime]) -> bool:
        if start_dt is None and end_dt is None:
            return True
        if dt is None:
            return False
        if start_dt and dt < start_dt:
            return False
        if end_dt and dt > end_dt:
            return False
        return True

    filtered_items: List[UserLibraryItem] = []
    for li in library_items:
        t = (li.item_type or "").lower()
        key = (t, str(li.external_id))
        st = _status_str(li.status)

        if effective_category != "all" and t != effective_category:
            continue
        if guide_keys is not None and key not in guide_keys:
            continue
        if effective_status == "completed" and st not in COMPLETED_STATUSES:
            continue
        if effective_status == "in_progress" and st not in IN_PROGRESS_STATUSES:
            continue
        if effective_status == "dropped" and st not in DROPPED_STATUSES:
            continue
        if effective_min_rating is not None:
            item_rating = rating_by_key.get(key)
            if item_rating is None or item_rating < effective_min_rating:
                continue

        # Date range filter applies only to categories inside user's advanced plan (or all if Premium)
        if start_dt is not None or end_dt is not None:
            c_dates = consumptions_by_key.get(key, [])
            first_date = c_dates[0] if c_dates else (_as_utc(li.completed_at) or _as_utc(li.updated_at))
            if effective_include_reconsumptions and c_dates:
                if not any(_in_date_bounds(d) for d in c_dates):
                    continue
            else:
                if not _in_date_bounds(first_date):
                    continue

        filtered_items.append(li)

    # 5. Summary & Re-consumptions
    by_cat_stats: Dict[str, Dict[str, int]] = {
        c: {"category": c, "total": 0, "completed": 0, "in_progress": 0, "dropped": 0, "plan": 0, "hundred_percent": 0}
        for c in ALL_MEDIA_CATEGORIES
    }

    total_reconsumptions = 0
    total_consumptions_in_range = 0
    completed_works = 0
    in_progress_works = 0
    dropped_works = 0
    plan_works = 0

    filtered_keys: Set[Tuple[str, str]] = set()
    for li in filtered_items:
        t = (li.item_type or "").lower()
        key = (t, str(li.external_id))
        filtered_keys.add(key)
        st = _status_str(li.status)

        cat_bucket = by_cat_stats[t]
        cat_bucket["total"] += 1
        if st in COMPLETED_STATUSES:
            completed_works += 1
            cat_bucket["completed"] += 1
            if li.is_hundred_percent:
                cat_bucket["hundred_percent"] += 1
        elif st in IN_PROGRESS_STATUSES:
            in_progress_works += 1
            cat_bucket["in_progress"] += 1
        elif st in DROPPED_STATUSES:
            dropped_works += 1
            cat_bucket["dropped"] += 1
        else:
            plan_works += 1
            cat_bucket["plan"] += 1

        c_dates = consumptions_by_key.get(key, [])
        if len(c_dates) > 1:
            if start_dt is not None or end_dt is not None:
                re_dates = [d for d in c_dates[1:] if _in_date_bounds(d)]
                total_reconsumptions += len(re_dates)
            else:
                total_reconsumptions += len(c_dates) - 1

        if effective_include_reconsumptions and c_dates:
            in_r = [d for d in c_dates if _in_date_bounds(d)]
            total_consumptions_in_range += len(in_r) if in_r else (1 if st in COMPLETED_STATUSES else 0)
        elif st in COMPLETED_STATUSES:
            total_consumptions_in_range += 1

    # 6. Ratings (0.5 to 5.0)
    dist_counter: Dict[float, int] = {round(0.5 * i, 1): 0 for i in range(1, 11)}
    rating_values: List[float] = []
    cat_ratings: Dict[str, List[float]] = defaultdict(list)

    for li in filtered_items:
        t = (li.item_type or "").lower()
        r = rating_by_key.get((t, str(li.external_id)))
        if r is not None:
            snapped = round(round(r * 2) / 2, 1)
            snapped = max(0.5, min(5.0, snapped))
            dist_counter[snapped] = dist_counter.get(snapped, 0) + 1
            rating_values.append(r)
            if t in advanced_categories:
                cat_ratings[t].append(r)

    avg_rating = round(sum(rating_values) / len(rating_values), 2) if rating_values else None
    ratings_by_category = [
        {
            "category": c,
            "average": round(sum(cat_ratings[c]) / len(cat_ratings[c]), 2),
            "count": len(cat_ratings[c]),
        }
        for c in ALL_MEDIA_CATEGORIES
        if c in cat_ratings and cat_ratings[c]
    ]

    # 7. Volume / Real Time (gated by advanced_categories)
    # Map tracking_list_id -> (item_type, external_id) so tvm-ep-* episodes are classified accurately
    # and can use exact per-episode runtime_minutes or fall back to their parent show's runtime
    tracking_list_info_map: Dict[int, Tuple[str, str]] = {}
    for li in library_items:
        if li.tracking_list_id and li.item_type:
            tracking_list_info_map[int(li.tracking_list_id)] = (
                str(li.item_type).lower(),
                str(li.external_id or ""),
            )

    # Collect completed episodes & comic issues in date range (deduplicated by external_id)
    series_episodes_count = 0
    anime_episodes_count = 0
    comic_issues_count = 0
    watched_episodes_meta: List[Tuple[bool, Optional[int], Optional[Tuple[str, str]]]] = []
    unit_activity_dates: List[Tuple[datetime, str]] = []
    ep_backfill_targets: List[Tuple[int, str]] = []
    seen_backfill_lists: Set[int] = set()
    seen_unit_ext_ids: Set[str] = set()
    for u_type, u_ext, u_dt, u_list_id, u_runtime in unit_progress_rows:
        dt = _as_utc(u_dt)
        if (start_dt is not None or end_dt is not None) and not _in_date_bounds(dt):
            continue
        uext = str(u_ext or "").strip()
        if not uext or uext in seen_unit_ext_ids:
            continue
        ut = (u_type.value if hasattr(u_type, "value") else str(u_type or "")).lower()
        is_ep = uext.startswith("tvm-ep-") or uext.startswith("al-ep-") or ut in ("episode", "anime_episode")
        is_issue = uext.startswith("metron_issue_") or uext.startswith("cv_issue_") or ut == "comic_issue"
        if not is_ep and not is_issue:
            continue
        seen_unit_ext_ids.add(uext)

        if is_ep:
            parent_info = tracking_list_info_map.get(int(u_list_id)) if u_list_id else None
            parent_type = parent_info[0] if parent_info else None
            is_anime_ep = (
                parent_type == "anime"
                or ut in ("anime", "anime_episode")
                or uext.startswith("anime_")
                or uext.startswith("al-ep-")
            )
            rt_val = int(u_runtime) if isinstance(u_runtime, (int, float)) and u_runtime > 0 else None
            if rt_val is None and uext.startswith("tvm-ep-") and u_list_id and parent_info and parent_info[1]:
                p_type, p_ext = parent_info
                if p_ext.startswith(("tvm_", "tvm-")) or (p_type == "series" and p_ext.isdigit()):
                    lid = int(u_list_id)
                    if lid not in seen_backfill_lists:
                        seen_backfill_lists.add(lid)
                        ep_backfill_targets.append((lid, p_ext))

            if is_anime_ep:
                if effective_category in ("all", "anime"):
                    anime_episodes_count += 1
                    watched_episodes_meta.append((True, rt_val, parent_info))
                    if dt:
                        unit_activity_dates.append((dt, "anime"))
            else:
                if effective_category in ("all", "series"):
                    series_episodes_count += 1
                    watched_episodes_meta.append((False, rt_val, parent_info))
                    if dt:
                        unit_activity_dates.append((dt, "series"))
        elif is_issue:
            if effective_category in ("all", "comic"):
                comic_issues_count += 1
                if dt:
                    unit_activity_dates.append((dt, "comic"))

    if owner_tier != "free" and ep_backfill_targets:
        enrichment_pending += schedule_episode_runtime_backfill(ep_backfill_targets)

    volume_block: Dict[str, Any] = {
        "streaming": None,
        "reading": None,
        "games": None,
    }

    if advanced_categories & STREAMING_CATEGORIES:
        total_minutes = 0
        movies_completed = 0
        is_estimated = False
        series_runtimes: List[int] = []
        anime_runtimes: List[int] = []

        for li in filtered_items:
            t = (li.item_type or "").lower()
            if t not in STREAMING_CATEGORIES:
                continue
            st = _status_str(li.status)
            key = (t, str(li.external_id))
            meta = meta_map.get(key) or {}
            rt = meta.get("runtime_minutes")

            if t == "movie" and st in COMPLETED_STATUSES:
                c_dates = consumptions_by_key.get(key, [])
                if effective_include_reconsumptions and c_dates:
                    mult = max(1, sum(1 for d in c_dates if _in_date_bounds(d)))
                else:
                    mult = 1
                movies_completed += mult
                if rt:
                    total_minutes += rt * mult
                else:
                    total_minutes += 110 * mult
                    is_estimated = True
            elif t == "series" and rt:
                series_runtimes.append(rt)
            elif t == "anime" and rt:
                anime_runtimes.append(rt)

        avg_series_rt = int(round(sum(series_runtimes) / len(series_runtimes))) if series_runtimes else 42
        avg_anime_rt = int(round(sum(anime_runtimes) / len(anime_runtimes))) if anime_runtimes else 24

        for is_anime_ep, ep_rt, parent_info in watched_episodes_meta:
            if ep_rt is not None:
                total_minutes += ep_rt
                continue
            show_rt = None
            if parent_info and parent_info[1]:
                show_meta = meta_map.get(parent_info) or {}
                srt = show_meta.get("runtime_minutes")
                if isinstance(srt, (int, float)) and srt > 0:
                    show_rt = int(srt)
            if show_rt is not None:
                total_minutes += show_rt
                is_estimated = True
            else:
                total_minutes += avg_anime_rt if is_anime_ep else avg_series_rt
                is_estimated = True

        days = total_minutes // 1440
        rem = total_minutes % 1440
        hours = rem // 60
        mins = rem % 60

        volume_block["streaming"] = {
            "total_minutes": total_minutes,
            "days": days,
            "hours": hours,
            "minutes": mins,
            "movies_completed": movies_completed,
            "episodes_watched": series_episodes_count + anime_episodes_count,
            "series_episodes": series_episodes_count,
            "anime_episodes": anime_episodes_count,
            "is_estimated": is_estimated,
        }

    if advanced_categories & READING_CATEGORIES:
        pages_read = 0
        manga_volumes = 0
        manga_chapters = 0
        books_completed = 0
        comics_completed = 0
        manga_completed = 0

        for li in filtered_items:
            t = (li.item_type or "").lower()
            if t not in READING_CATEGORIES:
                continue
            st = _status_str(li.status)
            key = (t, str(li.external_id))
            meta = meta_map.get(key) or {}

            if t == "book":
                c_dates = consumptions_by_key.get(key, [])
                mult = max(1, sum(1 for d in c_dates if _in_date_bounds(d))) if (effective_include_reconsumptions and c_dates and st in COMPLETED_STATUSES) else 1
                if st in COMPLETED_STATUSES:
                    books_completed += mult
                    book_pages = li.total_pages or li.pages_read or meta.get("page_count") or 0
                    pages_read += book_pages * mult
                else:
                    pages_read += li.pages_read or 0
            elif t == "comic":
                if st in COMPLETED_STATUSES:
                    comics_completed += 1
            elif t == "manga":
                if st in COMPLETED_STATUSES:
                    manga_completed += 1
                    manga_volumes += meta.get("volumes") or 0
                    manga_chapters += meta.get("chapters") or 0
                elif li.pages_read:
                    manga_chapters += li.pages_read

        volume_block["reading"] = {
            "pages_read": pages_read,
            "comic_issues_read": comic_issues_count,
            "manga_volumes": manga_volumes,
            "manga_chapters": manga_chapters,
            "books_completed": books_completed,
            "comics_completed": comics_completed,
            "manga_completed": manga_completed,
        }

    if "game" in advanced_categories:
        games_completed = 0
        games_hundred = 0
        games_playing = 0
        games_endless = 0
        total_playtime_minutes = 0
        game_platforms_set: Set[str] = set()

        for li in filtered_items:
            if (li.item_type or "").lower() != "game":
                continue
            st = _status_str(li.status)
            if st in COMPLETED_STATUSES:
                games_completed += 1
                if li.is_hundred_percent:
                    games_hundred += 1
            elif st == "endless":
                games_endless += 1
            elif st == "playing":
                games_playing += 1
            if li.pages_read and li.pages_read > 0:
                total_playtime_minutes += int(li.pages_read)
            meta = meta_map.get(("game", str(li.external_id))) or {}
            for p in meta.get("platforms") or []:
                game_platforms_set.add(p)

        volume_block["games"] = {
            "completed": games_completed,
            "hundred_percent": games_hundred,
            "playing": games_playing,
            "endless": games_endless,
            "platforms_count": len(game_platforms_set),
            "total_playtime_minutes": total_playtime_minutes,
            "playtime_hours": total_playtime_minutes // 60,
            "playtime_minutes": total_playtime_minutes % 60,
        }

    # 8. Monthly Activity, Pace/Streaks, DNA & YoY (for paid tiers only)
    monthly_activity: List[Dict[str, Any]] = []
    dna_block: Optional[Dict[str, Any]] = None
    pace_block: Optional[Dict[str, Any]] = None

    if owner_tier != "free":
        now = datetime.now(timezone.utc)
        # Collect dated consumption events for items in advanced_categories
        events: List[Tuple[datetime, str]] = []
        yoy_events: List[Tuple[datetime, str]] = []

        for li in filtered_items:
            t = (li.item_type or "").lower()
            if t not in advanced_categories:
                continue
            key = (t, str(li.external_id))
            st = _status_str(li.status)
            c_dates = consumptions_by_key.get(key, [])

            if c_dates:
                selected_dates = c_dates if effective_include_reconsumptions else [c_dates[0]]
                for d in selected_dates:
                    yoy_events.append((d, t))
                    if _in_date_bounds(d):
                        events.append((d, t))
            elif st in COMPLETED_STATUSES:
                fallback_dt = _as_utc(li.completed_at) or _as_utc(li.updated_at)
                if fallback_dt:
                    yoy_events.append((fallback_dt, t))
                    if _in_date_bounds(fallback_dt):
                        events.append((fallback_dt, t))

        # Determine 12-month window (or year window) for monthly chart
        month_buckets: List[Tuple[int, int]] = []
        if effective_range == "this_year":
            month_buckets = [(now.year, m) for m in range(1, 13)]
        elif effective_range == "last_year":
            month_buckets = [(now.year - 1, m) for m in range(1, 13)]
        elif effective_range == "year" and year:
            month_buckets = [(year, m) for m in range(1, 13)]
        else:
            # Last 12 months ending current month
            cur_y, cur_m = now.year, now.month
            for i in range(11, -1, -1):
                m_idx = cur_m - i
                y_val = cur_y
                while m_idx <= 0:
                    m_idx += 12
                    y_val -= 1
                month_buckets.append((y_val, m_idx))

        bucket_map: Dict[str, Dict[str, Any]] = {}
        for y_val, m_val in month_buckets:
            mk = f"{y_val:04d}-{m_val:02d}"
            bucket_map[mk] = {
                "month": mk,
                "year": y_val,
                "month_num": m_val,
                "total": 0,
                "streaming": 0,
                "reading": 0,
                "games": 0,
            }

        all_month_counts: Counter = Counter()
        week_set: Set[Tuple[int, int]] = set()
        for dt, t in events:
            mk = f"{dt.year:04d}-{dt.month:02d}"
            all_month_counts[mk] += 1
            iso = dt.isocalendar()
            week_set.add((iso.year, iso.week))
            if mk in bucket_map:
                bucket_map[mk]["total"] += 1
                if t in STREAMING_CATEGORIES:
                    bucket_map[mk]["streaming"] += 1
                elif t in READING_CATEGORIES:
                    bucket_map[mk]["reading"] += 1
                elif t == "game":
                    bucket_map[mk]["games"] += 1

        # Include episode (series/anime) and comic issue activity in weekly streak
        for u_dt, u_cat in unit_activity_dates:
            if u_cat in advanced_categories:
                iso_u = u_dt.isocalendar()
                week_set.add((iso_u.year, iso_u.week))

        monthly_activity = list(bucket_map.values())

        # DNA (Top tastes)
        genre_counter: Counter = Counter()
        decade_counter: Counter = Counter()
        studio_counter: Counter = Counter()
        creator_counter: Counter = Counter()
        platform_counter: Counter = Counter()

        for li in filtered_items:
            t = (li.item_type or "").lower()
            if t not in advanced_categories:
                continue
            key = (t, str(li.external_id))
            meta = meta_map.get(key) or {}

            for g in meta.get("genres") or []:
                genre_counter[g] += 1
            for s in meta.get("studios") or []:
                studio_counter[s] += 1
            for cr in meta.get("creators") or []:
                creator_counter[cr] += 1
            if t == "game" and "game" in advanced_categories:
                for p in meta.get("platforms") or []:
                    platform_counter[p] += 1

            yr = meta.get("release_year") or _extract_year(li.release_date)
            if yr:
                dec = f"{(yr // 10) * 10}s"
                decade_counter[dec] += 1

        top_decade_items = sorted(
            [{"decade": k, "count": v} for k, v in decade_counter.most_common(8)],
            key=lambda x: x["decade"],
        )
        dna_block = {
            "top_genres": [{"name": k, "count": v} for k, v in genre_counter.most_common(8)],
            "top_decades": top_decade_items,
            "top_studios": [{"name": k, "count": v} for k, v in studio_counter.most_common(6)],
            "top_creators": [{"name": k, "count": v} for k, v in creator_counter.most_common(6)],
            "top_platforms": [{"name": k, "count": v} for k, v in platform_counter.most_common(6)] if "game" in advanced_categories else [],
        }

        # Pace & weekly streaks
        sorted_weeks = sorted(week_set)
        longest_streak = 0
        current_streak = 0
        if sorted_weeks:
            # Convert ISO (year, week) to Monday date for exact week-to-week comparison
            week_mondays = sorted({datetime.fromisocalendar(y_w[0], y_w[1], 1).date() for y_w in sorted_weeks})
            run = 1
            longest_streak = 1
            for idx in range(1, len(week_mondays)):
                if (week_mondays[idx] - week_mondays[idx - 1]).days == 7:
                    run += 1
                    if run > longest_streak:
                        longest_streak = run
                else:
                    run = 1
            today_monday = datetime.fromisocalendar(now.isocalendar().year, now.isocalendar().week, 1).date()
            if (today_monday - week_mondays[-1]).days <= 7:
                # Walk backwards to compute current streak
                cur = 1
                for idx in range(len(week_mondays) - 1, 0, -1):
                    if (week_mondays[idx] - week_mondays[idx - 1]).days == 7:
                        cur += 1
                    else:
                        break
                current_streak = cur

        active_weeks_count = max(1, len(week_set))
        avg_per_week = round(len(events) / active_weeks_count, 1) if events else 0.0
        most_active = all_month_counts.most_common(1)[0] if all_month_counts else None

        streaming_events_count = sum(1 for _, t in events if t in STREAMING_CATEGORIES)
        streaming_per_week = round((streaming_events_count + series_episodes_count + anime_episodes_count) / active_weeks_count, 1) if (advanced_categories & STREAMING_CATEGORIES) else None
        reading_pages = (volume_block.get("reading") or {}).get("pages_read", 0)
        reading_pages_per_week = round(reading_pages / active_weeks_count, 1) if (advanced_categories & READING_CATEGORIES) else None

        yoy_block = None
        if has_yoy:
            cy = now.year
            py = now.year - 1
            cur_by_m = Counter()
            prev_by_m = Counter()
            for dt, _ in yoy_events:
                if dt.year == cy:
                    cur_by_m[dt.month] += 1
                elif dt.year == py:
                    prev_by_m[dt.month] += 1
            cur_tot = sum(cur_by_m.values())
            prev_tot = sum(prev_by_m.values())
            delta_pct = round(((cur_tot - prev_tot) / prev_tot) * 100, 1) if prev_tot > 0 else (100.0 if cur_tot > 0 else 0.0)
            yoy_block = {
                "current_year": cy,
                "previous_year": py,
                "current_total": cur_tot,
                "previous_total": prev_tot,
                "delta_pct": delta_pct,
                "monthly_comparison": [
                    {"month_num": m, "current": cur_by_m.get(m, 0), "previous": prev_by_m.get(m, 0)}
                    for m in range(1, 13)
                ],
            }

        pace_block = {
            "avg_per_week": avg_per_week,
            "streaming_per_week": streaming_per_week,
            "reading_pages_per_week": reading_pages_per_week,
            "most_active_month": {"month": most_active[0], "count": most_active[1]} if most_active else None,
            "current_streak_weeks": current_streak,
            "longest_streak_weeks": longest_streak,
            "yoy": yoy_block,
        }

    return {
        "owner_tier": owner_tier,
        "capabilities": {
            "advanced_categories": sorted(list(advanced_categories)),
            "allowed_ranges": allowed_ranges,
            "can_filter_status": can_filter_status,
            "can_filter_rating": can_filter_rating,
            "can_filter_guide": can_filter_guide,
            "can_toggle_reconsumptions": can_toggle_reconsumptions,
            "has_cross_media": has_cross_media,
            "has_yoy": has_yoy,
        },
        "applied_filters": {
            "range": effective_range,
            "year": year if effective_range == "year" else None,
            "date_from": date_from if effective_range == "custom" else None,
            "date_to": date_to if effective_range == "custom" else None,
            "category": effective_category,
            "status": effective_status,
            "min_rating": effective_min_rating,
            "guide_id": effective_guide_id,
            "include_reconsumptions": effective_include_reconsumptions,
        },
        "available_years": sorted(list(available_years_set), reverse=True),
        "available_guides": available_guides if can_filter_guide else [],
        "enrichment_pending": enrichment_pending,
        "summary": {
            "unique_works": len(filtered_items),
            "completed_works": completed_works,
            "in_progress_works": in_progress_works,
            "dropped_works": dropped_works,
            "plan_works": plan_works,
            "total_reconsumptions": total_reconsumptions,
            "total_consumptions": total_consumptions_in_range,
            "completed_guides_count": completed_guides_count,
            "followed_guides_count": followed_guides_count,
            "by_category": [by_cat_stats[c] for c in ALL_MEDIA_CATEGORIES if by_cat_stats[c]["total"] > 0],
        },
        "ratings": {
            "average": avg_rating,
            "total_rated": len(rating_values),
            "distribution": [{"rating": k, "count": dist_counter[k]} for k in sorted(dist_counter.keys())],
            "by_category": ratings_by_category,
        },
        "volume": volume_block,
        "monthly_activity": monthly_activity,
        "dna": dna_block,
        "pace": pace_block,
    }
