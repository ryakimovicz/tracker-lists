from datetime import datetime, timezone, timedelta
import json
import logging
from typing import List, Dict, Any, Optional

logger = logging.getLogger(__name__)
from pydantic import BaseModel
from fastapi import APIRouter, Depends, HTTPException, status, Query, Request, BackgroundTasks
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.api.deps import get_current_user, get_current_user_optional
from app.models.user import User
from app.models.list import ReadingList, VisibilityEnum
from app.models.list_item import ListItem, ItemTypeEnum
from app.models.saved_list import SavedList
from app.models.item_progress import ItemProgress
from app.models.addition import ListAddition, UserAdoptedAddition
from app.models.social import ListVote
from app.services.tvmaze import TVMazeService
from app.services.guide_translation import (
    get_request_lang,
    get_translated_guide_fields,
    translate_guide_incremental,
)
from app.models.library import UserLibraryItem, UserLibraryStatusEnum
from app.models.activity import UserActivityLog
from app.models.consumption import ConsumptionHistory
from app.api.v1.users import check_user_is_pro
from app.core.config import settings
from app.schemas.list import (
    ReadingListCreate,
    ReadingListUpdate,
    ReadingListResponse,
    ReadingListDetailsResponse,
    ListItemCreate,
    ListItemUpdate,
    ListItemResponse,
    ListItemProgressResponse,
    TVImportRequest,
    TVImportType,
    SectionBulkActionRequest,
    BulkToggleRequest,
    BulkSkipRequest,
    ToggleSeriesEpisodeRequest,
    BulkToggleSeasonRequest,
    BulkToggleAllSeasonsRequest,
    ExploreGuideItem,
    ExploreGuidesResponse
)

router = APIRouter()

def _extract_flow_item_ids(flow) -> set:
    ids = set()
    if not isinstance(flow, list):
        return ids
    for el in flow:
        if not isinstance(el, dict):
            continue
        for it in (el.get("items") or []):
            if isinstance(it, dict) and it.get("id") is not None:
                ids.add(it["id"])
        for sub in (el.get("subblocks") or []):
            if isinstance(sub, dict):
                for si in (sub.get("items") or []):
                    if isinstance(si, dict) and si.get("id") is not None:
                        ids.add(si["id"])
                for ai in (sub.get("after_items") or []):
                    if isinstance(ai, dict) and ai.get("id") is not None:
                        ids.add(ai["id"])
        for blk in (el.get("blocks") or []):
            ids.update(_extract_flow_item_ids([blk]))
    return ids


def _get_guide_visible_items(rl: ReadingList) -> list:
    all_items = rl.items or []
    sec_desc = rl.section_descriptions if isinstance(rl.section_descriptions, dict) else {}
    flow = sec_desc.get("flow")
    if not flow and rl.visibility == VisibilityEnum.DRAFT:
        flow = sec_desc.get("draft_flow")
    flow_ids = _extract_flow_item_ids(flow)
    if flow_ids:
        filtered = [it for it in all_items if it.id in flow_ids]
        if filtered:
            return filtered
    return all_items


def _compute_user_guide_full_stats_map(db: Session, user_id: Optional[int], reading_lists: list) -> dict:
    """Return {list_id: dict} with progress percentage, completion flag, and base/extension breakdown for guides the user follows (SavedList)."""
    if not user_id or not reading_lists:
        return {}
    list_ids = [rl.id for rl in reading_lists if rl and rl.id is not None]
    if not list_ids:
        return {}
    saved_ids = {
        row[0]
        for row in db.query(SavedList.list_id).filter(
            SavedList.user_id == user_id,
            SavedList.list_id.in_(list_ids)
        ).all()
    }
    if not saved_ids:
        return {}

    visible_by_list = {}
    all_item_ids = []
    for rl in reading_lists:
        if rl and rl.id in saved_ids and rl.id not in visible_by_list:
            vis = _get_guide_visible_items(rl)
            visible_by_list[rl.id] = vis
            all_item_ids.extend(it.id for it in vis)

    prog_map = {}
    if all_item_ids:
        progs = db.query(
            ItemProgress.list_item_id,
            ItemProgress.is_completed,
            ItemProgress.is_skipped
        ).filter(
            ItemProgress.user_id == user_id,
            ItemProgress.list_item_id.in_(all_item_ids)
        ).all()
        for lid, is_comp, is_skip in progs:
            prog_map[lid] = (bool(is_comp), bool(is_skip))

    from app.models.addition import ListAdditionItem
    from app.api.v1.additions import _get_user_active_and_paused_additions, _get_item_progress_map

    user_obj = db.query(User).filter(User.id == user_id).first()

    result = {}
    for lid, vis in visible_by_list.items():
        base_total = len(vis)
        base_completed = 0
        base_skipped = 0
        base_ext_keys = set()
        for it in vis:
            if it.external_id:
                t_str = it.item_type.value if hasattr(it.item_type, "value") else str(it.item_type)
                base_ext_keys.add((t_str, str(it.external_id)))
            is_comp, is_skip = prog_map.get(it.id, (False, False))
            if is_comp:
                base_completed += 1
            elif is_skip:
                base_skipped += 1

        ext_count = 0
        ext_total = 0
        ext_completed = 0
        ext_skipped = 0
        if user_obj:
            _, _, active_ext_ids, _ = _get_user_active_and_paused_additions(db, user_obj, lid)
            ext_count = len(active_ext_ids)
            if active_ext_ids:
                ext_items = db.query(ListAdditionItem).filter(
                    ListAdditionItem.addition_id.in_(list(active_ext_ids))
                ).all()
                ext_prog_map = _get_item_progress_map(db, user_id, ext_items)
                seen_ext_keys = set(base_ext_keys)
                for eit in ext_items:
                    if eit.external_id:
                        t_str = eit.item_type.value if hasattr(eit.item_type, "value") else str(eit.item_type)
                        key = (t_str, str(eit.external_id))
                        if key in seen_ext_keys:
                            continue
                        seen_ext_keys.add(key)
                    ext_total += 1
                    e_comp, e_skip = ext_prog_map.get(eit.id, (False, False))
                    if e_comp:
                        ext_completed += 1
                    elif e_skip:
                        ext_skipped += 1

        completed = base_completed + ext_completed
        skipped = base_skipped + ext_skipped
        effective_total = max(0, (base_total + ext_total) - skipped)
        is_completed = bool(effective_total > 0 and completed >= effective_total)
        if effective_total > 0:
            raw_pct = round((completed / effective_total) * 100)
            pct = 100 if is_completed else min(99, raw_pct)
        else:
            pct = 0

        result[lid] = {
            "pct": float(pct),
            "completed": completed,
            "effective_total": effective_total,
            "is_completed": is_completed,
            "base_total": base_total,
            "base_completed": base_completed,
            "base_skipped": base_skipped,
            "extensions_count": ext_count,
            "ext_total": ext_total,
            "ext_completed": ext_completed,
            "ext_skipped": ext_skipped,
        }
    return result


def _compute_user_guide_progress_details_map(db: Session, user_id: Optional[int], reading_lists: list) -> dict:
    """Return {list_id: (progress_percentage, completed_count, effective_total)} for guides the user follows (SavedList)."""
    stats_map = _compute_user_guide_full_stats_map(db, user_id, reading_lists)
    return {
        lid: (vals["pct"], vals["completed"], vals["effective_total"])
        for lid, vals in stats_map.items()
    }


def _compute_user_guide_progress_map(db: Session, user_id: Optional[int], reading_lists: list) -> dict:
    """Return {list_id: progress_percentage} only for guides the user follows (SavedList)."""
    details = _compute_user_guide_progress_details_map(db, user_id, reading_lists)
    return {lid: vals[0] for lid, vals in details.items()}


def _compute_guide_ratings_map(db: Session, reading_lists: list) -> dict:
    """Return {list_id: (average_rating, ratings_count)} from MediaReview (item_type='guide'),
    falling back to legacy ListVote rows when no MediaReview ratings exist."""
    if not reading_lists:
        return {}
    from app.models.review import MediaReview
    list_ids = [rl.id for rl in reading_lists if rl and rl.id is not None]
    if not list_ids:
        return {}
    ext_ids = [str(lid) for lid in list_ids]

    rows = db.query(MediaReview.external_id, MediaReview.rating).filter(
        MediaReview.item_type == "guide",
        MediaReview.external_id.in_(ext_ids),
        MediaReview.parent_id.is_(None),
        MediaReview.rating.isnot(None),
        MediaReview.is_deleted == False
    ).all()

    by_list = {}
    for ext_id, rating in rows:
        try:
            lid = int(ext_id)
        except (TypeError, ValueError):
            continue
        if rating is not None and float(rating) > 0:
            by_list.setdefault(lid, []).append(float(rating))

    result = {}
    for rl in reading_lists:
        if not rl or rl.id is None:
            continue
        ratings = by_list.get(rl.id)
        if ratings:
            result[rl.id] = (round(sum(ratings) / len(ratings), 1), len(ratings))
        else:
            legacy = [float(v.rating) for v in (rl.votes or []) if v.rating is not None and float(v.rating) > 0]
            if legacy:
                result[rl.id] = (round(sum(legacy) / len(legacy), 1), len(legacy))
            else:
                result[rl.id] = (None, 0)
    return result


# 0. Explore Guides: Populares, Mejor Valoradas, Más Guardadas, Nuevas
@router.get("/explore", response_model=ExploreGuidesResponse)
def get_explore_guides(
    request: Request,
    period: str = "all",
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    req_lang = get_request_lang(request)
    # Query all public reading lists
    lists = db.query(ReadingList).filter(
        ReadingList.visibility == VisibilityEnum.PUBLIC
    ).all()

    user_progress_details_map = _compute_user_guide_progress_details_map(
        db, current_user.id if current_user else None, lists
    )
    ratings_map = _compute_guide_ratings_map(db, lists)

    period_days = 7 if period == "7d" else (30 if period == "30d" else None)
    cutoff_utc = (datetime.now(timezone.utc) - timedelta(days=period_days)) if period_days else None

    def _is_recent(dt) -> bool:
        if not cutoff_utc or dt is None:
            return False
        dt_utc = dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)
        return dt_utc >= cutoff_utc

    recent_reviews_map = {}
    if cutoff_utc and lists:
        from app.models.review import MediaReview
        ext_ids = [str(rl.id) for rl in lists if rl and rl.id is not None]
        if ext_ids:
            cutoff_naive = cutoff_utc.replace(tzinfo=None)
            recent_rows = db.query(MediaReview.external_id, MediaReview.rating).filter(
                MediaReview.item_type == "guide",
                MediaReview.external_id.in_(ext_ids),
                MediaReview.parent_id.is_(None),
                MediaReview.rating.isnot(None),
                MediaReview.is_deleted == False,
                MediaReview.created_at >= cutoff_naive,
            ).all()
            for ext_id, r_val in recent_rows:
                try:
                    lid = int(ext_id)
                except (TypeError, ValueError):
                    continue
                if r_val is not None and float(r_val) > 0:
                    recent_reviews_map.setdefault(lid, []).append(float(r_val))

    guide_items = []
    for l in lists:
        visible_items = _get_guide_visible_items(l)
        if len(visible_items) < 2:
            continue

        covers = []
        media_types = set()
        media_type_counts = {}
        for it in visible_items:
            if it.image_url and it.image_url not in covers and len(covers) < 4:
                covers.append(it.image_url)
            if it.item_type:
                m_type = (it.item_type.value if hasattr(it.item_type, 'value') else str(it.item_type)).lower()
                media_types.add(m_type)
                media_type_counts[m_type] = media_type_counts.get(m_type, 0) + 1

        saves = l.saved_by_users or []
        comments = l.comments or []

        avg_rating, votes_count = ratings_map.get(l.id, (None, 0))
        saves_count = len(saves)
        comments_count = len(comments)

        pop_score = (saves_count * 3) + (votes_count * (avg_rating or 0) * 0.6) + (comments_count * 2)

        if cutoff_utc:
            recent_saves = sum(1 for s in saves if _is_recent(getattr(s, 'saved_at', None)))
            recent_comments = sum(
                1 for c in comments
                if not getattr(c, 'is_deleted', False) and _is_recent(getattr(c, 'created_at', None))
            )
            r_ratings = recent_reviews_map.get(l.id, [])
            recent_votes_count = len(r_ratings)
            recent_avg = (sum(r_ratings) / recent_votes_count) if recent_votes_count > 0 else 0
            recent_creation_bonus = 1.0 if _is_recent(l.created_at) else 0.0
            period_score = (recent_saves * 3) + (recent_votes_count * recent_avg * 0.6) + (recent_comments * 2) + recent_creation_bonus
        else:
            period_score = pop_score

        creator_name = l.creator.username if l.creator else "Comunidad de Pathd"
        creator_photo = getattr(l.creator, 'photo_url', None) or getattr(l.creator, 'profile_image_url', None) if l.creator else None
        creator_is_pro = check_user_is_pro(l.creator) if l.creator else False
        sec_desc = l.section_descriptions if isinstance(l.section_descriptions, dict) else {}
        guide_accent = sec_desc.get("accent_color") if creator_is_pro else None
        guide_banner = sec_desc.get("banner_url") if creator_is_pro else None
        guide_banner_pos = sec_desc.get("banner_position") if creator_is_pro else None

        prog_det = user_progress_details_map.get(l.id)
        tr_title, tr_desc, _ = get_translated_guide_fields(l, req_lang)
        guide_item = ExploreGuideItem(
            id=l.id,
            title=tr_title,
            description=tr_desc,
            created_at=l.created_at,
            creator_id=l.creator_id,
            creator_username=creator_name,
            creator_photo_url=creator_photo,
            items_count=len(visible_items),
            saves_count=saves_count,
            votes_count=votes_count,
            average_rating=avg_rating,
            covers=covers,
            media_types=sorted(list(media_types)),
            media_type_counts=media_type_counts,
            accent_color=guide_accent,
            banner_url=guide_banner,
            banner_position=guide_banner_pos,
            user_progress_percentage=prog_det[0] if prog_det else None,
            user_completed_count=prog_det[1] if prog_det else None,
            user_effective_total=prog_det[2] if prog_det else None
        )
        guide_items.append((guide_item, pop_score, avg_rating or 0, saves_count, l.created_at, period_score))

    # 1. Más Populares (supports period='all'|'30d'|'7d', falling back to all-time pop_score as tiebreaker)
    populares = [
        item[0] for item in sorted(
            guide_items,
            key=lambda x: (x[5], x[1], x[2], x[3], x[4]),
            reverse=True
        )[:20]
    ]

    # 2. Mejor Valoradas
    mejor_valoradas = [
        item[0] for item in sorted(
            guide_items,
            key=lambda x: (x[2], x[1], x[3]),
            reverse=True
        )[:20]
    ]

    # 3. Más Guardadas
    mas_guardadas = [
        item[0] for item in sorted(
            guide_items,
            key=lambda x: (x[3], x[1], x[4]),
            reverse=True
        )[:20]
    ]

    # 4. Nuevas
    nuevas = [
        item[0] for item in sorted(
            guide_items,
            key=lambda x: x[4],
            reverse=True
        )[:20]
    ]

    return ExploreGuidesResponse(
        populares=populares,
        mejor_valoradas=mejor_valoradas,
        mas_guardadas=mas_guardadas,
        nuevas=nuevas
    )

# 1. Feed: Get public lists
@router.get("/", response_model=List[ReadingListResponse])
def get_public_lists(
    request: Request,
    skip: int = 0,
    limit: int = 20,
    db: Session = Depends(get_db)
):
    req_lang = get_request_lang(request)
    lists = db.query(ReadingList).filter(
        ReadingList.visibility == VisibilityEnum.PUBLIC
    ).order_by(ReadingList.created_at.desc()).offset(skip).limit(limit).all()
    out = []
    for rl in lists:
        res_item = ReadingListResponse.model_validate(rl)
        tr_title, tr_desc, _ = get_translated_guide_fields(rl, req_lang)
        res_item.title = tr_title
        res_item.description = tr_desc
        out.append(res_item)
    return out

def _get_user_real_created_guide_ids(db: Session, user_id: int) -> List[int]:
    """Return IDs of real user-created guides ordered by created_at asc, excluding internal Tracker lists."""
    tracker_ids = {
        row[0]
        for row in db.query(UserLibraryItem.tracking_list_id).filter(
            UserLibraryItem.tracking_list_id.isnot(None)
        ).all()
    }
    rows = db.query(ReadingList.id, ReadingList.title).filter(
        ReadingList.creator_id == user_id
    ).order_by(ReadingList.created_at.asc()).all()
    return [
        rid for rid, title in rows
        if rid not in tracker_ids and not (title and title.startswith("Tracker: "))
    ]


# 2. Create a reading list
@router.post("/", response_model=ReadingListResponse, status_code=status.HTTP_201_CREATED)
def create_list(
    list_in: ReadingListCreate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    from app.api.v1.users import get_effective_plan_tier
    is_premium_tier = (get_effective_plan_tier(current_user) == "premium")
    if not is_premium_tier:
        # Only Premium users can create private or unlisted guides; public guides are unlimited for all users
        intended = "public"
    else:
        # Enforce draft state on initial creation, saving intended visibility inside section_descriptions
        intended = list_in.visibility.value if list_in.visibility else "public"

    new_list = ReadingList(
        creator_id=current_user.id,
        title=list_in.title,
        description=list_in.description,
        visibility=VisibilityEnum.DRAFT,
        section_importances=list_in.section_importances,
        section_descriptions={
            "flow": [],
            "draft_flow": [],
            "draft_title": list_in.title,
            "draft_description": list_in.description,
            "intended_visibility": intended
        }
    )
    db.add(new_list)
    db.commit()
    db.refresh(new_list)

    # Automatically follow/save the newly created guide for the creator
    saved = SavedList(user_id=current_user.id, list_id=new_list.id)
    db.add(saved)
    db.commit()

    background_tasks.add_task(translate_guide_incremental, new_list.id)

    return new_list

def _is_tracker_list(db: Session, reading_list: Optional[ReadingList]) -> bool:
    if not reading_list:
        return False
    if reading_list.title and reading_list.title.startswith("Tracker: "):
        return True
    return db.query(UserLibraryItem.id).filter(
        UserLibraryItem.tracking_list_id == reading_list.id
    ).first() is not None


def _get_user_consumed_external_ids(db: Session, user_id: int, candidate_external_ids: list) -> set:
    if not candidate_external_ids:
        return set()
    unique_ids = list({eid for eid in candidate_external_ids if eid})
    if not unique_ids:
        return set()

    from app.models.consumption import ConsumptionHistory
    consumed = set()

    prog_rows = db.query(ItemProgress.external_id).filter(
        ItemProgress.user_id == user_id,
        ItemProgress.external_id.in_(unique_ids),
        ItemProgress.is_completed == True
    ).all()
    for (eid,) in prog_rows:
        if eid:
            consumed.add(eid)

    ch_rows = db.query(ConsumptionHistory.external_id).filter(
        ConsumptionHistory.user_id == user_id,
        ConsumptionHistory.external_id.in_(unique_ids)
    ).all()
    for (eid,) in ch_rows:
        if eid:
            consumed.add(eid)

    lib_rows = db.query(UserLibraryItem.external_id).filter(
        UserLibraryItem.user_id == user_id,
        UserLibraryItem.external_id.in_(unique_ids),
        UserLibraryItem.status.in_([UserLibraryStatusEnum.COMPLETED, UserLibraryStatusEnum.READ])
    ).all()
    for (eid,) in lib_rows:
        if eid:
            consumed.add(eid)

    return consumed


def _detach_legacy_guide_progress(db: Session, user_id: int, progress: ItemProgress) -> None:
    """If a guide ItemProgress row still holds a global external_id, split it cleanly so
    guide-local toggles/skips never mutate global library/tracker progress."""
    if not progress or not progress.external_id:
        return
    old_ext_id = progress.external_id
    old_item_type = progress.item_type
    old_was_completed = bool(progress.is_completed)
    old_completed_at = progress.completed_at

    progress.external_id = None
    progress.item_type = None
    db.flush()

    if old_was_completed:
        existing_global = db.query(ItemProgress).filter(
            ItemProgress.user_id == user_id,
            ItemProgress.item_type == old_item_type,
            ItemProgress.external_id == old_ext_id
        ).first()
        if not existing_global:
            db.add(ItemProgress(
                user_id=user_id,
                item_type=old_item_type,
                external_id=old_ext_id,
                list_item_id=None,
                is_completed=True,
                is_skipped=False,
                completed_at=old_completed_at or datetime.now(timezone.utc)
            ))
            db.flush()


def _ensure_global_external_progress(db: Session, user_id: int, item: ListItem, now_dt: datetime) -> None:
    """Ensure a global ItemProgress record exists for (user_id, item_type, external_id) so
    library/episode/issue trackers and /users/me/progress/batch reflect manual completions."""
    if not item.external_id:
        return
    t_str = item.item_type.value if hasattr(item.item_type, 'value') else str(item.item_type)
    existing_global = db.query(ItemProgress).filter(
        ItemProgress.user_id == user_id,
        ItemProgress.item_type == t_str,
        ItemProgress.external_id == item.external_id
    ).first()
    if existing_global:
        existing_global.is_completed = True
        existing_global.is_skipped = False
        existing_global.completed_at = now_dt
    else:
        db.add(ItemProgress(
            user_id=user_id,
            item_type=t_str,
            external_id=item.external_id,
            list_item_id=None,
            is_completed=True,
            is_skipped=False,
            completed_at=now_dt
        ))


# 3. Get list details (with progress calculated if logged in)
class BatchListItemsRequest(BaseModel):
    list_ids: List[int]


@router.post("/batch-items")
def get_batch_tracking_list_items(
    payload: BatchListItemsRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Return tracked items + completion/consumption status for many tracking lists in 3 SQL queries total."""
    from collections import defaultdict
    from app.models.consumption import ConsumptionHistory

    req_ids = [int(x) for x in set(payload.list_ids or []) if x]
    if not req_ids:
        return {"lists": {}}

    # Verify user owns or tracks these lists
    owned_list_ids = {
        r[0] for r in db.query(ReadingList.id).filter(
            ReadingList.id.in_(req_ids),
            ReadingList.creator_id == current_user.id
        ).all()
    }
    tracked_list_ids = {
        r[0] for r in db.query(UserLibraryItem.tracking_list_id).filter(
            UserLibraryItem.user_id == current_user.id,
            UserLibraryItem.tracking_list_id.in_(req_ids)
        ).all()
        if r[0] is not None
    }
    allowed_ids = list(owned_list_ids | tracked_list_ids)
    if not allowed_ids:
        return {"lists": {}}

    # 1. Fetch all ListItems for allowed tracking lists in one query
    all_items = db.query(
        ListItem.id,
        ListItem.list_id,
        ListItem.item_type,
        ListItem.external_id,
        ListItem.title,
        ListItem.section,
        ListItem.order_index
    ).filter(
        ListItem.list_id.in_(allowed_ids)
    ).order_by(ListItem.list_id, ListItem.order_index).all()

    if not all_items:
        return {"lists": {str(lid): [] for lid in allowed_ids}}

    # 2. Fetch user's ItemProgress once
    prog_by_item_id = {}
    prog_by_ext_id = {}
    completed_ext_ids = []
    progress_rows = db.query(
        ItemProgress.list_item_id,
        ItemProgress.external_id,
        ItemProgress.is_completed,
        ItemProgress.is_skipped,
        ItemProgress.completed_at
    ).filter(
        ItemProgress.user_id == current_user.id
    ).all()
    for p_lid, p_eid, p_comp, p_skip, p_dt in progress_rows:
        if p_lid is not None:
            prog_by_item_id[p_lid] = (bool(p_comp), bool(p_skip), p_dt)
        if p_eid:
            prog_by_ext_id[p_eid] = (bool(p_comp), bool(p_skip), p_dt)
            if p_comp:
                completed_ext_ids.append(p_eid)

    # 3. Fetch ConsumptionHistory counts for these external_ids in chunks
    all_eids = list({it.external_id for it in all_items if it.external_id})
    cons_counts = {}
    for idx in range(0, len(all_eids), 500):
        chunk = all_eids[idx:idx + 500]
        rows = db.query(
            ConsumptionHistory.external_id,
            func.count(ConsumptionHistory.id)
        ).filter(
            ConsumptionHistory.user_id == current_user.id,
            ConsumptionHistory.external_id.in_(chunk)
        ).group_by(ConsumptionHistory.external_id).all()
        for eid, cnt in rows:
            cons_counts[eid] = int(cnt or 0)

    tracker_list_ids = {
        r[0] for r in db.query(UserLibraryItem.tracking_list_id).filter(
            UserLibraryItem.user_id == current_user.id,
            UserLibraryItem.tracking_list_id.in_(allowed_ids)
        ).all() if r[0] is not None
    }

    lists_map = {str(lid): [] for lid in allowed_ids}
    for it in all_items:
        p = prog_by_item_id.get(it.id)
        if p is None and it.list_id in tracker_list_ids and it.external_id:
            p = prog_by_ext_id.get(it.external_id)
            if p is None:
                clean_eid = it.external_id.replace('cv_issue_', '').replace('tvm-ep-', '')
                p = prog_by_ext_id.get(clean_eid)
        is_comp = p[0] if p else False
        is_skip = p[1] if p else False
        comp_at = p[2].isoformat() if (p and p[2]) else None
        if is_comp:
            c_cnt = cons_counts.get(it.external_id, 0) if it.external_id else 0
            if c_cnt == 0:
                c_cnt = 1
        else:
            c_cnt = 0

        lists_map[str(it.list_id)].append({
            "id": it.id,
            "list_id": it.list_id,
            "item_type": it.item_type.value if hasattr(it.item_type, "value") else it.item_type,
            "external_id": it.external_id,
            "title": it.title,
            "section": it.section,
            "order_index": it.order_index,
            "is_completed": is_comp,
            "is_skipped": is_skip,
            "completed_at": comp_at,
            "consumption_count": c_cnt,
        })

    return {"lists": lists_map, "completed_external_ids": completed_ext_ids}


def _format_manga_ch_num(num: float) -> str:
    return str(int(num)) if num == int(num) else str(num)


@router.get("/manga-chapters", status_code=status.HTTP_200_OK)
def get_manga_chapters_progress(
    parent_external_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    import re as _re_mc
    parent_ext = str(parent_external_id or "").strip()
    if not parent_ext:
        return {"completed_chapters": [], "chapter_counts": {}, "highest_completed": None, "total_completed": 0}

    prefix = f"manga-ch-{parent_ext}-"
    prog_rows = db.query(ItemProgress).filter(
        ItemProgress.user_id == current_user.id,
        ItemProgress.is_completed == True,
        ItemProgress.external_id.like(f"{prefix}%"),
    ).all()

    completed_set = set()
    for pr in prog_rows:
        m = _re_mc.match(r"^manga-ch-(.+)-(\d+(?:\.\d+)?)$", pr.external_id or "")
        if m and m.group(1) == parent_ext:
            try:
                completed_set.add(float(m.group(2)))
            except (ValueError, TypeError):
                pass

    from app.models.consumption import ConsumptionHistory
    hist_rows = db.query(ConsumptionHistory).filter(
        ConsumptionHistory.user_id == current_user.id,
        ConsumptionHistory.external_id.like(f"{prefix}%"),
    ).all()
    counts: Dict[str, int] = {}
    for hr in hist_rows:
        m = _re_mc.match(r"^manga-ch-(.+)-(\d+(?:\.\d+)?)$", hr.external_id or "")
        if m and m.group(1) == parent_ext:
            try:
                val = float(m.group(2))
                k = _format_manga_ch_num(val)
                counts[k] = counts.get(k, 0) + 1
            except (ValueError, TypeError):
                pass

    for n in completed_set:
        k = _format_manga_ch_num(n)
        if counts.get(k, 0) < 1:
            counts[k] = 1

    sorted_nums = sorted([int(n) if n == int(n) else n for n in completed_set])
    highest = sorted_nums[-1] if sorted_nums else None
    return {
        "completed_chapters": sorted_nums,
        "chapter_counts": counts,
        "highest_completed": highest,
        "total_completed": len(sorted_nums),
    }


def _is_internal_tracker_list(db: Session, reading_list: ReadingList) -> bool:
    if (reading_list.title or "").startswith("Tracker:"):
        return True
    return db.query(UserLibraryItem.id).filter(
        UserLibraryItem.tracking_list_id == reading_list.id
    ).first() is not None


@router.get("/{list_id}", response_model=ReadingListDetailsResponse)
def get_list_details(
    list_id: int,
    request: Request,
    background_tasks: BackgroundTasks,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
    draft: bool = Query(False),
    guide_view: bool = Query(False)
):
    accept_lang = request.headers.get("Accept-Language", "es")
    parts = accept_lang.split("-")
    client_lang = parts[0].lower() if parts else "es"
    client_country = parts[1].upper() if len(parts) > 1 else ("ES" if client_lang == "es" and "es-es" in accept_lang.lower() else "AR")

    reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
    if not reading_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
    if (draft or guide_view) and _is_internal_tracker_list(db, reading_list):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")

    # Access checks
    if reading_list.visibility in (VisibilityEnum.PRIVATE, VisibilityEnum.DRAFT):
        has_access = False
        if current_user:
            if reading_list.creator_id == current_user.id:
                has_access = True
            else:
                # Check if this list belongs to a library item tracking card of the user
                tracking_lib_item = db.query(UserLibraryItem).filter(
                    UserLibraryItem.user_id == current_user.id,
                    UserLibraryItem.tracking_list_id == list_id
                ).first()
                if tracking_lib_item:
                    has_access = True
                    if reading_list.creator_id != current_user.id:
                        reading_list.creator_id = current_user.id
                        db.commit()
        if not has_access:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have access to this list"
            )

    # Auto-heal orphaned client-side Date.now() item IDs in flow/draft_flow
    if isinstance(reading_list.section_descriptions, dict) and not _is_internal_tracker_list(db, reading_list):
        if _heal_orphaned_flow_items(db, reading_list):
            try:
                db.commit()
                db.refresh(reading_list)
            except Exception:
                db.rollback()

    # Auto-heal creator_id if orphaned tracking list
    if current_user and reading_list.creator_id is None:
        tracking_lib_item = db.query(UserLibraryItem).filter(
            UserLibraryItem.user_id == current_user.id,
            UserLibraryItem.tracking_list_id == list_id
        ).first()
        if tracking_lib_item:
            reading_list.creator_id = current_user.id
            db.commit()

    # Check if saved by current user
    is_saved_by_me = False
    if current_user:
        saved_record = db.query(SavedList).filter(
            SavedList.user_id == current_user.id,
            SavedList.list_id == list_id
        ).first()
        is_saved_by_me = saved_record is not None

    
    from app.api.v1.users import get_effective_plan_tier
    creator = db.query(User).filter(User.id == reading_list.creator_id).first() if reading_list.creator_id else None
    creator_username = creator.username if creator else "Comunidad de Pathd"
    creator_plan_tier = get_effective_plan_tier(creator) if creator else None

    # Calculate edit permissions (creators can always edit their own guides)
    can_edit = False
    if current_user:
        if bool(getattr(current_user, 'is_admin', False)) or reading_list.creator_id == current_user.id:
            can_edit = True

    # Fetch list items and their progress
    is_tracker = _is_tracker_list(db, reading_list)
    items = reading_list.items if (is_tracker or draft) else _get_guide_visible_items(reading_list)
    total_count = len(items)
    external_progress_map = {}
    custom_progress_map = {}
    list_item_progress_map = {}
    addition_progress_map = {}
    consumption_counts_map = {}
    consumed_ext_ids = set()
    
    if current_user:
        progress_records = db.query(ItemProgress).filter(ItemProgress.user_id == current_user.id).all()
        external_progress_map = {}
        for p in progress_records:
            if p.external_id:
                p_type = str(p.item_type.value if hasattr(p.item_type, 'value') else p.item_type).lower() if p.item_type else ""
                if "comic" in p_type:
                    p_type = "comic"
                elif "series" in p_type:
                    p_type = "series"
                elif "anime" in p_type:
                    p_type = "anime"
                external_progress_map[(p_type, p.external_id)] = (p.is_completed, p.is_skipped)
                external_progress_map[("", p.external_id)] = (p.is_completed, p.is_skipped)
            if p.list_item_id:
                list_item_progress_map[p.list_item_id] = (p.is_completed, p.is_skipped)
        custom_progress_map = {
            p.list_item_id: (p.is_completed, p.is_skipped)
            for p in progress_records if p.list_item_id and not p.external_id
        }
        addition_progress_map = {
            p.addition_item_id: (p.is_completed, p.is_skipped)
            for p in progress_records if p.addition_item_id
        }

        # Query consumption history counts for this user and items in this list
        from app.models.consumption import ConsumptionHistory
        all_ext_ids = [it.external_id for it in items if it.external_id]
        if all_ext_ids:
            c_counts = db.query(
                ConsumptionHistory.external_id,
                func.count(ConsumptionHistory.id)
            ).filter(
                ConsumptionHistory.user_id == current_user.id,
                ConsumptionHistory.external_id.in_(all_ext_ids)
            ).group_by(ConsumptionHistory.external_id).all()
            for eid, cnt in c_counts:
                consumption_counts_map[eid] = cnt
            if not is_tracker:
                consumed_ext_ids = _get_user_consumed_external_ids(db, current_user.id, all_ext_ids)

    # Active extension items are fetched separately via /additions/lists/{id}/additions
    # and factored into progress totals below (without colliding with base ListItem IDs).
    addition_items = []

    # Process base items
    formatted_base_items = []
    # If list is a series tracker, check parent series localized name
    parent_series_loc = None
    if reading_list.title and reading_list.title.startswith("Tracker: "):
        try:
            parent_lib_item = db.query(UserLibraryItem).filter(UserLibraryItem.tracking_list_id == list_id).first()
            if parent_lib_item and parent_lib_item.item_type == "series" and parent_lib_item.external_id:
                sid_str = parent_lib_item.external_id.replace("tvm_", "").replace("tvm-", "")
                if sid_str.isdigit():
                    parent_series_loc = (parent_lib_item.title, TVMazeService.get_localized_title(int(sid_str), parent_lib_item.title, lang=client_lang, country_code=client_country))
        except Exception:
            pass

    for item in items:
        # Check progress: trackers sync globally by external_id; guides track progress independently per list_item_id
        if is_tracker:
            if item.external_id:
                i_type = str(item.item_type.value if hasattr(item.item_type, 'value') else item.item_type).lower() if item.item_type else ""
                if "comic" in i_type:
                    i_type = "comic"
                elif "series" in i_type:
                    i_type = "series"
                elif "anime" in i_type:
                    i_type = "anime"
                key = (i_type, item.external_id)
                is_comp, is_skip = external_progress_map.get(key, external_progress_map.get(("", item.external_id), (False, False)))
            else:
                is_comp, is_skip = custom_progress_map.get(item.id, (False, False))
        else:
            is_comp, is_skip = list_item_progress_map.get(item.id, (False, False))

        is_already_consumed = bool(item.external_id and item.external_id in consumed_ext_ids)
        c_cnt = consumption_counts_map.get(item.external_id, 0) if item.external_id else 0
        if (is_comp or is_already_consumed) and c_cnt == 0:
            c_cnt = 1

        display_item_title = item.title
        if parent_series_loc and display_item_title:
            orig_name, loc_name = parent_series_loc
            if loc_name and orig_name and loc_name != orig_name and display_item_title.startswith(orig_name):
                display_item_title = loc_name + display_item_title[len(orig_name):]

        formatted_base_items.append(
            ListItemProgressResponse(
                id=item.id,
                list_id=item.list_id,
                order_index=item.order_index,
                item_type=item.item_type,
                external_id=item.external_id,
                title=display_item_title,
                image_url=item.image_url,
                custom_notes=item.custom_notes,
                section=item.section,
                importance_rank=item.importance_rank,
                metadata_label=item.metadata_label,
                is_completed=is_comp,
                is_skipped=is_skip,
                is_addition=False,
                consumption_count=c_cnt,
                already_consumed=is_already_consumed
            )
        )


    # If draft mode requested and user is creator, return draft metadata
    list_title = reading_list.title
    list_desc = reading_list.description
    
    if draft and current_user and reading_list.creator_id == current_user.id:
        sd = reading_list.section_descriptions or {}
        if "draft_title" in sd and sd.get("draft_title") is not None:
            list_title = sd.get("draft_title")
        if "draft_description" in sd:
            list_desc = sd.get("draft_description")
        
        # When drafting, return items mapped by draft_flow
        draft_flow = sd.get("draft_flow", None)
        if draft_flow is not None:
            # Reconstruct list from draft_flow metadata
            items_by_id = {item.id: item for item in formatted_base_items}
            reconstructed = []
            order = 0
            for entry in draft_flow:
                if entry.get("type") == "item":
                    base_id = entry.get("id")
                    if base_id in items_by_id:
                        itm = items_by_id[base_id]
                        itm.order_index = order
                        itm.section = entry.get("section")
                        reconstructed.append(itm)
                        order += 1
            formatted_base_items = reconstructed

    # Base items + active extension progress totals
    merged_items = formatted_base_items
    merged_total = len(merged_items)

    completed_count = sum(1 for i in merged_items if i.is_completed)
    skipped_count = sum(1 for i in merged_items if i.is_skipped and not i.is_completed)

    if current_user:
        from app.models.addition import ListAdditionItem
        from app.api.v1.additions import _get_user_active_and_paused_additions, _get_item_progress_map

        _, _, active_ext_ids, _ = _get_user_active_and_paused_additions(db, current_user, list_id)
        if active_ext_ids:
            ext_items = db.query(ListAdditionItem).filter(
                ListAdditionItem.addition_id.in_(list(active_ext_ids))
            ).all()
            ext_prog_map = _get_item_progress_map(db, current_user.id, ext_items)
            seen_ext_keys = {
                (
                    i.item_type.value if hasattr(i.item_type, "value") else str(i.item_type),
                    str(i.external_id),
                )
                for i in merged_items
                if i.external_id
            }
            for eit in ext_items:
                if eit.external_id:
                    t_str = eit.item_type.value if hasattr(eit.item_type, "value") else str(eit.item_type)
                    key = (t_str, str(eit.external_id))
                    if key in seen_ext_keys:
                        continue
                    seen_ext_keys.add(key)
                merged_total += 1
                e_comp, e_skip = ext_prog_map.get(eit.id, (False, False))
                if e_comp:
                    completed_count += 1
                elif e_skip:
                    skipped_count += 1

    effective_total = merged_total - skipped_count
    progress_percentage = (completed_count / effective_total * 100) if effective_total > 0 else 0
    skipped_percentage = (skipped_count / merged_total * 100) if merged_total > 0 else 0
    already_consumed_unmarked_count = sum(
        1 for i in merged_items if getattr(i, "already_consumed", False) and not i.is_completed
    )

    all_votes = db.query(ListVote).filter(ListVote.list_id == list_id).all()
    total_ratings = len(all_votes)
    avg_rating = sum(v.rating for v in all_votes) / total_ratings if total_ratings > 0 else None
    user_rating = None
    if current_user:
        user_vote = db.query(ListVote).filter(
            ListVote.user_id == current_user.id,
            ListVote.list_id == list_id
        ).first()
        if user_vote:
            user_rating = user_vote.rating

    response_section_descriptions = reading_list.section_descriptions
    response_items = merged_items

    # Server-side guest preview truncation: unauthenticated visitors only receive up to the first 12 items
    # per importance rank (preserving their parent section, block, and subblock) so importance filters
    # work in preview while preventing DevTools/Network bypass of the full guide.
    if current_user is None:
        GUEST_PREVIEW_PER_RANK = 12
        import copy
        sd_copy = copy.deepcopy(reading_list.section_descriptions) if isinstance(reading_list.section_descriptions, dict) else {}
        sd_copy.pop("draft_flow", None)
        sd_copy.pop("draft_title", None)
        sd_copy.pop("draft_description", None)

        item_rank_map = {it.id: (getattr(it, "importance_rank", None) or 3) for it in merged_items}
        counts_by_rank: dict[int, int] = {}

        def _can_keep_rank(rank_val) -> bool:
            try:
                r = int(rank_val) if rank_val is not None else 3
            except Exception:
                r = 3
            if counts_by_rank.get(r, 0) < GUEST_PREVIEW_PER_RANK:
                counts_by_rank[r] = counts_by_rank.get(r, 0) + 1
                return True
            return False

        flow = sd_copy.get("flow")
        if isinstance(flow, list) and len(flow) > 0:
            allowed_item_ids = set()
            truncated_flow = []
            pending_headers = []

            for el in flow:
                el_type = el.get("type")
                if el_type == "block":
                    block_rank = el.get("importance_rank")
                    new_block = copy.deepcopy(el)
                    new_block_items = []
                    for bi in (el.get("items") or []):
                        eff_rank = bi.get("importance_rank") or block_rank or item_rank_map.get(bi.get("id"), 3)
                        if _can_keep_rank(eff_rank):
                            new_block_items.append(bi)
                            if bi.get("id") is not None:
                                allowed_item_ids.add(bi.get("id"))
                    new_block["items"] = new_block_items

                    new_subblocks = []
                    for sb in (el.get("subblocks") or []):
                        sb_rank = sb.get("importance_rank") or block_rank
                        new_sb = copy.deepcopy(sb)
                        new_sb_items = []
                        for sbi in (sb.get("items") or []):
                            eff_rank = sbi.get("importance_rank") or sb_rank or item_rank_map.get(sbi.get("id"), 3)
                            if _can_keep_rank(eff_rank):
                                new_sb_items.append(sbi)
                                if sbi.get("id") is not None:
                                    allowed_item_ids.add(sbi.get("id"))
                        new_sb_after_items = []
                        for sai in (sb.get("after_items") or []):
                            eff_rank = sai.get("importance_rank") or block_rank or item_rank_map.get(sai.get("id"), 3)
                            if _can_keep_rank(eff_rank):
                                new_sb_after_items.append(sai)
                                if sai.get("id") is not None:
                                    allowed_item_ids.add(sai.get("id"))
                        if new_sb_items or new_sb_after_items:
                            new_sb["items"] = new_sb_items
                            new_sb["after_items"] = new_sb_after_items
                            new_subblocks.append(new_sb)
                    new_block["subblocks"] = new_subblocks

                    if new_block_items or new_subblocks:
                        if pending_headers:
                            truncated_flow.extend(pending_headers)
                            pending_headers = []
                        truncated_flow.append(new_block)
                elif el_type == "item":
                    eff_rank = el.get("importance_rank") or item_rank_map.get(el.get("id"), 3)
                    if _can_keep_rank(eff_rank):
                        if pending_headers:
                            truncated_flow.extend(pending_headers)
                            pending_headers = []
                        truncated_flow.append(el)
                        if el.get("id") is not None:
                            allowed_item_ids.add(el.get("id"))
                else:
                    # Section or text header: hold until a child block/item in this section is kept
                    if el_type == "section":
                        pending_headers = [el]
                    else:
                        pending_headers.append(el)

            sd_copy["flow"] = truncated_flow
            response_section_descriptions = sd_copy
            response_items = [it for it in merged_items if it.id in allowed_item_ids]
        else:
            response_section_descriptions = sd_copy
            kept_items = []
            for it in merged_items:
                if _can_keep_rank(getattr(it, "importance_rank", None) or 3):
                    kept_items.append(it)
            response_items = kept_items

    external_followers_count = int(
        db.query(func.count(SavedList.id)).filter(
            SavedList.list_id == reading_list.id,
            SavedList.user_id != reading_list.creator_id,
        ).scalar() or 0
    )

    if not draft and not reading_list.translations and (reading_list.title or "").strip():
        background_tasks.add_task(translate_guide_incremental, reading_list.id)

    return ReadingListDetailsResponse(
        id=reading_list.id,
        creator_id=reading_list.creator_id,
        title=list_title,
        description=list_desc,
        visibility=reading_list.visibility,
        created_at=reading_list.created_at,
        creator_username=creator_username,
        creator_photo_url=creator.photo_url if creator else None,
        creator_plan_tier=creator_plan_tier,
        is_saved_by_me=is_saved_by_me,
        can_edit=can_edit,
        completed_count=completed_count,
        skipped_count=skipped_count,
        total_count=merged_total,
        progress_percentage=round(progress_percentage, 2),
        skipped_percentage=round(skipped_percentage, 2),
        user_rating=user_rating,
        average_rating=round(avg_rating, 1) if avg_rating is not None else None,
        total_ratings=total_ratings,
        already_consumed_unmarked_count=already_consumed_unmarked_count,
        external_followers_count=external_followers_count,
        section_descriptions=response_section_descriptions,
        section_importances=reading_list.section_importances,
        source_language=reading_list.source_language,
        translations=reading_list.translations,
        items=response_items
    )

# 4. Update reading list
def _heal_orphaned_flow_items(db: Session, reading_list: ReadingList) -> bool:
    """Create real ListItem rows for any flow/draft_flow item whose ID is missing from list_items
    (e.g. temporary client-side Date.now() IDs left over from editing/pasting)."""
    import copy
    from sqlalchemy.orm.attributes import flag_modified
    from app.models.list_item import ItemTypeEnum

    sd = reading_list.section_descriptions
    if not isinstance(sd, dict):
        return False

    existing_rows = db.query(ListItem.id, ListItem.order_index).filter(ListItem.list_id == reading_list.id).all()
    existing_ids = {r[0] for r in existing_rows}
    next_order = max((r[1] or 0 for r in existing_rows), default=0) + 1

    valid_types = {e.value for e in ItemTypeEnum}
    remapped_ids: dict[str, int] = {}
    dup_remapped: dict[tuple[int, int], int] = {}
    healed = False
    new_sd = copy.deepcopy(sd)

    def _create_cloned_list_item(fi: dict) -> Optional[ListItem]:
        nonlocal next_order
        title = fi.get("title")
        if not title:
            return None
        raw_type = str(fi.get("item_type") or "movie").lower()
        if raw_type not in valid_types:
            raw_type = "movie"
        new_item = ListItem(
            list_id=reading_list.id,
            order_index=next_order,
            item_type=raw_type,
            external_id=str(fi.get("external_id")) if fi.get("external_id") is not None else None,
            title=str(title),
            image_url=fi.get("image_url"),
            custom_notes=fi.get("custom_notes"),
            importance_rank=fi.get("importance_rank"),
            metadata_label=fi.get("metadata_label"),
        )
        next_order += 1
        db.add(new_item)
        db.flush()
        existing_ids.add(new_item.id)
        return new_item

    def _heal_item_dict(fi: dict, seen_counts: dict[int, int]):
        nonlocal healed
        if not isinstance(fi, dict):
            return
        raw_id = fi.get("id")
        if raw_id is None:
            return
        try:
            int_id = int(raw_id)
        except Exception:
            int_id = None
        if int_id is not None and int_id in existing_ids:
            occ = seen_counts.get(int_id, 0) + 1
            seen_counts[int_id] = occ
            if occ == 1:
                return
            dup_key = (int_id, occ)
            if dup_key in dup_remapped:
                fi["id"] = dup_remapped[dup_key]
                healed = True
                return
            new_item = _create_cloned_list_item(fi)
            if new_item is None:
                return
            dup_remapped[dup_key] = new_item.id
            fi["id"] = new_item.id
            healed = True
            return
        key = str(raw_id)
        if key in remapped_ids:
            fi["id"] = remapped_ids[key]
            healed = True
            return
        new_item = _create_cloned_list_item(fi)
        if new_item is None:
            return
        remapped_ids[key] = new_item.id
        fi["id"] = new_item.id
        healed = True

    for flow_key in ("flow", "draft_flow"):
        flow_list = new_sd.get(flow_key)
        if not isinstance(flow_list, list):
            continue
        seen_counts: dict[int, int] = {}
        for el in flow_list:
            if not isinstance(el, dict):
                continue
            el_type = el.get("type")
            if el_type == "item":
                _heal_item_dict(el, seen_counts)
            elif el_type == "block":
                for bi in (el.get("items") or []):
                    _heal_item_dict(bi, seen_counts)
                for sub in (el.get("subblocks") or []):
                    if not isinstance(sub, dict):
                        continue
                    for sbi in (sub.get("items") or []):
                        _heal_item_dict(sbi, seen_counts)
                    for sai in (sub.get("after_items") or []):
                        _heal_item_dict(sai, seen_counts)

    if healed:
        reading_list.section_descriptions = new_sd
        flag_modified(reading_list, "section_descriptions")
    return healed


@router.put("/{list_id}", response_model=ReadingListResponse)
def update_list(
    list_id: int,
    list_in: ReadingListUpdate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
    if not reading_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
    if _is_internal_tracker_list(db, reading_list):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
        
    is_admin = bool(getattr(current_user, 'is_admin', False))
    if not is_admin:
        if reading_list.creator_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the creator can modify this guide"
            )
        from app.api.v1.users import get_effective_plan_tier
        is_premium_tier = (get_effective_plan_tier(current_user) == "premium")
        if not is_premium_tier:
            # Only Premium users can switch to private or unlisted
            if list_in.visibility in (VisibilityEnum.PRIVATE, VisibilityEnum.UNLISTED):
                list_in.visibility = VisibilityEnum.PUBLIC
                
    old_title = reading_list.title
    old_description = reading_list.description
    old_visibility = reading_list.visibility

    # Prevent switching a public/unlisted guide to private if other users follow it
    if (
        not is_admin
        and old_visibility in (VisibilityEnum.PUBLIC, VisibilityEnum.UNLISTED)
        and list_in.visibility == VisibilityEnum.PRIVATE
    ):
        ext_followers = db.query(func.count(SavedList.id)).filter(
            SavedList.list_id == reading_list.id,
            SavedList.user_id != reading_list.creator_id,
        ).scalar() or 0
        if ext_followers > 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot make this guide private because other users are currently following it.",
            )
    old_sec_desc = reading_list.section_descriptions if isinstance(reading_list.section_descriptions, dict) else {}
    old_flow = old_sec_desc.get("flow", [])
    old_banner = old_sec_desc.get("banner_url")
    old_bg = old_sec_desc.get("background_url")
    old_accent = old_sec_desc.get("accent_color")
    update_data = list_in.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        setattr(reading_list, field, value)

    if isinstance(reading_list.section_descriptions, dict) and not _is_internal_tracker_list(db, reading_list):
        _heal_orphaned_flow_items(db, reading_list)

    db.commit()
    db.refresh(reading_list)

    from app.services.activity_service import ActivityService

    new_sec_desc = reading_list.section_descriptions if isinstance(reading_list.section_descriptions, dict) else {}
    new_flow = new_sec_desc.get("flow", [])
    new_banner = new_sec_desc.get("banner_url")
    new_bg = new_sec_desc.get("background_url")
    new_accent = new_sec_desc.get("accent_color")

    if reading_list.visibility != VisibilityEnum.DRAFT:
        if old_visibility == VisibilityEnum.DRAFT:
            if reading_list.visibility == VisibilityEnum.PUBLIC:
                ActivityService.record_activity(
                    db=db,
                    user_id=current_user.id,
                    activity_type="guide_published",
                    item_title=reading_list.title,
                    item_type="guide",
                    list_id=reading_list.id,
                    details="published"
                )
        else:
            changed_parts = []
            if reading_list.title != old_title:
                changed_parts.append("title")
            if (reading_list.description or "") != (old_description or ""):
                changed_parts.append("description")
            if new_flow != old_flow:
                changed_parts.append("structure")
            if new_banner != old_banner or new_bg != old_bg or new_accent != old_accent:
                changed_parts.append("appearance")
            if changed_parts:
                ActivityService.record_activity(
                    db=db,
                    user_id=current_user.id,
                    activity_type="guide_edited",
                    item_title=reading_list.title,
                    item_type="guide",
                    list_id=reading_list.id,
                    details="edited:" + ",".join(changed_parts)
                )

    background_tasks.add_task(translate_guide_incremental, reading_list.id)
    return reading_list

# 5. Delete reading list
@router.delete("/{list_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_list(
    list_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
    if not reading_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
    if _is_internal_tracker_list(db, reading_list):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
        
    is_admin = bool(getattr(current_user, 'is_admin', False))
    if not is_admin and reading_list.creator_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the creator can delete this guide"
        )
        
    # Clean up all activities related to this guide
    from app.services.activity_service import ActivityService
    ActivityService.delete_activity(
        db=db,
        list_id=list_id
    )

    # Check if other users are following this guide
    other_followers = db.query(SavedList).filter(
        SavedList.list_id == list_id,
        SavedList.user_id != current_user.id
    ).count()

    if other_followers > 0:
        # Soft Orphan: Disassociate from author so it becomes a community guide and frees author's creation slot
        reading_list.creator_id = None
        # Remove author's own saved entry
        db.query(SavedList).filter(
            SavedList.list_id == list_id,
            SavedList.user_id == current_user.id
        ).delete()
        db.commit()
    else:
        # Hard delete if no one else follows it
        db.delete(reading_list)
        db.commit()
    return None

# 6. Add item to reading list
@router.post("/{list_id}/items", response_model=ListItemResponse, status_code=status.HTTP_201_CREATED)
def add_item_to_list(
    list_id: int,
    item_in: ListItemCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
    if not reading_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
    if _is_internal_tracker_list(db, reading_list):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
        
    is_admin = bool(getattr(current_user, 'is_admin', False))
    if not is_admin:
        if reading_list.creator_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the creator can modify this list"
            )
        
    new_item = ListItem(
        list_id=list_id,
        order_index=item_in.order_index,
        item_type=item_in.item_type,
        external_id=item_in.external_id,
        title=item_in.title,
        image_url=item_in.image_url,
        custom_notes=item_in.custom_notes,
        section=item_in.section,
        importance_rank=item_in.importance_rank,
        metadata_label=item_in.metadata_label
    )
    db.add(new_item)
    db.commit()
    db.refresh(new_item)

    activity = UserActivityLog(
        user_id=current_user.id,
        activity_type="item_added",
        item_title=new_item.title,
        item_type=new_item.item_type,
        external_id=new_item.external_id,
        list_id=list_id,
        image_url=new_item.image_url,
        details=f"list_id:{list_id}"
    )
    db.add(activity)
    db.commit()

    return new_item

# 7. Remove item from list
@router.delete("/{list_id}/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_item_from_list(
    list_id: int,
    item_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
    if not reading_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
    if _is_internal_tracker_list(db, reading_list):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
        
    is_admin = bool(getattr(current_user, 'is_admin', False))
    if not is_admin:
        if reading_list.creator_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the creator can modify this list"
            )
        
    item = db.query(ListItem).filter(
        ListItem.id == item_id,
        ListItem.list_id == list_id
    ).first()
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found in list")
        
    db.delete(item)
    
    activity = UserActivityLog(
        user_id=current_user.id,
        activity_type="item_removed",
        item_title=item.title,
        item_type=item.item_type,
        external_id=item.external_id,
        list_id=list_id,
        image_url=item.image_url,
        details=f"list_id:{list_id}"
    )
    db.add(activity)
    
    db.commit()
    return None

# 8. Save/subscribe to a list in library
@router.post("/{list_id}/save", status_code=status.HTTP_200_OK)
def save_list_to_library(
    list_id: int,
    replace_last: bool = Query(False, description="Replace the 3rd followed guide if Free limit of 3 is reached"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
    if not reading_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
        
    if reading_list.visibility in (VisibilityEnum.PRIVATE, VisibilityEnum.DRAFT) and reading_list.creator_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cannot save a private list"
        )
        
    existing_save = db.query(SavedList).filter(
        SavedList.user_id == current_user.id,
        SavedList.list_id == list_id
    ).first()
    if existing_save:
        return {"message": "List already saved to library"}

    saved = SavedList(user_id=current_user.id, list_id=list_id)
    db.add(saved)
    db.commit()

    # Record activity log
    from app.services.activity_service import ActivityService
    sec_desc = reading_list.section_descriptions if isinstance(reading_list.section_descriptions, dict) else {}
    guide_img = (sec_desc.get("banner_url") if (reading_list.creator and check_user_is_pro(reading_list.creator)) else None) or getattr(reading_list, "cover_image", None)
    if not guide_img:
        first_li = db.query(ListItem.image_url).filter(
            ListItem.list_id == reading_list.id,
            ListItem.image_url.isnot(None)
        ).order_by(ListItem.order_index.asc()).first()
        if first_li and first_li[0]:
            guide_img = first_li[0]

    ActivityService.record_activity(
        db=db,
        user_id=current_user.id,
        activity_type="guide_followed",
        item_title=reading_list.title,
        item_type="guide",
        list_id=reading_list.id,
        image_url=guide_img,
        details="followed"
    )

    return {"message": "List saved to library successfully"}

# 9. Unsave list
@router.delete("/{list_id}/save", status_code=status.HTTP_200_OK)
def unsave_list_from_library(
    list_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
    list_title = reading_list.title if reading_list else f"Guide {list_id}"

    saved_record = db.query(SavedList).filter(
        SavedList.user_id == current_user.id,
        SavedList.list_id == list_id
    ).first()
    if not saved_record:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Saved list not found")
        
    db.delete(saved_record)
    db.commit()

    # If the list is a community soft-orphan (creator_id is None) and has no remaining followers, purge it
    if reading_list and reading_list.creator_id is None:
        remaining = db.query(SavedList).filter(SavedList.list_id == list_id).count()
        if remaining == 0:
            db.delete(reading_list)
            db.commit()

    # Remove the guide_followed activity log
    from app.services.activity_service import ActivityService
    ActivityService.delete_activity(
        db=db,
        user_id=current_user.id,
        activity_type="guide_followed",
        list_id=list_id
    )

    return {"message": "List removed from library successfully"}

# 10. Toggle item progress completion status
def _sync_manga_parent_from_chapters(
    db: Session,
    user_id: int,
    parent_ext_id: str,
    parent_title: Optional[str] = None,
    parent_image_url: Optional[str] = None,
    total_chapters_hint: Optional[int] = None,
    completes_flag: bool = False,
    now_dt: Optional[datetime] = None,
    latest_ch_num: Optional[float] = None,
    create_if_missing: bool = True,
):
    import re as _re_ms
    if now_dt is None:
        now_dt = datetime.now(timezone.utc)

    prefix = f"manga-ch-{parent_ext_id}-"
    prog_rows = db.query(ItemProgress).filter(
        ItemProgress.user_id == user_id,
        ItemProgress.is_completed == True,
        ItemProgress.external_id.like(f"{prefix}%"),
    ).all()

    completed_nums = set()
    for pr in prog_rows:
        m = _re_ms.match(r"^manga-ch-(.+)-(\d+(?:\.\d+)?)$", pr.external_id or "")
        if m and m.group(1) == parent_ext_id:
            try:
                completed_nums.add(float(m.group(2)))
            except (ValueError, TypeError):
                pass

    completed_count = len(completed_nums)
    highest_ch = max(completed_nums) if completed_nums else None
    if latest_ch_num is not None and latest_ch_num in completed_nums:
        label_ch = latest_ch_num
    else:
        label_ch = highest_ch
    last_label = f"Cap. {_format_manga_ch_num(label_ch)}" if label_ch is not None else None

    parent_card = db.query(UserLibraryItem).filter(
        UserLibraryItem.user_id == user_id,
        UserLibraryItem.item_type == "manga",
        UserLibraryItem.external_id == parent_ext_id,
    ).first()

    raw_tot = 0
    if parent_card and parent_card.total_pages:
        raw_tot = parent_card.total_pages
    elif total_chapters_hint and total_chapters_hint > 0:
        raw_tot = total_chapters_hint
    if raw_tot == 0:
        clean_api_id = str(parent_ext_id or "").replace("manga_", "").replace("anilist_", "")
        if clean_api_id.isdigit():
            try:
                from app.services.anilist import AnilistService
                _rel = AnilistService.get_manga_relations(clean_api_id)
                _api_ch = _rel.get("chapters") if isinstance(_rel, dict) else None
                if _api_ch and int(_api_ch) > 0:
                    raw_tot = int(_api_ch)
                    total_chapters_hint = int(_api_ch)
            except Exception:
                pass
    norm_tot = (raw_tot % 10000) if raw_tot >= 10000 else raw_tot
    if norm_tot > 0:
        is_now_finished = completed_count >= norm_tot
    else:
        is_now_finished = bool(completes_flag)

    if parent_card:
        parent_card.pages_read = completed_count
        parent_card.last_seen_episode = last_label if completed_count > 0 else None
        if total_chapters_hint and total_chapters_hint > 0 and (not parent_card.total_pages or parent_card.total_pages == 0):
            parent_card.total_pages = total_chapters_hint
        if is_now_finished:
            parent_card.status = UserLibraryStatusEnum.READ
            parent_card.custom_badge = None
            parent_card.completed_at = now_dt
        elif completed_count > 0:
            if parent_card.status in (UserLibraryStatusEnum.PLAN_TO_READ, UserLibraryStatusEnum.READ):
                parent_card.status = UserLibraryStatusEnum.READING
                parent_card.completed_at = None
        else:
            if parent_card.status in (UserLibraryStatusEnum.READING, UserLibraryStatusEnum.READ):
                parent_card.status = UserLibraryStatusEnum.PLAN_TO_READ
                parent_card.completed_at = None
                parent_card.last_seen_episode = None
        parent_card.updated_at = now_dt
        if not parent_card.image_url and parent_image_url:
            parent_card.image_url = parent_image_url
        db.commit()
        return parent_card, is_now_finished

    if create_if_missing and completed_count > 0:
        new_parent = UserLibraryItem(
            user_id=user_id,
            item_type="manga",
            external_id=parent_ext_id,
            title=parent_title or parent_ext_id,
            image_url=parent_image_url,
            last_seen_episode=last_label,
            pages_read=completed_count,
            total_pages=(total_chapters_hint if (total_chapters_hint and total_chapters_hint > 0) else 0),
            custom_badge=None,
            status=UserLibraryStatusEnum.READ if is_now_finished else UserLibraryStatusEnum.READING,
            completed_at=now_dt if is_now_finished else None,
            updated_at=now_dt,
        )
        db.add(new_parent)
        db.commit()
        return new_parent, is_now_finished

    return None, False


def auto_add_to_library(db: Session, user_id: int, item: ListItem):
    if not item.external_id:
        return
    ext_str = str(item.external_id).strip()
    target_item_type = item.item_type.value if hasattr(item.item_type, 'value') else item.item_type
    # Manual / custom guide items must never be added to the user's shelf
    if ext_str.startswith("manual-") or str(target_item_type or "").lower() == "custom":
        return
    target_external_id = item.external_id
    target_title = item.title
    target_image_url = item.image_url
    show_name = None
    show_image = None
    show_ext_id = None
    is_season_or_extras = False
    import re as _re_auto
    season_match = _re_auto.match(r"^season-(.+)-(\d+)$", ext_str)
    extras_match = _re_auto.match(r"^extras-(.+)$", ext_str)
    if season_match:
        is_season_or_extras = True
        show_ext_id = season_match.group(1)
        show_name = _re_auto.sub(r"\s*-\s*(Temporada|Season)\s+\d+$", "", item.title or "", flags=_re_auto.IGNORECASE).strip() or item.title
    elif extras_match:
        is_season_or_extras = True
        show_ext_id = extras_match.group(1)
        show_name = _re_auto.sub(r"\s*-\s*Extras$", "", item.title or "", flags=_re_auto.IGNORECASE).strip() or item.title
    elif item.external_id.startswith("tvm-ep-"):
        ep_id = item.external_id.replace("tvm-ep-", "")
        import urllib.request, json
        url = f"https://api.tvmaze.com/episodes/{ep_id}?embed=show"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": settings.USER_AGENT})
            with urllib.request.urlopen(req, timeout=5) as response:
                if response.status == 200:
                    data = json.loads(response.read().decode())
                    if (not target_title or target_title == item.external_id) and data.get("season") is not None and data.get("number") is not None:
                        ep_name = (data.get("name") or "").strip()
                        ep_code = f"S{int(data['season']):02d}E{int(data['number']):02d}"
                        target_title = f"{ep_code} - {ep_name}" if ep_name else ep_code
                    show = data.get("_embedded", {}).get("show", {})
                    if show:
                        show_name = show.get("name")
                        show_ext_id = f"tvm_{show.get('id')}"
                        show_img_dict = show.get("image") or {}
                        show_image = show_img_dict.get("original") or show_img_dict.get("medium")
        except Exception:
            pass

    # Check if user is following the parent series / comic volume
    existing_series = None
    if show_ext_id:
        existing_series = db.query(UserLibraryItem).filter(
            UserLibraryItem.user_id == user_id,
            UserLibraryItem.item_type.in_(["series", "anime"]),
            UserLibraryItem.external_id == show_ext_id
        ).first()
    if not existing_series and show_name:
        existing_series = db.query(UserLibraryItem).filter(
            UserLibraryItem.user_id == user_id,
            UserLibraryItem.item_type.in_(["series", "anime"]),
            UserLibraryItem.title == show_name
        ).first()

    # Handle individual book/manga chapter items added to guides (book-ch-... / manga-ch-...)
    if ext_str.startswith(("book-ch-", "manga-ch-")):
        import re as _re_ch
        unit_media_type = "manga" if ext_str.startswith("manga-ch-") else "book"
        m_ch = _re_ch.match(r"^(?:book|manga)-ch-(.+)-(\d+(?:\.\d+)?)$", ext_str)
        if m_ch:
            parent_ext_id = m_ch.group(1)
            ch_num_str = m_ch.group(2)
            try:
                ch_int = int(float(ch_num_str))
            except (ValueError, TypeError):
                ch_int = None
            parent_title_clean = _re_ch.sub(r"\s*-\s*Cap\.\s*\d+(?:\.\d+)?.*$", "", item.title or "").strip() or (item.title or parent_ext_id)
            completes_flag = False
            if item.list_id:
                rl_row = db.query(ReadingList).filter(ReadingList.id == item.list_id).first()
                if rl_row and isinstance(rl_row.section_descriptions, dict):
                    def _find_completes(obj):
                        if isinstance(obj, dict):
                            if obj.get("id") == item.id and obj.get("completes_book"):
                                return True
                            return any(_find_completes(v) for v in obj.values())
                        if isinstance(obj, list):
                            return any(_find_completes(el) for el in obj)
                        return False
                    completes_flag = _find_completes(rl_row.section_descriptions)

            if unit_media_type == "manga":
                ch_float = None
                try:
                    ch_float = float(ch_num_str)
                except (ValueError, TypeError):
                    ch_float = None
                parent_card, _ = _sync_manga_parent_from_chapters(
                    db=db,
                    user_id=user_id,
                    parent_ext_id=parent_ext_id,
                    parent_title=parent_title_clean,
                    parent_image_url=item.image_url,
                    completes_flag=completes_flag,
                    latest_ch_num=ch_float,
                    create_if_missing=True,
                )
                return parent_card

            existing_parent = db.query(UserLibraryItem).filter(
                UserLibraryItem.user_id == user_id,
                UserLibraryItem.item_type == unit_media_type,
                UserLibraryItem.external_id == parent_ext_id,
            ).first()
            now_ch = datetime.now(timezone.utc)
            if existing_parent:
                if completes_flag:
                    existing_parent.status = UserLibraryStatusEnum.READ
                    existing_parent.custom_badge = None
                    existing_parent.completed_at = now_ch
                elif existing_parent.status == UserLibraryStatusEnum.PLAN_TO_READ:
                    existing_parent.status = UserLibraryStatusEnum.READING
                    existing_parent.completed_at = None
                existing_parent.updated_at = now_ch
                if not existing_parent.image_url and item.image_url:
                    existing_parent.image_url = item.image_url
                db.commit()
                return existing_parent
            else:
                new_parent = UserLibraryItem(
                    user_id=user_id,
                    item_type=unit_media_type,
                    external_id=parent_ext_id,
                    title=parent_title_clean,
                    image_url=item.image_url,
                    last_seen_episode=None,
                    pages_read=0,
                    custom_badge=None if completes_flag else "from_guide",
                    status=UserLibraryStatusEnum.READ if completes_flag else UserLibraryStatusEnum.READING,
                    completed_at=now_ch if completes_flag else None,
                    updated_at=now_ch,
                )
                db.add(new_parent)
                db.commit()
                return new_parent

    is_cv_issue = (
        ext_str.startswith("cv_issue_")
        or ext_str.startswith("metron_issue_")
        or (ext_str.startswith("cv_") and not ext_str.startswith("cv_vol_"))
    )

    # Check if this comic issue belongs to a tracked comic volume
    existing_comic_vol = None
    if is_cv_issue and item.list_id:
        existing_comic_vol = db.query(UserLibraryItem).filter(
            UserLibraryItem.user_id == user_id,
            UserLibraryItem.item_type == "comic",
            UserLibraryItem.tracking_list_id == item.list_id
        ).first()

    if is_cv_issue:
        vol_ext_id = None
        vol_title = None
        vol_image = item.image_url

        if not existing_comic_vol:
            try:
                from app.services.metron import MetronService
                issue_details = MetronService.get_comic_issue_detail(item.external_id)
                if issue_details and isinstance(issue_details.get("volume"), dict):
                    vol_data = issue_details["volume"]
                    vol_ext_id = vol_data.get("external_id") or vol_data.get("id")
                    vol_title = vol_data.get("title") or vol_data.get("name")
                    if not vol_image:
                        parent_series_data = issue_details.get("parent_series") if isinstance(issue_details.get("parent_series"), dict) else {}
                        vol_image = parent_series_data.get("image_url") or issue_details.get("image_url")
                    if not target_title or target_title == item.external_id or "#" not in str(target_title):
                        issue_num = issue_details.get("issue_number") or issue_details.get("number")
                        if vol_title and issue_num is not None:
                            target_title = f"{vol_title} #{issue_num}"
                        elif issue_details.get("title") or issue_details.get("name"):
                            target_title = issue_details.get("title") or issue_details.get("name")
            except Exception:
                pass

            if not vol_title and item.title:
                import re
                vol_title = re.sub(r"\s*#\s*\d+(?:\.\d+)?.*$", "", item.title).strip() or item.title

            # Match strictly by volume external_id when available so volumes sharing a title
            # (e.g. "Batman" 1940 vs "Batman" 2025) never collide.
            if vol_ext_id:
                existing_comic_vol = db.query(UserLibraryItem).filter(
                    UserLibraryItem.user_id == user_id,
                    UserLibraryItem.item_type == "comic",
                    UserLibraryItem.external_id == vol_ext_id
                ).first()
            elif vol_title:
                existing_comic_vol = db.query(UserLibraryItem).filter(
                    UserLibraryItem.user_id == user_id,
                    UserLibraryItem.item_type == "comic",
                    UserLibraryItem.title == vol_title
                ).first()

        if existing_comic_vol:
            existing_comic_vol.last_seen_episode = target_title
            existing_comic_vol.updated_at = datetime.now(timezone.utc)
            if not existing_comic_vol.image_url and vol_image:
                existing_comic_vol.image_url = vol_image
            if existing_comic_vol.status == UserLibraryStatusEnum.PLAN_TO_READ:
                existing_comic_vol.status = UserLibraryStatusEnum.READING
                existing_comic_vol.completed_at = None
            if existing_comic_vol.tracking_list_id and item.external_id:
                clean_cv_id = str(item.external_id).replace("cv_issue_metron_issue_", "").replace("cv_issue_cv_issue_", "").replace("metron_issue_", "").replace("cv_issue_", "")
                issue_variants = [str(item.external_id)]
                if clean_cv_id:
                    for v in (f"metron_issue_{clean_cv_id}", f"cv_issue_{clean_cv_id}", f"cv_issue_metron_issue_{clean_cv_id}"):
                        if v not in issue_variants:
                            issue_variants.append(v)
                issue_in_tracker = db.query(ListItem).filter(
                    ListItem.list_id == existing_comic_vol.tracking_list_id,
                    ListItem.external_id.in_(issue_variants)
                ).first()
                if not issue_in_tracker:
                    item_count = db.query(ListItem).filter(ListItem.list_id == existing_comic_vol.tracking_list_id).count()
                    db.add(ListItem(
                        list_id=existing_comic_vol.tracking_list_id,
                        order_index=item_count + 1,
                        item_type=ItemTypeEnum.COMIC,
                        external_id=item.external_id,
                        title=target_title or item.title,
                        image_url=item.image_url or vol_image,
                    ))
            db.commit()
            return existing_comic_vol
        else:
            lib_item = UserLibraryItem(
                user_id=user_id,
                item_type="comic",
                external_id=vol_ext_id or item.external_id,
                title=vol_title or item.title,
                image_url=vol_image,
                last_seen_episode=target_title,
                custom_badge="from_guide",
                status=UserLibraryStatusEnum.READING,
                updated_at=datetime.now(timezone.utc)
            )
            db.add(lib_item)
            db.commit()
            return lib_item

    if (item.external_id.startswith("tvm-ep-") or is_season_or_extras) and not existing_series:
        # Add parent series/anime card to library under "from_guide" showing last seen episode
        parent_type = "anime" if target_item_type == "anime" else "series"
        lib_item = UserLibraryItem(
            user_id=user_id,
            item_type=parent_type,
            external_id=show_ext_id or item.external_id,
            title=show_name or item.title,
            image_url=show_image or item.image_url,
            last_seen_episode=target_title,
            custom_badge="from_guide",
            status=UserLibraryStatusEnum.WATCHING,
            updated_at=datetime.now(timezone.utc)
        )
        db.add(lib_item)
        db.commit()
        return lib_item

    if existing_series and (item.external_id.startswith("tvm-ep-") or is_season_or_extras):
        existing_series.last_seen_episode = target_title
        existing_series.updated_at = datetime.now(timezone.utc)
        if existing_series.status == UserLibraryStatusEnum.PLAN_TO_WATCH:
            existing_series.status = UserLibraryStatusEnum.WATCHING
            existing_series.completed_at = None
        if not is_season_or_extras and existing_series.tracking_list_id:
            ep_in_tracker = db.query(ListItem).filter(
                ListItem.list_id == existing_series.tracking_list_id,
                ListItem.external_id == item.external_id
            ).first()
            if not ep_in_tracker:
                item_count = db.query(ListItem).filter(ListItem.list_id == existing_series.tracking_list_id).count()
                ep_item = ListItem(
                    list_id=existing_series.tracking_list_id,
                    order_index=item_count + 1,
                    item_type=ItemTypeEnum.SERIES,
                    external_id=item.external_id,
                    title=item.title,
                    image_url=item.image_url,
                    custom_notes=""
                )
                db.add(ep_item)
        db.commit()
        return existing_series

    # Regular media items (movies, books, games, mangas, full series/anime, or full comic volumes)
    # Marking these complete from a guide explicitly adds them (+) to the user's library as completed/read.
    existing = db.query(UserLibraryItem).filter(
        UserLibraryItem.user_id == user_id,
        UserLibraryItem.item_type == target_item_type,
        UserLibraryItem.external_id == target_external_id
    ).first()
    
    status_val = UserLibraryStatusEnum.COMPLETED
    if target_item_type in ("book", "comic", "manga"):
        status_val = UserLibraryStatusEnum.READ
        
    if not existing:
        lib_item = UserLibraryItem(
            user_id=user_id,
            item_type=target_item_type,
            external_id=target_external_id,
            title=target_title,
            image_url=target_image_url,
            custom_badge=None,
            status=status_val,
            completed_at=datetime.now(timezone.utc)
        )
        db.add(lib_item)
        db.commit()
    else:
        if existing.custom_badge == "from_guide":
            existing.custom_badge = None
        existing.status = status_val
        now_done = datetime.now(timezone.utc)
        existing.completed_at = now_done
        existing.updated_at = now_done
        db.commit()

from typing import Optional

def _auto_add_to_library_bg(user_id: int, item_id: int):
    """Run auto_add_to_library in a background task with its own DB session so toggle endpoints stay fast."""
    from app.core.database import SessionLocal
    bg_db = SessionLocal()
    ep_ext_id = None
    try:
        bg_item = bg_db.query(ListItem).filter(ListItem.id == item_id).first()
        if bg_item:
            ep_ext_id = str(bg_item.external_id or "").strip()
            auto_add_to_library(bg_db, user_id, bg_item)
    except Exception as e:
        logger.warning(f"Background auto_add_to_library failed for user={user_id}, item={item_id}: {e}")
    finally:
        bg_db.close()
    if ep_ext_id:
        if ep_ext_id.startswith("tvm-ep-"):
            check_series_completion(user_id, ep_ext_id)
        elif ep_ext_id.startswith("metron_issue_") or ep_ext_id.startswith("cv_issue_"):
            check_comic_volume_completion(user_id, ep_ext_id)


@router.post("/items/{item_id}/toggle", status_code=status.HTTP_200_OK)
def toggle_item_progress(
    item_id: int,
    background_tasks: BackgroundTasks,
    action: Optional[str] = None, # None=toggle, 'mark_again', 'remove'
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # Verify the item exists
    item = db.query(ListItem).filter(ListItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List item not found")
        
    # Verify list is accessible (not private to someone else)
    reading_list = db.query(ReadingList).filter(ReadingList.id == item.list_id).first()
    if reading_list.visibility in (VisibilityEnum.PRIVATE, VisibilityEnum.DRAFT) and reading_list.creator_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Item belongs to a private list you don't access"
        )
        
    is_tracker = _is_tracker_list(db, reading_list)
    if not is_tracker:
        is_following = db.query(SavedList.id).filter(
            SavedList.user_id == current_user.id,
            SavedList.list_id == reading_list.id
        ).first()
        if not is_following:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You must follow this guide to track progress"
            )
    if is_tracker:
        if item.external_id:
            progress = db.query(ItemProgress).filter(
                ItemProgress.user_id == current_user.id,
                ItemProgress.item_type == (item.item_type.value if hasattr(item.item_type, 'value') else item.item_type),
                ItemProgress.external_id == item.external_id
            ).first()
            if not progress:
                progress = db.query(ItemProgress).filter(
                    ItemProgress.user_id == current_user.id,
                    ItemProgress.list_item_id == item_id
                ).first()
        else:
            progress = db.query(ItemProgress).filter(
                ItemProgress.user_id == current_user.id,
                ItemProgress.list_item_id == item_id
            ).first()
    else:
        progress = db.query(ItemProgress).filter(
            ItemProgress.user_id == current_user.id,
            ItemProgress.list_item_id == item_id
        ).first()
        if progress and progress.external_id:
            _detach_legacy_guide_progress(db, current_user.id, progress)
    
    # Needs to be imported inside or at the top
    from app.models.consumption import ConsumptionHistory
    
    now_dt = datetime.now(timezone.utc)
    just_marked_completed = False
    
    if progress:
        if action == "mark_again":
            progress.is_completed = True
            progress.completed_at = now_dt
            just_marked_completed = True
        elif action == "remove":
            progress.is_completed = False
            progress.completed_at = None
            
            # Also try to remove from user library if it's an episode in a tracker that was added automatically
            if is_tracker and item.external_id and item.external_id.startswith("tvm-ep-"):
                db.query(UserLibraryItem).filter(
                    UserLibraryItem.user_id == current_user.id,
                    UserLibraryItem.external_id == item.external_id
                ).delete()
        else:
            # Default toggle
            progress.is_completed = not progress.is_completed
            if progress.is_completed:
                progress.is_skipped = False
            progress.completed_at = now_dt if progress.is_completed else None
            just_marked_completed = progress.is_completed
    else:
        # Prevent "remove" or "mark_again" if no progress exists (though shouldn't happen from UI)
        if action == "remove":
            return {"item_id": item_id, "is_completed": False}
            
        if is_tracker and item.external_id:
            progress = ItemProgress(
                user_id=current_user.id,
                item_type=item.item_type.value if hasattr(item.item_type, 'value') else item.item_type,
                external_id=item.external_id,
                list_item_id=item_id, # Link for reference
                is_completed=True,
                is_skipped=False,
                completed_at=now_dt
            )
        else:
            progress = ItemProgress(
                user_id=current_user.id,
                list_item_id=item_id,
                is_completed=True,
                is_skipped=False,
                completed_at=now_dt
            )
        db.add(progress)
        just_marked_completed = True
        
    if just_marked_completed:
        t_str = item.item_type.value if hasattr(item.item_type, 'value') else str(item.item_type)

        # If this item was already consumed before (e.g. in UserLibraryItem or global ItemProgress)
        # but has no ConsumptionHistory rows yet, backfill the original completion so this guide
        # completion counts as a re-consumption (incrementing the counter).
        if not is_tracker and item.external_id:
            existing_ch_count = db.query(ConsumptionHistory).filter(
                ConsumptionHistory.user_id == current_user.id,
                ConsumptionHistory.external_id == item.external_id
            ).count()
            if existing_ch_count == 0:
                prev_completed_at = None
                prev_lib = db.query(UserLibraryItem).filter(
                    UserLibraryItem.user_id == current_user.id,
                    UserLibraryItem.external_id == item.external_id,
                    UserLibraryItem.status.in_([UserLibraryStatusEnum.COMPLETED, UserLibraryStatusEnum.READ])
                ).first()
                if prev_lib:
                    prev_completed_at = prev_lib.completed_at or prev_lib.updated_at or now_dt
                else:
                    prev_global = db.query(ItemProgress).filter(
                        ItemProgress.user_id == current_user.id,
                        ItemProgress.external_id == item.external_id,
                        ItemProgress.is_completed == True
                    ).first()
                    if prev_global:
                        prev_completed_at = prev_global.completed_at or now_dt
                if prev_completed_at is not None:
                    db.add(ConsumptionHistory(
                        user_id=current_user.id,
                        item_type=t_str,
                        external_id=item.external_id,
                        consumed_at=prev_completed_at
                    ))

            _ensure_global_external_progress(db, current_user.id, item, now_dt)

        # Add to ConsumptionHistory
        ch = ConsumptionHistory(
            user_id=current_user.id,
            item_type=t_str,
            external_id=item.external_id,
            list_item_id=item_id,
            consumed_at=now_dt
        )
        db.add(ch)
        
        # Record activity log with progress metadata
        import re as _re_s
        from app.services.activity_service import ActivityService
        show_name = (
            item.title.split(" - ")[0].strip()
            if item.title and " - " in item.title
            else (reading_list.title if reading_list else item.title)
        )
        m_ch_item = _re_s.match(r"^(book|manga)-ch-(.+)-(\d+(?:\.\d+)?)$", item.external_id or "")
        m_season_id = _re_s.match(r"^(?:tvm-season-|season-)(.+)-(\d+)$", item.external_id or "")
        m_season_title = _re_s.match(r"^(.+?)\s*-\s*(?:Temporada|Season)\s+(\d+)\s*$", item.title or "", _re_s.IGNORECASE)
        is_season_item = bool(m_season_id or m_season_title)
        if m_ch_item:
            import json as _json_ch
            unit_kind = m_ch_item.group(1)
            parent_ext = m_ch_item.group(2)
            ch_num = float(m_ch_item.group(3))
            ch_lbl = _format_manga_ch_num(ch_num)
            clean_work_title = _re_s.sub(r"\s*-\s*Cap\.\s*\d+(?:\.\d+)?\s*.*$", "", item.title or "", flags=_re_s.IGNORECASE).strip() or show_name
            is_finished_ch = False
            if reading_list and reading_list.section_descriptions:
                try:
                    _raw_sd = _json_ch.loads(reading_list.section_descriptions) if isinstance(reading_list.section_descriptions, str) else reading_list.section_descriptions
                    def _find_completes(obj):
                        if isinstance(obj, dict):
                            if str(obj.get("item_id")) == str(item.id) or str(obj.get("id")) == str(item.id):
                                if obj.get("completes_book") or obj.get("completes_manga"):
                                    return True
                            for _k, _v in obj.items():
                                if _k == str(item.id) and isinstance(_v, dict) and (_v.get("completes_book") or _v.get("completes_manga")):
                                    return True
                                if _find_completes(_v):
                                    return True
                        elif isinstance(obj, list):
                            for _v in obj:
                                if _find_completes(_v):
                                    return True
                        return False
                    is_finished_ch = bool(_find_completes(_raw_sd))
                except Exception:
                    is_finished_ch = False

            if unit_kind == "manga":
                _pcard = db.query(UserLibraryItem).filter(
                    UserLibraryItem.user_id == current_user.id,
                    UserLibraryItem.item_type == "manga",
                    UserLibraryItem.external_id == parent_ext,
                ).first()
                _raw_tot = (_pcard.total_pages or 0) if _pcard else 0
                if _raw_tot == 0 and is_finished_ch:
                    _clean_api_id = str(parent_ext or "").replace("manga_", "").replace("anilist_", "")
                    if _clean_api_id.isdigit():
                        try:
                            from app.services.anilist import AnilistService
                            _rel = AnilistService.get_manga_relations(_clean_api_id)
                            _api_ch = _rel.get("chapters") if isinstance(_rel, dict) else None
                            if _api_ch and int(_api_ch) > 0:
                                _raw_tot = int(_api_ch)
                        except Exception:
                            pass
                _norm_tot = (_raw_tot % 10000) if _raw_tot >= 10000 else _raw_tot
                if _norm_tot > 0:
                    _m_prefix = f"manga-ch-{parent_ext}-"
                    _m_progs = db.query(ItemProgress).filter(
                        ItemProgress.user_id == current_user.id,
                        ItemProgress.is_completed == True,
                        ItemProgress.external_id.like(f"{_m_prefix}%"),
                    ).all()
                    _completed_nums = {ch_num}
                    for _pr in _m_progs:
                        _m_pr = _re_s.match(r"^manga-ch-(.+)-(\d+(?:\.\d+)?)$", _pr.external_id or "")
                        if _m_pr and _m_pr.group(1) == parent_ext:
                            try:
                                _completed_nums.add(float(_m_pr.group(2)))
                            except (ValueError, TypeError):
                                pass
                    is_finished_ch = len(_completed_nums) >= _norm_tot

            today_start = now_dt.replace(hour=0, minute=0, second=0, microsecond=0)
            today_cands = db.query(UserActivityLog).filter(
                UserActivityLog.user_id == current_user.id,
                UserActivityLog.item_type == unit_kind,
                UserActivityLog.activity_type.in_(["item_completed", "item_status_changed"]),
                UserActivityLog.is_hidden == False,
                UserActivityLog.created_at >= today_start,
            ).order_by(UserActivityLog.created_at.desc()).all()

            merged_cand = None
            for cand in today_cands:
                try:
                    cmeta = _json_ch.loads(cand.metadata_json) if cand.metadata_json else {}
                except Exception:
                    cmeta = {}
                if cmeta.get("series_external_id") != parent_ext:
                    continue
                if cmeta.get("finished_work"):
                    continue
                cand_end = cmeta.get("end_chapter")
                if cand_end is None:
                    cand_end = cmeta.get("chapter_number")
                if cand_end is None:
                    m_ce = _re_s.search(r"Cap\.\s*(\d+(?:\.\d+)?)", cand.item_title or "", _re_s.IGNORECASE)
                    cand_end = float(m_ce.group(1)) if m_ce else None
                if cand_end is None:
                    continue
                cand_end = float(cand_end)
                if abs((ch_num - cand_end) - 1.0) < 1e-6 or abs(ch_num - cand_end) < 1e-6:
                    cand_start = float(cmeta.get("start_chapter", cmeta.get("chapter_number", cand_end)))
                    m_start = min(cand_start, ch_num)
                    m_end = max(cand_end, ch_num)
                    s_lbl = _format_manga_ch_num(m_start)
                    e_lbl = _format_manga_ch_num(m_end)
                    cmeta.update({
                        "series_external_id": parent_ext,
                        "work_title": clean_work_title,
                        "series_title": clean_work_title,
                        "item_type": unit_kind,
                        "is_single_episode": m_start == m_end,
                        "is_range": m_start != m_end,
                        "start_chapter": m_start,
                        "end_chapter": m_end,
                        "chapter_number": m_end,
                        "start_unit": f"capítulo {s_lbl}",
                        "end_unit": e_lbl,
                        "finished_work": bool(is_finished_ch),
                    })
                    cand.metadata_json = _json_ch.dumps(cmeta)
                    cand.item_title = f"{clean_work_title} - Cap. {s_lbl}" if m_start == m_end else f"{clean_work_title} - Cap. {s_lbl}-{e_lbl}"
                    cand.external_id = item.external_id
                    cand.details = "read"
                    cand.created_at = now_dt
                    merged_cand = cand
                    break

            if not merged_cand:
                ch_meta = {
                    "series_external_id": parent_ext,
                    "work_title": clean_work_title,
                    "series_title": clean_work_title,
                    "item_type": unit_kind,
                    "is_single_episode": True,
                    "chapter_number": ch_num,
                    "finished_work": bool(is_finished_ch),
                }
                ch_log = UserActivityLog(
                    user_id=current_user.id,
                    activity_type="item_completed",
                    item_type=unit_kind,
                    external_id=item.external_id,
                    item_title=f"{clean_work_title} - Cap. {ch_lbl}",
                    image_url=item.image_url,
                    details="read",
                    metadata_json=_json_ch.dumps(ch_meta),
                    created_at=now_dt,
                )
                db.add(ch_log)
        else:
            act_meta = {
                "status": "completed",
                "item_type": t_str,
                "current_progress": item.title,
                "last_seen_episode": item.title,
                "show_name": show_name,
                "is_single_episode": (not is_season_item) and bool(item.external_id and item.external_id.startswith("tvm-ep-"))
            }
            if is_season_item:
                s_num = int(m_season_id.group(2)) if m_season_id else int(m_season_title.group(2))
                s_work_title = (m_season_title.group(1).strip() if m_season_title else show_name) or show_name
                act_meta.update({
                    "is_season": True,
                    "season_number": s_num,
                    "work_title": s_work_title,
                    "series_title": s_work_title,
                    "finished_work": False,
                })
                if m_season_id:
                    act_meta["series_external_id"] = m_season_id.group(1)
            ActivityService.record_activity(
                db=db,
                user_id=current_user.id,
                activity_type="item_status_changed",
                item_title=item.title,
                item_type=t_str,
                external_id=item.external_id,
                image_url=item.image_url,
                details="completed",
                metadata=act_meta
            )
    else:
        # Unmarking a guide/tracker item: undo the latest ConsumptionHistory tied to this list_item_id
        latest_ch = db.query(ConsumptionHistory).filter(
            ConsumptionHistory.user_id == current_user.id,
            ConsumptionHistory.list_item_id == item_id
        ).order_by(ConsumptionHistory.consumed_at.desc(), ConsumptionHistory.id.desc()).first()
        if latest_ch:
            db.delete(latest_ch)
            db.flush()
        # Hard-delete very recent activity (Undo) or soft-hide older completion activity
        if item.external_id:
            from app.services.activity_service import ActivityService
            ActivityService.delete_recent_activity(
                db=db,
                user_id=current_user.id,
                activity_types=["item_completed", "item_status_changed", "guide_progress"],
                external_id=item.external_id,
                within_seconds=120,
            )
            latest_act = db.query(UserActivityLog).filter(
                UserActivityLog.user_id == current_user.id,
                UserActivityLog.external_id == item.external_id,
                UserActivityLog.activity_type.in_(["item_completed", "item_status_changed"]),
                UserActivityLog.is_hidden == False
            ).order_by(UserActivityLog.id.desc()).first()
            if latest_act:
                latest_act.is_hidden = True
        _cleanup_orphan_from_guide_library_items(db, current_user.id)
        
    db.commit()
    if just_marked_completed:
        background_tasks.add_task(_auto_add_to_library_bg, current_user.id, item_id)
    return {
        "item_id": item_id,
        "is_completed": progress.is_completed
    }

class UnmarkProgressRequest(BaseModel):
    external_id: str

def _expand_external_id_variants(ext_id: str) -> list:
    raw = (ext_id or "").strip()
    if not raw:
        return []
    clean = (
        raw.replace("cv_issue_metron_issue_", "")
           .replace("cv_issue_cv_issue_", "")
           .replace("metron_issue_", "")
           .replace("cv_issue_", "")
           .replace("tvm-ep-", "")
           .replace("cv_", "")
    )
    variants = {raw}
    if clean and clean != raw:
        variants.add(clean)
        if "tvm-ep-" in raw:
            variants.add(f"tvm-ep-{clean}")
        else:
            variants.add(f"metron_issue_{clean}")
            variants.add(f"cv_issue_{clean}")
            variants.add(f"cv_issue_metron_issue_{clean}")
            variants.add(f"cv_{clean}")
    return list(variants)


def _cleanup_orphan_from_guide_library_items(db: Session, user_id: int):
    """Remove shadow 'from_guide' UserLibraryItem rows that no longer have any consumed/completed items."""
    from app.models.consumption import ConsumptionHistory

    from_guide_items = db.query(UserLibraryItem).filter(
        UserLibraryItem.user_id == user_id,
        UserLibraryItem.custom_badge == "from_guide"
    ).all()
    if not from_guide_items:
        return

    for lib_item in from_guide_items:
        has_any = False
        # 1. Direct external_id match (e.g. movie/book/game/standalone)
        direct_variants = _expand_external_id_variants(lib_item.external_id or "")
        if direct_variants:
            ch_direct = db.query(ConsumptionHistory.id).filter(
                ConsumptionHistory.user_id == user_id,
                ConsumptionHistory.external_id.in_(direct_variants)
            ).first()
            if ch_direct:
                has_any = True
            else:
                ip_direct = db.query(ItemProgress.id).filter(
                    ItemProgress.user_id == user_id,
                    ItemProgress.is_completed == True,
                    ItemProgress.external_id.in_(direct_variants)
                ).first()
                if ip_direct:
                    has_any = True

        # 2. Parent volume / series match via child ListItems
        if not has_any and lib_item.title:
            title_clean = lib_item.title.strip()
            if title_clean:
                child_items = db.query(ListItem.id, ListItem.external_id).filter(
                    ListItem.title.ilike(f"{title_clean}%")
                ).all()
                child_ids = [r[0] for r in child_items]
                child_eids = set()
                for _, ceid in child_items:
                    if ceid:
                        child_eids.update(_expand_external_id_variants(ceid))
                conds_ch = []
                conds_ip = []
                if child_ids:
                    conds_ch.append(ConsumptionHistory.list_item_id.in_(child_ids))
                    conds_ip.append(ItemProgress.list_item_id.in_(child_ids))
                if child_eids:
                    conds_ch.append(ConsumptionHistory.external_id.in_(list(child_eids)))
                    conds_ip.append(ItemProgress.external_id.in_(list(child_eids)))
                if conds_ch:
                    if db.query(ConsumptionHistory.id).filter(
                        ConsumptionHistory.user_id == user_id,
                        or_(*conds_ch)
                    ).first():
                        has_any = True
                if not has_any and conds_ip:
                    if db.query(ItemProgress.id).filter(
                        ItemProgress.user_id == user_id,
                        ItemProgress.is_completed == True,
                        or_(*conds_ip)
                    ).first():
                        has_any = True

        if not has_any:
            db.delete(lib_item)
        elif lib_item.title:
            # Keep last_seen_episode accurate if the previously shown issue/episode was unmarked
            title_clean = lib_item.title.strip()
            latest_rem_ip = db.query(ItemProgress, ListItem).join(
                ListItem, ItemProgress.list_item_id == ListItem.id
            ).filter(
                ItemProgress.user_id == user_id,
                ItemProgress.is_completed == True,
                ListItem.title.ilike(f"{title_clean}%")
            ).order_by(ItemProgress.completed_at.desc(), ItemProgress.id.desc()).first()
            if latest_rem_ip and latest_rem_ip[1].title:
                lib_item.last_seen_episode = latest_rem_ip[1].title


@router.post("/progress/unmark", status_code=status.HTTP_200_OK)
def unmark_item_progress_by_external_id(
    req: UnmarkProgressRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    from app.models.consumption import ConsumptionHistory
    ext_id = req.external_id.strip()
    variants = _expand_external_id_variants(ext_id)
    latest_ch = db.query(ConsumptionHistory).filter(
        ConsumptionHistory.user_id == current_user.id,
        ConsumptionHistory.external_id.in_(variants)
    ).order_by(ConsumptionHistory.consumed_at.desc(), ConsumptionHistory.id.desc()).first()

    if latest_ch:
        db.delete(latest_ch)
        db.flush()

    remaining = db.query(ConsumptionHistory).filter(
        ConsumptionHistory.user_id == current_user.id,
        ConsumptionHistory.external_id.in_(variants)
    ).order_by(ConsumptionHistory.consumed_at.desc(), ConsumptionHistory.id.desc()).all()

    still_completed = len(remaining) > 0
    new_completed_at = remaining[0].consumed_at if still_completed else None

    progs = db.query(ItemProgress).filter(
        ItemProgress.user_id == current_user.id,
        ItemProgress.external_id.in_(variants)
    ).all()
    for p in progs:
        p.is_completed = still_completed
        p.completed_at = new_completed_at

    if not still_completed:
        # 0 consumptions left: also unmark per-guide ItemProgress rows matching these external_ids
        matching_guide_lids = [
            r[0] for r in db.query(ListItem.id).filter(
                ListItem.external_id.in_(variants)
            ).all()
        ]
        if matching_guide_lids:
            db.query(ItemProgress).filter(
                ItemProgress.user_id == current_user.id,
                ItemProgress.list_item_id.in_(matching_guide_lids)
            ).update({"is_completed": False, "completed_at": None}, synchronize_session=False)
        db.query(UserActivityLog).filter(
            UserActivityLog.user_id == current_user.id,
            UserActivityLog.external_id.in_(variants),
            UserActivityLog.activity_type.in_(["item_completed", "item_status_changed"]),
            UserActivityLog.is_hidden == False
        ).update({"is_hidden": True}, synchronize_session=False)
        db.flush()
        _cleanup_orphan_from_guide_library_items(db, current_user.id)

    db.commit()
    return {
        "external_id": ext_id,
        "is_completed": still_completed,
        "completed_at": new_completed_at.isoformat() if new_completed_at else None,
        "remaining_count": len(remaining)
    }


class BulkSetEpisodesProgressRequest(BaseModel):
    external_ids: List[str]
    completed: bool = True
    skipped: bool = False
    item_type: str = "series"
    title: Optional[str] = None
    parent_external_id: Optional[str] = None
    parent_title: Optional[str] = None
    parent_image_url: Optional[str] = None
    completes_book: bool = False
    total_chapters: Optional[int] = None
    re_read: bool = False


@router.post("/progress/bulk-set-episodes", status_code=status.HTTP_200_OK)
def bulk_set_episodes_progress(
    req: BulkSetEpisodesProgressRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Mark or unmark a batch of episode external_ids (e.g. tvm-ep-123) directly in ItemProgress."""
    from app.models.consumption import ConsumptionHistory

    cleaned_ids = []
    seen = set()
    for raw in (req.external_ids or []):
        s = str(raw or "").strip()
        if s and s not in seen:
            seen.add(s)
            cleaned_ids.append(s)

    if not cleaned_ids:
        return {"updated": 0, "completed": req.completed}

    now_dt = datetime.now(timezone.utc)
    media_type_str = (req.item_type or "series").lower()
    if media_type_str not in ("series", "anime", "comic", "episode", "book", "manga"):
        media_type_str = "series"

    def _id_variants(raw_id: str) -> List[str]:
        variants = [raw_id]
        if "cv_issue_" in raw_id or "metron_issue_" in raw_id:
            clean = (
                raw_id.replace("cv_issue_metron_issue_", "")
                      .replace("cv_issue_cv_issue_", "")
                      .replace("metron_issue_", "")
                      .replace("cv_issue_", "")
            )
            if clean:
                for v in (f"metron_issue_{clean}", f"cv_issue_{clean}", f"cv_issue_metron_issue_{clean}"):
                    if v not in variants:
                        variants.append(v)
        return variants

    all_variant_ids = set()
    variants_by_ext: Dict[str, List[str]] = {}
    for ext_id in cleaned_ids:
        vlist = _id_variants(ext_id)
        variants_by_ext[ext_id] = vlist
        all_variant_ids.update(vlist)

    existing_progs = db.query(ItemProgress).filter(
        ItemProgress.user_id == current_user.id,
        ItemProgress.external_id.in_(list(all_variant_ids))
    ).all()
    progs_by_variant: Dict[str, List[ItemProgress]] = {}
    for p in existing_progs:
        if p.external_id:
            progs_by_variant.setdefault(p.external_id, []).append(p)

    updated = 0
    for ext_id in cleaned_ids:
        vlist = variants_by_ext[ext_id]
        progs = []
        for v in vlist:
            progs.extend(progs_by_variant.get(v, []))
        if req.skipped:
            if progs:
                for p in progs:
                    p.is_skipped = True
                    p.is_completed = False
                    p.completed_at = None
            else:
                db.add(ItemProgress(
                    user_id=current_user.id,
                    item_type=media_type_str,
                    external_id=ext_id,
                    is_completed=False,
                    is_skipped=True,
                    completed_at=None
                ))
            updated += 1
        elif req.completed:
            was_completed = any(p.is_completed for p in progs)
            if progs:
                for p in progs:
                    p.is_completed = True
                    p.is_skipped = False
                    if not p.completed_at or not was_completed or req.re_read:
                        p.completed_at = now_dt
            else:
                db.add(ItemProgress(
                    user_id=current_user.id,
                    item_type=media_type_str,
                    external_id=ext_id,
                    is_completed=True,
                    is_skipped=False,
                    completed_at=now_dt
                ))
            if not was_completed or req.re_read:
                db.add(ConsumptionHistory(
                    user_id=current_user.id,
                    item_type=media_type_str,
                    external_id=ext_id,
                    consumed_at=now_dt
                ))
            updated += 1
        else:
            from app.services.activity_service import ActivityService
            del_ext_ids = list(vlist)
            if req.parent_external_id and req.parent_external_id not in del_ext_ids:
                del_ext_ids.append(req.parent_external_id)
            ActivityService.delete_recent_activity(
                db=db,
                user_id=current_user.id,
                activity_types=["item_completed", "item_status_changed"],
                external_ids=del_ext_ids,
                within_seconds=120,
            )
            latest_ch = db.query(ConsumptionHistory).filter(
                ConsumptionHistory.user_id == current_user.id,
                ConsumptionHistory.external_id.in_(vlist)
            ).order_by(ConsumptionHistory.consumed_at.desc(), ConsumptionHistory.id.desc()).first()
            if latest_ch:
                db.delete(latest_ch)
                db.flush()
            remaining_ch = db.query(ConsumptionHistory).filter(
                ConsumptionHistory.user_id == current_user.id,
                ConsumptionHistory.external_id.in_(vlist)
            ).order_by(ConsumptionHistory.consumed_at.desc(), ConsumptionHistory.id.desc()).first()
            if remaining_ch:
                for p in progs:
                    p.is_completed = True
                    p.is_skipped = False
                    p.completed_at = remaining_ch.consumed_at
            else:
                for p in progs:
                    p.is_completed = False
                    p.is_skipped = False
                    p.completed_at = None
            updated += 1

    db.commit()
    if cleaned_ids:
        first_ep_id = cleaned_ids[-1]
        is_manga_ch_bulk = media_type_str == "manga" or first_ep_id.startswith("manga-ch-")
        if is_manga_ch_bulk and not req.skipped:
            parent_payload = None
            try:
                import re as _re_mk
                book_ext_id = (req.parent_external_id or "").strip() or None
                ch_num_str = None
                m_mk = _re_mk.match(r"^manga-ch-(.+)-(\d+(?:\.\d+)?)$", first_ep_id)
                if m_mk:
                    if not book_ext_id:
                        book_ext_id = m_mk.group(1)
                    ch_num_str = m_mk.group(2)
                ch_float = None
                if ch_num_str is not None:
                    try:
                        ch_float = float(ch_num_str)
                    except (ValueError, TypeError):
                        ch_float = None
                parent_card = None
                is_now_finished = False
                if book_ext_id:
                    parent_card, is_now_finished = _sync_manga_parent_from_chapters(
                        db=db,
                        user_id=current_user.id,
                        parent_ext_id=book_ext_id,
                        parent_title=req.parent_title or req.title or book_ext_id,
                        parent_image_url=req.parent_image_url,
                        total_chapters_hint=req.total_chapters,
                        completes_flag=bool(req.completes_book and req.completed),
                        now_dt=now_dt,
                        latest_ch_num=ch_float if req.completed else None,
                        create_if_missing=bool(req.completed),
                    )
                if parent_card:
                    parent_payload = {
                        "id": parent_card.id,
                        "status": parent_card.status.value if hasattr(parent_card.status, "value") else parent_card.status,
                        "pages_read": parent_card.pages_read,
                        "total_pages": parent_card.total_pages,
                        "last_seen_episode": parent_card.last_seen_episode,
                        "custom_badge": parent_card.custom_badge,
                        "completed_at": parent_card.completed_at.isoformat() if parent_card.completed_at else None,
                    }
                if req.completed and parent_card and ch_num_str is not None:
                    import json as _json_mk
                    from app.models.activity import UserActivityLog
                    work_title_val = parent_card.title or req.parent_title or book_ext_id or "Manga"
                    batch_nums = []
                    for _eid in cleaned_ids:
                        _m_eid = _re_mk.match(r"^manga-ch-(.+)-(\d+(?:\.\d+)?)$", _eid or "")
                        if _m_eid and _m_eid.group(1) == str(parent_card.external_id):
                            try:
                                batch_nums.append(float(_m_eid.group(2)))
                            except (ValueError, TypeError):
                                pass
                    batch_nums.sort()
                    if not batch_nums and ch_float is not None:
                        batch_nums = [ch_float]
                    batch_start = batch_nums[0]
                    batch_end = batch_nums[-1]

                    today_start_mk = now_dt.replace(hour=0, minute=0, second=0, microsecond=0)
                    candidates_mk = db.query(UserActivityLog).filter(
                        UserActivityLog.user_id == current_user.id,
                        UserActivityLog.activity_type.in_(["item_completed", "item_status_changed"]),
                        UserActivityLog.item_type == "manga",
                        UserActivityLog.created_at >= today_start_mk,
                    ).order_by(UserActivityLog.created_at.desc()).all()

                    merged_mk = None
                    for cand in candidates_mk:
                        if not cand.metadata_json:
                            continue
                        try:
                            cmeta = _json_mk.loads(cand.metadata_json) if isinstance(cand.metadata_json, str) else cand.metadata_json
                        except Exception:
                            continue
                        if str(cmeta.get("series_external_id") or "") != str(parent_card.external_id):
                            continue
                        if cmeta.get("finished_work"):
                            continue
                        cand_end = cmeta.get("end_chapter")
                        if cand_end is None:
                            cand_end = cmeta.get("chapter_number")
                        if cand_end is None:
                            _m_old = _re_mk.search(r"Cap\.\s*(\d+(?:\.\d+)?)", cand.item_title or "", _re_mk.IGNORECASE)
                            if _m_old:
                                try:
                                    cand_end = float(_m_old.group(1))
                                except (ValueError, TypeError):
                                    cand_end = None
                        else:
                            try:
                                cand_end = float(cand_end)
                            except (ValueError, TypeError):
                                cand_end = None
                        cand_start = cmeta.get("start_chapter")
                        if cand_start is None:
                            cand_start = cand_end
                        else:
                            try:
                                cand_start = float(cand_start)
                            except (ValueError, TypeError):
                                cand_start = cand_end
                        if cand_end is not None and cand_start is not None:
                            if abs((batch_start - cand_end) - 1) < 1e-6 or (batch_start <= cand_end + 1 and batch_end >= cand_end):
                                merged_mk = (cand, cmeta, cand_start, cand_end)
                                break

                    if merged_mk:
                        cand, cmeta, cand_start, cand_end = merged_mk
                        m_start = min(cand_start, batch_start)
                        m_end = max(cand_end, batch_end)
                        s_lbl = _format_manga_ch_num(m_start)
                        e_lbl = _format_manga_ch_num(m_end)
                        is_rng = m_start != m_end
                        cmeta.update({
                            "series_external_id": parent_card.external_id,
                            "series_title": work_title_val,
                            "series_item_type": "manga",
                            "series_image_url": parent_card.image_url,
                            "work_title": work_title_val,
                            "is_range": is_rng,
                            "is_single_episode": not is_rng,
                            "start_chapter": int(m_start) if m_start == int(m_start) else m_start,
                            "end_chapter": int(m_end) if m_end == int(m_end) else m_end,
                            "chapter_number": int(m_end) if m_end == int(m_end) else m_end,
                            "start_unit": f"capítulo {s_lbl}",
                            "end_unit": e_lbl,
                            "item_type": "manga",
                            "finished_work": bool(is_now_finished),
                        })
                        cand.activity_type = "item_status_changed" if is_rng else "item_completed"
                        cand.item_title = f"{work_title_val} (Cap. {s_lbl} - Cap. {e_lbl})" if is_rng else f"{work_title_val} - Cap. {e_lbl}"
                        cand.external_id = parent_card.external_id if is_rng else first_ep_id
                        cand.image_url = parent_card.image_url or cand.image_url
                        cand.details = "read"
                        cand.metadata_json = _json_mk.dumps(cmeta)
                        cand.created_at = now_dt
                    else:
                        s_lbl = _format_manga_ch_num(batch_start)
                        e_lbl = _format_manga_ch_num(batch_end)
                        is_rng = batch_start != batch_end
                        meta_mk = {
                            "series_external_id": parent_card.external_id,
                            "series_title": work_title_val,
                            "series_item_type": "manga",
                            "series_image_url": parent_card.image_url,
                            "work_title": work_title_val,
                            "is_range": is_rng,
                            "is_single_episode": not is_rng,
                            "chapter_number": int(batch_end) if batch_end == int(batch_end) else batch_end,
                            "item_type": "manga",
                            "finished_work": bool(is_now_finished),
                        }
                        if is_rng:
                            meta_mk["start_chapter"] = int(batch_start) if batch_start == int(batch_start) else batch_start
                            meta_mk["end_chapter"] = int(batch_end) if batch_end == int(batch_end) else batch_end
                            meta_mk["start_unit"] = f"capítulo {s_lbl}"
                            meta_mk["end_unit"] = e_lbl
                        db.add(UserActivityLog(
                            user_id=current_user.id,
                            activity_type="item_status_changed" if is_rng else "item_completed",
                            item_type="manga",
                            external_id=parent_card.external_id if is_rng else first_ep_id,
                            item_title=f"{work_title_val} (Cap. {s_lbl} - Cap. {e_lbl})" if is_rng else f"{work_title_val} - Cap. {e_lbl}",
                            image_url=parent_card.image_url,
                            details="read",
                            metadata_json=_json_mk.dumps(meta_mk),
                            created_at=now_dt,
                        ))
                    db.commit()
            except Exception as _mk_err:
                print(f"Notice updating manga chapter progress: {_mk_err}")
            return {"updated": updated, "completed": req.completed, "parent_item": parent_payload}

    if req.completed and cleaned_ids:
        first_ep_id = cleaned_ids[-1]
        is_chapter_unit_bulk = media_type_str in ("book", "manga") or first_ep_id.startswith(("book-ch-", "manga-ch-"))
        if is_chapter_unit_bulk:
            try:
                import re as _re_bk
                unit_media_type = "manga" if (media_type_str == "manga" or first_ep_id.startswith("manga-ch-")) else "book"
                book_ext_id = (req.parent_external_id or "").strip() or None
                ch_num_str = None
                m_bch = _re_bk.match(r"^(?:book|manga)-ch-(.+)-(\d+(?:\.\d+)?)$", first_ep_id)
                if m_bch:
                    if not book_ext_id:
                        book_ext_id = m_bch.group(1)
                    ch_num_str = m_bch.group(2)
                ch_int = None
                if ch_num_str is not None:
                    try:
                        ch_int = int(float(ch_num_str))
                    except (ValueError, TypeError):
                        ch_int = None
                is_now_finished = bool(req.completes_book)
                parent_card = None
                if book_ext_id:
                    parent_card = db.query(UserLibraryItem).filter(
                        UserLibraryItem.user_id == current_user.id,
                        UserLibraryItem.item_type == unit_media_type,
                        UserLibraryItem.external_id == book_ext_id,
                    ).first()
                    if parent_card:
                        if unit_media_type == "manga" and ch_int is not None and ch_int > 0:
                            cur_p = (parent_card.pages_read % 10000) if (parent_card.pages_read or 0) >= 10000 else (parent_card.pages_read or 0)
                            if ch_int > cur_p:
                                parent_card.pages_read = ch_int
                            raw_tot = parent_card.total_pages or 0
                            norm_tot = (raw_tot % 10000) if raw_tot >= 10000 else raw_tot
                            if norm_tot > 0 and (parent_card.pages_read or 0) >= norm_tot:
                                is_now_finished = True
                        if is_now_finished:
                            parent_card.status = UserLibraryStatusEnum.READ
                            parent_card.custom_badge = None
                            parent_card.completed_at = now_dt
                        elif parent_card.status == UserLibraryStatusEnum.PLAN_TO_READ:
                            parent_card.status = UserLibraryStatusEnum.READING
                            parent_card.completed_at = None
                        parent_card.updated_at = now_dt
                        if not parent_card.image_url and req.parent_image_url:
                            parent_card.image_url = req.parent_image_url
                        db.commit()
                    else:
                        parent_card = UserLibraryItem(
                            user_id=current_user.id,
                            item_type=unit_media_type,
                            external_id=book_ext_id,
                            title=req.parent_title or req.title or book_ext_id,
                            image_url=req.parent_image_url,
                            last_seen_episode=None,
                            pages_read=(ch_int if (unit_media_type == "manga" and ch_int is not None and ch_int > 0) else 0),
                            custom_badge=None,
                            status=UserLibraryStatusEnum.READ if is_now_finished else UserLibraryStatusEnum.READING,
                            completed_at=now_dt if is_now_finished else None,
                            updated_at=now_dt,
                        )
                        db.add(parent_card)
                        db.commit()
                # Log clean social/profile activity for book/manga chapter
                if parent_card and ch_num_str is not None:
                    import json as _json_bk
                    from app.models.activity import UserActivityLog
                    work_title_val = parent_card.title or req.parent_title or book_ext_id or ("Manga" if unit_media_type == "manga" else "Libro")
                    unit_label_bk = f"Cap. {ch_num_str}"
                    act_title_bk = f"{work_title_val} - {unit_label_bk}"
                    meta_bk = {
                        "series_external_id": parent_card.external_id,
                        "series_title": work_title_val,
                        "series_item_type": unit_media_type,
                        "series_image_url": parent_card.image_url,
                        "work_title": work_title_val,
                        "is_single_episode": True,
                        "item_type": unit_media_type,
                        "finished_work": bool(is_now_finished),
                    }
                    db.add(UserActivityLog(
                        user_id=current_user.id,
                        activity_type="item_completed",
                        item_type=unit_media_type,
                        external_id=first_ep_id,
                        item_title=act_title_bk,
                        image_url=parent_card.image_url,
                        details="read",
                        metadata_json=_json_bk.dumps(meta_bk),
                        created_at=now_dt,
                    ))
                    db.commit()
            except Exception as _bk_err:
                print(f"Notice updating book/manga chapter progress: {_bk_err}")
            return {"updated": updated, "completed": req.completed}
        try:
            first_ep_id = cleaned_ids[-1]
            import re as _re_title
            _req_title = str(req.title or "").strip()
            _has_unit_in_title = bool(_req_title and ("#" in _req_title or _re_title.search(r"S\d+E\d+", _req_title, _re_title.IGNORECASE)))
            pseudo_item = ListItem(
                item_type=ItemTypeEnum.ANIME if media_type_str == "anime" else (ItemTypeEnum.COMIC if media_type_str == "comic" else ItemTypeEnum.SERIES),
                external_id=first_ep_id,
                title=_req_title if _has_unit_in_title else first_ep_id,
                image_url=None,
            )
            parent_card = auto_add_to_library(db, current_user.id, pseudo_item)
            try:
                from app.services.activity_service import ActivityService
                ep_count = len(cleaned_ids)
                is_comic_bulk = media_type_str == "comic" or first_ep_id.startswith("metron_issue_") or first_ep_id.startswith("cv_issue_")
                if not parent_card:
                    parent_card = db.query(UserLibraryItem).filter(
                        UserLibraryItem.user_id == current_user.id,
                        UserLibraryItem.item_type.in_(["comic"] if is_comic_bulk else ["series", "anime"]),
                    ).order_by(UserLibraryItem.updated_at.desc()).first()
                parent_title = (parent_card.title if parent_card else None) or (req.title or first_ep_id)
                parent_ext_id = parent_card.external_id if parent_card else None
                parent_img = parent_card.image_url if parent_card else None
                parent_type = (
                    parent_card.item_type.value if parent_card and hasattr(parent_card.item_type, "value")
                    else (parent_card.item_type if parent_card else ("comic" if is_comic_bulk else media_type_str))
                )
                ep_label = (parent_card.last_seen_episode if parent_card and parent_card.last_seen_episode else None) or req.title or first_ep_id

                if ep_count == 1:
                    import json as _json_grp, re as _re_grp

                    # Build unit code ("T1 | E2" or "#12") matching toggle_series_episode's exact range format
                    unit_label = None
                    parsed_season = None
                    parsed_ep_num = None
                    if is_comic_bulk:
                        m_num = _re_grp.search(r'#\s*(\d+(?:\.\d+)?)', str(ep_label or req.title or first_ep_id or ''))
                        if m_num:
                            unit_label = f"#{m_num.group(1)}"
                            parsed_ep_num = m_num.group(1)
                    else:
                        m_se = _re_grp.search(r'S(\d+)E(\d+)', str(ep_label or req.title or first_ep_id or ''), _re_grp.IGNORECASE)
                        if m_se:
                            parsed_season = int(m_se.group(1))
                            parsed_ep_num = int(m_se.group(2))
                            unit_label = "Extra" if parsed_season == 0 else f"T{parsed_season} | E{parsed_ep_num}"

                    if is_comic_bulk and unit_label and parent_title:
                        act_title = f"{parent_title} - {unit_label}"
                    else:
                        act_title = f"{parent_title} - {ep_label}" if (parent_title and ep_label and not str(ep_label).startswith(str(parent_title))) else str(ep_label)

                    def _parse_unit_pos_bulk(u_str: str):
                        if not u_str:
                            return None
                        if is_comic_bulk:
                            m_c = _re_grp.search(r'#\s*(\d+(?:\.\d+)?)', str(u_str))
                            return (0, float(m_c.group(1))) if m_c else None
                        m_s = _re_grp.search(r'T(\d+)\s*\|\s*E(\d+)', str(u_str), _re_grp.IGNORECASE)
                        if m_s:
                            return (int(m_s.group(1)), float(m_s.group(2)))
                        return None

                    def _is_consecutive_unit_bulk(prev_u: str, next_u: str) -> bool:
                        p1 = _parse_unit_pos_bulk(prev_u)
                        p2 = _parse_unit_pos_bulk(next_u)
                        if not p1 or not p2 or p1[0] != p2[0]:
                            return False
                        return abs((p2[1] - p1[1]) - 1.0) < 1e-6

                    today_start = now_dt.replace(hour=0, minute=0, second=0, microsecond=0)
                    merged_existing = None
                    if parent_ext_id and unit_label:
                        candidates_today = db.query(UserActivityLog).filter(
                            UserActivityLog.user_id == current_user.id,
                            UserActivityLog.activity_type.in_(["item_completed", "item_status_changed"]),
                            UserActivityLog.created_at >= today_start,
                        ).order_by(UserActivityLog.created_at.desc()).all()
                        for cand in candidates_today:
                            if not cand.metadata_json:
                                continue
                            try:
                                cmeta = _json_grp.loads(cand.metadata_json) if isinstance(cand.metadata_json, str) else cand.metadata_json
                            except Exception:
                                continue
                            if str(cmeta.get("series_external_id") or "") != str(parent_ext_id):
                                continue
                            if cmeta.get("finished_work") or cmeta.get("is_season"):
                                continue
                            if cand.activity_type == "item_completed" or cmeta.get("is_range") or cmeta.get("is_single_episode"):
                                cand_end = cmeta.get("end_unit")
                                if not cand_end:
                                    if is_comic_bulk:
                                        m_old = _re_grp.search(r'#\s*(\d+(?:\.\d+)?)', cand.item_title or '')
                                        cand_end = f"#{m_old.group(1)}" if m_old else (f"#{cmeta['episode_number']}" if cmeta.get("episode_number") is not None else None)
                                    else:
                                        m_old = _re_grp.search(r'S(\d+)E(\d+)', cand.item_title or '', _re_grp.IGNORECASE)
                                        if m_old:
                                            cand_end = f"T{int(m_old.group(1))} | E{int(m_old.group(2))}"
                                        elif cmeta.get("season_number") is not None and cmeta.get("episode_number") is not None:
                                            cand_end = f"T{int(cmeta['season_number'])} | E{int(cmeta['episode_number'])}"
                                if cand_end and (cand_end == unit_label or _is_consecutive_unit_bulk(cand_end, unit_label)):
                                    merged_existing = (cand, cmeta)
                                    break

                    if merged_existing and unit_label:
                        cand, cmeta = merged_existing
                        start_unit = cmeta.get("start_unit")
                        if not start_unit:
                            if is_comic_bulk:
                                m_old = _re_grp.search(r'#\s*(\d+(?:\.\d+)?)', cand.item_title or '')
                                start_unit = f"#{m_old.group(1)}" if m_old else (f"#{cmeta['episode_number']}" if cmeta.get("episode_number") is not None else unit_label)
                            else:
                                m_old = _re_grp.search(r'S(\d+)E(\d+)', cand.item_title or '', _re_grp.IGNORECASE)
                                if m_old:
                                    start_unit = f"T{int(m_old.group(1))} | E{int(m_old.group(2))}"
                                elif cmeta.get("season_number") is not None and cmeta.get("episode_number") is not None:
                                    start_unit = f"T{int(cmeta['season_number'])} | E{int(cmeta['episode_number'])}"
                                else:
                                    start_unit = unit_label
                        if start_unit != unit_label:
                            cmeta.update({
                                "series_external_id": parent_ext_id,
                                "series_title": parent_title,
                                "series_item_type": str(parent_type),
                                "series_image_url": parent_img,
                                "show_name": parent_title,
                                "work_title": parent_title,
                                "is_range": True,
                                "is_single_episode": False,
                                "start_unit": start_unit,
                                "end_unit": unit_label,
                                "finished_work": False,
                                "status": "completed",
                                "item_type": str(parent_type),
                            })
                            cand.activity_type = "item_status_changed"
                            cand.item_title = f"{parent_title} ({start_unit} - {unit_label})" if parent_title else act_title
                            cand.item_type = str(parent_type)
                            cand.external_id = parent_ext_id or first_ep_id
                            cand.image_url = parent_img or cand.image_url
                            cand.details = "read" if is_comic_bulk else "completed"
                            cand.metadata_json = _json_grp.dumps(cmeta)
                        cand.created_at = now_dt
                    else:
                        meta_single = {
                            "series_external_id": parent_ext_id,
                            "series_title": parent_title,
                            "series_item_type": str(parent_type),
                            "series_image_url": parent_img,
                            "show_name": parent_title,
                            "work_title": parent_title,
                            "is_single_episode": True,
                            "item_type": str(parent_type),
                        }
                        if parsed_season is not None:
                            meta_single["season_number"] = parsed_season
                        if parsed_ep_num is not None:
                            meta_single["episode_number"] = parsed_ep_num
                        ActivityService.record_activity(
                            db=db,
                            user_id=current_user.id,
                            activity_type="item_completed",
                            item_title=act_title,
                            item_type=str(parent_type),
                            external_id=first_ep_id,
                            image_url=parent_img,
                            details="read" if is_comic_bulk else "completed",
                            metadata=meta_single,
                        )
                else:
                    _m_bulk_season = _re_title.match(r"^(.+?)\s*-\s*(?:Temporada|Season)\s+(\d+)\s*$", str(req.title or ""), _re_title.IGNORECASE)
                    _bulk_meta = {
                        "series_external_id": parent_ext_id,
                        "series_title": parent_title,
                        "series_item_type": str(parent_type),
                        "series_image_url": parent_img,
                        "show_name": parent_title,
                        "work_title": parent_title,
                        "count": ep_count,
                        "status": "read" if is_comic_bulk else "completed",
                        "item_type": str(parent_type),
                        "finished_work": False,
                    }
                    _skip_bulk_log = False
                    if _m_bulk_season:
                        _b_s_num = int(_m_bulk_season.group(2))
                        _b_s_work = _m_bulk_season.group(1).strip() or parent_title
                        _bulk_meta["is_season"] = True
                        _bulk_meta["season_number"] = _b_s_num
                        _bulk_meta["work_title"] = _b_s_work
                        _bulk_meta["series_title"] = _b_s_work
                        _today_bs = now_dt.replace(hour=0, minute=0, second=0, microsecond=0)
                        _existing_bs = db.query(UserActivityLog).filter(
                            UserActivityLog.user_id == current_user.id,
                            UserActivityLog.activity_type == "item_status_changed",
                            UserActivityLog.created_at >= _today_bs,
                        ).order_by(UserActivityLog.created_at.desc()).all()
                        for _ec in _existing_bs:
                            if not _ec.metadata_json:
                                continue
                            try:
                                _em = _json_grp.loads(_ec.metadata_json) if isinstance(_ec.metadata_json, str) else _ec.metadata_json
                            except Exception:
                                continue
                            if _em.get("is_season") and int(_em.get("season_number") or 0) == _b_s_num:
                                _ec_wt = str(_em.get("work_title") or _em.get("series_title") or "").strip().lower()
                                _ec_ext = str(_em.get("series_external_id") or "")
                                if (_ec_ext and parent_ext_id and _ec_ext == parent_ext_id) or (_ec_wt and _ec_wt == _b_s_work.lower()):
                                    if parent_ext_id and not _em.get("series_external_id"):
                                        _em["series_external_id"] = parent_ext_id
                                        _ec.metadata_json = _json_grp.dumps(_em)
                                    _skip_bulk_log = True
                                    break
                    if not _skip_bulk_log:
                        ActivityService.record_activity(
                            db=db,
                            user_id=current_user.id,
                            activity_type="item_status_changed",
                            item_title=req.title or parent_title,
                            item_type=str(parent_type),
                            external_id=parent_ext_id or first_ep_id,
                            image_url=parent_img,
                            details="read" if is_comic_bulk else "completed",
                            metadata=_bulk_meta,
                        )
                db.commit()
            except Exception as _act_err:
                logger.warning(f"bulk_set_episodes activity log failed: {_act_err}")
            if first_ep_id.startswith("tvm-ep-"):
                background_tasks.add_task(check_series_completion, current_user.id, first_ep_id)
            elif first_ep_id.startswith("metron_issue_") or first_ep_id.startswith("cv_issue_"):
                background_tasks.add_task(check_comic_volume_completion, current_user.id, first_ep_id)
        except Exception as _bg_err:
            logger.debug(f"bulk_set_episodes auto_add_to_library skipped: {_bg_err}")
    elif req.skipped and cleaned_ids:
        first_ep_id = cleaned_ids[-1]
        if first_ep_id.startswith("tvm-ep-"):
            background_tasks.add_task(check_series_completion, current_user.id, first_ep_id)
    return {"updated": updated, "completed": req.completed}

# Bulk toggle progress for items in a list
@router.post("/{list_id}/items/bulk-toggle", status_code=status.HTTP_200_OK)
def bulk_toggle_items_progress(
    list_id: int,
    req_body: BulkToggleRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    from app.services.activity_service import ActivityService
    reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
    if not reading_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
    is_tracker = _is_tracker_list(db, reading_list)
    if not is_tracker:
        is_following = db.query(SavedList.id).filter(
            SavedList.user_id == current_user.id,
            SavedList.list_id == reading_list.id
        ).first()
        if not is_following:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You must follow this guide to track progress"
            )
    now_dt = datetime.now(timezone.utc)

    for item_id in req_body.item_ids:
        item = db.query(ListItem).filter(ListItem.id == item_id, ListItem.list_id == list_id).first()
        if not item:
            continue
        
        if is_tracker and item.external_id:
            progress = db.query(ItemProgress).filter(
                ItemProgress.user_id == current_user.id,
                ItemProgress.item_type == item.item_type,
                ItemProgress.external_id == item.external_id
            ).first()
        else:
            progress = db.query(ItemProgress).filter(
                ItemProgress.user_id == current_user.id,
                ItemProgress.list_item_id == item_id
            ).first()
            if not is_tracker and progress and progress.external_id:
                _detach_legacy_guide_progress(db, current_user.id, progress)
            
        if progress:
            progress.is_completed = req_body.completed
            if req_body.completed:
                progress.is_skipped = False
            progress.completed_at = now_dt if req_body.completed else None
        else:
            if is_tracker and item.external_id:
                progress = ItemProgress(
                    user_id=current_user.id,
                    item_type=item.item_type.value if hasattr(item.item_type, 'value') else str(item.item_type),
                    external_id=item.external_id,
                    list_item_id=item_id,
                    is_completed=req_body.completed,
                    is_skipped=False,
                    completed_at=now_dt if req_body.completed else None
                )
            else:
                progress = ItemProgress(
                    user_id=current_user.id,
                    list_item_id=item_id,
                    is_completed=req_body.completed,
                    is_skipped=False,
                    completed_at=now_dt if req_body.completed else None
                )
            db.add(progress)
            
        if req_body.completed:
            if not is_tracker:
                _ensure_global_external_progress(db, current_user.id, item, now_dt)
            auto_add_to_library(db, current_user.id, item)
            
            # Record activity log with progress metadata
            t_str = item.item_type.value if hasattr(item.item_type, 'value') else str(item.item_type)
            ActivityService.record_activity(
                db=db,
                user_id=current_user.id,
                activity_type="item_status_changed",
                item_title=item.title,
                item_type=t_str,
                external_id=item.external_id,
                image_url=item.image_url,
                details="completed",
                metadata={
                    "status": "completed",
                    "item_type": t_str,
                    "current_progress": item.title,
                    "last_seen_episode": item.title,
                    "is_single_episode": bool(item.external_id and item.external_id.startswith("tvm-ep-"))
                }
            )

    if not req_body.completed:
        from app.models.consumption import ConsumptionHistory
        if req_body.item_ids:
            db.query(ConsumptionHistory).filter(
                ConsumptionHistory.user_id == current_user.id,
                ConsumptionHistory.list_item_id.in_(req_body.item_ids)
            ).delete(synchronize_session=False)
            db.flush()
        _cleanup_orphan_from_guide_library_items(db, current_user.id)
            
    db.commit()
    return {"status": "success"}


@router.post("/{list_id}/items/bulk-skip", status_code=status.HTTP_200_OK)
def bulk_skip_items_progress(
    list_id: int,
    req_body: BulkSkipRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
    if not reading_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
    if reading_list.visibility in (VisibilityEnum.PRIVATE, VisibilityEnum.DRAFT) and reading_list.creator_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You do not have access to this list")

    is_tracker = _is_tracker_list(db, reading_list)
    if not is_tracker:
        is_following = db.query(SavedList.id).filter(
            SavedList.user_id == current_user.id,
            SavedList.list_id == reading_list.id
        ).first()
        if not is_following:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You must follow this guide to track progress"
            )
    now_dt = datetime.now(timezone.utc)

    for item_id in req_body.item_ids:
        item = db.query(ListItem).filter(ListItem.id == item_id, ListItem.list_id == list_id).first()
        if not item:
            continue

        if is_tracker and item.external_id:
            progress = db.query(ItemProgress).filter(
                ItemProgress.user_id == current_user.id,
                ItemProgress.item_type == item.item_type,
                ItemProgress.external_id == item.external_id
            ).first()
        else:
            progress = db.query(ItemProgress).filter(
                ItemProgress.user_id == current_user.id,
                ItemProgress.list_item_id == item_id
            ).first()
            if not is_tracker and progress and progress.external_id:
                _detach_legacy_guide_progress(db, current_user.id, progress)

        if progress:
            progress.is_skipped = req_body.skipped
            if req_body.skipped:
                progress.is_completed = False
            progress.completed_at = now_dt if req_body.skipped else None
        elif req_body.skipped:
            if is_tracker and item.external_id:
                progress = ItemProgress(
                    user_id=current_user.id,
                    item_type=item.item_type.value if hasattr(item.item_type, 'value') else str(item.item_type),
                    external_id=item.external_id,
                    list_item_id=item_id,
                    is_completed=False,
                    is_skipped=True,
                    completed_at=now_dt
                )
            else:
                progress = ItemProgress(
                    user_id=current_user.id,
                    list_item_id=item_id,
                    is_completed=False,
                    is_skipped=True,
                    completed_at=now_dt
                )
            db.add(progress)

    db.commit()
    return {"status": "success"}


@router.post("/{list_id}/mark-consumed", status_code=status.HTTP_200_OK)
def mark_already_consumed_in_guide(
    list_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Mark all items in a guide that the user has already consumed elsewhere.
    Only ticks the guide-local ItemProgress rows — does NOT increment ConsumptionHistory
    or record new activity logs."""
    reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
    if not reading_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")

    if reading_list.visibility in (VisibilityEnum.PRIVATE, VisibilityEnum.DRAFT) and reading_list.creator_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this list"
        )

    if not _is_tracker_list(db, reading_list):
        is_following = db.query(SavedList.id).filter(
            SavedList.user_id == current_user.id,
            SavedList.list_id == reading_list.id
        ).first()
        if not is_following:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You must follow this guide to track progress"
            )

    items = _get_guide_visible_items(reading_list) if not _is_tracker_list(db, reading_list) else reading_list.items

    from app.models.addition import ListAdditionItem
    from app.api.v1.additions import _get_user_active_and_paused_additions
    _, _, active_ext_ids, _ = _get_user_active_and_paused_additions(db, current_user, list_id)
    ext_items = (
        db.query(ListAdditionItem).filter(ListAdditionItem.addition_id.in_(list(active_ext_ids))).all()
        if active_ext_ids else []
    )

    candidate_ext_ids = [it.external_id for it in items if it.external_id] + [
        eit.external_id for eit in ext_items if eit.external_id
    ]
    consumed_ext_ids = _get_user_consumed_external_ids(db, current_user.id, candidate_ext_ids)

    # Deep check for series/anime, seasons, and comic volumes based on actual episode/issue progress (including skipped significant specials)
    import re as _re_sync
    from concurrent.futures import ThreadPoolExecutor

    user_ep_rows = db.query(
        ItemProgress.external_id,
        ItemProgress.is_completed,
        ItemProgress.is_skipped,
    ).filter(
        ItemProgress.user_id == current_user.id,
        ItemProgress.external_id.isnot(None),
        or_(ItemProgress.is_completed == True, ItemProgress.is_skipped == True),
    ).all()
    user_completed_eps = {r[0] for r in user_ep_rows if r[0] and r[1]}
    user_skipped_eps = {r[0] for r in user_ep_rows if r[0] and r[2]}

    if not consumed_ext_ids and not user_completed_eps:
        return {"marked_item_ids": [], "marked_addition_item_ids": [], "marked_count": 0}

    item_ids = [it.id for it in items]
    existing_progs = {
        p.list_item_id: p
        for p in db.query(ItemProgress).filter(
            ItemProgress.user_id == current_user.id,
            ItemProgress.list_item_id.in_(item_ids)
        ).all()
    } if item_ids else {}

    ext_item_ids = [eit.id for eit in ext_items]
    existing_ext_progs = {
        p.addition_item_id: p
        for p in db.query(ItemProgress).filter(
            ItemProgress.user_id == current_user.id,
            ItemProgress.addition_item_id.in_(ext_item_ids)
        ).all()
    } if ext_item_ids else {}

    now_dt = datetime.now(timezone.utc)
    marked_item_ids = []
    marked_addition_item_ids = []

    series_eps_cache: dict = {}
    comic_issues_cache: dict = {}

    if user_completed_eps:
        has_comic_issue_progress = any(
            str(e).startswith(("metron_issue_", "cv_issue_")) for e in user_completed_eps
        )
        needed_series_ids = set()
        needed_comic_vols = set()
        for it_obj in list(items) + list(ext_items):
            ext_s = str(getattr(it_obj, "external_id", "") or "").strip()
            if not ext_s or ext_s in consumed_ext_ids or ext_s in user_completed_eps:
                continue
            t_val = getattr(it_obj, "item_type", "")
            t_str = (t_val.value if hasattr(t_val, "value") else str(t_val)).lower()
            m_season = _re_sync.match(r"^season-(.+)-(\d+)$", ext_s)
            if m_season:
                needed_series_ids.add(m_season.group(1))
            elif has_comic_issue_progress and t_str == "comic" and (ext_s.startswith("cv_vol_") or ext_s.startswith("metron_series_")):
                needed_comic_vols.add(ext_s)
            elif t_str in ("series", "anime") and ext_s.startswith(("tvm_", "tvm-", "anilist_", "anime_")):
                needed_series_ids.add(ext_s)

        if needed_series_ids or needed_comic_vols:
            from app.services.anilist import AnilistService
            from app.services.metron import MetronService

            def _fetch_series(sid: str):
                try:
                    return sid, (
                        AnilistService.get_anime_episodes(sid)
                        if sid.startswith(("anilist_", "anime_"))
                        else TVMazeService.get_all_episodes(sid)
                    ) or []
                except Exception:
                    return sid, []

            def _fetch_comic(vid: str):
                try:
                    return vid, (MetronService.get_comic_volume_issues(vid) or [])
                except Exception:
                    return vid, []

            with ThreadPoolExecutor(max_workers=6) as pool:
                for sid, eps in pool.map(_fetch_series, needed_series_ids):
                    series_eps_cache[sid] = eps
                for vid, issues in pool.map(_fetch_comic, needed_comic_vols):
                    comic_issues_cache[vid] = issues

    def _is_guide_item_deeply_consumed(it_obj) -> bool:
        ext_s = str(getattr(it_obj, "external_id", "") or "").strip()
        if not ext_s:
            return False
        if ext_s in consumed_ext_ids:
            return True
        if ext_s in user_completed_eps:
            return True
        if not user_completed_eps:
            return False
        t_val = getattr(it_obj, "item_type", "")
        t_str = (t_val.value if hasattr(t_val, "value") else str(t_val)).lower()

        # Season item: season-{series_ext_id}-{season_num}
        m_season = _re_sync.match(r"^season-(.+)-(\d+)$", ext_s)
        if m_season:
            s_ext = m_season.group(1)
            s_num = int(m_season.group(2))
            eps = series_eps_cache.get(s_ext) or []
            season_eps = [
                e for e in eps
                if int(e.get("season", e.get("season_number", -1)) or -1) == s_num
                and _is_episode_required_for_completion(e, now_dt, require_airdate=True)
            ]
            if season_eps:
                return all(
                    (f"tvm-ep-{e.get('id')}" in user_completed_eps or str(e.get("external_id") or "") in user_completed_eps)
                    or (
                        _is_significant_special_dict(e)
                        and (f"tvm-ep-{e.get('id')}" in user_skipped_eps or str(e.get("external_id") or "") in user_skipped_eps)
                    )
                    for e in season_eps
                )
            return False

        # Full comic volume
        if t_str == "comic" and (ext_s.startswith("cv_vol_") or ext_s.startswith("metron_series_")):
            issues = comic_issues_cache.get(ext_s) or []
            if issues:
                for iss in issues:
                    raw_id = str(iss.get("external_id") or iss.get("id") or "").strip()
                    clean = (
                        raw_id.replace("cv_issue_metron_issue_", "")
                              .replace("cv_issue_cv_issue_", "")
                              .replace("metron_issue_", "")
                              .replace("cv_issue_", "")
                    )
                    variants = {raw_id}
                    if clean:
                        variants.update({f"metron_issue_{clean}", f"cv_issue_{clean}", f"cv_issue_metron_issue_{clean}"})
                    if not (variants & user_completed_eps):
                        return False
                return True
            return False

        # Full series or anime
        if t_str in ("series", "anime") and ext_s.startswith(("tvm_", "tvm-", "anilist_", "anime_")):
            eps = series_eps_cache.get(ext_s) or []
            req_eps = [e for e in eps if _is_episode_required_for_completion(e, now_dt, require_airdate=True)]
            if req_eps:
                return all(
                    (f"tvm-ep-{e.get('id')}" in user_completed_eps or str(e.get("external_id") or "") in user_completed_eps)
                    or (
                        _is_significant_special_dict(e)
                        and (f"tvm-ep-{e.get('id')}" in user_skipped_eps or str(e.get("external_id") or "") in user_skipped_eps)
                    )
                    for e in req_eps
                )

        return False

    for item in items:
        if not item.external_id:
            continue
        prog = existing_progs.get(item.id)
        if prog and prog.is_completed:
            continue
        if not _is_guide_item_deeply_consumed(item):
            continue
        if prog:
            if prog.external_id:
                _detach_legacy_guide_progress(db, current_user.id, prog)
            prog.is_completed = True
            prog.is_skipped = False
            prog.completed_at = now_dt
        else:
            db.add(ItemProgress(
                user_id=current_user.id,
                list_item_id=item.id,
                is_completed=True,
                is_skipped=False,
                completed_at=now_dt
            ))
        marked_item_ids.append(item.id)

    for eit in ext_items:
        if not eit.external_id:
            continue
        prog = existing_ext_progs.get(eit.id)
        if prog and prog.is_completed:
            continue
        if not _is_guide_item_deeply_consumed(eit):
            continue
        if prog:
            prog.is_completed = True
            prog.is_skipped = False
            prog.completed_at = now_dt
        else:
            db.add(ItemProgress(
                user_id=current_user.id,
                addition_item_id=eit.id,
                is_completed=True,
                is_skipped=False,
                completed_at=now_dt
            ))
        marked_addition_item_ids.append(eit.id)

    db.commit()
    return {
        "marked_item_ids": marked_item_ids,
        "marked_addition_item_ids": marked_addition_item_ids,
        "marked_count": len(marked_item_ids) + len(marked_addition_item_ids)
    }

# 11. Reverse Lookup: See which lists contain this item
@router.get("/items/lookup", response_model=List[ReadingListResponse])
def lookup_item_lists(
    external_id: str,
    db: Session = Depends(get_db)
):
    # We select all public lists containing an item with this external_id
    lists = db.query(ReadingList).join(ListItem).filter(
        ListItem.external_id == external_id,
        ReadingList.visibility == VisibilityEnum.PUBLIC
    ).all()
    return lists

# 12. Bulk TV Import (Series, Season, Episode)
@router.post("/{list_id}/items/tv-import", response_model=List[ListItemResponse], status_code=status.HTTP_201_CREATED)
def import_tv_items(
    list_id: int,
    import_req: TVImportRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
    if not reading_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
        
    if reading_list.creator_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the creator can edit this list"
        )
        
    created_items = []
    order_idx = import_req.starting_order_index
    
    if import_req.import_type == TVImportType.SERIES:
        series = TVMazeService.get_series_detail(import_req.series_id)
        if not series:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Series not found in TVMaze")
            
        poster = series.get("poster_path")
        image_url = poster if poster else None
        
        item = ListItem(
            list_id=list_id,
            order_index=order_idx,
            item_type=ItemTypeEnum.SERIES,
            external_id=str(import_req.series_id),
            title=series.get("name") or "Untitled Series",
            image_url=image_url,
            custom_notes=f"Serie Completa: {series.get('name')}",
            section="Series"
        )
        db.add(item)
        created_items.append(item)

        activity = UserActivityLog(
            user_id=current_user.id,
            activity_type="item_added",
            item_title=series.get("name") or "Untitled Series",
            item_type="series",
            list_id=list_id,
            details=f"list_id:{list_id}"
        )
        db.add(activity)
        
    elif import_req.import_type == TVImportType.SEASON:
        if import_req.season_number is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="season_number is required for season imports")
            
        series = TVMazeService.get_series_detail(import_req.series_id)
        series_name = series.get("name") if series else "Series"
        
        episodes = TVMazeService.get_season_episodes(import_req.series_id, import_req.season_number)
        if not episodes:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No episodes found for this season in TVMaze")
            
        for ep in episodes:
            ep_num = ep.get("episode_number")
            ep_name = ep.get("name") or "Untitled Episode"
            if ep_num is None or ep.get("is_extra") or ep.get("is_significant_special"):
                title = f"{series_name} - [Especial] - {ep_name}"
            else:
                title = f"{series_name} - S{int(import_req.season_number):02d}E{int(ep_num):02d} - {ep_name}"
            
            still = ep.get("still_path")
            image_url = still if still else None
            
            ep_rt = ep.get("runtime")
            ep_rt_int = int(ep_rt) if isinstance(ep_rt, (int, float)) and ep_rt > 0 else None
            item = ListItem(
                list_id=list_id,
                order_index=order_idx,
                item_type=ItemTypeEnum.SERIES,
                external_id=f"tvm-ep-{ep.get('id')}",
                title=title,
                image_url=image_url,
                custom_notes=ep.get("overview"),
                section=f"Season {import_req.season_number}",
                runtime_minutes=ep_rt_int,
            )
            db.add(item)
            created_items.append(item)
            
            activity = UserActivityLog(
                user_id=current_user.id,
                activity_type="item_added",
                item_title=title,
                item_type="series",
                list_id=list_id,
                details=f"list_id:{list_id}"
            )
            db.add(activity)

            order_idx += 1
            
    elif import_req.import_type == TVImportType.EPISODE:
        if import_req.season_number is None or import_req.episode_number is None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="season_number and episode_number are required for episode imports")
            
        series = TVMazeService.get_series_detail(import_req.series_id)
        series_name = series.get("name") if series else "Series"
        
        ep = TVMazeService.get_episode_detail(import_req.series_id, import_req.season_number, import_req.episode_number)
        if not ep:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Episode not found in TVMaze")
            
        ep_name = ep.get("name") or "Untitled Episode"
        title = f"{series_name} - S{import_req.season_number:02d}E{import_req.episode_number:02d} - {ep_name}"
        
        still = ep.get("still_path")
        image_url = still if still else None
        
        ep_rt = ep.get("runtime")
        ep_rt_int = int(ep_rt) if isinstance(ep_rt, (int, float)) and ep_rt > 0 else None
        item = ListItem(
            list_id=list_id,
            order_index=order_idx,
            item_type=ItemTypeEnum.SERIES,
            external_id=f"tvm-ep-{ep.get('id')}",
            title=title,
            image_url=image_url,
            custom_notes=ep.get("overview"),
            section=f"Season {import_req.season_number}",
            runtime_minutes=ep_rt_int,
        )
        db.add(item)
        created_items.append(item)
        
        activity = UserActivityLog(
            user_id=current_user.id,
            activity_type="item_added",
            item_title=title,
            item_type="series",
            list_id=list_id,
            details=f"list_id:{list_id}"
        )
        db.add(activity)
        
    db.commit()
    for item in created_items:
        db.refresh(item)
    return created_items

# 13. Search Lists in Database
@router.get("/db/search", response_model=List[ReadingListResponse])
def search_lists_in_db(
    q: str = Query(..., min_length=1, description="List title or description search query"),
    skip: int = 0,
    limit: int = 20,
    db: Session = Depends(get_db)
):
    search_pattern = f"%{q.strip()}%"
    lists = db.query(ReadingList).filter(
        ReadingList.visibility == VisibilityEnum.PUBLIC,
        (ReadingList.title.ilike(search_pattern) | ReadingList.description.ilike(search_pattern))
    ).offset(skip).limit(limit).all()
    return lists


# 14. Update item inside list (customization / reordering)
@router.put("/{list_id}/items/{item_id}", response_model=ListItemResponse)
def update_list_item(
    list_id: int,
    item_id: int,
    item_in: ListItemUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
    if not reading_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
        
    if reading_list.creator_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the creator can modify items in this list"
        )
        
    item = db.query(ListItem).filter(ListItem.id == item_id, ListItem.list_id == list_id).first()
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Item not found in this list")
        
    update_data = item_in.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        setattr(item, field, value)
        
    if "order_index" in update_data:
        activity = UserActivityLog(
            user_id=current_user.id,
            activity_type="item_moved",
            item_title=item.title,
            item_type=item.item_type,
            external_id=item.external_id,
            list_id=list_id,
            image_url=item.image_url,
            details=f"list_id:{list_id}"
        )
        db.add(activity)
        
    db.commit()
    db.refresh(item)
    return item

# 15. Toggle Skip: Mark/unmark an item as skipped
@router.post("/items/{item_id}/toggle-skip")
def toggle_item_skip(
    item_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    item = db.query(ListItem).filter(ListItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List item not found")
        
    reading_list = db.query(ReadingList).filter(ReadingList.id == item.list_id).first()
    if reading_list.visibility in (VisibilityEnum.PRIVATE, VisibilityEnum.DRAFT) and reading_list.creator_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Item belongs to a private list you don't access"
        )
        
    is_tracker = _is_tracker_list(db, reading_list)
    if not is_tracker:
        is_following = db.query(SavedList.id).filter(
            SavedList.user_id == current_user.id,
            SavedList.list_id == reading_list.id
        ).first()
        if not is_following:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You must follow this guide to track progress"
            )
    if is_tracker and item.external_id:
        progress = db.query(ItemProgress).filter(
            ItemProgress.user_id == current_user.id,
            ItemProgress.item_type == item.item_type,
            ItemProgress.external_id == item.external_id
        ).first()
    else:
        progress = db.query(ItemProgress).filter(
            ItemProgress.user_id == current_user.id,
            ItemProgress.list_item_id == item_id
        ).first()
        if not is_tracker and progress and progress.external_id:
            _detach_legacy_guide_progress(db, current_user.id, progress)
    
    if progress:
        progress.is_skipped = not progress.is_skipped
        if progress.is_skipped:
            progress.is_completed = False
        progress.completed_at = datetime.now(timezone.utc) if progress.is_skipped else None
    else:
        if is_tracker and item.external_id:
            progress = ItemProgress(
                user_id=current_user.id,
                item_type=item.item_type.value if hasattr(item.item_type, 'value') else str(item.item_type),
                external_id=item.external_id,
                list_item_id=item_id,
                is_completed=False,
                is_skipped=True,
                completed_at=datetime.now(timezone.utc)
            )
        else:
            progress = ItemProgress(
                user_id=current_user.id,
                list_item_id=item_id,
                is_completed=False,
                is_skipped=True,
                completed_at=datetime.now(timezone.utc)
            )
        db.add(progress)
        
    db.commit()
    return {
        "item_id": item_id,
        "is_skipped": progress.is_skipped,
        "is_completed": progress.is_completed
    }

# 16. Bulk Section Action (Skip, Unskip, Complete, Reset)
@router.post("/{list_id}/sections/bulk-action")
def bulk_section_action(
    list_id: int,
    action_req: SectionBulkActionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
    if not reading_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
        
    if reading_list.visibility in (VisibilityEnum.PRIVATE, VisibilityEnum.DRAFT) and reading_list.creator_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This is a private list you don't access"
        )
        
    # Get all items in this list belonging to the specified section
    items = db.query(ListItem).filter(
        ListItem.list_id == list_id,
        ListItem.section == action_req.section_name
    ).all()
    
    if not items:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No items found in section '{action_req.section_name}' for this list"
        )
        
    item_ids = [i.id for i in items]
    
    # Load all user progress records first to avoid N+1 queries
    is_tracker = _is_tracker_list(db, reading_list)
    all_user_progress = db.query(ItemProgress).filter(ItemProgress.user_id == current_user.id).all()
    
    # Maps
    external_progress = {(p.item_type.lower() if p.item_type else "", p.external_id): p for p in all_user_progress if p.external_id}
    custom_progress = {p.list_item_id: p for p in all_user_progress if p.list_item_id and not p.external_id}
    guide_progress = {p.list_item_id: p for p in all_user_progress if p.list_item_id}
    
    action = action_req.action.lower()
    
    for item in items:
        # Find record
        if is_tracker:
            if item.external_id:
                rec = external_progress.get((item.item_type.lower(), item.external_id))
            else:
                rec = custom_progress.get(item.id)
        else:
            rec = guide_progress.get(item.id)
            if rec and rec.external_id:
                _detach_legacy_guide_progress(db, current_user.id, rec)
            
        if action == "skip":
            if rec:
                rec.is_skipped = True
                rec.is_completed = False
                rec.completed_at = datetime.now(timezone.utc)
            else:
                if is_tracker and item.external_id:
                    new_rec = ItemProgress(
                        user_id=current_user.id,
                        item_type=item.item_type.value if hasattr(item.item_type, 'value') else str(item.item_type),
                        external_id=item.external_id,
                        list_item_id=item.id,
                        is_completed=False,
                        is_skipped=True,
                        completed_at=datetime.now(timezone.utc)
                    )
                else:
                    new_rec = ItemProgress(
                        user_id=current_user.id,
                        list_item_id=item.id,
                        is_completed=False,
                        is_skipped=True,
                        completed_at=datetime.now(timezone.utc)
                    )
                db.add(new_rec)
        elif action == "unskip":
            if rec:
                rec.is_skipped = False
                rec.completed_at = None
        elif action == "complete":
            if rec:
                rec.is_completed = True
                rec.is_skipped = False
                rec.completed_at = datetime.now(timezone.utc)
            else:
                if is_tracker and item.external_id:
                    new_rec = ItemProgress(
                        user_id=current_user.id,
                        item_type=item.item_type.value if hasattr(item.item_type, 'value') else str(item.item_type),
                        external_id=item.external_id,
                        list_item_id=item.id,
                        is_completed=True,
                        is_skipped=False,
                        completed_at=datetime.now(timezone.utc)
                    )
                else:
                    new_rec = ItemProgress(
                        user_id=current_user.id,
                        list_item_id=item.id,
                        is_completed=True,
                        is_skipped=False,
                        completed_at=datetime.now(timezone.utc)
                    )
                db.add(new_rec)
        elif action == "uncomplete":
            if rec:
                rec.is_completed = False
                rec.completed_at = None
                
    db.commit()
    return {"message": f"Section '{action_req.section_name}' items updated successfully with action '{action}'"}

def check_series_completion(user_id: int, ep_external_id: str):
    # This runs in background to check if the full series is watched
    from app.core.database import SessionLocal
    db = SessionLocal()
    try:
        if not ep_external_id.startswith("tvm-ep-"):
            return
        ep_id = ep_external_id.replace("tvm-ep-", "")
        import urllib.request, json
        # 1. Get show id from episode
        url = f"https://api.tvmaze.com/episodes/{ep_id}?embed=show"
        req = urllib.request.Request(url, headers={"User-Agent": settings.USER_AGENT})
        show_id = None
        show_name = None
        show_image = None
        with urllib.request.urlopen(req, timeout=5) as response:
            if response.status == 200:
                data = json.loads(response.read().decode())
                show = data.get("_embedded", {}).get("show", {})
                if show:
                    show_id = show.get("id")
                    show_name = show.get("name")
                    show_image = show.get("image", {}).get("original") if show.get("image") else None
        
        if not show_id:
            return
            
        # 2. Get all episodes for the show (including specials)
        episodes_url = f"https://api.tvmaze.com/shows/{show_id}/episodes?specials=1"
        req2 = urllib.request.Request(episodes_url, headers={"User-Agent": settings.USER_AGENT})
        with urllib.request.urlopen(req2, timeout=5) as response2:
            if response2.status == 200:
                episodes = json.loads(response2.read().decode())
                from datetime import datetime, timezone
                now_dt = datetime.now(timezone.utc)
                now_iso = now_dt.isoformat()
                now_date = now_dt.strftime("%Y-%m-%d")

                def is_ep_aired(ep_dict):
                    astamp = ep_dict.get("airstamp")
                    if astamp:
                        try:
                            # Python 3.11+ fromisoformat handles +00:00 or Z
                            ep_dt = datetime.fromisoformat(astamp.replace("Z", "+00:00"))
                            return ep_dt <= now_dt
                        except Exception:
                            pass
                    adate = ep_dict.get("airdate")
                    return bool(adate and adate <= now_date)

                # Strict completion rule: regular episodes + significant specials (exclude extras / insignificant)
                def is_valid_for_completion(ep_dict):
                    if not is_ep_aired(ep_dict):
                        return False
                    season_num = ep_dict.get("season", 0)
                    is_extra = ep_dict.get("is_extra", False)
                    ep_type = ep_dict.get("ep_type", "")
                    is_sig = ep_dict.get("is_significant_special", False) or ep_type == "significant_special"
                    # If season is 0, only include if explicitly marked as significant special
                    if season_num == 0:
                        return is_sig and not is_extra and ep_type != "insignificant_special"
                    # Regular seasons: include unless marked as extra/insignificant
                    return not is_extra and ep_type != "insignificant_special"

                aired_episodes = [ep for ep in episodes if is_valid_for_completion(ep)]
                total_aired = len(aired_episodes)
                
                if total_aired == 0:
                    return
                
                # 3. Check user's progress
                from app.models.item_progress import ItemProgress
                from app.models.library import UserLibraryItem, UserLibraryStatusEnum
                
                aired_ep_ids = [f"tvm-ep-{ep['id']}" for ep in aired_episodes]
                
                prog_rows = db.query(ItemProgress.external_id, ItemProgress.is_completed, ItemProgress.is_skipped).filter(
                    ItemProgress.user_id == user_id,
                    ItemProgress.external_id.in_(aired_ep_ids),
                    or_(ItemProgress.is_completed == True, ItemProgress.is_skipped == True)
                ).all()
                completed_id_set = {r[0] for r in prog_rows if r[0] and r[1]}
                skipped_id_set = {r[0] for r in prog_rows if r[0] and r[2]}

                def _is_ep_satisfied(ep_dict):
                    eid = f"tvm-ep-{ep_dict['id']}"
                    if eid in completed_id_set:
                        return True
                    ep_t = str(ep_dict.get("type") or ep_dict.get("ep_type") or "").lower()
                    is_sig_sp = (
                        bool(ep_dict.get("is_significant_special"))
                        or ep_t == "significant_special"
                        or (ep_dict.get("season", 1) > 0 and ep_dict.get("number") is None and not ep_dict.get("is_extra") and ep_t != "insignificant_special")
                    )
                    return is_sig_sp and (eid in skipped_id_set)

                completed_count = sum(1 for ep in aired_episodes if _is_ep_satisfied(ep))
                
                show_status = (show.get("status") or "").lower()
                is_show_ended = show_status in ("ended", "canceled", "cancelled")

                if completed_count >= total_aired and is_show_ended:
                    # Mark series as completed only if the show is truly ended
                    show_ext_id = f"tvm_{show_id}"
                    existing_series = db.query(UserLibraryItem).filter(
                        UserLibraryItem.user_id == user_id,
                        (UserLibraryItem.external_id == show_ext_id) | (UserLibraryItem.external_id == f"tvm-{show_id}")
                    ).first()
                    if not existing_series and show_name:
                        existing_series = db.query(UserLibraryItem).filter(
                            UserLibraryItem.user_id == user_id,
                            UserLibraryItem.item_type.in_(["series", "anime"]),
                            UserLibraryItem.title == show_name
                        ).first()
                    
                    if existing_series:
                        if existing_series.custom_badge == "from_guide":
                            existing_series.custom_badge = None
                        existing_series.status = UserLibraryStatusEnum.COMPLETED
                        existing_series.completed_at = now_dt
                    else:
                        new_series = UserLibraryItem(
                            user_id=user_id,
                            item_type="series",
                            external_id=show_ext_id,
                            title=show_name,
                            image_url=show_image,
                            custom_badge=None,
                            status=UserLibraryStatusEnum.COMPLETED,
                            completed_at=now_dt,
                            imdb_id=show_ext_id
                        )
                        db.add(new_series)
                    
                    # Remove loose episodes
                    db.query(UserLibraryItem).filter(
                        UserLibraryItem.user_id == user_id,
                        UserLibraryItem.item_type == "episode",
                        UserLibraryItem.external_id.in_(aired_ep_ids)
                    ).delete(synchronize_session=False)
                    
                    db.commit()
                    try:
                        from app.services.activity_service import ActivityService
                        resolved_type = (
                            existing_series.item_type.value
                            if existing_series and hasattr(existing_series.item_type, "value")
                            else (existing_series.item_type if existing_series else "series")
                        )
                        ActivityService.record_activity(
                            db=db,
                            user_id=user_id,
                            activity_type="item_status_changed",
                            item_title=show_name,
                            item_type=str(resolved_type or "series"),
                            external_id=show_ext_id,
                            image_url=show_image,
                            details="completed",
                        )
                        db.commit()
                    except Exception:
                        pass
    except Exception as e:
        print(f"Error checking series completion: {e}")
    finally:
        db.close()

def check_comic_volume_completion(user_id: int, issue_external_id: str):
    """Background check: if all issues of a comic volume are marked read, promote/add the volume (+) as READ."""
    from app.core.database import SessionLocal
    from app.services.metron import MetronService
    db = SessionLocal()
    try:
        issue_details = MetronService.get_comic_issue_detail(issue_external_id)
        if not issue_details or not isinstance(issue_details.get("volume"), dict):
            return
        vol_data = issue_details["volume"]
        vol_ext_id = vol_data.get("external_id") or vol_data.get("id")
        vol_title = vol_data.get("title") or vol_data.get("name")
        vol_image = vol_data.get("image_url") or issue_details.get("image_url")
        if not vol_ext_id:
            return

        all_issues = MetronService.get_comic_volume_issues(str(vol_ext_id)) or []
        if not all_issues:
            return

        # Build canonical issue external_id variants so both metron_issue_ and cv_issue_ match
        issue_variant_groups = []
        all_variants = set()
        for iss in all_issues:
            raw_id = str(iss.get("external_id") or iss.get("id") or "").strip()
            if not raw_id:
                continue
            clean = (
                raw_id.replace("cv_issue_metron_issue_", "")
                      .replace("cv_issue_cv_issue_", "")
                      .replace("metron_issue_", "")
                      .replace("cv_issue_", "")
            )
            variants = {raw_id}
            if clean:
                variants.update({f"metron_issue_{clean}", f"cv_issue_{clean}", f"cv_issue_metron_issue_{clean}"})
            issue_variant_groups.append(variants)
            all_variants.update(variants)

        if not issue_variant_groups:
            return

        completed_ext_ids = {
            row[0]
            for row in db.query(ItemProgress.external_id).filter(
                ItemProgress.user_id == user_id,
                ItemProgress.external_id.in_(list(all_variants)),
                ItemProgress.is_completed == True,
            ).all()
            if row[0]
        }

        completed_issues_count = sum(1 for grp in issue_variant_groups if grp & completed_ext_ids)
        if completed_issues_count < len(issue_variant_groups):
            return

        # Only promote to READ / explicitly added (+) if the comic volume has ended
        vol_detail = MetronService.get_comic_volume_detail(str(vol_ext_id))
        is_vol_ended = bool(
            vol_detail and (
                vol_detail.get("is_ended") is True
                or str(vol_detail.get("status") or "").lower() in ("ended", "completed", "cancelled", "canceled")
            )
        )
        if not is_vol_ended:
            return

        now_dt = datetime.now(timezone.utc)
        existing_vol = db.query(UserLibraryItem).filter(
            UserLibraryItem.user_id == user_id,
            UserLibraryItem.item_type == "comic",
            UserLibraryItem.external_id == str(vol_ext_id),
        ).first()

        if existing_vol:
            if existing_vol.custom_badge == "from_guide":
                existing_vol.custom_badge = None
            existing_vol.status = UserLibraryStatusEnum.READ
            existing_vol.completed_at = existing_vol.completed_at or now_dt
            existing_vol.updated_at = now_dt
        else:
            db.add(UserLibraryItem(
                user_id=user_id,
                item_type="comic",
                external_id=str(vol_ext_id),
                title=vol_title or issue_external_id,
                image_url=vol_image,
                custom_badge=None,
                status=UserLibraryStatusEnum.READ,
                completed_at=now_dt,
                updated_at=now_dt,
            ))
        db.commit()
        try:
            from app.services.activity_service import ActivityService
            ActivityService.record_activity(
                db=db,
                user_id=user_id,
                activity_type="item_status_changed",
                item_title=vol_title or issue_external_id,
                item_type="comic",
                external_id=str(vol_ext_id),
                image_url=vol_image,
                details="read",
            )
            db.commit()
        except Exception:
            pass
    except Exception as e:
        print(f"Error checking comic volume completion: {e}")
    finally:
        db.close()

def _is_comic_volume_ended(vol_ext_id: Optional[str]) -> bool:
    """Return True only when Metron confirms the comic volume has finished publication."""
    if not vol_ext_id:
        return False
    try:
        from app.services.metron import MetronService
        vol_detail = MetronService.get_comic_volume_detail(str(vol_ext_id))
        return bool(
            vol_detail and (
                vol_detail.get("is_ended") is True
                or str(vol_detail.get("status") or "").lower() in ("ended", "completed", "cancelled", "canceled")
            )
        )
    except Exception:
        return False


def _is_significant_special_dict(ep_dict: dict) -> bool:
    ep_type = str(ep_dict.get("type") or ep_dict.get("ep_type") or "").lower()
    if bool(ep_dict.get("is_extra")) or ep_type == "insignificant_special":
        return False
    if bool(ep_dict.get("is_significant_special")) or ep_type == "significant_special":
        return True
    season_num = ep_dict.get("season", ep_dict.get("season_number", 1))
    ep_num = ep_dict.get("number", ep_dict.get("episode_number"))
    return season_num > 0 and (ep_num is None or ep_num == 0)


def _is_episode_required_for_completion(ep_dict: dict, now_dt: datetime, require_airdate: bool = True) -> bool:
    """Unified rule: regular aired episodes + significant specials; excludes extras / insignificant specials."""
    ep_type = str(ep_dict.get("type") or ep_dict.get("ep_type") or "").lower()
    is_extra = bool(ep_dict.get("is_extra")) or ep_type == "insignificant_special"
    if is_extra:
        return False

    season_num = ep_dict.get("season", ep_dict.get("season_number", 1))
    is_sig = bool(ep_dict.get("is_significant_special")) or ep_type == "significant_special"
    if season_num == 0 and not is_sig:
        return False

    now_date = now_dt.strftime("%Y-%m-%d")
    astamp = ep_dict.get("airstamp")
    if astamp:
        try:
            ep_dt = datetime.fromisoformat(str(astamp).replace("Z", "+00:00"))
            return ep_dt <= now_dt
        except Exception:
            pass
    adate = str(ep_dict.get("airdate") or ep_dict.get("air_date") or "").strip()
    if adate:
        return adate[:10] <= now_date
    return not require_airdate


@router.post("/{list_id}/toggle-series-episode", status_code=status.HTTP_200_OK)
def toggle_series_episode(
    list_id: int,
    ep_req: ToggleSeriesEpisodeRequest,
    background_tasks: BackgroundTasks,
    action: Optional[str] = None, # None=toggle, 'mark_again', 'remove'
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # Verify the private list exists and belongs to this user
    reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
    if not reading_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
    
    has_access = (reading_list.creator_id == current_user.id or getattr(current_user, 'is_admin', False))
    tracking_lib_item = db.query(UserLibraryItem).filter(
        UserLibraryItem.user_id == current_user.id,
        UserLibraryItem.tracking_list_id == list_id
    ).first()
    if not has_access:
        if tracking_lib_item:
            has_access = True
            if reading_list.creator_id != current_user.id:
                reading_list.creator_id = current_user.id
                db.commit()
                
    if not has_access:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You do not have access to this list")

    raw_ep_str = str(ep_req.episode_id)
    is_comic = (
        (tracking_lib_item and tracking_lib_item.item_type == "comic") or
        raw_ep_str.startswith("metron_") or
        raw_ep_str.startswith("cv_") or
        raw_ep_str.startswith("cv-") or
        raw_ep_str.startswith("4000-") or
        raw_ep_str.startswith("4050-")
    )

    if is_comic:
        if raw_ep_str.startswith("metron_issue_") or raw_ep_str.startswith("cv_issue_"):
            ext_id = raw_ep_str
        else:
            ext_id = f"cv_issue_{raw_ep_str.replace('cv_vol_', '').replace('cv_', '')}"
        media_item_type = ItemTypeEnum.COMIC
        sec_name = "Volumen"
    else:
        ext_id = raw_ep_str if raw_ep_str.startswith("tvm-ep-") else f"tvm-ep-{raw_ep_str}"
        media_item_type = ItemTypeEnum.SERIES
        sec_name = f"Season {ep_req.season_number}"
    ext_variants = _expand_external_id_variants(ext_id)
    
    # Check if ListItem already exists
    item = db.query(ListItem).filter(
        ListItem.list_id == list_id,
        ListItem.external_id == ext_id
    ).first()
    
    ep_rt_int = int(ep_req.runtime_minutes) if isinstance(ep_req.runtime_minutes, (int, float)) and ep_req.runtime_minutes > 0 else None
    if not item:
        # Create dynamically
        # Let's count current items to calculate order_index
        item_count = db.query(ListItem).filter(ListItem.list_id == list_id).count()
        item = ListItem(
            list_id=list_id,
            order_index=item_count + 1,
            item_type=media_item_type,
            external_id=ext_id,
            title=ep_req.title,
            image_url=ep_req.image_url,
            custom_notes=json.dumps({"description": ep_req.overview or "", "release_date": None}),
            section=sec_name,
            runtime_minutes=ep_rt_int,
        )
        db.add(item)
        db.commit()
        db.refresh(item)
    elif item.runtime_minutes is None and ep_rt_int is not None:
        item.runtime_minutes = ep_rt_int
        db.commit()
        
    # Toggle progress
    progress = db.query(ItemProgress).filter(
        ItemProgress.user_id == current_user.id,
        ItemProgress.external_id.in_(ext_variants)
    ).first()
    
    from app.models.consumption import ConsumptionHistory
    now_dt = datetime.now(timezone.utc)
    just_marked = False
    
    if progress:
        if action == "complete":
            # Explicit completion request: if already completed, do NOT duplicate history
            if progress.is_completed:
                just_marked = False
            else:
                progress.is_completed = True
                progress.list_item_id = item.id
                progress.completed_at = now_dt
                just_marked = True
        elif action == "mark_again":
            # Guard against accidental double-clicks within 3 seconds
            recent_ch = db.query(ConsumptionHistory).filter(
                ConsumptionHistory.user_id == current_user.id,
                ConsumptionHistory.external_id.in_(ext_variants),
                ConsumptionHistory.consumed_at >= now_dt - timedelta(seconds=3)
            ).first()
            if recent_ch:
                just_marked = False
            else:
                if progress.is_completed:
                    existing_ch_count = db.query(ConsumptionHistory).filter(
                        ConsumptionHistory.user_id == current_user.id,
                        ConsumptionHistory.external_id.in_(ext_variants)
                    ).count()
                    if existing_ch_count == 0:
                        db.add(ConsumptionHistory(
                            user_id=current_user.id,
                            item_type=item.item_type.value if hasattr(item.item_type, 'value') else item.item_type,
                            external_id=item.external_id,
                            list_item_id=item.id,
                            consumed_at=progress.completed_at or (now_dt - timedelta(seconds=1))
                        ))
                progress.is_completed = True
                progress.list_item_id = item.id
                progress.completed_at = now_dt
                just_marked = True
        elif action == "remove":
            # Check if there is consumption history to remove latest
            history = db.query(ConsumptionHistory).filter(
                ConsumptionHistory.user_id == current_user.id,
                ConsumptionHistory.external_id.in_(ext_variants)
            ).order_by(ConsumptionHistory.consumed_at.desc(), ConsumptionHistory.id.desc()).all()
            
            if history:
                db.delete(history[0])
                remaining = history[1:]
                if remaining:
                    # Still has prior viewings! Keep is_completed True and point to previous date
                    progress.is_completed = True
                    progress.completed_at = remaining[0].consumed_at
                else:
                    progress.is_completed = False
                    progress.completed_at = None
                    # Remove loose item from user library
                    db.query(UserLibraryItem).filter(
                        UserLibraryItem.user_id == current_user.id,
                        UserLibraryItem.external_id == ext_id
                    ).delete()
            else:
                progress.is_completed = False
                progress.completed_at = None
                # Remove loose item from user library
                db.query(UserLibraryItem).filter(
                    UserLibraryItem.user_id == current_user.id,
                    UserLibraryItem.external_id == ext_id
                ).delete()
        else:
            progress.is_completed = not progress.is_completed
            progress.list_item_id = item.id
            progress.completed_at = now_dt if progress.is_completed else None
            just_marked = progress.is_completed
            if not progress.is_completed:
                # Remove latest consumption history entry on unchecking
                latest_ch = db.query(ConsumptionHistory).filter(
                    ConsumptionHistory.user_id == current_user.id,
                    ConsumptionHistory.external_id == ext_id
                ).order_by(ConsumptionHistory.consumed_at.desc()).first()
                if latest_ch:
                    db.delete(latest_ch)
                from app.services.activity_service import ActivityService
                import json as _json_undo
                _reverted_range = False
                _cutoff_u = datetime.now(timezone.utc) - timedelta(seconds=120)
                _unit_lbl_u = None
                if is_comic and ep_req.episode_number is not None:
                    _unit_lbl_u = f"#{ep_req.episode_number}"
                elif ep_req.season_number is not None and ep_req.episode_number is not None:
                    _unit_lbl_u = f"S{int(ep_req.season_number):02d}E{int(ep_req.episode_number):02d}"
                if _unit_lbl_u:
                    _recent_range = db.query(UserActivityLog).filter(
                        UserActivityLog.user_id == current_user.id,
                        UserActivityLog.activity_type == "item_status_changed",
                        UserActivityLog.created_at >= _cutoff_u,
                    ).order_by(UserActivityLog.created_at.desc()).all()
                    for _ra in _recent_range:
                        if not _ra.metadata_json:
                            continue
                        try:
                            _rm = _json_undo.loads(_ra.metadata_json)
                        except Exception:
                            continue
                        if _rm.get("is_range") and _rm.get("end_unit") == _unit_lbl_u and isinstance(_rm.get("prev_snapshot"), dict):
                            _snap = _rm["prev_snapshot"]
                            _ra.activity_type = _snap.get("activity_type", "item_completed")
                            _ra.item_title = _snap.get("item_title", _ra.item_title)
                            _ra.external_id = _snap.get("external_id", _ra.external_id)
                            _ra.image_url = _snap.get("image_url", _ra.image_url)
                            _ra.metadata_json = _snap.get("metadata_json")
                            _ra.details = _snap.get("details", _ra.details)
                            _reverted_range = True
                            break
                if not _reverted_range:
                    ActivityService.delete_recent_activity(
                        db=db,
                        user_id=current_user.id,
                        activity_types=["item_completed", "item_status_changed"],
                        external_id=ext_id,
                        within_seconds=120,
                    )
    else:
        if action == "remove":
            return {"is_completed": False, "completed_at": None}
            
        progress = ItemProgress(
            user_id=current_user.id,
            item_type=media_item_type.value if hasattr(media_item_type, 'value') else str(media_item_type),
            external_id=ext_id,
            list_item_id=item.id,
            is_completed=True,
            is_skipped=False,
            completed_at=now_dt
        )
        db.add(progress)
        just_marked = True
        
    if just_marked:
        if tracking_lib_item:
            tracking_lib_item.updated_at = now_dt
        auto_add_to_library(db, current_user.id, item)
        if media_item_type != ItemTypeEnum.COMIC:
            background_tasks.add_task(check_series_completion, current_user.id, ext_id)
        
        ch = ConsumptionHistory(
            user_id=current_user.id,
            item_type=item.item_type.value if hasattr(item.item_type, 'value') else item.item_type,
            external_id=item.external_id,
            list_item_id=item.id,
            consumed_at=now_dt
        )
        db.add(ch)
        
        # Record activity log with parent series info and list_id
        parent_ext_id = tracking_lib_item.external_id if tracking_lib_item else None
        parent_title = tracking_lib_item.title if tracking_lib_item else (reading_list.name if reading_list else None)
        if parent_ext_id and str(parent_ext_id).startswith("anime_"):
            parent_type = "anime"
        else:
            parent_type = tracking_lib_item.item_type if tracking_lib_item else "series"
        parent_img = tracking_lib_item.image_url if tracking_lib_item and tracking_lib_item.image_url else None

        # Format clean item title if it's missing SxxExx format for TV series
        final_item_title = item.title
        if not is_comic and hasattr(ep_req, 'season_number') and hasattr(ep_req, 'episode_number') and ep_req.season_number and ep_req.episode_number:
            import re
            if not re.search(r'S\d+E\d+', final_item_title or '', re.IGNORECASE):
                s_pad = f"{int(ep_req.season_number):02d}"
                e_pad = f"{int(ep_req.episode_number):02d}"
                show_prefix = parent_title or ""
                # Clean episode name
                ep_clean_name = final_item_title
                if show_prefix and ep_clean_name.startswith(show_prefix):
                    ep_clean_name = ep_clean_name[len(show_prefix):].strip(" -:·")
                final_item_title = f"{show_prefix} - S{s_pad}E{e_pad} - {ep_clean_name}".strip(" -")
                item.title = final_item_title
                db.flush()

        # Build unit code ("T1 | E2" or "#12") for same-day range consolidation
        import re as _re_unit
        unit_label = None
        if is_comic:
            m_num = _re_unit.search(r'#\s*(\d+(?:\.\d+)?)', final_item_title or '')
            if m_num:
                unit_label = f"#{m_num.group(1)}"
            elif hasattr(ep_req, 'episode_number') and ep_req.episode_number is not None:
                unit_label = f"#{ep_req.episode_number}"
        else:
            s_num = ep_req.season_number if hasattr(ep_req, 'season_number') and ep_req.season_number is not None else None
            e_num = ep_req.episode_number if hasattr(ep_req, 'episode_number') and ep_req.episode_number is not None else None
            if s_num is None or e_num is None:
                m_se = _re_unit.search(r'S(\d+)E(\d+)', final_item_title or '', _re_unit.IGNORECASE)
                if m_se:
                    s_num = int(m_se.group(1))
                    e_num = int(m_se.group(2))
            if s_num is not None and e_num is not None:
                unit_label = "Extra" if int(s_num) == 0 else f"T{int(s_num)} | E{int(e_num)}"

        # Check if user already logged an episode/issue completion for this same work today
        today_start = now_dt.replace(hour=0, minute=0, second=0, microsecond=0)
        same_day_candidates = db.query(UserActivityLog).filter(
            UserActivityLog.user_id == current_user.id,
            UserActivityLog.list_id == list_id,
            UserActivityLog.activity_type.in_(["item_completed", "item_status_changed"]),
            UserActivityLog.created_at >= today_start
        ).order_by(UserActivityLog.created_at.desc()).all()

        def _parse_unit_pos(u_str: str):
            if not u_str:
                return None
            if is_comic:
                m_c = _re_unit.search(r'#\s*(\d+(?:\.\d+)?)', str(u_str))
                return (0, float(m_c.group(1))) if m_c else None
            m_s = _re_unit.search(r'T(\d+)\s*\|\s*E(\d+)', str(u_str), _re_unit.IGNORECASE)
            if m_s:
                return (int(m_s.group(1)), float(m_s.group(2)))
            return None

        def _is_consecutive_unit(prev_u: str, next_u: str) -> bool:
            p1 = _parse_unit_pos(prev_u)
            p2 = _parse_unit_pos(next_u)
            if not p1 or not p2:
                return False
            if p1[0] != p2[0]:
                return False
            return abs((p2[1] - p1[1]) - 1.0) < 1e-6

        merged_existing = None
        for cand in same_day_candidates:
            try:
                c_meta = json.loads(cand.metadata_json) if cand.metadata_json else {}
            except Exception:
                c_meta = {}
            if c_meta.get("finished_work") or c_meta.get("is_season"):
                continue
            if cand.activity_type == "item_completed" or c_meta.get("is_range") or c_meta.get("is_single_episode"):
                # Only merge if the new unit is consecutive to the existing range/unit
                cand_end = c_meta.get("end_unit")
                if not cand_end:
                    if is_comic:
                        m_old = _re_unit.search(r'#\s*(\d+(?:\.\d+)?)', cand.item_title or '')
                        cand_end = f"#{m_old.group(1)}" if m_old else (f"#{c_meta['episode_number']}" if c_meta.get("episode_number") is not None else None)
                    else:
                        m_old = _re_unit.search(r'S(\d+)E(\d+)', cand.item_title or '', _re_unit.IGNORECASE)
                        if m_old:
                            cand_end = f"T{int(m_old.group(1))} | E{int(m_old.group(2))}"
                        elif c_meta.get("season_number") is not None and c_meta.get("episode_number") is not None:
                            cand_end = f"T{int(c_meta['season_number'])} | E{int(c_meta['episode_number'])}"
                if cand_end and unit_label and (cand_end == unit_label or _is_consecutive_unit(cand_end, unit_label)):
                    merged_existing = (cand, c_meta)
                    break

        if merged_existing and unit_label:
            cand, c_meta = merged_existing
            # Resolve start_unit from existing activity
            start_unit = c_meta.get("start_unit")
            if not start_unit:
                if is_comic:
                    m_old = _re_unit.search(r'#\s*(\d+(?:\.\d+)?)', cand.item_title or '')
                    start_unit = f"#{m_old.group(1)}" if m_old else (f"#{c_meta['episode_number']}" if c_meta.get("episode_number") is not None else unit_label)
                else:
                    m_old = _re_unit.search(r'S(\d+)E(\d+)', cand.item_title or '', _re_unit.IGNORECASE)
                    if m_old:
                        start_unit = f"T{int(m_old.group(1))} | E{int(m_old.group(2))}"
                    elif c_meta.get("season_number") is not None and c_meta.get("episode_number") is not None:
                        start_unit = f"T{int(c_meta['season_number'])} | E{int(c_meta['episode_number'])}"
                    else:
                        start_unit = unit_label

            if start_unit != unit_label:
                _prev_meta_clean = {k: v for k, v in c_meta.items() if k != "prev_snapshot"}
                _prev_snapshot = {
                    "activity_type": cand.activity_type,
                    "item_title": cand.item_title,
                    "external_id": cand.external_id,
                    "image_url": cand.image_url,
                    "details": cand.details,
                    "metadata_json": json.dumps(_prev_meta_clean),
                }
                c_meta.update({
                    "series_external_id": parent_ext_id,
                    "series_title": parent_title,
                    "series_item_type": parent_type,
                    "series_image_url": parent_img,
                    "show_name": parent_title,
                    "work_title": parent_title,
                    "is_range": True,
                    "is_single_episode": False,
                    "start_unit": start_unit,
                    "end_unit": unit_label,
                    "finished_work": False,
                    "status": "completed",
                    "item_type": parent_type,
                    "prev_snapshot": _prev_snapshot,
                })
                cand.activity_type = "item_status_changed"
                cand.item_title = f"{parent_title} ({start_unit} - {unit_label})" if parent_title else final_item_title
                cand.item_type = parent_type
                cand.external_id = parent_ext_id or item.external_id
                cand.image_url = parent_img or item.image_url
                cand.details = "read" if is_comic else "completed"
                cand.metadata_json = json.dumps(c_meta)
            cand.created_at = now_dt
        else:
            # First check if there is a previously hidden activity for this exact episode/issue to reactivate with original date
            hidden_ep_act = db.query(UserActivityLog).filter(
                UserActivityLog.user_id == current_user.id,
                UserActivityLog.external_id == item.external_id,
                UserActivityLog.activity_type.in_(["item_completed", "item_status_changed"]),
                UserActivityLog.is_hidden == True
            ).order_by(UserActivityLog.id.desc()).first() if item.external_id else None

            if hidden_ep_act:
                hidden_ep_act.is_hidden = False
                hidden_ep_act.updated_at = now_dt
            else:
                meta_dict = {
                    "series_external_id": parent_ext_id,
                    "series_title": parent_title,
                    "series_item_type": parent_type,
                    "series_image_url": parent_img,
                    "show_name": parent_title,
                    "work_title": parent_title,
                    "season_number": ep_req.season_number if hasattr(ep_req, 'season_number') else None,
                    "episode_number": ep_req.episode_number if hasattr(ep_req, 'episode_number') else None,
                    "start_unit": unit_label,
                    "end_unit": unit_label,
                    "is_single_episode": not is_comic
                }
                activity = UserActivityLog(
                    user_id=current_user.id,
                    activity_type="item_completed",
                    item_title=final_item_title,
                    item_type=item.item_type.value if hasattr(item.item_type, 'value') else item.item_type,
                    external_id=item.external_id,
                    list_id=list_id,
                    image_url=item.image_url or parent_img,
                    details="completed",
                    metadata_json=json.dumps(meta_dict)
                )
                db.add(activity)
        
    db.commit()
    
    # Run TV Series & Comic Volume general UserLibraryItem automatic transitions
    lib_item = db.query(UserLibraryItem).filter(
        UserLibraryItem.user_id == current_user.id,
        UserLibraryItem.tracking_list_id == list_id
    ).first()
    
    if lib_item:
        is_comic_vol = lib_item.item_type == "comic" or media_item_type == ItemTypeEnum.COMIC
        
        completed_progs = db.query(ItemProgress).filter(
            ItemProgress.user_id == current_user.id,
            ItemProgress.is_completed == True
        ).all()
        
        completed_ep_titles = []
        for p in completed_progs:
            li = None
            if p.list_item_id:
                li = db.query(ListItem).filter(ListItem.id == p.list_item_id, ListItem.list_id == list_id).first()
            if not li and p.external_id:
                li = db.query(ListItem).filter(ListItem.external_id == p.external_id, ListItem.list_id == list_id).first()
            if li:
                completed_ep_titles.append(li.title)
                
        # Update last_seen_episode based on the most recently consumed episode for this series / comic
        latest_consumed = db.query(ConsumptionHistory, ListItem.title).join(
            ListItem, ListItem.external_id == ConsumptionHistory.external_id
        ).filter(
            ConsumptionHistory.user_id == current_user.id,
            ListItem.list_id == list_id
        ).order_by(ConsumptionHistory.consumed_at.desc()).first()

        if latest_consumed and latest_consumed[1]:
            lib_item.last_seen_episode = latest_consumed[1]
        elif just_marked:
            lib_item.last_seen_episode = item.title
        elif completed_ep_titles:
            import re
            ep_tuples = []
            for t in completed_ep_titles:
                m = re.search(r'S(\d+)E(\d+)', t, re.IGNORECASE)
                if m:
                    ep_tuples.append((int(m.group(1)), int(m.group(2)), t))
            if ep_tuples:
                ep_tuples.sort(key=lambda x: (x[0], x[1]))
                lib_item.last_seen_episode = ep_tuples[-1][2]
            else:
                lib_item.last_seen_episode = completed_ep_titles[-1]

        if is_comic_vol:
            # Comic volume status logic: only mark READ if all issues are read AND the volume has ended
            if completed_ep_titles:
                all_issues_read = False
                if lib_item.external_id:
                    try:
                        from app.services.metron import MetronService
                        cv_issues = MetronService.get_comic_volume_issues(lib_item.external_id) or []
                        if cv_issues:
                            watched_ext_ids = {p.external_id for p in completed_progs if p.external_id}
                            matched = 0
                            for iss in cv_issues:
                                raw_id = str(iss.get("external_id") or iss.get("id") or "").strip()
                                clean = (
                                    raw_id.replace("cv_issue_metron_issue_", "")
                                          .replace("cv_issue_cv_issue_", "")
                                          .replace("metron_issue_", "")
                                          .replace("cv_issue_", "")
                                )
                                variants = {raw_id}
                                if clean:
                                    variants.update({f"metron_issue_{clean}", f"cv_issue_{clean}", f"cv_issue_metron_issue_{clean}"})
                                if variants & watched_ext_ids:
                                    matched += 1
                            if matched >= len(cv_issues):
                                all_issues_read = True
                    except Exception:
                        pass

                if all_issues_read and _is_comic_volume_ended(lib_item.external_id):
                    lib_item.status = UserLibraryStatusEnum.READ
                    max_ep = max([p.completed_at for p in completed_progs if p.completed_at], default=None)
                    lib_item.completed_at = max_ep or lib_item.completed_at or datetime.now(timezone.utc)
                    if lib_item.total_pages:
                        lib_item.pages_read = lib_item.total_pages
                else:
                    lib_item.status = UserLibraryStatusEnum.READING
                    lib_item.completed_at = None
            else:
                lib_item.last_seen_episode = None
                lib_item.status = UserLibraryStatusEnum.PLAN_TO_READ
                lib_item.completed_at = None
        else:
            # Series / TV logic
            all_aired_completed = False
            if completed_ep_titles:
                if lib_item.external_id:
                    try:
                        all_episodes = TVMazeService.get_all_episodes(lib_item.external_id)
                        now_dt = datetime.now(timezone.utc)
                        now_date = now_dt.strftime("%Y-%m-%d")

                        def is_ep_aired_check(ep_dict):
                            astamp = ep_dict.get("airstamp")
                            if astamp:
                                try:
                                    ep_dt = datetime.fromisoformat(astamp.replace("Z", "+00:00"))
                                    return ep_dt <= now_dt
                                except Exception:
                                    pass
                            adate = ep_dict.get("airdate")
                            return bool(adate and adate <= now_date)

                        aired_eps = [ep for ep in all_episodes if _is_episode_required_for_completion(ep, now_dt, require_airdate=True)]
                        if aired_eps:
                            aired_ext_ids = {f"tvm-ep-{ep['id']}" for ep in aired_eps}
                            watched_ext_ids = {
                                p.external_id for p in completed_progs if p.external_id
                            }
                            skipped_rows = db.query(ItemProgress.external_id).filter(
                                ItemProgress.user_id == current_user.id,
                                ItemProgress.external_id.in_(list(aired_ext_ids)),
                                ItemProgress.is_skipped == True
                            ).all()
                            skipped_ext_ids = {r[0] for r in skipped_rows if r[0]}
                            if all(
                                (f"tvm-ep-{ep['id']}" in watched_ext_ids)
                                or (_is_significant_special_dict(ep) and f"tvm-ep-{ep['id']}" in skipped_ext_ids)
                                for ep in aired_eps
                            ):
                                all_aired_completed = True
                    except Exception as e:
                        print(f"Error checking all_aired_completed: {e}")

                is_ended = False
                if completed_ep_titles and lib_item.external_id:
                    try:
                        series_detail = TVMazeService.get_series_detail(lib_item.external_id)
                        show_status = (series_detail.get("status") or "").lower()
                        is_ended = show_status in ("ended", "canceled", "cancelled")
                    except Exception as e:
                        print(f"Error checking series status: {e}")

                if all_aired_completed and is_ended:
                    lib_item.status = UserLibraryStatusEnum.COMPLETED
                    max_ep = max([p.completed_at for p in completed_progs if p.completed_at], default=None)
                    lib_item.completed_at = max_ep or lib_item.completed_at or datetime.now(timezone.utc)
                elif completed_ep_titles:
                    lib_item.status = UserLibraryStatusEnum.WATCHING
                else:
                    lib_item.last_seen_episode = None
                    lib_item.status = UserLibraryStatusEnum.PLAN_TO_WATCH
                    lib_item.completed_at = None
            
        lib_item.updated_at = datetime.now(timezone.utc)
        db.commit()
    else:
        if progress.is_completed:
            auto_add_to_library(db, current_user.id, item)
        
    return {
        "item_id": item.id,
        "is_completed": progress.is_completed,
        "completed_at": progress.completed_at.isoformat() if (progress.completed_at and progress.is_completed) else None
    }

from fastapi import BackgroundTasks


def _get_progress_ext_variations(ext_id: str, media_type_str: str) -> List[str]:
    """Return external_id aliases strictly scoped to the given media type.
    Never mixes comic issue IDs (metron_issue_/cv_issue_) with TV episode IDs (tvm-ep-).
    """
    mtype = (media_type_str or "").lower()
    if mtype == "comic":
        if ext_id.startswith("metron_issue_"):
            clean = ext_id[len("metron_issue_"):]
            return [ext_id, f"metron_{clean}", clean]
        if ext_id.startswith("metron_"):
            clean = ext_id[len("metron_"):]
            return [ext_id, f"metron_issue_{clean}", clean]
        clean = ext_id.replace("cv_issue_", "").replace("cv_", "").replace("cv-", "")
        return [ext_id, f"cv_issue_{clean}", f"cv_{clean}", f"cv-{clean}", clean]
    clean = ext_id.replace("tvm-ep-", "")
    return [ext_id, f"tvm-ep-{clean}", clean]


def _normalize_progress_media_type(media_type_str: str) -> str:
    mtype = (media_type_str or "").lower()
    return "comic" if mtype == "comic" else "series"


def _index_user_progs(user_progs: List[ItemProgress]):
    """Build (media_type, external_id) and list_item_id lookup maps without
    allowing cross-media collisions or aliases overwriting exact matches.
    """
    progs_by_ext: Dict[tuple, ItemProgress] = {}
    progs_by_item_id: Dict[int, ItemProgress] = {}
    # First pass: exact external_id matches and list_item_id
    for p in user_progs:
        p_type = _normalize_progress_media_type(p.item_type)
        if p.external_id:
            progs_by_ext[(p_type, p.external_id)] = p
        if p.list_item_id:
            progs_by_item_id[p.list_item_id] = p
    # Second pass: same-media-type fallback aliases (never overwrite exact matches)
    for p in user_progs:
        if p.external_id:
            p_type = _normalize_progress_media_type(p.item_type)
            for alias in _get_progress_ext_variations(p.external_id, p_type):
                progs_by_ext.setdefault((p_type, alias), p)
    return progs_by_ext, progs_by_item_id


def _safe_int(val: Any, default: Optional[int] = None) -> Optional[int]:
    if val is None or val == "":
        return default
    try:
        return int(val)
    except (ValueError, TypeError):
        try:
            return int(float(val))
        except (ValueError, TypeError):
            return default


@router.post("/{list_id}/bulk-toggle-season", status_code=status.HTTP_200_OK)
def bulk_toggle_season(
    list_id: int,
    req: BulkToggleSeasonRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
    if not reading_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
    
    has_access = (reading_list.creator_id == current_user.id or getattr(current_user, 'is_admin', False))
    if not has_access:
        tracking_lib_item = db.query(UserLibraryItem).filter(
            UserLibraryItem.user_id == current_user.id,
            UserLibraryItem.tracking_list_id == list_id
        ).first()
        if tracking_lib_item:
            has_access = True
            if reading_list.creator_id != current_user.id:
                reading_list.creator_id = current_user.id
                db.commit()
                
    if not has_access:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

        
    lib_item = db.query(UserLibraryItem).filter(
        UserLibraryItem.user_id == current_user.id,
        UserLibraryItem.tracking_list_id == list_id
    ).first()
    
    series_title = lib_item.title if lib_item else "Series"
    is_comic = (lib_item and lib_item.item_type == "comic")
    
    # Resolve episodes list (fetch directly if not supplied)
    episodes_list = req.episodes
    if not episodes_list:
        if lib_item and lib_item.external_id:
            try:
                if is_comic:
                    from app.services.metron import MetronService
                    episodes_list = MetronService.get_comic_volume_issues(lib_item.external_id) or []
                else:
                    clean_id = lib_item.external_id
                    if clean_id.startswith('tvm_'):
                        clean_id = clean_id.replace('tvm_', '')
                    series_id = int(clean_id)
                    episodes_list = TVMazeService.get_season_episodes(series_id, req.season_number) or []
            except Exception as e:
                print(f"Failed to fetch episodes for bulk toggle in backend: {e}")
                episodes_list = []
        else:
            episodes_list = []

    try:
        # 1. Preload existing list items for this list
        existing_list_items = db.query(ListItem).filter(ListItem.list_id == list_id).all()
        list_items_by_ext = {it.external_id: it for it in existing_list_items if it.external_id}
        item_count = len(existing_list_items)

        processed_eps = []
        seen_ext_ids = set()

        for ep in episodes_list:
            raw_id = str(ep.get('id'))
            if raw_id.startswith('metron_') or raw_id.startswith('cv_') or raw_id.startswith('cv-') or is_comic:
                if raw_id.startswith("metron_issue_") or raw_id.startswith("cv_issue_"):
                    ext_id = raw_id
                elif raw_id.startswith("metron_"):
                    ext_id = f"metron_issue_{raw_id.replace('metron_', '')}"
                else:
                    ext_id = f"cv_issue_{raw_id.replace('cv_vol_', '').replace('cv_', '')}"
                media_item_type = ItemTypeEnum.COMIC
            else:
                ext_id = f"tvm-ep-{raw_id}"
                media_item_type = ItemTypeEnum.SERIES

            if ext_id in seen_ext_ids:
                continue
            seen_ext_ids.add(ext_id)

            ep_num = ep.get('episode_number')
            ep_name = ep.get('name') or 'Untitled'
            is_extra_ep = ep.get('is_extra') or ep.get('ep_type') == 'insignificant_special' or req.season_number == 0
            is_special_ep = ep.get('is_significant_special') or ep.get('ep_type') == 'significant_special'
            
            if media_item_type == ItemTypeEnum.COMIC:
                ep_title = f"{series_title} {ep_name}" if not ep_name.startswith(series_title) else ep_name
                section_name = "Volumen"
            elif is_extra_ep:
                ep_title = f"{series_title} - Extra {ep_num or 1} - {ep_name}"
                section_name = "Extras"
            elif is_special_ep or ep_num is None:
                ep_title = f"{series_title} - [Especial] - {ep_name}"
                section_name = f"Season {req.season_number}" if req.season_number > 0 else "Specials"
            else:
                ep_title = f"{series_title} - S{req.season_number:02d}E{ep_num:02d} - {ep_name}"
                section_name = f"Season {req.season_number}"

            ep_rt = ep.get("runtime")
            ep_rt_int = int(ep_rt) if isinstance(ep_rt, (int, float)) and ep_rt > 0 else None
            item = list_items_by_ext.get(ext_id)
            if not item:
                item_count += 1
                img_url_val = ep.get('still_path') or ep.get('image_url')
                item = ListItem(
                    list_id=list_id,
                    order_index=item_count,
                    item_type=media_item_type,
                    external_id=ext_id[:95] if ext_id else None,
                    title=ep_title[:245],
                    image_url=img_url_val[:495] if img_url_val else None,
                    custom_notes=json.dumps({"description": ep.get('overview') or "", "release_date": ep.get('air_date') or None}),
                    section=section_name[:95] if section_name else None,
                    runtime_minutes=ep_rt_int,
                )
                db.add(item)
                db.flush()
                list_items_by_ext[ext_id] = item
            elif item.runtime_minutes is None and ep_rt_int is not None:
                item.runtime_minutes = ep_rt_int

            processed_eps.append((ext_id, item, media_item_type))

        # Query all existing ItemProgress for the user scoped by media type
        all_ext_variations = set()
        target_media_types = set()
        for ext_id, _it, media_item_type in processed_eps:
            mtype = (media_item_type.value if hasattr(media_item_type, 'value') else str(media_item_type)).lower()
            target_media_types.add(mtype)
            if mtype == "series":
                target_media_types.add("anime")
            all_ext_variations.update(_get_progress_ext_variations(ext_id, mtype))

        target_ext_ids = list(all_ext_variations)
        target_item_ids = [it.id for it in list_items_by_ext.values() if it.id]

        prog_filters = []
        if target_item_ids:
            prog_filters.append(ItemProgress.list_item_id.in_(target_item_ids))
        if target_ext_ids and target_media_types:
            prog_filters.append(
                ItemProgress.item_type.in_(list(target_media_types)) & ItemProgress.external_id.in_(target_ext_ids)
            )

        user_progs = db.query(ItemProgress).filter(
            ItemProgress.user_id == current_user.id,
            or_(*prog_filters)
        ).all() if prog_filters else []

        progs_by_ext, progs_by_item_id = _index_user_progs(user_progs)

        now_dt = datetime.now(timezone.utc)

        for ext_id, item, media_item_type in processed_eps:
            media_type_str = (media_item_type.value if hasattr(media_item_type, 'value') else str(media_item_type)).lower()
            norm_type = _normalize_progress_media_type(media_type_str)
            ext_vars = _get_progress_ext_variations(ext_id, media_type_str)
            progress = progs_by_ext.get((norm_type, ext_id))
            if not progress:
                for alias in ext_vars:
                    progress = progs_by_ext.get((norm_type, alias))
                    if progress:
                        break
            if not progress:
                progress = progs_by_item_id.get(item.id)

            if not progress:
                allowed_types = ["comic"] if norm_type == "comic" else ["series", "anime"]
                progress = db.query(ItemProgress).filter(
                    ItemProgress.user_id == current_user.id,
                    (
                        (ItemProgress.list_item_id == item.id) |
                        (ItemProgress.item_type.in_(allowed_types) & ItemProgress.external_id.in_(ext_vars))
                    )
                ).first()

            if req.completed:
                was_already_completed = progress.is_completed if progress else False
                if progress:
                    progress.is_completed = True
                    progress.external_id = ext_id
                    progress.list_item_id = item.id
                    progress.item_type = media_type_str
                    if not was_already_completed or req.mark_again:
                        progress.completed_at = now_dt
                else:
                    try:
                        with db.begin_nested():
                            progress = ItemProgress(
                                user_id=current_user.id,
                                item_type=media_type_str,
                                external_id=ext_id,
                                list_item_id=item.id,
                                is_completed=True,
                                is_skipped=False,
                                completed_at=now_dt
                            )
                            db.add(progress)
                            db.flush()
                    except Exception:
                        allowed_types = ["comic"] if norm_type == "comic" else ["series", "anime"]
                        progress = db.query(ItemProgress).filter(
                            ItemProgress.user_id == current_user.id,
                            (
                                (ItemProgress.list_item_id == item.id) |
                                (ItemProgress.item_type.in_(allowed_types) & ItemProgress.external_id.in_(ext_vars))
                            )
                        ).first()
                        if progress:
                            progress.is_completed = True
                            progress.external_id = ext_id
                            progress.list_item_id = item.id
                            progress.item_type = media_type_str
                            progress.completed_at = now_dt
                
                if progress:
                    progs_by_ext[(norm_type, ext_id)] = progress
                    progs_by_item_id[item.id] = progress
                
                # Record ConsumptionHistory only if not previously completed or if explicitly doing mark_again
                if not was_already_completed or req.mark_again:
                    ch = ConsumptionHistory(
                        user_id=current_user.id,
                        item_type=media_type_str,
                        external_id=ext_id,
                        list_item_id=item.id,
                        consumed_at=now_dt
                    )
                    db.add(ch)
            else:
                # Unwatch: remove latest consumption history entry
                history = db.query(ConsumptionHistory).filter(
                    ConsumptionHistory.user_id == current_user.id,
                    ConsumptionHistory.external_id == ext_id
                ).order_by(ConsumptionHistory.consumed_at.desc()).all()
                
                if history:
                    db.delete(history[0])
                    remaining = history[1:]
                    if remaining:
                        if progress:
                            progress.is_completed = True
                            progress.completed_at = remaining[0].consumed_at
                    else:
                        if progress:
                            progress.is_completed = False
                            progress.completed_at = None
                else:
                    if progress:
                        progress.is_completed = False
                        progress.completed_at = None
                
        db.commit()
        
        if lib_item:
            all_list_items = db.query(ListItem).filter(ListItem.list_id == list_id).all()
            regular_list_items = [it for it in all_list_items if it.section != "Extras" and not (it.title and "[Extra]" in it.title)]
            all_item_ids = [it.id for it in regular_list_items if it.id] if regular_list_items else [it.id for it in all_list_items if it.id]
            all_ext_ids = [it.external_id for it in regular_list_items if it.external_id] if regular_list_items else [it.external_id for it in all_list_items if it.external_id]
            
            completed_progs = db.query(ItemProgress).filter(
                ItemProgress.user_id == current_user.id,
                ItemProgress.is_completed == True,
                (ItemProgress.list_item_id.in_(all_item_ids) | ItemProgress.external_id.in_(all_ext_ids))
            ).all() if (all_item_ids or all_ext_ids) else []
            
            completed_episodes_count = len(completed_progs)
            if completed_episodes_count > 0:
                completed_prog_item_ids = {p.list_item_id for p in completed_progs if p.list_item_id}
                completed_prog_ext_ids = {p.external_id for p in completed_progs if p.external_id}
                completed_titles = [
                    it.title for it in all_list_items
                    if (it.id in completed_prog_item_ids or it.external_id in completed_prog_ext_ids) and it.title
                ]
                if completed_titles:
                    import re
                    if is_comic:
                        def parse_issue_num(t):
                            m = re.search(r'#(\d+(\.\d+)?)', t)
                            return float(m.group(1)) if m else -1.0
                        sorted_titles = sorted(completed_titles, key=parse_issue_num)
                        lib_item.last_seen_episode = sorted_titles[-1]
                    else:
                        ep_tuples = []
                        for t in completed_titles:
                            m = re.search(r'S(\d+)E(\d+)', t, re.IGNORECASE)
                            if m:
                                ep_tuples.append((int(m.group(1)), int(m.group(2)), t))
                        if ep_tuples:
                            ep_tuples.sort(key=lambda x: (x[0], x[1]))
                            lib_item.last_seen_episode = ep_tuples[-1][2]
                        else:
                            lib_item.last_seen_episode = completed_titles[-1]

                lib_item.updated_at = datetime.now(timezone.utc)
                db.commit()
            else:
                lib_item.status = UserLibraryStatusEnum.PLAN_TO_READ if is_comic else UserLibraryStatusEnum.PLAN_TO_WATCH
                lib_item.completed_at = None
                lib_item.last_seen_episode = None
                lib_item.updated_at = datetime.now(timezone.utc)
                db.commit()

            def check_series_completion(user_id, list_id, lib_item_id, ext_id, item_ids, ext_ids):
                import app.core.database
                with app.core.database.SessionLocal() as session:
                    completed_eps = session.query(ItemProgress).filter(
                        ItemProgress.user_id == user_id,
                        ItemProgress.is_completed == True,
                        (ItemProgress.list_item_id.in_(item_ids) | ItemProgress.external_id.in_(ext_ids))
                    ).count() if (item_ids or ext_ids) else 0
                    
                    if completed_eps > 0:
                        try:
                            lib_it = session.query(UserLibraryItem).filter(UserLibraryItem.id == lib_item_id).first()
                            if not lib_it:
                                return
                            if lib_it.item_type == "comic":
                                from app.services.metron import MetronService
                                cv_issues = MetronService.get_comic_volume_issues(ext_id)
                                total_episodes = len(cv_issues) if cv_issues else 99999
                                if completed_eps >= total_episodes:
                                    lib_it.status = UserLibraryStatusEnum.READ
                                    max_prog = session.query(func.max(ItemProgress.completed_at)).filter(
                                        ItemProgress.user_id == user_id,
                                        ItemProgress.is_completed == True,
                                        (ItemProgress.list_item_id.in_(item_ids) | ItemProgress.external_id.in_(ext_ids))
                                    ).scalar()
                                    lib_it.completed_at = max_prog or lib_it.completed_at or datetime.now(timezone.utc)
                                else:
                                    lib_it.status = UserLibraryStatusEnum.READING
                            else:
                                series_id = int(str(ext_id).replace('tvm_', ''))
                                series_detail = TVMazeService.get_series_detail(series_id)
                                show_status = (series_detail.get("status") or "").lower()
                                is_ended = show_status in ("ended", "canceled", "cancelled")
                                total_episodes = series_detail.get("number_of_episodes") or 99999
                                if completed_eps >= total_episodes and is_ended:
                                    lib_it.status = UserLibraryStatusEnum.COMPLETED
                                    max_prog = session.query(func.max(ItemProgress.completed_at)).filter(
                                        ItemProgress.user_id == user_id,
                                        ItemProgress.is_completed == True,
                                        (ItemProgress.list_item_id.in_(item_ids) | ItemProgress.external_id.in_(ext_ids))
                                    ).scalar()
                                    lib_it.completed_at = max_prog or lib_it.completed_at or datetime.now(timezone.utc)
                                    # Mark latest same-day season card as finished_work=True
                                    try:
                                        import json as _j_fin
                                        _today_fin = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
                                        _s_act = session.query(UserActivityLog).filter(
                                            UserActivityLog.user_id == user_id,
                                            UserActivityLog.list_id == list_id,
                                            UserActivityLog.activity_type == "item_status_changed",
                                            UserActivityLog.created_at >= _today_fin,
                                        ).order_by(UserActivityLog.created_at.desc()).first()
                                        if _s_act and _s_act.metadata_json:
                                            _sm = _j_fin.loads(_s_act.metadata_json) if isinstance(_s_act.metadata_json, str) else _s_act.metadata_json
                                            if _sm.get("is_season"):
                                                _sm["finished_work"] = True
                                                _s_act.metadata_json = _j_fin.dumps(_sm)
                                    except Exception:
                                        pass
                                else:
                                    lib_it.status = UserLibraryStatusEnum.WATCHING
                            session.commit()
                        except Exception as e:
                            logger.warning(f"Background check completion error: {e}")
            
            background_tasks.add_task(check_series_completion, current_user.id, list_id, lib_item.id, lib_item.external_id, all_item_ids, all_ext_ids)

            if req.completed and not is_comic:
                from app.services.activity_service import ActivityService
                t_str = lib_item.item_type.value if hasattr(lib_item.item_type, 'value') else str(lib_item.item_type)
                today_start = now_dt.replace(hour=0, minute=0, second=0, microsecond=0)
                # Remove same-day partial episode/range cards for this series so the season card stays clean
                db.query(UserActivityLog).filter(
                    UserActivityLog.user_id == current_user.id,
                    UserActivityLog.list_id == list_id,
                    UserActivityLog.activity_type.in_(["item_completed", "item_status_changed"]),
                    UserActivityLog.created_at >= today_start
                ).delete(synchronize_session=False)
                season_meta = {
                    "is_season": True,
                    "season_number": req.season_number,
                    "work_title": lib_item.title,
                    "series_external_id": lib_item.external_id,
                    "series_title": lib_item.title,
                    "item_type": t_str,
                    "status": "completed",
                    "finished_work": False,
                }
                ActivityService.record_activity(
                    db=db,
                    user_id=current_user.id,
                    activity_type="item_status_changed",
                    item_title=f"{lib_item.title} - Temporada {req.season_number}",
                    item_type=t_str,
                    external_id=lib_item.external_id,
                    list_id=list_id,
                    image_url=lib_item.image_url,
                    details="completed",
                    metadata=season_meta
                )
                db.commit()

        return {"message": "Season progress toggled successfully"}
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        root_err = getattr(e, 'orig', e)
        error_msg = str(root_err) if root_err else str(e)
        if "[SQL:" in error_msg:
            error_msg = error_msg.split("[SQL:")[0].strip()
        logger.exception(f"Error in bulk_toggle_season for list {list_id}: {error_msg} | {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Bulk toggle season failed: {type(root_err).__name__}: {error_msg}"
        )


@router.post("/{list_id}/bulk-toggle-all-seasons", status_code=status.HTTP_200_OK)
def bulk_toggle_all_seasons(
    list_id: int,
    req: BulkToggleAllSeasonsRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    try:
        reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
        if not reading_list:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
        
        has_access = (reading_list.creator_id == current_user.id or getattr(current_user, 'is_admin', False))
        if not has_access:
            tracking_lib_item = db.query(UserLibraryItem).filter(
                UserLibraryItem.user_id == current_user.id,
                UserLibraryItem.tracking_list_id == list_id
            ).first()
            if tracking_lib_item:
                has_access = True
                if reading_list.creator_id != current_user.id:
                    reading_list.creator_id = current_user.id
                    db.commit()
                    
        if not has_access:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

        lib_item = db.query(UserLibraryItem).filter(
            UserLibraryItem.user_id == current_user.id,
            UserLibraryItem.tracking_list_id == list_id
        ).first()
        
        series_title = lib_item.title if lib_item else "Series"
        is_comic = (lib_item and lib_item.item_type == "comic")
        
        # Resolve all episodes list (fetch directly if not supplied)
        episodes_list = req.episodes
        if not episodes_list:
            if lib_item and lib_item.external_id:
                try:
                    if is_comic:
                        from app.services.metron import MetronService
                        episodes_list = MetronService.get_comic_volume_issues(lib_item.external_id) or []
                    else:
                        clean_id = lib_item.external_id
                        if clean_id.startswith('tvm_'):
                            clean_id = clean_id.replace('tvm_', '')
                        series_id = int(clean_id)
                        episodes_list = TVMazeService.get_all_episodes(str(series_id)) or []
                except Exception as e:
                    logger.warning(f"Failed to fetch all episodes for bulk toggle in backend: {e}")
                    episodes_list = []
            else:
                episodes_list = []

        # 1. Fetch existing list items for this list to map by external_id
        existing_list_items = db.query(ListItem).filter(ListItem.list_id == list_id).all()
        list_items_by_ext = {it.external_id: it for it in existing_list_items if it.external_id}
        item_count = len(existing_list_items)

        # 2. Process all episodes, normalize ext_ids, and ensure ListItems exist
        processed_eps = []
        seen_ext_ids = set()
        
        for ep in episodes_list:
            ep_id = ep.get('external_id') or ep.get('id')
            if not ep_id:
                continue
            raw_ep_str = str(ep_id)
            if is_comic or raw_ep_str.startswith('metron_') or raw_ep_str.startswith('cv_') or raw_ep_str.startswith('cv-'):
                if raw_ep_str.startswith('metron_issue_') or raw_ep_str.startswith('cv_issue_'):
                    ext_id = raw_ep_str
                elif raw_ep_str.startswith('metron_'):
                    ext_id = f"metron_issue_{raw_ep_str.replace('metron_', '')}"
                else:
                    ext_id = f"cv_issue_{raw_ep_str.replace('cv_vol_', '').replace('cv_', '')}"
                media_item_type = ItemTypeEnum.COMIC
                sec_name = "Volumen"
            else:
                ext_id = raw_ep_str if raw_ep_str.startswith('tvm-ep-') else f"tvm-ep-{ep_id}"
                media_item_type = ItemTypeEnum.SERIES
                sec_name = f"Season {ep.get('season_number', 1)}"

            if ext_id in seen_ext_ids:
                continue
            seen_ext_ids.add(ext_id)

            season_num = ep.get('season_number', 1)
            ep_num = ep.get('episode_number')
            ep_name = ep.get('name') or 'Untitled'
            is_extra_ep = ep.get('is_extra') or ep.get('ep_type') == 'insignificant_special' or season_num == 0
            is_special_ep = ep.get('is_significant_special') or ep.get('ep_type') == 'significant_special'
            
            if media_item_type == ItemTypeEnum.COMIC:
                ep_title = f"{series_title} {ep_name}" if not ep_name.startswith(series_title) else ep_name
                section_name = "Volumen"
            elif is_extra_ep:
                ep_title = f"{series_title} - Extra {ep_num or 1} - {ep_name}"
                section_name = "Extras"
            elif is_special_ep or ep_num is None:
                ep_title = f"{series_title} - [Especial] - {ep_name}"
                section_name = f"Season {season_num}" if season_num > 0 else "Specials"
            else:
                ep_title = f"{series_title} - S{season_num:02d}E{ep_num:02d} - {ep_name}"
                section_name = f"Season {season_num}"

            item = list_items_by_ext.get(ext_id)
            if not item:
                item_count += 1
                img_url_val = ep.get('still_path') or ep.get('image_url')
                item = ListItem(
                    list_id=list_id,
                    order_index=item_count,
                    item_type=media_item_type,
                    external_id=ext_id[:95] if ext_id else None,
                    title=ep_title[:245],
                    image_url=img_url_val[:495] if img_url_val else None,
                    custom_notes=json.dumps({"description": ep.get('overview') or "", "release_date": ep.get('air_date') or None}),
                    section=section_name[:95] if section_name else None
                )
                db.add(item)
                list_items_by_ext[ext_id] = item

            processed_eps.append((ext_id, item, media_item_type))

        # Single flush to generate IDs for all newly created ListItems at once
        db.flush()

        # Query all existing ItemProgress for the user scoped by media type in ONE single query
        all_ext_variations = set()
        target_media_types = set()
        for ext_id, _it, media_item_type in processed_eps:
            mtype = (media_item_type.value if hasattr(media_item_type, 'value') else str(media_item_type)).lower()
            target_media_types.add(mtype)
            if mtype == "series":
                target_media_types.add("anime")
            all_ext_variations.update(_get_progress_ext_variations(ext_id, mtype))

        target_ext_ids = list(all_ext_variations)
        target_item_ids = [it.id for it in list_items_by_ext.values() if it.id]

        prog_filters = []
        if target_item_ids:
            prog_filters.append(ItemProgress.list_item_id.in_(target_item_ids))
        if target_ext_ids and target_media_types:
            prog_filters.append(
                ItemProgress.item_type.in_(list(target_media_types)) & ItemProgress.external_id.in_(target_ext_ids)
            )

        user_progs = db.query(ItemProgress).filter(
            ItemProgress.user_id == current_user.id,
            or_(*prog_filters)
        ).all() if prog_filters else []

        progs_by_ext, progs_by_item_id = _index_user_progs(user_progs)

        now_dt = datetime.now(timezone.utc)
        new_progress_items = []
        new_history_items = []

        if req.completed:
            for ext_id, item, media_item_type in processed_eps:
                media_type_str = (media_item_type.value if hasattr(media_item_type, 'value') else str(media_item_type)).lower()
                norm_type = _normalize_progress_media_type(media_type_str)
                ext_vars = _get_progress_ext_variations(ext_id, media_type_str)
                progress = progs_by_ext.get((norm_type, ext_id))
                if not progress:
                    for alias in ext_vars:
                        progress = progs_by_ext.get((norm_type, alias))
                        if progress:
                            break
                if not progress and item.id:
                    progress = progs_by_item_id.get(item.id)

                was_already_completed = progress.is_completed if progress else False
                if progress:
                    progress.is_completed = True
                    progress.external_id = ext_id
                    if item.id:
                        progress.list_item_id = item.id
                    progress.item_type = media_type_str
                    if not was_already_completed or req.mark_again:
                        progress.completed_at = now_dt
                else:
                    progress = ItemProgress(
                        user_id=current_user.id,
                        item_type=media_type_str,
                        external_id=ext_id,
                        list_item_id=item.id,
                        is_completed=True,
                        is_skipped=False,
                        completed_at=now_dt
                    )
                    new_progress_items.append(progress)
                    # Register into in-memory maps to avoid duplicates within this batch
                    progs_by_ext[(norm_type, ext_id)] = progress
                    if item.id:
                        progs_by_item_id[item.id] = progress

                # Record ConsumptionHistory only if not previously completed or if explicitly doing mark_again
                if not was_already_completed or req.mark_again:
                    new_history_items.append(
                        ConsumptionHistory(
                            user_id=current_user.id,
                            item_type=media_type_str,
                            external_id=ext_id,
                            list_item_id=item.id,
                            consumed_at=now_dt
                        )
                    )

            if new_progress_items:
                db.add_all(new_progress_items)
            if new_history_items:
                db.add_all(new_history_items)
            db.flush()
        else:
            # Fast bulk unwatch:
            all_list_items = db.query(ListItem).filter(ListItem.list_id == list_id).all()
            all_known_exts = set(seen_ext_ids)
            for it in all_list_items:
                if it.external_id:
                    all_known_exts.add(it.external_id)
            all_known_item_ids = [it.id for it in all_list_items if it.id]

            if all_known_exts:
                db.query(ConsumptionHistory).filter(
                    ConsumptionHistory.user_id == current_user.id,
                    ConsumptionHistory.external_id.in_(list(all_known_exts))
                ).delete(synchronize_session=False)

            if all_known_exts or all_known_item_ids:
                db.query(ItemProgress).filter(
                    ItemProgress.user_id == current_user.id,
                    (
                        ItemProgress.external_id.in_(list(all_known_exts)) |
                        ItemProgress.list_item_id.in_(all_known_item_ids)
                    )
                ).update({"is_completed": False, "completed_at": None}, synchronize_session=False)
                
        if lib_item:
            completed_val = UserLibraryStatusEnum.READ if is_comic else UserLibraryStatusEnum.COMPLETED
            in_prog_val = UserLibraryStatusEnum.READING if is_comic else UserLibraryStatusEnum.WATCHING
            plan_val = UserLibraryStatusEnum.PLAN_TO_READ if is_comic else UserLibraryStatusEnum.PLAN_TO_WATCH

            if req.completed:
                lib_item.status = completed_val
                lib_item.completed_at = now_dt
                if is_comic and lib_item.total_pages:
                    lib_item.pages_read = lib_item.total_pages
                
                # Resolve last seen episode directly from in-memory items
                completed_titles = [it.title for _, it, _ in processed_eps if it and it.title]
                if not completed_titles:
                    completed_titles = [it.title for it in list_items_by_ext.values() if it and it.title]
                if completed_titles:
                    import re
                    if is_comic:
                        def parse_issue_num(t):
                            m = re.search(r'#(\d+(\.\d+)?)', t)
                            return float(m.group(1)) if m else -1.0
                        sorted_titles = sorted(completed_titles, key=parse_issue_num)
                        lib_item.last_seen_episode = sorted_titles[-1]
                    else:
                        ep_tuples = []
                        for t in completed_titles:
                            m = re.search(r'S(\d+)E(\d+)', t, re.IGNORECASE)
                            if m:
                                ep_tuples.append((int(m.group(1)), int(m.group(2)), t))
                        if ep_tuples:
                            ep_tuples.sort(key=lambda x: (x[0], x[1]))
                            lib_item.last_seen_episode = ep_tuples[-1][2]
                        else:
                            lib_item.last_seen_episode = completed_titles[-1]
            else:
                all_list_items = db.query(ListItem).filter(ListItem.list_id == list_id).all()
                regular_items = [it for it in all_list_items if it.section != "Extras" and not (it.title and "[Extra]" in it.title)]
                eval_items = regular_items if regular_items else all_list_items
                total_eps_count = len(eval_items)
                target_item_ids = [it.id for it in eval_items if it.id]
                target_exts = [it.external_id for it in eval_items if it.external_id]
                
                completed_progs = []
                if target_item_ids or target_exts:
                    completed_progs = db.query(ItemProgress).filter(
                        ItemProgress.user_id == current_user.id,
                        ItemProgress.is_completed == True,
                        (ItemProgress.list_item_id.in_(target_item_ids) | ItemProgress.external_id.in_(target_exts))
                    ).order_by(ItemProgress.completed_at.desc()).all()
                
                completed_eps_count = len(completed_progs)
                if completed_eps_count >= total_eps_count and total_eps_count > 0:
                    lib_item.status = completed_val
                    lib_item.completed_at = completed_progs[0].completed_at if (completed_progs and completed_progs[0].completed_at) else now_dt
                elif completed_eps_count > 0:
                    lib_item.status = in_prog_val
                    lib_item.completed_at = None
                    last_prog = completed_progs[0]
                    matching_item = None
                    for it in all_list_items:
                        if (last_prog.list_item_id and it.id == last_prog.list_item_id) or (last_prog.external_id and it.external_id == last_prog.external_id):
                            matching_item = it
                            break
                    if matching_item:
                        lib_item.last_seen_episode = matching_item.title
                else:
                    lib_item.status = plan_val
                    lib_item.completed_at = None
                    lib_item.last_seen_episode = None
                    if is_comic:
                        lib_item.pages_read = 0
                    vol_hist = db.query(ConsumptionHistory).filter(
                        ConsumptionHistory.user_id == current_user.id,
                        ConsumptionHistory.external_id == lib_item.external_id
                    ).order_by(ConsumptionHistory.consumed_at.desc()).first()
                    if vol_hist:
                        db.delete(vol_hist)
            lib_item.updated_at = datetime.now(timezone.utc)

            # Record activity when marking all completed
            if req.completed:
                from app.services.activity_service import ActivityService
                t_str = lib_item.item_type.value if hasattr(lib_item.item_type, 'value') else str(lib_item.item_type)
                today_start = now_dt.replace(hour=0, minute=0, second=0, microsecond=0)
                # Remove same-day partial episode/season/range cards for this work
                db.query(UserActivityLog).filter(
                    UserActivityLog.user_id == current_user.id,
                    UserActivityLog.list_id == list_id,
                    UserActivityLog.activity_type.in_(["item_completed", "item_status_changed"]),
                    UserActivityLog.created_at >= today_start
                ).delete(synchronize_session=False)
                comp_detail = "read" if is_comic else "completed"
                act_meta = {
                    "status": comp_detail,
                    "finished_work": True,
                    "last_seen_episode": lib_item.last_seen_episode,
                    "item_type": t_str
                }
                ActivityService.record_activity(
                    db=db,
                    user_id=current_user.id,
                    activity_type="item_status_changed",
                    item_title=lib_item.title,
                    item_type=t_str,
                    external_id=lib_item.external_id,
                    list_id=list_id,
                    image_url=lib_item.image_url,
                    details=comp_detail,
                    metadata=act_meta
                )

        db.commit()
        return {"message": "All seasons progress toggled successfully", "status": lib_item.status.value if (lib_item and hasattr(lib_item.status, 'value')) else (lib_item.status if lib_item else ("read" if is_comic else "completed"))}
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        root_err = getattr(e, 'orig', e)
        error_msg = str(root_err) if root_err else str(e)
        if "[SQL:" in error_msg:
            error_msg = error_msg.split("[SQL:")[0].strip()
        logger.exception(f"Error in bulk_toggle_all_seasons for list {list_id}: {error_msg} | {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Bulk toggle all seasons failed: {type(root_err).__name__}: {error_msg}"
        )


class BulkToggleEpisodesRequest(BaseModel):
    episodes: List[Dict[str, Any]]
    completed: bool = True

@router.post("/{list_id}/bulk-toggle-episodes", status_code=status.HTTP_200_OK)
def bulk_toggle_episodes(
    list_id: int,
    req: BulkToggleEpisodesRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    try:
        reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
        if not reading_list:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="List not found")
        
        has_access = (reading_list.creator_id == current_user.id or getattr(current_user, 'is_admin', False))
        if not has_access:
            tracking_lib_item = db.query(UserLibraryItem).filter(
                UserLibraryItem.user_id == current_user.id,
                UserLibraryItem.tracking_list_id == list_id
            ).first()
            if tracking_lib_item:
                has_access = True
                if reading_list.creator_id != current_user.id:
                    reading_list.creator_id = current_user.id
                    db.commit()
                    
        if not has_access:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

        lib_item = db.query(UserLibraryItem).filter(
            UserLibraryItem.user_id == current_user.id,
            UserLibraryItem.tracking_list_id == list_id
        ).first()

        if not lib_item and reading_list:
            # Fallback lookup in case tracking_list_id was not yet saved on UserLibraryItem
            candidate_items = db.query(UserLibraryItem).filter(
                UserLibraryItem.user_id == current_user.id,
                UserLibraryItem.item_type.in_(["series", "anime", "comic"])
            ).all()
            for cand in candidate_items:
                if cand.tracking_list_id == list_id or (cand.title and (cand.title in reading_list.title or reading_list.title.endswith(cand.title))):
                    lib_item = cand
                    if not lib_item.tracking_list_id:
                        lib_item.tracking_list_id = list_id
                    break
        
        series_title = lib_item.title if lib_item else "Series"
        is_comic = (lib_item and lib_item.item_type == "comic")
        episodes_list = req.episodes or []
        
        existing_list_items = db.query(ListItem).filter(ListItem.list_id == list_id).all()
        list_items_by_ext = {it.external_id: it for it in existing_list_items if it.external_id}
        item_count = len(existing_list_items)
        now_dt = datetime.now(timezone.utc)

        processed_eps = []
        seen_ext_ids = set()

        for ep in episodes_list:
            ep_id = ep.get('external_id') or ep.get('id')
            if not ep_id:
                continue
            raw_ep_str = str(ep_id)
            if is_comic or raw_ep_str.startswith('metron_') or raw_ep_str.startswith('cv_') or raw_ep_str.startswith('cv-'):
                if raw_ep_str.startswith('metron_issue_') or raw_ep_str.startswith('cv_issue_'):
                    ext_id = raw_ep_str
                elif raw_ep_str.startswith('metron_'):
                    ext_id = f"metron_issue_{raw_ep_str.replace('metron_', '')}"
                else:
                    ext_id = f"cv_issue_{raw_ep_str.replace('cv_vol_', '').replace('cv_', '')}"
                media_item_type = ItemTypeEnum.COMIC
                sec_name = "Volumen"
            else:
                ext_id = raw_ep_str if raw_ep_str.startswith('tvm-ep-') else f"tvm-ep-{ep_id}"
                media_item_type = ItemTypeEnum.SERIES
                sec_name = f"Season {ep.get('season_number', 1)}"

            if ext_id in seen_ext_ids:
                continue
            seen_ext_ids.add(ext_id)

            season_num = _safe_int(ep.get('season_number'), 1)
            ep_num = _safe_int(ep.get('episode_number'), None)
            if media_item_type != ItemTypeEnum.COMIC:
                sec_name = f"Season {season_num}" if season_num > 0 else "Specials"

            item = list_items_by_ext.get(ext_id)
            if not item:
                item_count += 1
                img_url_val = ep.get('still_path') or ep.get('image_url')
                ep_name_val = ep.get('name') or 'Untitled'
                if media_item_type == ItemTypeEnum.COMIC:
                    default_title = f"{series_title} {ep_name_val}"
                elif ep_num is None or ep.get('is_extra') or ep.get('is_significant_special'):
                    default_title = f"{series_title} - [Especial] - {ep_name_val}"
                else:
                    default_title = f"{series_title} - S{season_num:02d}E{ep_num:02d} - {ep_name_val}"
                item_title_val = ep.get('title') or default_title
                item = ListItem(
                    list_id=list_id,
                    order_index=item_count,
                    item_type=media_item_type,
                    external_id=ext_id[:95] if ext_id else None,
                    title=item_title_val[:245],
                    image_url=img_url_val[:495] if img_url_val else None,
                    custom_notes=json.dumps({"description": ep.get('overview') or ep.get('custom_notes') or "", "release_date": ep.get('air_date') or None}),
                    section=sec_name[:95] if sec_name else None
                )
                db.add(item)
                db.flush()
                list_items_by_ext[ext_id] = item

            processed_eps.append((ext_id, item, media_item_type))

        all_ext_variations = set()
        target_media_types = set()
        for ext_id, _it, media_item_type in processed_eps:
            mtype = (media_item_type.value if hasattr(media_item_type, 'value') else str(media_item_type)).lower()
            target_media_types.add(mtype)
            if mtype == "series":
                target_media_types.add("anime")
            all_ext_variations.update(_get_progress_ext_variations(ext_id, mtype))

        target_ext_ids = list(all_ext_variations)
        target_item_ids = [it.id for it in list_items_by_ext.values() if it.id]

        prog_filters = []
        if target_item_ids:
            prog_filters.append(ItemProgress.list_item_id.in_(target_item_ids))
        if target_ext_ids and target_media_types:
            prog_filters.append(
                ItemProgress.item_type.in_(list(target_media_types)) & ItemProgress.external_id.in_(target_ext_ids)
            )

        user_progs = db.query(ItemProgress).filter(
            ItemProgress.user_id == current_user.id,
            or_(*prog_filters)
        ).all() if prog_filters else []

        progs_by_ext, progs_by_item_id = _index_user_progs(user_progs)

        newly_completed_units = []
        for ext_id, item, media_item_type in processed_eps:
            media_type_str = (media_item_type.value if hasattr(media_item_type, 'value') else str(media_item_type)).lower()
            norm_type = _normalize_progress_media_type(media_type_str)
            ext_vars = _get_progress_ext_variations(ext_id, media_type_str)
            progress = progs_by_ext.get((norm_type, ext_id))
            if not progress:
                for alias in ext_vars:
                    progress = progs_by_ext.get((norm_type, alias))
                    if progress:
                        break
            if not progress:
                progress = progs_by_item_id.get(item.id)

            if not progress:
                allowed_types = ["comic"] if norm_type == "comic" else ["series", "anime"]
                progress = db.query(ItemProgress).filter(
                    ItemProgress.user_id == current_user.id,
                    (
                        (ItemProgress.list_item_id == item.id) |
                        (ItemProgress.item_type.in_(allowed_types) & ItemProgress.external_id.in_(ext_vars))
                    )
                ).first()

            if req.completed:
                was_already_completed = progress.is_completed if progress else False
                if progress:
                    progress.is_completed = True
                    progress.external_id = ext_id
                    progress.list_item_id = item.id
                    progress.item_type = media_type_str
                    progress.completed_at = now_dt
                else:
                    try:
                        with db.begin_nested():
                            progress = ItemProgress(
                                user_id=current_user.id,
                                item_type=media_type_str,
                                external_id=ext_id,
                                list_item_id=item.id,
                                is_completed=True,
                                is_skipped=False,
                                completed_at=now_dt
                            )
                            db.add(progress)
                            db.flush()
                    except Exception:
                        allowed_types = ["comic"] if norm_type == "comic" else ["series", "anime"]
                        progress = db.query(ItemProgress).filter(
                            ItemProgress.user_id == current_user.id,
                            (
                                (ItemProgress.list_item_id == item.id) |
                                (ItemProgress.item_type.in_(allowed_types) & ItemProgress.external_id.in_(ext_vars))
                            )
                        ).first()
                        if progress:
                            progress.is_completed = True
                            progress.external_id = ext_id
                            progress.list_item_id = item.id
                            progress.item_type = media_type_str
                            progress.completed_at = now_dt
                
                if progress:
                    progs_by_ext[(norm_type, ext_id)] = progress
                    progs_by_item_id[item.id] = progress

                if not was_already_completed:
                    newly_completed_units.append(item)
                    ch = ConsumptionHistory(
                        user_id=current_user.id,
                        item_type=media_type_str,
                        external_id=ext_id,
                        list_item_id=item.id,
                        consumed_at=now_dt
                    )
                    db.add(ch)
            else:
                history = db.query(ConsumptionHistory).filter(
                    ConsumptionHistory.user_id == current_user.id,
                    ConsumptionHistory.external_id == ext_id
                ).order_by(ConsumptionHistory.consumed_at.desc()).all()
                if history:
                    db.delete(history[0])
                if progress:
                    progress.is_completed = False
                    progress.completed_at = None

        if lib_item:
            if req.completed:
                if is_comic:
                    from app.services.metron import MetronService
                    total_vol_issues = 0
                    if lib_item.external_id:
                        try:
                            cv_issues = MetronService.get_comic_volume_issues(lib_item.external_id)
                            total_vol_issues = len(cv_issues) if cv_issues else 0
                        except Exception:
                            pass

                    all_list_items = db.query(ListItem).filter(ListItem.list_id == list_id).all()
                    all_item_ids = [it.id for it in all_list_items if it.id]
                    all_ext_ids = [it.external_id for it in all_list_items if it.external_id]

                    completed_progs = db.query(ItemProgress).filter(
                        ItemProgress.user_id == current_user.id,
                        ItemProgress.is_completed == True,
                        (ItemProgress.list_item_id.in_(all_item_ids) | ItemProgress.external_id.in_(all_ext_ids))
                    ).all() if (all_item_ids or all_ext_ids) else []

                    completed_count = len(completed_progs)

                    if total_vol_issues > 0 and completed_count >= total_vol_issues and _is_comic_volume_ended(lib_item.external_id):
                        lib_item.status = UserLibraryStatusEnum.READ
                        max_prog = max(
                            [
                                (p.completed_at.replace(tzinfo=timezone.utc) if p.completed_at.tzinfo is None else p.completed_at)
                                for p in completed_progs if p.completed_at
                            ],
                            default=None
                        )
                        lib_item.completed_at = max_prog or lib_item.completed_at or now_dt
                        if lib_item.total_pages:
                            lib_item.pages_read = lib_item.total_pages
                    else:
                        lib_item.status = UserLibraryStatusEnum.READING

                    completed_prog_item_ids = {p.list_item_id for p in completed_progs if p.list_item_id}
                    completed_prog_ext_ids = {p.external_id for p in completed_progs if p.external_id}
                    completed_titles = [
                        it.title for it in all_list_items
                        if (it.id in completed_prog_item_ids or it.external_id in completed_prog_ext_ids) and it.title
                    ]
                    if completed_titles:
                        import re
                        def parse_issue_num(t):
                            m = re.search(r'#(\d+(\.\d+)?)', t)
                            return float(m.group(1)) if m else -1.0
                        sorted_titles = sorted(completed_titles, key=parse_issue_num)
                        lib_item.last_seen_episode = sorted_titles[-1]
                else:
                    # Check if all aired episodes are completed
                    all_aired_completed = False
                    is_ended = False
                    real_tvm_id = str(lib_item.external_id).replace('tvm_', '').replace('tvm-', '') if lib_item.external_id else None
                    from app.services.tvmaze import _TVMAZE_EPISODES_CACHE, _TVMAZE_SERIES_CACHE
                    is_cached = bool(real_tvm_id and (real_tvm_id in _TVMAZE_EPISODES_CACHE))

                    if is_cached:
                        try:
                            all_episodes = TVMazeService.get_all_episodes(lib_item.external_id)
                            now_date = now_dt.strftime("%Y-%m-%d")

                            def is_ep_aired_check(ep_dict):
                                astamp = ep_dict.get("airstamp")
                                if astamp:
                                    try:
                                        ep_dt = datetime.fromisoformat(astamp.replace("Z", "+00:00"))
                                        return ep_dt <= now_dt
                                    except Exception:
                                        pass
                                adate = ep_dict.get("airdate")
                                return bool(adate and adate <= now_date)

                            aired_eps = [
                                e for e in all_episodes
                                if _is_episode_required_for_completion(e, now_dt, require_airdate=True)
                            ]
                            if aired_eps:
                                aired_ext_ids = {f"tvm-ep-{e['id']}" for e in aired_eps}
                                prog_rows = db.query(ItemProgress.external_id, ItemProgress.is_completed, ItemProgress.is_skipped).filter(
                                    ItemProgress.user_id == current_user.id,
                                    ItemProgress.external_id.in_(list(aired_ext_ids)),
                                    or_(ItemProgress.is_completed == True, ItemProgress.is_skipped == True)
                                ).all()
                                watched_ext_ids = {p[0] for p in prog_rows if p[0] and p[1]}
                                skipped_ext_ids = {p[0] for p in prog_rows if p[0] and p[2]}
                                if all(
                                    (f"tvm-ep-{e['id']}" in watched_ext_ids)
                                    or (_is_significant_special_dict(e) and f"tvm-ep-{e['id']}" in skipped_ext_ids)
                                    for e in aired_eps
                                ):
                                    all_aired_completed = True
                        except Exception as e:
                            logger.warning(f"Error checking all_aired_completed: {e}")

                        if lib_item.external_id:
                            try:
                                series_detail = TVMazeService.get_series_detail(lib_item.external_id)
                                show_status = (series_detail.get("status") or "").lower()
                                is_ended = show_status in ("ended", "canceled", "cancelled")
                            except Exception as e:
                                logger.warning(f"Error checking series status: {e}")

                        if all_aired_completed and is_ended:
                            lib_item.status = UserLibraryStatusEnum.COMPLETED
                            max_prog = db.query(func.max(ItemProgress.completed_at)).filter(
                                ItemProgress.user_id == current_user.id,
                                ItemProgress.is_completed == True,
                                (ItemProgress.list_item_id.in_(all_item_ids) | ItemProgress.external_id.in_(all_ext_ids))
                            ).scalar() if (all_item_ids or all_ext_ids) else None
                            lib_item.completed_at = max_prog or lib_item.completed_at or now_dt
                        else:
                            lib_item.status = UserLibraryStatusEnum.WATCHING
                    else:
                        # Fast path: Default to WATCHING immediately so request finishes in milliseconds without blocking!
                        lib_item.status = UserLibraryStatusEnum.WATCHING

                        def bg_verify_series_completion(uid: int, l_id: int, lib_id: int, ext_id: str):
                            import app.core.database
                            from app.models.item_progress import ItemProgress
                            from app.models.library import UserLibraryItem, UserLibraryStatusEnum
                            from app.services.tvmaze import TVMazeService
                            from datetime import datetime, timezone
                            now_utc = datetime.now(timezone.utc)
                            now_date_str = now_utc.strftime("%Y-%m-%d")
                            with app.core.database.SessionLocal() as session:
                                try:
                                    bg_eps = TVMazeService.get_all_episodes(ext_id)
                                    bg_detail = TVMazeService.get_series_detail(ext_id)
                                    bg_ended = (bg_detail.get("status") or "").lower() in ("ended", "canceled", "cancelled")
                                    bg_aired = [
                                        e for e in bg_eps
                                        if _is_episode_required_for_completion(e, now_utc, require_airdate=True)
                                    ]
                                    if bg_aired and bg_ended:
                                        bg_aired_ids = {f"tvm-ep-{e['id']}" for e in bg_aired}
                                        progs = session.query(ItemProgress.external_id, ItemProgress.is_completed, ItemProgress.is_skipped).filter(
                                            ItemProgress.user_id == uid,
                                            ItemProgress.external_id.in_(list(bg_aired_ids)),
                                            or_(ItemProgress.is_completed == True, ItemProgress.is_skipped == True)
                                        ).all()
                                        w_ids = {p[0] for p in progs if p[0] and p[1]}
                                        sk_ids = {p[0] for p in progs if p[0] and p[2]}
                                        if all(
                                            (f"tvm-ep-{e['id']}" in w_ids)
                                            or (_is_significant_special_dict(e) and f"tvm-ep-{e['id']}" in sk_ids)
                                            for e in bg_aired
                                        ):
                                            item_rec = session.query(UserLibraryItem).filter(UserLibraryItem.id == lib_id).first()
                                            if item_rec:
                                                item_rec.status = UserLibraryStatusEnum.COMPLETED
                                                max_prog = session.query(func.max(ItemProgress.completed_at)).filter(
                                                    ItemProgress.user_id == uid,
                                                    ItemProgress.is_completed == True,
                                                    ItemProgress.external_id.in_(list(w_ids))
                                                ).scalar()
                                                item_rec.completed_at = max_prog or item_rec.completed_at or now_utc
                                                session.commit()
                                except Exception as err:
                                    logger.warning(f"Error in bg_verify_series_completion: {err}")

                        background_tasks.add_task(bg_verify_series_completion, current_user.id, list_id, lib_item.id, lib_item.external_id)

                    # Update last seen episode based on completed episodes
                    all_list_items = db.query(ListItem).filter(ListItem.list_id == list_id).all()
                    all_item_ids = [it.id for it in all_list_items if it.id]
                    all_ext_ids = [it.external_id for it in all_list_items if it.external_id]
                    completed_progs = db.query(ItemProgress).filter(
                        ItemProgress.user_id == current_user.id,
                        ItemProgress.is_completed == True,
                        (ItemProgress.list_item_id.in_(all_item_ids) | ItemProgress.external_id.in_(all_ext_ids))
                    ).all() if (all_item_ids or all_ext_ids) else []
                    completed_prog_item_ids = {p.list_item_id for p in completed_progs if p.list_item_id}
                    completed_prog_ext_ids = {p.external_id for p in completed_progs if p.external_id}
                    completed_titles = [
                        it.title for it in all_list_items
                        if (it.id in completed_prog_item_ids or it.external_id in completed_prog_ext_ids) and it.title
                    ]
                    if completed_titles:
                        import re
                        ep_tuples = []
                        for t in completed_titles:
                            m = re.search(r'S(\d+)E(\d+)', t, re.IGNORECASE)
                            if m:
                                ep_tuples.append((int(m.group(1)), int(m.group(2)), t))
                        if ep_tuples:
                            ep_tuples.sort(key=lambda x: (x[0], x[1]))
                            lib_item.last_seen_episode = ep_tuples[-1][2]
                        else:
                            lib_item.last_seen_episode = completed_titles[-1]

            lib_item.updated_at = now_dt

        # Record activity log with range/batch metadata if any units were completed
        if req.completed and newly_completed_units:
            import re
            from app.services.activity_service import ActivityService
            from app.models.activity import UserActivityLog

            target_type = lib_item.item_type.value if (lib_item and hasattr(lib_item.item_type, 'value')) else (lib_item.item_type if lib_item else ("comic" if is_comic else "series"))
            work_title = lib_item.title if lib_item else series_title
            work_ext_id = lib_item.external_id if lib_item else None
            work_image_url = lib_item.image_url if lib_item else None

            # Sort newly completed units chronologically
            if is_comic:
                def extract_issue_n(it):
                    m = re.search(r'#(\d+(\.\d+)?)', it.title or '')
                    return float(m.group(1)) if m else (float(it.order_index or 0))
                sorted_units = sorted(newly_completed_units, key=extract_issue_n)
            else:
                def extract_s_e(it):
                    m = re.search(r'S(\d+)E(\d+)', it.title or '', re.IGNORECASE)
                    if m:
                        return (int(m.group(1)), int(m.group(2)))
                    return (1, it.order_index or 0)
                sorted_units = sorted(newly_completed_units, key=extract_s_e)

            def get_unit_label(it):
                if is_comic:
                    m = re.search(r'#\d+(\.\d+)?', it.title or '')
                    return m.group(0) if m else (f"#{it.order_index}" if it.order_index else it.title)
                else:
                    m = re.search(r'S(\d+)E(\d+)', it.title or '', re.IGNORECASE)
                    if m:
                        s_pad = f"{int(m.group(1)):02d}"
                        e_pad = f"{int(m.group(2)):02d}"
                        return f"T{s_pad} | E{e_pad}"
                    return it.title

            count = len(sorted_units)
            start_unit = get_unit_label(sorted_units[0])
            end_unit = get_unit_label(sorted_units[-1])

            # Check if this work was added to library in the last 15 minutes to unify into a single event
            recent_add = db.query(UserActivityLog).filter(
                UserActivityLog.user_id == current_user.id,
                UserActivityLog.activity_type == "item_added_to_library",
                UserActivityLog.external_id == work_ext_id
            ).order_by(UserActivityLog.id.desc()).first()

            is_unified = False
            if recent_add and recent_add.created_at:
                try:
                    c_at = recent_add.created_at.replace(tzinfo=timezone.utc) if recent_add.created_at.tzinfo is None else recent_add.created_at
                    if (now_dt - c_at).total_seconds() < 900:
                        is_unified = True
                        db.delete(recent_add)
                        db.flush()
                except Exception:
                    pass

            is_finished_work = bool(lib_item and lib_item.status in (UserLibraryStatusEnum.READ, UserLibraryStatusEnum.COMPLETED))

            act_meta = {
                "count": count,
                "start_unit": start_unit,
                "end_unit": end_unit,
                "item_type": target_type,
                "work_title": work_title,
                "also_added": is_unified,
                "is_range": count > 1,
                "finished_work": is_finished_work,
                "status": "read" if is_comic else "completed"
            }

            if count == 1:
                item_title_val = sorted_units[0].title
            else:
                item_title_val = f"{work_title} ({start_unit} - {end_unit})"


            ActivityService.record_activity(
                db=db,
                user_id=current_user.id,
                activity_type="item_status_changed",
                item_title=item_title_val,
                item_type=target_type,
                external_id=work_ext_id,
                list_id=list_id,
                image_url=work_image_url,
                details="read" if is_comic else "completed",
                metadata=act_meta
            )


        db.commit()
        if lib_item:
            db.refresh(lib_item)
        return {
            "message": f"{len(episodes_list)} episodes progress toggled successfully",
            "status": lib_item.status.value if (lib_item and hasattr(lib_item.status, 'value')) else (lib_item.status if lib_item else ("reading" if is_comic else "watching")),
            "last_seen_episode": lib_item.last_seen_episode if lib_item else None
        }
    except HTTPException:
        db.rollback()
        raise
    except Exception as e:
        db.rollback()
        root_err = getattr(e, 'orig', e)
        error_msg = str(root_err) if root_err else str(e)
        if "[SQL:" in error_msg:
            error_msg = error_msg.split("[SQL:")[0].strip()
        logger.exception(f"Error in bulk_toggle_episodes for list {list_id}: {error_msg} | {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Bulk toggle episodes failed: {type(root_err).__name__}: {error_msg}"
        )






