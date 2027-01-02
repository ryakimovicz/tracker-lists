from typing import List, Optional, Any, Dict
import time
from datetime import datetime, timezone
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status, Query, Request
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.api.deps import get_current_user
from app.models.user import User
from app.models.list import ReadingList, VisibilityEnum
from app.models.list_item import ListItem, ItemTypeEnum
from app.models.library import UserLibraryItem, UserLibraryStatusEnum, UserItemNote
from app.models.item_progress import ItemProgress
from app.schemas.library import LibraryItemCreate, LibraryItemUpdate, LibraryItemResponse, ReorderFavoritesRequest
from app.services.tvmaze import TVMazeService
from app.services.metron import MetronService
from app.models.activity import UserActivityLog

router = APIRouter()

def validate_media_status(item_type: str, status_val: UserLibraryStatusEnum):
    t_lower = item_type.lower()
    if status_val == UserLibraryStatusEnum.DROPPED or t_lower in ("episode", "season"):
        return
        
    if t_lower == "game":
        allowed = {UserLibraryStatusEnum.PLAN_TO_PLAY, UserLibraryStatusEnum.PLAYING, UserLibraryStatusEnum.COMPLETED, UserLibraryStatusEnum.ENDLESS}
        if status_val not in allowed:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid status for game. Must be 'plan_to_play', 'playing', 'completed', 'endless', or 'dropped'."
            )
    elif t_lower == "movie":
        allowed = {UserLibraryStatusEnum.PLAN_TO_WATCH, UserLibraryStatusEnum.WATCHING, UserLibraryStatusEnum.COMPLETED}
        if status_val not in allowed:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid status for movie. Must be 'plan_to_watch', 'watching', 'completed', or 'dropped'."
            )
    elif t_lower in ("series", "anime"):
        allowed = {UserLibraryStatusEnum.PLAN_TO_WATCH, UserLibraryStatusEnum.WATCHING, UserLibraryStatusEnum.COMPLETED}
        if status_val not in allowed:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid status for series. Must be 'plan_to_watch', 'watching', 'completed', or 'dropped'."
            )
    elif t_lower in ("book", "comic", "manga"):
        allowed = {UserLibraryStatusEnum.PLAN_TO_READ, UserLibraryStatusEnum.READING, UserLibraryStatusEnum.READ}
        if status_val not in allowed:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid status for book. Must be 'plan_to_read', 'reading', 'read', or 'dropped'."
            )
    elif t_lower == "music":
        allowed = {UserLibraryStatusEnum.COMPLETED, UserLibraryStatusEnum.WATCHING}
        if status_val not in allowed:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid status for music. Must be 'completed' or 'watching'."
            )

def bulk_complete_series_episodes(db: Session, user_id: int, tracking_list_id: int, external_id: str, title: str):
    try:
        from app.models.list_item import ListItem, ItemTypeEnum
        from app.models.item_progress import ItemProgress
        from datetime import datetime, timezone
        
        now_dt = datetime.now(timezone.utc)
        now_date = now_dt.strftime("%Y-%m-%d")

        def is_ep_aired(ep_dict):
            astamp = ep_dict.get("airstamp")
            if astamp:
                try:
                    ep_dt = datetime.fromisoformat(astamp.replace("Z", "+00:00"))
                    return ep_dt <= now_dt
                except Exception:
                    pass
            adate = ep_dict.get("air_date") or ep_dict.get("airdate")
            return bool(adate and adate <= now_date)

        # get series detail to know seasons
        series_detail = TVMazeService.get_series_detail(external_id)
        s_count = series_detail.get('number_of_seasons', 1) if series_detail else 1
        
        last_completed_title = None
        for s_num in range(1, s_count + 1):
            episodes = TVMazeService.get_season_episodes(external_id, s_num)
            for ep in episodes:
                # Do NOT mark unreleased episodes as completed!
                if not is_ep_aired(ep):
                    continue

                ext_id = f"tvm-ep-{ep.get('id')}"
                li = db.query(ListItem).filter(
                    ListItem.list_id == tracking_list_id,
                    ListItem.external_id == ext_id
                ).first()
                
                ep_rt = ep.get("runtime")
                ep_rt_int = int(ep_rt) if isinstance(ep_rt, (int, float)) and ep_rt > 0 else None
                if not li:
                    item_count = db.query(ListItem).filter(ListItem.list_id == tracking_list_id).count()
                    li = ListItem(
                        list_id=tracking_list_id,
                        order_index=item_count + 1,
                        item_type=ItemTypeEnum.SERIES,
                        external_id=ext_id,
                        title=f"{title} - S{s_num:02d}E{ep.get('episode_number', 1):02d} - {ep.get('name', 'Untitled')}",
                        image_url=ep.get('still_path'),
                        custom_notes=ep.get('overview'),
                        section=f"Season {s_num}",
                        runtime_minutes=ep_rt_int,
                    )
                    db.add(li)
                    db.commit()
                    db.refresh(li)
                elif li.runtime_minutes is None and ep_rt_int is not None:
                    li.runtime_minutes = ep_rt_int
                    db.commit()
                    
                progress = db.query(ItemProgress).filter(
                    ItemProgress.user_id == user_id,
                    ItemProgress.external_id == ext_id
                ).first()
                
                if progress:
                    progress.is_completed = True
                    progress.completed_at = now_dt
                else:
                    progress = ItemProgress(
                        user_id=user_id,
                        item_type=ItemTypeEnum.SERIES,
                        external_id=ext_id,
                        list_item_id=li.id,
                        is_completed=True,
                        is_skipped=False,
                        completed_at=now_dt
                    )
                    db.add(progress)
                last_completed_title = li.title
        db.commit()
        return last_completed_title
    except Exception as e:
        print(f"Failed to bulk complete series episodes: {e}")
        return None

def sync_show_episodes_and_get_last_seen(db: Session, user_id: int, tracking_list_id: Optional[int], show_title: str) -> Optional[str]:
    if not tracking_list_id:
        return None
    import re
    # Only look at list items that actually belong to this tracking list!
    track_items = db.query(ListItem).filter(ListItem.list_id == tracking_list_id).all()
    if not track_items:
        return None

    track_item_ids = [ti.id for ti in track_items]
    user_progs = db.query(ItemProgress).filter(
        ItemProgress.user_id == user_id,
        ItemProgress.list_item_id.in_(track_item_ids),
        ItemProgress.is_completed == True
    ).all()

    completed_eps = []
    for prog in user_progs:
        li = next((x for x in track_items if x.id == prog.list_item_id), None)
        if li and li.title:
            match = re.search(r'S(\d+)E(\d+)', li.title, re.IGNORECASE)
            if match:
                s_num = int(match.group(1))
                e_num = int(match.group(2))
                ep_code = f"S{s_num:02d}E{e_num:02d}"
                completed_eps.append((s_num, e_num, ep_code, li.external_id, li.title))

    if not completed_eps:
        return None

    completed_eps.sort(key=lambda x: (x[0], x[1]))
    return completed_eps[-1][4]

@router.get("/{item_id}/consumption-history")
def get_library_item_consumption_history(
    item_id: str,
    item_type: Optional[str] = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    from app.models.consumption import ConsumptionHistory
    from app.models.list_item import ListItem
    from app.models.list import ReadingList
    
    item = None
    if item_id.isdigit():
        item = db.query(UserLibraryItem).filter(
            UserLibraryItem.id == int(item_id),
            UserLibraryItem.user_id == current_user.id
        ).first()
    
    external_id = item.external_id if item else None
    
    if not item:
        if item_id.isdigit():
            # Check if item_id corresponds to a ListItem (e.g. an episode)
            list_item = db.query(ListItem).filter(ListItem.id == int(item_id)).first()
            if list_item:
                external_id = list_item.external_id
            else:
                external_id = item_id
        else:
            external_id = item_id

    resolved_type = (item.item_type if item else item_type) or ""
    tracking_list_id = item.tracking_list_id if item else None

    is_single_ep_or_issue = (
        str(external_id).startswith("tvm-ep-") or
        str(external_id).startswith("cv_issue_") or
        item_type == "episode"
    )

    if resolved_type in ("series", "anime", "comic") and external_id and not is_single_ep_or_issue:
        all_canonical_ids = []
        if resolved_type in ("series", "anime"):
            try:
                from app.services.tvmaze import TVMazeService
                tvm_eps = TVMazeService.get_all_episodes(external_id)
                if tvm_eps:
                    all_canonical_ids = [f"tvm-ep-{e['id']}" for e in tvm_eps if e.get('id') and not e.get('is_extra') and e.get('season_number', 1) > 0]
            except Exception as e:
                print(f"Failed to fetch TVMaze episodes for history calculation: {e}")
        elif resolved_type == "comic":
            try:
                from app.services.metron import MetronService
                cv_issues = MetronService.get_comic_volume_issues(external_id)
                if cv_issues:
                    all_canonical_ids = [f"cv_issue_{i['id']}" for i in cv_issues if i.get('id')]
            except Exception as e:
                print(f"Failed to fetch Metron comic issues for history calculation: {e}")

        # Fallback to tracking list items only if canonical items could not be fetched AND item is marked completed
        if not all_canonical_ids and tracking_list_id and (item and item.completed_at):
            list_items = db.query(ListItem).filter(ListItem.list_id == tracking_list_id).all()
            all_canonical_ids = [it.external_id for it in list_items if it.external_id]

        if all_canonical_ids:
            from collections import defaultdict
            ep_consumptions = defaultdict(list)
            # Query all possible representations of issue/episode external IDs
            clean_ids = [str(eid).replace("cv_issue_", "").replace("tvm-ep-", "") for eid in all_canonical_ids]
            query_ids = list(set(all_canonical_ids + clean_ids))
            all_ep_ch = db.query(ConsumptionHistory).filter(
                ConsumptionHistory.user_id == current_user.id,
                ConsumptionHistory.external_id.in_(query_ids)
            ).order_by(ConsumptionHistory.consumed_at.asc()).all()
            
            for ch in all_ep_ch:
                matched_canonical = None
                for cid in all_canonical_ids:
                    if ch.external_id == cid or ch.external_id == str(cid).replace("cv_issue_", "").replace("tvm-ep-", ""):
                        matched_canonical = cid
                        break
                if matched_canonical:
                    ep_consumptions[matched_canonical].append(ch)
            
            # The series/volume is completed N times ONLY IF ALL canonical episodes/issues have at least N consumptions
            if len(ep_consumptions) >= len(all_canonical_ids):
                min_completed_times = min(len(ep_consumptions[eid]) for eid in all_canonical_ids)
            else:
                min_completed_times = 0
            
            series_entries = []
            for run_idx in range(min_completed_times):
                run_timestamps = [ep_consumptions[eid][run_idx].consumed_at for eid in all_canonical_ids]
                completion_time = max(run_timestamps)
                series_entries.append({
                    "id": ep_consumptions[all_canonical_ids[0]][run_idx].id,
                    "consumed_at": completion_time,
                    "is_hundred_percent": False
                })
            
            series_entries.sort(key=lambda x: x["consumed_at"], reverse=True)
            result_dates = [e["consumed_at"] for e in series_entries]
            return {
                "count": len(series_entries),
                "history": result_dates,
                "entries": series_entries
            }
        else:
            return {
                "count": 0,
                "history": [],
                "entries": []
            }

    query_ids = [external_id] if external_id else []
    if external_id:
        clean_id = str(external_id).replace("cv_issue_", "").replace("tvm-ep-", "")
        if f"cv_issue_{clean_id}" not in query_ids:
            query_ids.append(f"cv_issue_{clean_id}")
        if f"tvm-ep-{clean_id}" not in query_ids:
            query_ids.append(f"tvm-ep-{clean_id}")
        if clean_id not in query_ids:
            query_ids.append(clean_id)

    history = db.query(ConsumptionHistory).filter(
        ConsumptionHistory.user_id == current_user.id,
        ConsumptionHistory.external_id.in_(query_ids)
    ).order_by(ConsumptionHistory.consumed_at.desc()).all() if query_ids else []
    
    # If no history records yet, but library item was completed, backfill the original completion date
    if not history and item and item.completed_at:
        ch = ConsumptionHistory(
            user_id=current_user.id,
            item_type=item.item_type.value if hasattr(item.item_type, 'value') else item.item_type,
            external_id=item.external_id,
            consumed_at=item.completed_at,
            is_hundred_percent=bool(item.is_hundred_percent)
        )
        db.add(ch)
        db.commit()
        history = [ch]
        
    result_entries = [
        {
            "id": ch.id,
            "consumed_at": ch.consumed_at,
            "is_hundred_percent": bool(ch.is_hundred_percent)
        } for ch in history
    ]
    result_dates = [ch.consumed_at for ch in history]
    return {
        "count": len(result_entries),
        "history": result_dates,
        "entries": result_entries
    }

@router.delete("/{item_id}/consumption-history/latest", response_model=LibraryItemResponse)
def remove_latest_consumption(
    item_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    from app.models.consumption import ConsumptionHistory
    item = db.query(UserLibraryItem).filter(
        UserLibraryItem.id == item_id,
        UserLibraryItem.user_id == current_user.id
    ).first()
    
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Library item not found")
        
    history = db.query(ConsumptionHistory).filter(
        ConsumptionHistory.user_id == current_user.id,
        ConsumptionHistory.external_id == item.external_id
    ).order_by(ConsumptionHistory.consumed_at.desc()).all()
    
    if history:
        # Delete only the latest consumption record
        latest_entry = history[0]
        db.delete(latest_entry)
        remaining = history[1:]
        
        if remaining:
            # Still has prior consumptions! Keep status completed/read and update completed_at and is_hundred_percent to the previous one
            item.completed_at = remaining[0].consumed_at
            item.is_hundred_percent = bool(remaining[0].is_hundred_percent)
        else:
            # No more consumptions left -> uncomplete
            item.completed_at = None
            item.is_hundred_percent = False
            if item.item_type in ['book', 'comic', 'manga']:
                item.status = UserLibraryStatusEnum.PLAN_TO_READ
            elif item.item_type == 'game':
                item.status = UserLibraryStatusEnum.PLAN_TO_PLAY
            else:
                item.status = UserLibraryStatusEnum.PLAN_TO_WATCH
            # Completely unconsumed (0 remaining): also unmark in all guides
            if item.external_id:
                from app.models.item_progress import ItemProgress
                from app.services.activity_service import ActivityService
                guide_item_ids = [
                    r[0] for r in db.query(ListItem.id).filter(
                        ListItem.external_id == item.external_id
                    ).all()
                ]
                db.query(ItemProgress).filter(
                    ItemProgress.user_id == current_user.id,
                    ItemProgress.external_id == item.external_id
                ).update({"is_completed": False, "completed_at": None}, synchronize_session=False)
                if guide_item_ids:
                    db.query(ItemProgress).filter(
                        ItemProgress.user_id == current_user.id,
                        ItemProgress.list_item_id.in_(guide_item_ids)
                    ).update({"is_completed": False, "completed_at": None}, synchronize_session=False)
                if item.item_type == 'manga':
                    item.pages_read = 0
                    item.last_seen_episode = None
                    ch_prefix = f"manga-ch-{item.external_id}-%"
                    ch_guide_ids = [
                        r[0] for r in db.query(ListItem.id).filter(
                            ListItem.external_id.like(ch_prefix)
                        ).all()
                    ]
                    db.query(ItemProgress).filter(
                        ItemProgress.user_id == current_user.id,
                        ItemProgress.external_id.like(ch_prefix)
                    ).update({"is_completed": False, "completed_at": None}, synchronize_session=False)
                    if ch_guide_ids:
                        db.query(ItemProgress).filter(
                            ItemProgress.user_id == current_user.id,
                            ItemProgress.list_item_id.in_(ch_guide_ids)
                        ).update({"is_completed": False, "completed_at": None}, synchronize_session=False)
                    db.query(ConsumptionHistory).filter(
                        ConsumptionHistory.user_id == current_user.id,
                        ConsumptionHistory.external_id.like(ch_prefix)
                    ).delete(synchronize_session=False)
                ActivityService.hide_activity(db=db, user_id=current_user.id, activity_types=["item_status_changed", "item_completed"], external_id=item.external_id)
    else:
        # No history entries -> uncomplete
        item.completed_at = None
        item.is_hundred_percent = False
        if item.item_type in ['book', 'comic', 'manga']:
            item.status = UserLibraryStatusEnum.PLAN_TO_READ
        elif item.item_type == 'game':
            item.status = UserLibraryStatusEnum.PLAN_TO_PLAY
        else:
            item.status = UserLibraryStatusEnum.PLAN_TO_WATCH
        if item.external_id:
            from app.models.item_progress import ItemProgress
            from app.services.activity_service import ActivityService
            guide_item_ids = [
                r[0] for r in db.query(ListItem.id).filter(
                    ListItem.external_id == item.external_id
                ).all()
            ]
            db.query(ItemProgress).filter(
                ItemProgress.user_id == current_user.id,
                ItemProgress.external_id == item.external_id
            ).update({"is_completed": False, "completed_at": None}, synchronize_session=False)
            if guide_item_ids:
                db.query(ItemProgress).filter(
                    ItemProgress.user_id == current_user.id,
                    ItemProgress.list_item_id.in_(guide_item_ids)
                ).update({"is_completed": False, "completed_at": None}, synchronize_session=False)
            if item.item_type == 'manga':
                item.pages_read = 0
                item.last_seen_episode = None
                ch_prefix = f"manga-ch-{item.external_id}-%"
                ch_guide_ids = [
                    r[0] for r in db.query(ListItem.id).filter(
                        ListItem.external_id.like(ch_prefix)
                    ).all()
                ]
                db.query(ItemProgress).filter(
                    ItemProgress.user_id == current_user.id,
                    ItemProgress.external_id.like(ch_prefix)
                ).update({"is_completed": False, "completed_at": None}, synchronize_session=False)
                if ch_guide_ids:
                    db.query(ItemProgress).filter(
                        ItemProgress.user_id == current_user.id,
                        ItemProgress.list_item_id.in_(ch_guide_ids)
                    ).update({"is_completed": False, "completed_at": None}, synchronize_session=False)
                db.query(ConsumptionHistory).filter(
                    ConsumptionHistory.user_id == current_user.id,
                    ConsumptionHistory.external_id.like(ch_prefix)
                ).delete(synchronize_session=False)
            ActivityService.hide_activity(db=db, user_id=current_user.id, activity_types=["item_status_changed", "item_completed"], external_id=item.external_id)
            
    db.commit()
    db.refresh(item)
    return item

@router.post("/{item_id}/mark-consumed", response_model=LibraryItemResponse, status_code=status.HTTP_200_OK)
def mark_library_item_consumed(
    item_id: int,
    is_hundred_percent: Optional[bool] = Query(False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    item = db.query(UserLibraryItem).filter(
        UserLibraryItem.id == item_id,
        UserLibraryItem.user_id == current_user.id
    ).first()
    
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Library item not found")
        
    from app.models.consumption import ConsumptionHistory
    
    is_user_pro = bool(current_user.is_pro or current_user.is_vip or current_user.is_admin)
    existing_count = db.query(ConsumptionHistory).filter(
        ConsumptionHistory.user_id == current_user.id,
        ConsumptionHistory.external_id == item.external_id
    ).count()
    
    if not is_user_pro and existing_count >= 2:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Free users can only log up to 2 watches/reads. Upgrade to Premium for unlimited logs and full history."
        )
        
    # If item was already completed earlier and has completed_at, but no history record exists, backfill it first
    if existing_count == 0 and item.completed_at:
        ch_prev = ConsumptionHistory(
            user_id=current_user.id,
            item_type=item.item_type.value if hasattr(item.item_type, 'value') else item.item_type,
            external_id=item.external_id,
            consumed_at=item.completed_at,
            is_hundred_percent=bool(item.is_hundred_percent)
        )
        db.add(ch_prev)
        db.commit()

    # Mark as completed (or read/played) and update date
    if item.item_type in ['book', 'comic', 'manga']:
        item.status = UserLibraryStatusEnum.READ
    elif item.item_type == 'game':
        item.status = UserLibraryStatusEnum.COMPLETED
    else:
        item.status = UserLibraryStatusEnum.COMPLETED
        
    now_dt = datetime.now(timezone.utc)
    item.completed_at = now_dt
    if is_hundred_percent is not None:
        item.is_hundred_percent = is_hundred_percent
    
    ch = ConsumptionHistory(
        user_id=current_user.id,
        item_type=item.item_type.value if hasattr(item.item_type, 'value') else item.item_type,
        external_id=item.external_id,
        consumed_at=now_dt,
        is_hundred_percent=bool(is_hundred_percent)
    )
    db.add(ch)
    db.commit()
    db.refresh(item)
    try:
        from app.services.stats_metadata import ensure_metadata_cached_async
        ensure_metadata_cached_async(db, ch.item_type, item.external_id)
    except Exception:
        pass
    return item

@router.post("/", response_model=LibraryItemResponse, status_code=status.HTTP_201_CREATED)
def add_to_library(
    item_in: LibraryItemCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    validate_media_status(item_in.item_type, item_in.status)

    existing = db.query(UserLibraryItem).filter(
        UserLibraryItem.user_id == current_user.id,
        UserLibraryItem.item_type == item_in.item_type,
        UserLibraryItem.external_id == item_in.external_id
    ).first()

    if not existing and item_in.item_type == "comic" and item_in.external_id:
        alias_eids = []
        try:
            d = MetronService.get_comic_volume_detail(str(item_in.external_id))
            if d:
                if d.get("cv_id") and d["cv_id"] != item_in.external_id:
                    alias_eids.append(d["cv_id"])
                if d.get("metron_id") and d["metron_id"] != item_in.external_id:
                    alias_eids.append(d["metron_id"])
        except Exception:
            pass
        if alias_eids:
            existing = db.query(UserLibraryItem).filter(
                UserLibraryItem.user_id == current_user.id,
                UserLibraryItem.item_type == item_in.item_type,
                UserLibraryItem.external_id.in_(alias_eids)
            ).first()
    
    if existing and existing.tracking_list_id is not None:
        # If already tracked, gracefully return existing or update its status
        if item_in.status:
            existing.status = item_in.status
            db.commit()
            db.refresh(existing)
        return existing
        
    tracking_list_id = existing.tracking_list_id if existing else None
    
    if item_in.item_type in ("series", "anime", "comic") and not tracking_list_id:
        private_list = ReadingList(
            creator_id=current_user.id,
            title=f"Tracker: {item_in.title}",
            description=f"Auto-generated tracking for '{item_in.title}'",
            visibility=VisibilityEnum.PRIVATE
        )
        db.add(private_list)
        db.commit()
        db.refresh(private_list)
        tracking_list_id = private_list.id
        
        if item_in.item_type in ("series", "anime"):
            try:
                episodes = TVMazeService.get_season_episodes(item_in.external_id, 1)
                for idx, ep in enumerate(episodes, start=1):
                    ep_num = ep.get("episode_number")
                    ep_name = ep.get("name") or "Untitled Episode"
                    title = f"{item_in.title} - S01E{ep_num:02d} - {ep_name}"
                    image_url = ep.get('image')
                    ep_rt = ep.get("runtime")
                    ep_rt_int = int(ep_rt) if isinstance(ep_rt, (int, float)) and ep_rt > 0 else None
                    db_item = ListItem(
                        list_id=private_list.id,
                        order_index=idx,
                        item_type=ItemTypeEnum.SERIES,
                        external_id=f"tvm-ep-{ep.get('id')}",
                        title=title,
                        image_url=image_url,
                        custom_notes=ep.get("summary"),
                        section="Season 1",
                        runtime_minutes=ep_rt_int,
                    )
                    db.add(db_item)
                db.commit()
            except Exception as e:
                print(f"Failed to auto-populate series episodes: {e}")
            
    status_val = item_in.status

    pages_val = item_in.pages_read if item_in.pages_read is not None else 0
    if pages_val > 0 and status_val not in (UserLibraryStatusEnum.READ, UserLibraryStatusEnum.COMPLETED, UserLibraryStatusEnum.ENDLESS, UserLibraryStatusEnum.DROPPED):
        if item_in.item_type == "game":
            status_val = UserLibraryStatusEnum.PLAYING
        else:
            status_val = UserLibraryStatusEnum.READING

    completed_at_val = None
    last_title = None
    if status_val in (UserLibraryStatusEnum.COMPLETED, UserLibraryStatusEnum.READ):
        completed_at_val = datetime.now(timezone.utc)
        if item_in.item_type in ("series", "anime") and tracking_list_id:
            last_title = bulk_complete_series_episodes(db, current_user.id, tracking_list_id, item_in.external_id, item_in.title)

    if item_in.item_type in ("series", "anime"):
        sync_last = sync_show_episodes_and_get_last_seen(db, current_user.id, tracking_list_id, item_in.title)
        if sync_last:
            last_title = sync_last
            if status_val == UserLibraryStatusEnum.PLAN_TO_WATCH:
                status_val = UserLibraryStatusEnum.WATCHING

    if existing:
        existing.status = status_val
        if item_in.is_favorite is not None:
            existing.is_favorite = item_in.is_favorite
        if item_in.is_hundred_percent is not None:
            existing.is_hundred_percent = item_in.is_hundred_percent
        if item_in.custom_badge is not None:
            existing.custom_badge = item_in.custom_badge
        elif existing.custom_badge == "from_guide":
            existing.custom_badge = None
        if item_in.release_date is not None:
            existing.release_date = item_in.release_date
        existing.completed_at = completed_at_val
        if last_title:
            existing.last_seen_episode = last_title
        existing.pages_read = pages_val
        existing.tracking_list_id = tracking_list_id
        new_lib_item = existing
    else:
        new_lib_item = UserLibraryItem(
            user_id=current_user.id,
            item_type=item_in.item_type,
            external_id=item_in.external_id,
            imdb_id=item_in.imdb_id,
            title=item_in.title,
            image_url=item_in.image_url,
            status=status_val,
            is_favorite=False if item_in.item_type == "app" else (item_in.is_favorite if item_in.is_favorite is not None else False),
            favorited_at=None if item_in.item_type == "app" else (datetime.now(timezone.utc) if item_in.is_favorite else None),
            favorite_order=0 if item_in.is_favorite else 0,
            is_hundred_percent=item_in.is_hundred_percent if item_in.is_hundred_percent is not None else False,
            completed_at=completed_at_val,
            last_seen_episode=last_title,
            custom_badge=item_in.custom_badge,
            pages_read=pages_val,
            total_pages=item_in.total_pages,
            release_date=item_in.release_date,
            tracking_list_id=tracking_list_id
        )
        if item_in.is_favorite:
            db.query(UserLibraryItem).filter(
                UserLibraryItem.user_id == current_user.id,
                UserLibraryItem.is_favorite == True
            ).update({UserLibraryItem.favorite_order: UserLibraryItem.favorite_order + 1}, synchronize_session=False)
        db.add(new_lib_item)
    
    if item_in.item_type in ("series", "anime"):
        loose_items = db.query(UserLibraryItem).filter(
            UserLibraryItem.user_id == current_user.id,
            UserLibraryItem.item_type.in_(["episode", "season"]),
            UserLibraryItem.last_seen_episode == item_in.title
        ).all()
        for loose in loose_items:
            db.delete(loose)

    if completed_at_val and item_in.item_type not in ("series", "anime", "comic") and not tracking_list_id:
        from app.models.consumption import ConsumptionHistory
        existing_ch = db.query(ConsumptionHistory).filter(
            ConsumptionHistory.user_id == current_user.id,
            ConsumptionHistory.external_id == item_in.external_id
        ).order_by(ConsumptionHistory.consumed_at.desc()).first()
        
        should_record_ch = True
        if existing_ch and existing_ch.consumed_at:
            diff_s = (completed_at_val - (existing_ch.consumed_at.replace(tzinfo=timezone.utc) if existing_ch.consumed_at.tzinfo is None else existing_ch.consumed_at)).total_seconds()
            if diff_s < 60:
                should_record_ch = False
                existing_ch.is_hundred_percent = bool(item_in.is_hundred_percent)
                
        if should_record_ch:
            ch = ConsumptionHistory(
                user_id=current_user.id,
                item_type=item_in.item_type.value if hasattr(item_in.item_type, 'value') else item_in.item_type,
                external_id=item_in.external_id,
                consumed_at=completed_at_val,
                is_hundred_percent=bool(item_in.is_hundred_percent if item_in.is_hundred_percent is not None else False)
            )
            db.add(ch)
            
    db.commit()
    db.refresh(new_lib_item)

    # Record activity log: item_added_to_library (skip for music artists as they only live in favorites)
    from app.services.activity_service import ActivityService
    t_str = item_in.item_type.value if hasattr(item_in.item_type, "value") else str(item_in.item_type)
    stat_str = item_in.status.value if hasattr(item_in.status, "value") else str(item_in.status)

    if t_str not in ("music", "app"):
        ActivityService.record_activity(
            db=db,
            user_id=current_user.id,
            activity_type="item_added_to_library",
            item_title=item_in.title,
            item_type=t_str,
            external_id=item_in.external_id,
            image_url=item_in.image_url,
            details=stat_str
        )

        # If the user directly marked the item with an active or terminal status (e.g. watched, completed, reading, playing, etc.),
        # also record an item_status_changed event so Profile displays both individual events and Social can unify them.
        if stat_str not in ("plan_to_watch", "plan_to_read"):
            act_meta = {
                "status": stat_str,
                "is_hundred_percent": bool(item_in.is_hundred_percent if item_in.is_hundred_percent is not None else False),
                "pages_read": new_lib_item.pages_read or 0,
                "total_pages": new_lib_item.total_pages or 0,
                "last_seen_episode": new_lib_item.last_seen_episode,
                "item_type": t_str
            }
            ActivityService.record_activity(
                db=db,
                user_id=current_user.id,
                activity_type="item_status_changed",
                item_title=item_in.title,
                item_type=t_str,
                external_id=item_in.external_id,
                image_url=item_in.image_url,
                details=stat_str,
                metadata=act_meta
            )
    else:
        # If created directly as favorite, record item_favorited with item_type="music"
        if item_in.is_favorite:
            ActivityService.record_activity(
                db=db,
                user_id=current_user.id,
                activity_type="item_favorited",
                item_title=item_in.title,
                item_type="music",
                external_id=item_in.external_id,
                image_url=item_in.image_url,
                details="favorited",
                metadata={"item_type": "music"}
            )
    
    try:
        from app.services.stats_metadata import ensure_metadata_cached_async
        ensure_metadata_cached_async(db, t_str, item_in.external_id)
    except Exception:
        pass

    return new_lib_item

@router.get("/lookup")
def lookup_library_item(
    external_id: str,
    item_type: Optional[str] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """O(1) single-item lookup for ItemDetailsModal so opening a modal never downloads the full library."""
    raw_ext = (external_id or "").strip()
    if not raw_ext:
        return {"item": None}

    clean_ext = raw_ext.replace("cv_issue_", "").replace("cv_", "")
    ext_candidates = list({raw_ext, clean_ext, f"cv_{clean_ext}"})

    q = db.query(UserLibraryItem).filter(
        UserLibraryItem.user_id == current_user.id,
        UserLibraryItem.external_id.in_(ext_candidates),
    )
    if item_type:
        norm_type = item_type.strip().lower()
        if norm_type in ("series", "anime"):
            q = q.filter(UserLibraryItem.item_type.in_(["series", "anime"]))
        else:
            q = q.filter(UserLibraryItem.item_type == norm_type)

    match = q.first()
    if not match:
        return {"item": None}

    return {
        "item": {
            "id": match.id,
            "external_id": match.external_id,
            "item_type": match.item_type,
            "status": match.status.value if hasattr(match.status, "value") else str(match.status),
            "custom_badge": match.custom_badge,
            "completed_at": match.completed_at.isoformat() if match.completed_at else None,
            "pages_read": match.pages_read,
            "total_pages": match.total_pages,
            "tracking_list_id": match.tracking_list_id,
            "is_favorite": match.is_favorite,
            "is_hundred_percent": match.is_hundred_percent,
            "last_seen_episode": match.last_seen_episode,
            "title": match.title,
            "image_url": match.image_url,
            "release_date": match.release_date,
        }
    }


@router.get("/export")
def export_user_library(
    format: str = Query("json", pattern="^(json|csv)$"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Export the authenticated user's library (and own guides for JSON) as a downloadable JSON or CSV file."""
    import csv
    import io
    import json
    from fastapi import Response
    from app.models.review import MediaReview
    from app.models.list import ReadingList

    items = (
        db.query(UserLibraryItem)
        .filter(UserLibraryItem.user_id == current_user.id)
        .order_by(UserLibraryItem.item_type.asc(), UserLibraryItem.title.asc())
        .all()
    )

    reviews = (
        db.query(MediaReview.item_type, MediaReview.external_id, MediaReview.rating)
        .filter(
            MediaReview.user_id == current_user.id,
            MediaReview.parent_id == None,
            MediaReview.rating != None,
        )
        .all()
    )
    rating_map = {
        (str(r.item_type or "").lower(), str(r.external_id or "")): r.rating
        for r in reviews
    }

    now_utc = datetime.now(timezone.utc)
    date_str = now_utc.strftime("%Y-%m-%d")
    filename = f"pathd-library-{date_str}.{format}"

    def _iso(val):
        if val is None:
            return None
        return val.isoformat() if hasattr(val, "isoformat") else str(val)

    rows = []
    for item in items:
        item_type = str(item.item_type.value if hasattr(item.item_type, "value") else (item.item_type or "")).lower()
        status_val = str(item.status.value if hasattr(item.status, "value") else (item.status or ""))
        ext_id = str(item.external_id or "")
        if item_type == "app" or ext_id.lower() == "pathd":
            continue
        rows.append({
            "item_type": item_type,
            "external_id": ext_id,
            "title": item.title or "",
            "status": status_val,
            "rating": rating_map.get((item_type, ext_id)),
            "is_favorite": bool(item.is_favorite),
            "progress_value": getattr(item, "progress_value", None),
            "consumption_count": getattr(item, "consumption_count", None) or 0,
            "completion_date": _iso(getattr(item, "completion_date", None)),
            "release_date": _iso(getattr(item, "release_date", None)),
            "created_at": _iso(getattr(item, "created_at", None)),
            "updated_at": _iso(getattr(item, "updated_at", None)),
        })

    if format == "csv":
        fieldnames = [
            "item_type",
            "external_id",
            "title",
            "status",
            "rating",
            "is_favorite",
            "progress_value",
            "consumption_count",
            "completion_date",
            "release_date",
            "created_at",
            "updated_at",
        ]
        buf = io.StringIO()
        buf.write("\ufeff")
        writer = csv.DictWriter(buf, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            writer.writerow(row)
        return Response(
            content=buf.getvalue().encode("utf-8"),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )

    guides = (
        db.query(ReadingList)
        .filter(ReadingList.creator_id == current_user.id)
        .order_by(ReadingList.created_at.desc())
        .all()
    )
    guides_data = [
        {
            "id": g.id,
            "title": g.title or "",
            "description": g.description or "",
            "visibility": g.visibility.value if hasattr(g.visibility, "value") else str(g.visibility or "public"),
            "created_at": _iso(getattr(g, "created_at", None)),
        }
        for g in guides
    ]

    payload = {
        "source": "pathd",
        "format_version": 1,
        "exported_at": now_utc.isoformat(),
        "username": current_user.username,
        "total_items": len(rows),
        "library": rows,
        "guides": guides_data,
    }
    return Response(
        content=json.dumps(payload, indent=2, ensure_ascii=False).encode("utf-8"),
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/shelf")
def get_user_shelf(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Ultra-fast, indexed endpoint returning user's shelf items for instant O(1) matching"""
    items = db.query(
        UserLibraryItem.id,
        UserLibraryItem.external_id,
        UserLibraryItem.item_type,
        UserLibraryItem.status,
        UserLibraryItem.is_favorite,
        UserLibraryItem.tracking_list_id,
        UserLibraryItem.completed_at,
        UserLibraryItem.last_seen_episode,
        UserLibraryItem.title,
        UserLibraryItem.image_url,
        UserLibraryItem.imdb_id,
        UserLibraryItem.custom_badge,
        UserLibraryItem.release_date
    ).filter(
        UserLibraryItem.user_id == current_user.id
    ).all()

    ext_ids = [it.external_id for it in items if it.external_id]
    ratings_map = {}
    if ext_ids:
        from app.models.review import MediaReview
        user_reviews = db.query(
            MediaReview.external_id,
            MediaReview.item_type,
            MediaReview.rating
        ).filter(
            MediaReview.user_id == current_user.id,
            MediaReview.parent_id.is_(None),
            MediaReview.rating.isnot(None),
            MediaReview.is_deleted == False
        ).order_by(MediaReview.created_at.asc()).all()
        for r_eid, r_type, r_val in user_reviews:
            if r_val is not None and r_val > 0:
                ratings_map[(str(r_type).lower(), str(r_eid))] = float(r_val)
                ratings_map[str(r_eid)] = float(r_val)

    return [
        {
            "id": it.id,
            "external_id": it.external_id,
            "item_type": it.item_type,
            "status": it.status.value if hasattr(it.status, "value") else str(it.status),
            "is_favorite": it.is_favorite,
            "tracking_list_id": it.tracking_list_id,
            "completed_at": it.completed_at.isoformat() if it.completed_at else None,
            "last_seen_episode": it.last_seen_episode,
            "title": it.title,
            "image_url": it.image_url,
            "imdb_id": it.imdb_id,
            "custom_badge": it.custom_badge,
            "release_date": it.release_date,
            "rating": ratings_map.get((str(it.item_type).lower(), str(it.external_id)), ratings_map.get(str(it.external_id)))
        }
        for it in items
    ]

_LAST_GUIDE_RECONCILE: Dict[int, float] = {}


def _reconcile_from_guide_items(user_id: int):
    """Background task: verify existing 'from_guide' series/anime/comic items and promote completed ones."""
    from app.core.database import SessionLocal
    from app.services.anilist import AnilistService
    db = SessionLocal()
    try:
        candidates = db.query(UserLibraryItem).filter(
            UserLibraryItem.user_id == user_id,
            UserLibraryItem.custom_badge == "from_guide",
            UserLibraryItem.item_type.in_(["series", "anime", "comic"]),
        ).all()
        if not candidates:
            return

        now_dt = datetime.now(timezone.utc)
        today_str = now_dt.strftime("%Y-%m-%d")
        changed = False

        for lib_item in candidates:
            ext_id = str(lib_item.external_id or "").strip()
            itype = lib_item.item_type.value if hasattr(lib_item.item_type, "value") else str(lib_item.item_type).lower()
            if not ext_id:
                continue

            if itype == "comic":
                try:
                    all_issues = MetronService.get_comic_volume_issues(ext_id) or []
                    if not all_issues:
                        continue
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
                        continue

                    prog_rows = db.query(ItemProgress.external_id, ItemProgress.completed_at).filter(
                        ItemProgress.user_id == user_id,
                        ItemProgress.external_id.in_(list(all_variants)),
                        ItemProgress.is_completed == True,
                    ).all()
                    completed_ext_ids = {r[0] for r in prog_rows if r[0]}
                    completed_count = sum(1 for grp in issue_variant_groups if grp & completed_ext_ids)

                    if completed_count >= len(issue_variant_groups):
                        vol_detail = MetronService.get_comic_volume_detail(ext_id)
                        is_vol_ended = bool(
                            vol_detail and (
                                vol_detail.get("is_ended") is True
                                or str(vol_detail.get("status") or "").lower() in ("ended", "completed", "cancelled", "canceled")
                            )
                        )
                        if is_vol_ended:
                            latest_dt = max((r[1] for r in prog_rows if r[1]), default=None) or now_dt
                            lib_item.status = UserLibraryStatusEnum.READ
                            lib_item.custom_badge = None
                            lib_item.completed_at = lib_item.completed_at or latest_dt
                            lib_item.updated_at = now_dt
                            changed = True
                except Exception:
                    continue

            elif itype in ("series", "anime"):
                try:
                    if ext_id.startswith("anilist_"):
                        episodes = AnilistService.get_anime_episodes(ext_id) or []
                    else:
                        episodes = TVMazeService.get_all_episodes(ext_id) or []
                    if not episodes:
                        continue

                    aired_eps = []
                    for ep in episodes:
                        s_num = ep.get("season", ep.get("season_number", 1))
                        ep_type = str(ep.get("type") or ep.get("ep_type") or "").lower()
                        is_extra = bool(ep.get("is_extra")) or ep_type == "insignificant_special"
                        is_sig = bool(ep.get("is_significant_special")) or ep_type == "significant_special"
                        if is_extra:
                            continue
                        if s_num == 0 and not is_sig:
                            continue
                        astamp = ep.get("airstamp")
                        if astamp:
                            try:
                                ep_dt = datetime.fromisoformat(str(astamp).replace("Z", "+00:00"))
                                if ep_dt > now_dt:
                                    continue
                            except Exception:
                                pass
                        airdate = str(ep.get("airdate") or ep.get("air_date") or "").strip()
                        if airdate and len(airdate) >= 10 and airdate[:10] > today_str:
                            continue
                        aired_eps.append(ep)

                    if not aired_eps:
                        continue

                    ep_variant_groups = []
                    all_variants = set()
                    for ep in aired_eps:
                        variants = set()
                        raw_ext = str(ep.get("external_id") or "").strip()
                        raw_id = str(ep.get("id") or "").strip()
                        if raw_ext:
                            variants.add(raw_ext)
                            if raw_ext.startswith("tvm-ep-"):
                                variants.add(raw_ext.replace("tvm-ep-", ""))
                        if raw_id:
                            variants.add(raw_id)
                            if not raw_id.startswith("tvm-ep-") and not raw_id.startswith("anilist"):
                                variants.add(f"tvm-ep-{raw_id}")
                        ep_t = str(ep.get("type") or ep.get("ep_type") or "").lower()
                        is_sig_sp = bool(ep.get("is_significant_special")) or ep_t == "significant_special"
                        if variants:
                            ep_variant_groups.append((variants, is_sig_sp))
                            all_variants.update(variants)

                    if not ep_variant_groups:
                        continue

                    from sqlalchemy import or_ as _or_rec
                    prog_rows = db.query(ItemProgress.external_id, ItemProgress.completed_at, ItemProgress.is_completed, ItemProgress.is_skipped).filter(
                        ItemProgress.user_id == user_id,
                        ItemProgress.external_id.in_(list(all_variants)),
                        _or_rec(ItemProgress.is_completed == True, ItemProgress.is_skipped == True),
                    ).all()
                    completed_ext_ids = {r[0] for r in prog_rows if r[0] and r[2]}
                    skipped_ext_ids = {r[0] for r in prog_rows if r[0] and r[3]}
                    completed_count = sum(
                        1 for grp, is_sig_sp in ep_variant_groups
                        if (grp & completed_ext_ids) or (is_sig_sp and (grp & skipped_ext_ids))
                    )

                    if completed_count >= len(ep_variant_groups):
                        if ext_id.startswith("anilist_"):
                            show_detail = AnilistService.get_anime_detail(ext_id)
                            is_show_ended = bool(
                                show_detail and (
                                    show_detail.get("is_ended") is True
                                    or str(show_detail.get("status") or "").lower() in ("ended", "finished", "canceled", "cancelled")
                                )
                            )
                        else:
                            show_detail = TVMazeService.get_series_detail(ext_id)
                            is_show_ended = bool(
                                show_detail and str(show_detail.get("status") or "").lower() in ("ended", "finished", "canceled", "cancelled")
                            )
                        if is_show_ended:
                            latest_dt = max((r[1] for r in prog_rows if r[1]), default=None) or now_dt
                            lib_item.status = UserLibraryStatusEnum.COMPLETED
                            lib_item.custom_badge = None
                            lib_item.completed_at = lib_item.completed_at or latest_dt
                            lib_item.updated_at = now_dt
                            changed = True
                except Exception:
                    continue

        if changed:
            db.commit()
    except Exception:
        db.rollback()
    finally:
        db.close()


@router.get("/", response_model=List[LibraryItemResponse])
def get_library(
    request: Request,
    background_tasks: BackgroundTasks,
    user_id: Optional[int] = Query(None, description="Get library of a specific user"),
    status: Optional[UserLibraryStatusEnum] = Query(None, description="Filter library by status"),
    skip: int = 0,
    limit: Optional[int] = Query(None, description="Limit of items to return. If None, returns all."),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    accept_lang = request.headers.get("Accept-Language", "es")
    parts = accept_lang.split("-")
    client_lang = parts[0].lower() if parts else "es"
    client_country = parts[1].upper() if len(parts) > 1 else ("ES" if client_lang == "es" and "es-es" in accept_lang.lower() else "AR")

    from sqlalchemy import desc, func
    from app.models.consumption import ConsumptionHistory
    target_user_id = user_id if user_id is not None else current_user.id
    if target_user_id != current_user.id:
        target_user = db.query(User).filter(User.id == target_user_id).first()
        if not target_user:
            raise HTTPException(status_code=404, detail="User not found")
        if getattr(target_user, "is_private", False) and not bool(getattr(current_user, "is_admin", False)):
            from app.models.social import Follow
            is_following = (
                db.query(Follow)
                .filter(
                    Follow.follower_id == current_user.id,
                    Follow.followed_id == target_user.id,
                )
                .first()
                is not None
            )
            if not is_following:
                raise HTTPException(status_code=403, detail="This profile is private")
    query = db.query(UserLibraryItem).filter(
        UserLibraryItem.user_id == target_user_id
    )
    if target_user_id != current_user.id:
        query = query.filter(UserLibraryItem.item_type != "app")
    if status:
        query = query.filter(UserLibraryItem.status == status)
    
    # Sort by completed_at or updated_at, whichever is newer
    query = query.order_by(desc(func.coalesce(UserLibraryItem.completed_at, UserLibraryItem.updated_at)))
    if skip:
        query = query.offset(skip)
    if limit is not None and limit > 0:
        query = query.limit(limit)
    items = query.all()

    # Batch query consumption history counts for these items
    ext_ids = [it.external_id for it in items if it.external_id]
    counts_map = {}
    hundred_counts_map = {}
    max_consumed_map = {}
    ratings_map = {}
    has_repaired = False
    if ext_ids:
        from sqlalchemy import case
        counts = db.query(
            ConsumptionHistory.external_id,
            func.count(ConsumptionHistory.id),
            func.sum(case((ConsumptionHistory.is_hundred_percent == True, 1), else_=0)),
            func.max(ConsumptionHistory.consumed_at)
        ).filter(
            ConsumptionHistory.user_id == target_user_id,
        ).group_by(ConsumptionHistory.external_id).all()
        for ext_id, c, h_c, max_c in counts:
            counts_map[ext_id] = c
            hundred_counts_map[ext_id] = int(h_c or 0)
            max_consumed_map[ext_id] = max_c

        # Batch query user ratings for these items from MediaReview across all known aliases in O(N + R)
        from collections import defaultdict
        from app.models.review import MediaReview
        alias_to_items = defaultdict(list)
        for it in items:
            if it.external_id:
                ext_s = str(it.external_id)
                alias_to_items[ext_s].append(it)
                if ext_s.startswith("omdb_"):
                    alias_to_items[ext_s.replace("omdb_", "").strip()].append(it)
                elif ext_s.startswith("tt"):
                    alias_to_items[f"omdb_{ext_s}"].append(it)
                elif ext_s.startswith("cv_vol_") or ext_s.startswith("metron_series_"):
                    c_num = ext_s.replace("cv_vol_", "").replace("metron_series_", "")
                    alias_to_items[f"cv_vol_{c_num}"].append(it)
                    alias_to_items[f"metron_series_{c_num}"].append(it)
            if it.imdb_id:
                clean_im = str(it.imdb_id).replace("omdb_", "").strip()
                alias_to_items[clean_im].append(it)
                alias_to_items[f"omdb_{clean_im}"].append(it)

        # Query all top-level rated reviews for this user (avoids huge SQLite IN (...) bind lists & O(N*R) loops)
        user_reviews = db.query(
            MediaReview.id,
            MediaReview.external_id,
            MediaReview.item_type,
            MediaReview.rating
        ).filter(
            MediaReview.user_id == target_user_id,
            MediaReview.parent_id.is_(None),
            MediaReview.rating.isnot(None),
            MediaReview.is_deleted == False
        ).order_by(MediaReview.created_at.asc()).all()

        needs_commit = False
        for r_id, r_eid, r_type, r_val in user_reviews:
            if r_val is not None and r_val > 0:
                r_eid_s = str(r_eid)
                r_val_f = float(r_val)
                ratings_map[(str(r_type).lower(), r_eid_s)] = r_val_f
                ratings_map[r_eid_s] = r_val_f

                for it in alias_to_items.get(r_eid_s, ()):
                    ratings_map[(str(it.item_type).lower(), str(it.external_id))] = r_val_f
                    ratings_map[str(it.external_id)] = r_val_f
                    # Auto-heal: If review is under an old alias and item has canonical trakt_ ID, migrate review
                    if it.external_id and str(it.external_id).startswith("trakt_") and r_eid_s != it.external_id:
                        rev_row = db.query(MediaReview).filter(MediaReview.id == r_id).first()
                        if rev_row:
                            rev_row.external_id = it.external_id
                            needs_commit = True
        if needs_commit:
            try:
                db.commit()
            except Exception:
                db.rollback()

    # For series, anime, and tracked comic volumes, batch-query episode/issue progress in 3 SQL queries total (instead of 4N queries)
    series_items = [it for it in items if it.item_type in ("series", "anime", "comic") and it.tracking_list_id]
    series_times_map = {}
    series_last_ep_count_map = {}
    series_completed_eps_count_map = {}
    if series_items:
        import re
        from collections import defaultdict
        from app.models.list_item import ListItem
        from app.models.item_progress import ItemProgress

        tracking_ids = list({s_it.tracking_list_id for s_it in series_items if s_it.tracking_list_id})
        all_list_eps = db.query(
            ListItem.list_id,
            ListItem.id,
            ListItem.title,
            ListItem.external_id
        ).filter(
            ListItem.list_id.in_(tracking_ids),
            ListItem.external_id.isnot(None)
        ).all() if tracking_ids else []

        eps_by_list = defaultdict(list)
        all_ep_eids = set()
        all_lep_ids = []
        all_lep_match = set()
        for row in all_list_eps:
            eps_by_list[row.list_id].append(row)
            if row.external_id:
                all_ep_eids.add(row.external_id)
                all_lep_match.add(row.external_id)
                all_lep_match.add(row.external_id.replace('cv_issue_', '').replace('tvm-ep-', ''))
            if row.id:
                all_lep_ids.append(row.id)

        # Batched ConsumptionHistory (count + max consumed_at) across all episode external_ids
        ep_c_dict = {}
        ep_max_ch_dict = {}
        if all_ep_eids:
            ep_eids_list = list(all_ep_eids)
            chunk_size = 500
            for idx in range(0, len(ep_eids_list), chunk_size):
                chunk = ep_eids_list[idx:idx + chunk_size]
                ep_c_rows = db.query(
                    ConsumptionHistory.external_id,
                    func.count(ConsumptionHistory.id),
                    func.max(ConsumptionHistory.consumed_at)
                ).filter(
                    ConsumptionHistory.user_id == target_user_id,
                    ConsumptionHistory.external_id.in_(chunk)
                ).group_by(ConsumptionHistory.external_id).all()
                for eid, cnt, max_dt in ep_c_rows:
                    ep_c_dict[eid] = cnt
                    ep_max_ch_dict[eid] = max_dt

        # Batched ItemProgress across all tracked episodes for this user
        prog_item_ids = set()
        prog_ext_ids = set()
        prog_completed_at_by_item_id = {}
        prog_completed_at_by_ext_id = {}
        if all_lep_ids or all_lep_match:
            all_prog_recs = db.query(
                ItemProgress.list_item_id,
                ItemProgress.external_id,
                ItemProgress.completed_at
            ).filter(
                ItemProgress.user_id == target_user_id,
                ItemProgress.is_completed == True
            ).all()
            for p_lid, p_eid, p_dt in all_prog_recs:
                if p_lid is not None:
                    prog_item_ids.add(p_lid)
                    if p_dt:
                        prev_dt = prog_completed_at_by_item_id.get(p_lid)
                        if prev_dt is None or p_dt > prev_dt:
                            prog_completed_at_by_item_id[p_lid] = p_dt
                if p_eid:
                    prog_ext_ids.add(p_eid)
                    if p_dt:
                        prev_dt = prog_completed_at_by_ext_id.get(p_eid)
                        if prev_dt is None or p_dt > prev_dt:
                            prog_completed_at_by_ext_id[p_eid] = p_dt

        for s_it in series_items:
            list_eps = eps_by_list.get(s_it.tracking_list_id, [])
            ep_eids = [le.external_id for le in list_eps if le.external_id]
            if ep_eids:
                is_done = s_it.status in (UserLibraryStatusEnum.READ, UserLibraryStatusEnum.COMPLETED) or s_it.completed_at is not None
                if is_done:
                    min_c = min(ep_c_dict.get(eid, 0) for eid in ep_eids) if ep_eids else 1
                    series_times_map[s_it.external_id] = max(min_c, 1)
                else:
                    series_times_map[s_it.external_id] = 0

                c_titles = []
                prog_dates = []
                for le in list_eps:
                    clean_cv = le.external_id.replace('cv_issue_', '') if le.external_id else None
                    is_ep_done = (
                        le.id in prog_item_ids
                        or le.external_id in prog_ext_ids
                        or (clean_cv is not None and clean_cv in prog_ext_ids)
                    )
                    if is_ep_done:
                        if le.title:
                            c_titles.append(le.title)
                        dt_val = (
                            prog_completed_at_by_item_id.get(le.id)
                            or prog_completed_at_by_ext_id.get(le.external_id)
                            or (prog_completed_at_by_ext_id.get(clean_cv) if clean_cv else None)
                        )
                        if dt_val:
                            prog_dates.append(dt_val)

                series_completed_eps_count_map[s_it.id] = len(c_titles)
                if c_titles:
                    if s_it.item_type == "comic":
                        def parse_issue_num(t):
                            m = re.search(r'#(\d+(\.\d+)?)', t)
                            return float(m.group(1)) if m else -1.0
                        sorted_c_titles = sorted(c_titles, key=parse_issue_num)
                        best_from_list = sorted_c_titles[-1]
                        if parse_issue_num(best_from_list) >= parse_issue_num(s_it.last_seen_episode or ""):
                            s_it.last_seen_episode = best_from_list
                    else:
                        ep_tups = []
                        for t_str in c_titles:
                            m_ep = re.search(r'S(\d+)E(\d+)', t_str, re.IGNORECASE)
                            if m_ep:
                                ep_tups.append((int(m_ep.group(1)), int(m_ep.group(2)), t_str))
                        if ep_tups:
                            ep_tups.sort(key=lambda x: (x[0], x[1]))
                            best_s, best_e, best_title = ep_tups[-1]
                            m_cur = re.search(r'S(\d+)E(\d+)', s_it.last_seen_episode or "", re.IGNORECASE)
                            if not m_cur or (best_s, best_e) >= (int(m_cur.group(1)), int(m_cur.group(2))):
                                s_it.last_seen_episode = best_title
                        else:
                            s_it.last_seen_episode = c_titles[-1]
                else:
                    s_it.last_seen_episode = None

                # Self-heal legacy items stuck in plan_to_watch / plan_to_read despite having completed episodes/issues
                if len(c_titles) > 0:
                    if s_it.item_type in ("series", "anime") and s_it.status == UserLibraryStatusEnum.PLAN_TO_WATCH:
                        s_it.status = UserLibraryStatusEnum.WATCHING
                        has_repaired = True
                    elif s_it.item_type == "comic" and s_it.status == UserLibraryStatusEnum.PLAN_TO_READ:
                        s_it.status = UserLibraryStatusEnum.READING
                        has_repaired = True

                # Self-heal series/comic completion date from actual episode progress records
                max_prog_date = max(prog_dates) if prog_dates else None
                ch_dates = [ep_max_ch_dict[eid] for eid in ep_eids if ep_max_ch_dict.get(eid)]
                max_ch = max(ch_dates) if ch_dates else None
                max_ep_date = max_prog_date or max_ch
                if s_it.status in (UserLibraryStatusEnum.READ, UserLibraryStatusEnum.COMPLETED) and max_ep_date:
                    if s_it.completed_at is None or s_it.completed_at > max_ep_date:
                        s_it.completed_at = max_ep_date
                        has_repaired = True

                if s_it.last_seen_episode:
                    matched_eid = None
                    if s_it.item_type == "comic":
                        issue_m = re.search(r'#(\d+)', s_it.last_seen_episode)
                        for le in list_eps:
                            if issue_m and re.search(r'#' + issue_m.group(1) + r'\b', le.title or ''):
                                matched_eid = le.external_id
                                break
                            elif le.title == s_it.last_seen_episode:
                                matched_eid = le.external_id
                                break
                    else:
                        m_last = re.search(r'S(\d+)E(\d+)', s_it.last_seen_episode, re.IGNORECASE)
                        for le in list_eps:
                            if m_last and re.search(r'S0?' + str(int(m_last.group(1))) + r'E0?' + str(int(m_last.group(2))) + r'\b', le.title or '', re.IGNORECASE):
                                matched_eid = le.external_id
                                break
                            elif le.title == s_it.last_seen_episode:
                                matched_eid = le.external_id
                                break

                    if matched_eid:
                        series_last_ep_count_map[s_it.id] = max(ep_c_dict.get(matched_eid, 1), 1)

    res = []
    for it in items:
        # Self-heal standalone items (movie, game, book) from ConsumptionHistory
        if it.item_type not in ("series", "anime", "comic") and not it.tracking_list_id:
            max_c_dt = max_consumed_map.get(it.external_id)
            if it.status in (UserLibraryStatusEnum.COMPLETED, UserLibraryStatusEnum.READ):
                if max_c_dt and (it.completed_at is None or it.completed_at > max_c_dt):
                    it.completed_at = max_c_dt
                    has_repaired = True

        # Pydantic will convert from attributes/dict
        c_val = counts_map.get(it.external_id, 0)
        if it.item_type in ("series", "anime", "comic") and it.tracking_list_id:
            times_c = series_times_map.get(it.external_id, 1 if (it.completed_at or it.status in (UserLibraryStatusEnum.READ, UserLibraryStatusEnum.COMPLETED)) else 0)
            times_hundred = 0
            times_standard = times_c
        else:
            raw_hundred = hundred_counts_map.get(it.external_id, 0)
            if c_val == 0 and it.completed_at:
                times_c = 1
                times_hundred = 1 if it.is_hundred_percent else 0
                times_standard = 0 if it.is_hundred_percent else 1
            else:
                times_c = max(c_val, 1 if it.completed_at else 0)
                times_hundred = raw_hundred
                times_standard = max(times_c - times_hundred, 0)

        last_ep_cnt = series_last_ep_count_map.get(it.id, 1) if it.item_type in ("series", "anime", "comic") else 1

        display_title = it.title
        display_last_seen = it.last_seen_episode
        if it.item_type == "series" and it.external_id and it.external_id.startswith("tvm_"):
            try:
                sid_str = it.external_id.replace("tvm_", "").replace("tvm-", "")
                if sid_str.isdigit():
                    # Never block GET /library/ with external TVMaze HTTP calls; use in-memory cache only
                    loc_title = TVMazeService.get_localized_title(int(sid_str), it.title, lang=client_lang, country_code=client_country, cache_only=True)
                    display_title = loc_title
                    if display_last_seen and it.title and loc_title != it.title:
                        # Replace parent series name in last_seen_episode format
                        if display_last_seen.startswith(it.title):
                            display_last_seen = loc_title + display_last_seen[len(it.title):]
            except Exception:
                pass

        it_dict = {
            "id": it.id,
            "user_id": it.user_id,
            "item_type": it.item_type.value if hasattr(it.item_type, 'value') else it.item_type,
            "external_id": it.external_id,
            "imdb_id": it.imdb_id,
            "title": display_title,
            "image_url": it.image_url,
            "status": it.status,
            "is_favorite": it.is_favorite,
            "favorited_at": it.favorited_at,
            "favorite_order": it.favorite_order if it.favorite_order is not None else 0,
            "is_hundred_percent": it.is_hundred_percent,
            "completed_at": it.completed_at,
            "updated_at": it.updated_at,
            "last_seen_episode": display_last_seen,
            "custom_badge": it.custom_badge,
            "pages_read": it.pages_read or 0,
            "total_pages": it.total_pages,
            "release_date": it.release_date,
            "tracking_list_id": it.tracking_list_id if (target_user_id == current_user.id) else None,
            "times_completed": times_c,
            "times_completed_standard": times_standard,
            "times_completed_hundred": times_hundred,
            "last_seen_episode_count": last_ep_cnt,
            "completed_episodes_count": series_completed_eps_count_map.get(it.id, it.pages_read or 0),
            "rating": ratings_map.get((it.item_type.value if hasattr(it.item_type, 'value') else str(it.item_type).lower(), str(it.external_id)), ratings_map.get(str(it.external_id)))
        }
        res.append(it_dict)

    # Fast synchronous repair for legacy 'from_guide' items (unit works + already-completed works)
    has_from_guide_episodic = False
    now_repair_dt = datetime.now(timezone.utc)
    for idx, it in enumerate(items):
        if it.custom_badge == "from_guide":
            it_t = it.item_type.value if hasattr(it.item_type, "value") else str(it.item_type).lower()
            if it_t in ("movie", "game"):
                it.custom_badge = None
                if it.status not in (UserLibraryStatusEnum.COMPLETED, UserLibraryStatusEnum.READ, UserLibraryStatusEnum.DROPPED):
                    it.status = UserLibraryStatusEnum.COMPLETED
                    it.completed_at = it.completed_at or it.updated_at or now_repair_dt
                if idx < len(res):
                    res[idx]["custom_badge"] = None
                    res[idx]["status"] = it.status
                    res[idx]["completed_at"] = it.completed_at
                has_repaired = True
            elif it_t in ("book", "manga"):
                # Keep from_guide books/mangas in READING status as from_guide (no '+'), only clear when completed/read
                if it.status in (UserLibraryStatusEnum.COMPLETED, UserLibraryStatusEnum.READ):
                    it.custom_badge = None
                    if idx < len(res):
                        res[idx]["custom_badge"] = None
                    has_repaired = True
            elif it_t in ("series", "anime", "comic"):
                if it.status in (UserLibraryStatusEnum.COMPLETED, UserLibraryStatusEnum.READ):
                    it.custom_badge = None
                    if idx < len(res):
                        res[idx]["custom_badge"] = None
                    has_repaired = True
                else:
                    has_from_guide_episodic = True

    if has_from_guide_episodic:
        now_ts = time.time()
        last_ts = _LAST_GUIDE_RECONCILE.get(target_user_id, 0.0)
        if now_ts - last_ts >= 300.0:
            _LAST_GUIDE_RECONCILE[target_user_id] = now_ts
            background_tasks.add_task(_reconcile_from_guide_items, target_user_id)

    # Self-heal dangling tracking_list_id references whose ReadingList row no longer exists
    t_list_ids = {it.tracking_list_id for it in items if getattr(it, "tracking_list_id", None)}
    if t_list_ids:
        existing_list_ids = {
            r[0] for r in db.query(ReadingList.id).filter(ReadingList.id.in_(list(t_list_ids))).all()
        }
        for idx, it in enumerate(items):
            tlid = getattr(it, "tracking_list_id", None)
            if tlid and tlid not in existing_list_ids:
                it.tracking_list_id = None
                if idx < len(res):
                    res[idx]["tracking_list_id"] = None
                has_repaired = True

    if has_repaired:
        try:
            db.commit()
        except Exception:
            db.rollback()

    return res

def reorder_favorites_after_delete(db: Session, user_id: int, deleted_order: int, item_type: Any):
    """Shift down favorite_order for remaining favorites of the user after one is removed"""
    db.query(UserLibraryItem).filter(
        UserLibraryItem.user_id == user_id,
        UserLibraryItem.item_type == item_type,
        UserLibraryItem.is_favorite == True,
        UserLibraryItem.favorite_order > deleted_order
    ).update(
        {UserLibraryItem.favorite_order: UserLibraryItem.favorite_order - 1},
        synchronize_session=False
    )

class UserItemNoteUpdate(BaseModel):
    item_type: str
    external_id: str
    content: str = ""


@router.get("/note")
def get_user_item_note(
    item_type: str = Query(...),
    external_id: str = Query(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    note = (
        db.query(UserItemNote)
        .filter(
            UserItemNote.user_id == current_user.id,
            UserItemNote.item_type == item_type.strip().lower(),
            UserItemNote.external_id == external_id.strip(),
        )
        .first()
    )
    return {
        "content": note.content if note else "",
        "updated_at": note.updated_at.isoformat() if note and note.updated_at else None,
    }


@router.put("/note")
def upsert_user_item_note(
    body: UserItemNoteUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    is_premium = bool(
        current_user.is_admin
        or current_user.is_vip
        or current_user.is_pro
        or getattr(current_user, "has_active_subscription", False)
    )
    if not is_premium:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Pathd Premium is required to save private notes",
        )

    content = (body.content or "")
    if len(content) > 2000:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Note content cannot exceed 2000 characters",
        )

    norm_type = body.item_type.strip().lower()
    norm_ext_id = body.external_id.strip()

    note = (
        db.query(UserItemNote)
        .filter(
            UserItemNote.user_id == current_user.id,
            UserItemNote.item_type == norm_type,
            UserItemNote.external_id == norm_ext_id,
        )
        .first()
    )

    if content.strip() == "":
        if note:
            db.delete(note)
            db.commit()
        return {"content": "", "updated_at": None}

    if note:
        note.content = content
        note.updated_at = datetime.now(timezone.utc)
    else:
        note = UserItemNote(
            user_id=current_user.id,
            item_type=norm_type,
            external_id=norm_ext_id,
            content=content,
        )
        db.add(note)

    db.commit()
    db.refresh(note)
    return {
        "content": note.content,
        "updated_at": note.updated_at.isoformat() if note.updated_at else None,
    }


@router.put("/favorites/reorder")
def reorder_favorites(
    req: ReorderFavoritesRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    items = db.query(UserLibraryItem).filter(
        UserLibraryItem.user_id == current_user.id,
        UserLibraryItem.id.in_(req.item_ids)
    ).all()
    item_map = {it.id: it for it in items}
    for idx, item_id in enumerate(req.item_ids):
        if item_id in item_map:
            item_map[item_id].favorite_order = idx
    db.commit()
    return {"status": "success", "reordered_count": len(req.item_ids)}

@router.put("/{library_item_id}", response_model=LibraryItemResponse)
def update_library_item(
    library_item_id: int,
    item_in: LibraryItemUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    lib_item = db.query(UserLibraryItem).filter(
        UserLibraryItem.id == library_item_id,
        UserLibraryItem.user_id == current_user.id
    ).first()
    
    if not lib_item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Library item not found"
        )

    if lib_item.item_type == "app" and item_in.is_favorite:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Pathd cannot be added to favorites"
        )
        
    if item_in.status is not None:
        validate_media_status(lib_item.item_type, item_in.status)
        old_status = lib_item.status
        status_changed = (old_status != item_in.status)
        lib_item.status = item_in.status
        
        # Ensure tracking list exists for series, anime, comic
        t_str = lib_item.item_type.value if hasattr(lib_item.item_type, "value") else str(lib_item.item_type)
        if t_str in ("series", "anime", "comic") and not lib_item.tracking_list_id:
            private_list = ReadingList(
                creator_id=current_user.id,
                title=f"Tracker: {lib_item.title}",
                description=f"Auto-generated tracking for '{lib_item.title}'",
                visibility=VisibilityEnum.PRIVATE
            )
            db.add(private_list)
            db.commit()
            db.refresh(private_list)
            lib_item.tracking_list_id = private_list.id
        
        # Set completed_at date
        if item_in.status in (UserLibraryStatusEnum.COMPLETED, UserLibraryStatusEnum.READ):
            now_dt = datetime.now(timezone.utc)
            t_str = lib_item.item_type.value if hasattr(lib_item.item_type, "value") else str(lib_item.item_type)
            if t_str in ("series", "anime", "comic") and lib_item.tracking_list_id:
                from app.models.list_item import ListItem
                from app.models.item_progress import ItemProgress
                from app.models.consumption import ConsumptionHistory
                lep_ids = [it.id for it in db.query(ListItem.id).filter(ListItem.list_id == lib_item.tracking_list_id).all()]
                max_prog_date = db.query(func.max(ItemProgress.completed_at)).filter(
                    ItemProgress.user_id == current_user.id,
                    ItemProgress.is_completed == True,
                    ItemProgress.list_item_id.in_(lep_ids)
                ).scalar() if lep_ids else None
                
                max_ch_date = db.query(func.max(ConsumptionHistory.consumed_at)).filter(
                    ConsumptionHistory.user_id == current_user.id,
                    ConsumptionHistory.list_item_id.in_(lep_ids)
                ).scalar() if lep_ids else None
                
                real_dt = max_prog_date or max_ch_date or lib_item.completed_at or now_dt
                lib_item.completed_at = real_dt
            else:
                from app.models.consumption import ConsumptionHistory
                latest_c = db.query(ConsumptionHistory).filter(
                    ConsumptionHistory.user_id == current_user.id,
                    ConsumptionHistory.external_id == lib_item.external_id
                ).order_by(ConsumptionHistory.consumed_at.desc()).first()
                if lib_item.completed_at and old_status in (UserLibraryStatusEnum.COMPLETED, UserLibraryStatusEnum.READ):
                    # Keep existing completed_at date
                    pass
                elif latest_c and latest_c.consumed_at:
                    lib_item.completed_at = latest_c.consumed_at
                elif not lib_item.completed_at:
                    lib_item.completed_at = now_dt
            
            # For movies, books, games: record consumption history on manual complete
            # For series/anime/comic: individual episodes/issues already record their own consumption history.
            # Only record series consumption history if all aired episodes are genuinely completed
            if lib_item.item_type not in ("series", "anime", "comic") and not lib_item.tracking_list_id:
                from app.models.consumption import ConsumptionHistory
                is_user_pro = bool(current_user.is_pro or current_user.is_vip or current_user.is_admin)
                existing_count = db.query(ConsumptionHistory).filter(
                    ConsumptionHistory.user_id == current_user.id,
                    ConsumptionHistory.external_id == lib_item.external_id
                ).count()
                
                # Check if this consumption was already recorded in the last 60 seconds
                latest_c = db.query(ConsumptionHistory).filter(
                    ConsumptionHistory.user_id == current_user.id,
                    ConsumptionHistory.external_id == lib_item.external_id
                ).order_by(ConsumptionHistory.consumed_at.desc()).first()
                
                should_record = True
                if latest_c and latest_c.consumed_at:
                    diff_seconds = (now_dt - latest_c.consumed_at.replace(tzinfo=timezone.utc) if latest_c.consumed_at.tzinfo is None else (now_dt - latest_c.consumed_at)).total_seconds()
                    if diff_seconds < 60:
                        should_record = False
                        
                if should_record and status_changed and existing_count == 0:
                    if not is_user_pro and existing_count >= 2:
                        pass
                    else:
                        ch = ConsumptionHistory(
                            user_id=current_user.id,
                            item_type=lib_item.item_type.value if hasattr(lib_item.item_type, 'value') else lib_item.item_type,
                            external_id=lib_item.external_id,
                            consumed_at=now_dt,
                            is_hundred_percent=bool(item_in.is_hundred_percent if item_in.is_hundred_percent is not None else lib_item.is_hundred_percent)
                        )
                        db.add(ch)
        else:
            lib_item.completed_at = None
            if item_in.is_hundred_percent is None:
                lib_item.is_hundred_percent = False
            if item_in.status in (UserLibraryStatusEnum.PLAN_TO_WATCH, UserLibraryStatusEnum.PLAN_TO_READ):
                lib_item.last_seen_episode = None
            
        if status_changed:
            lib_item.updated_at = datetime.now(timezone.utc)
        
        # Record activity log with structured metadata ONLY if status changed
        if status_changed:
            from app.services.activity_service import ActivityService
            t_str = lib_item.item_type.value if hasattr(lib_item.item_type, 'value') else str(lib_item.item_type)
            stat_str = item_in.status.value if hasattr(item_in.status, "value") else str(item_in.status)

            if item_in.is_undo:
                if lib_item.external_id:
                    ActivityService.delete_recent_activity(
                        db=db,
                        user_id=current_user.id,
                        activity_types=["item_status_changed", "item_completed"],
                        external_id=lib_item.external_id,
                        within_seconds=120,
                    )
            else:
                # If transitioning OUT of completed/read, soft-hide previous completion activity (preserves comments/likes & original date on re-complete)
                if old_status in (UserLibraryStatusEnum.COMPLETED, UserLibraryStatusEnum.READ) and item_in.status not in (UserLibraryStatusEnum.COMPLETED, UserLibraryStatusEnum.READ):
                    if lib_item.external_id:
                        ActivityService.hide_activity(db=db, user_id=current_user.id, activity_types=["item_status_changed", "item_completed"], external_id=lib_item.external_id)

                act_meta = {
                    "status": stat_str,
                    "is_hundred_percent": bool(item_in.is_hundred_percent if item_in.is_hundred_percent is not None else lib_item.is_hundred_percent),
                    "pages_read": lib_item.pages_read or 0,
                    "total_pages": lib_item.total_pages or 0,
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
                    image_url=lib_item.image_url,
                    details=stat_str,
                    metadata=act_meta
                )

    if item_in.is_hundred_percent is not None:
        lib_item.is_hundred_percent = item_in.is_hundred_percent
        from app.models.consumption import ConsumptionHistory
        latest_ch = db.query(ConsumptionHistory).filter(
            ConsumptionHistory.user_id == current_user.id,
            ConsumptionHistory.external_id == lib_item.external_id
        ).order_by(ConsumptionHistory.consumed_at.desc()).first()
        if latest_ch:
            latest_ch.is_hundred_percent = bool(item_in.is_hundred_percent)
        elif lib_item.completed_at:
            ch_init = ConsumptionHistory(
                user_id=current_user.id,
                item_type=lib_item.item_type.value if hasattr(lib_item.item_type, 'value') else lib_item.item_type,
                external_id=lib_item.external_id,
                consumed_at=lib_item.completed_at,
                is_hundred_percent=bool(item_in.is_hundred_percent)
            )
            db.add(ch_init)
        
    if item_in.is_favorite is not None:
        if item_in.is_favorite and not lib_item.is_favorite:
            # Cannot favorite unconsumed items (plan_to_watch, plan_to_read, plan_to_play)
            if lib_item.status in (UserLibraryStatusEnum.PLAN_TO_WATCH, UserLibraryStatusEnum.PLAN_TO_READ, UserLibraryStatusEnum.PLAN_TO_PLAY):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Solo puedes agregar a favoritos obras que hayas empezado a consumir o completado."
                )

            # Check limits per category: 10 if category is covered by active plan (Streaming/Reading/Premium), 3 for Free
            from app.api.v1.users import is_category_in_plan
            has_multi_favs = is_category_in_plan(current_user, lib_item.item_type)
            max_favs = 10 if has_multi_favs else 3
            existing_favs = db.query(UserLibraryItem).filter(
                UserLibraryItem.user_id == current_user.id,
                UserLibraryItem.item_type == lib_item.item_type,
                UserLibraryItem.is_favorite == True,
                UserLibraryItem.id != lib_item.id
            ).order_by(UserLibraryItem.updated_at.desc()).all()

            if len(existing_favs) >= max_favs:
                category_name = str(lib_item.item_type).capitalize()
                tier_label = "Premium" if has_multi_favs else "Free"
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"{tier_label} limit reached: Maximum {max_favs} favorites allowed for {category_name}."
                )
                    
        was_favorite = bool(lib_item.is_favorite)
        lib_item.is_favorite = item_in.is_favorite
        from app.services.activity_service import ActivityService
        t_str = lib_item.item_type.value if hasattr(lib_item.item_type, 'value') else str(lib_item.item_type)

        if item_in.is_favorite:
            if not was_favorite:
                lib_item.favorited_at = datetime.now(timezone.utc)
                lib_item.favorite_order = 0
                # Shift existing favorites so the new favorite is at index 0
                db.query(UserLibraryItem).filter(
                    UserLibraryItem.user_id == current_user.id,
                    UserLibraryItem.is_favorite == True,
                    UserLibraryItem.id != lib_item.id
                ).update({UserLibraryItem.favorite_order: UserLibraryItem.favorite_order + 1}, synchronize_session=False)

                # Record activity log
                ActivityService.record_activity(
                    db=db,
                    user_id=current_user.id,
                    activity_type="item_favorited",
                    item_title=lib_item.title,
                    item_type=t_str,
                    external_id=lib_item.external_id,
                    image_url=lib_item.image_url,
                    details="favorited",
                    metadata={"item_type": t_str}
                )
        else:
            if was_favorite:
                lib_item.favorited_at = None
                # Reversible cleanup when unfavorited
                ActivityService.delete_activity(
                    db=db,
                    user_id=current_user.id,
                    activity_type="item_favorited",
                    external_id=lib_item.external_id
                )

    if item_in.custom_badge is not None:
        lib_item.custom_badge = item_in.custom_badge
    elif item_in.status is not None and lib_item.custom_badge == "from_guide":
        lib_item.custom_badge = None
    if item_in.release_date is not None:
        lib_item.release_date = item_in.release_date
    if item_in.pages_read is not None:
        lib_item.pages_read = item_in.pages_read
    if item_in.total_pages is not None:
        lib_item.total_pages = item_in.total_pages
        lib_item.updated_at = datetime.now(timezone.utc)
    if item_in.image_url is not None:
        lib_item.image_url = item_in.image_url
    if item_in.external_id is not None:
        if item_in.external_id != lib_item.external_id:
            old_eid = lib_item.external_id
            new_eid = item_in.external_id
            lib_item.external_id = new_eid

            # Migrate user's reviews, consumption history, and activity logs to new external_id
            from app.models.review import MediaReview
            from app.models.consumption import ConsumptionHistory
            from app.models.activity import UserActivityLog

            db.query(MediaReview).filter(
                MediaReview.user_id == current_user.id,
                MediaReview.external_id == old_eid
            ).update({MediaReview.external_id: new_eid}, synchronize_session=False)

            db.query(ConsumptionHistory).filter(
                ConsumptionHistory.user_id == current_user.id,
                ConsumptionHistory.external_id == old_eid
            ).update({ConsumptionHistory.external_id: new_eid}, synchronize_session=False)

            db.query(UserActivityLog).filter(
                UserActivityLog.user_id == current_user.id,
                UserActivityLog.external_id == old_eid
            ).update({UserActivityLog.external_id: new_eid}, synchronize_session=False)
        else:
            lib_item.external_id = item_in.external_id
    if item_in.imdb_id is not None:
        lib_item.imdb_id = item_in.imdb_id
    
    pages_val = item_in.pages_read if item_in.pages_read is not None else (lib_item.pages_read or 0)
    if pages_val > 0 and lib_item.status not in (UserLibraryStatusEnum.READ, UserLibraryStatusEnum.COMPLETED, UserLibraryStatusEnum.ENDLESS, UserLibraryStatusEnum.DROPPED, UserLibraryStatusEnum.WATCHING, UserLibraryStatusEnum.PLAYING, UserLibraryStatusEnum.READING):
        if lib_item.item_type == "game":
            lib_item.status = UserLibraryStatusEnum.PLAYING
        elif lib_item.item_type in ("movie", "series", "anime"):
            lib_item.status = UserLibraryStatusEnum.WATCHING
        else:
            lib_item.status = UserLibraryStatusEnum.READING

        from app.services.activity_service import ActivityService
        t_str = lib_item.item_type.value if hasattr(lib_item.item_type, 'value') else str(lib_item.item_type)
        stat_str = lib_item.status.value if hasattr(lib_item.status, "value") else str(lib_item.status)

        act_meta = {
            "status": stat_str,
            "is_hundred_percent": bool(lib_item.is_hundred_percent),
            "pages_read": lib_item.pages_read or 0,
            "total_pages": lib_item.total_pages or 0,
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
            image_url=lib_item.image_url,
            details=stat_str,
            metadata=act_meta
        )

    db.commit()
    db.refresh(lib_item)
    try:
        from app.services.stats_metadata import ensure_metadata_cached_async
        ensure_metadata_cached_async(
            db,
            lib_item.item_type.value if hasattr(lib_item.item_type, "value") else lib_item.item_type,
            lib_item.external_id,
        )
    except Exception:
        pass
    return lib_item

@router.delete("/{library_item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_from_library(
    library_item_id: int,
    delete_history: Optional[bool] = Query(False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    from app.models.consumption import ConsumptionHistory
    from app.models.item_progress import ItemProgress
    from app.models.review import MediaReview

    lib_item = db.query(UserLibraryItem).filter(
        UserLibraryItem.id == library_item_id,
        UserLibraryItem.user_id == current_user.id
    ).first()
    
    if not lib_item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Library item not found"
        )
        
    ext_id = lib_item.external_id
    item_type = lib_item.item_type
    tracking_list_id = lib_item.tracking_list_id

    # If this item was linked to a private tracking list, detach it so cascade / delete doesn't fail
    if tracking_list_id:
        lib_item.tracking_list_id = None
        db.flush()

    # If it was a favorite, handle reordering
    if lib_item.is_favorite and lib_item.favorite_order is not None:
        reorder_favorites_after_delete(
            db=db,
            user_id=current_user.id,
            deleted_order=lib_item.favorite_order,
            item_type=item_type
        )

    # Clean up activities for this library item (soft-hide so comments/likes & original date are preserved if re-completed)
    from app.services.activity_service import ActivityService
    if ext_id:
        ActivityService.hide_activity(
            db=db,
            user_id=current_user.id,
            external_id=ext_id
        )
    if tracking_list_id:
        ActivityService.hide_activity(
            db=db,
            user_id=current_user.id,
            list_id=tracking_list_id
        )

    # If delete_history is requested, completely wipe progress, consumption history, and reviews
    if delete_history:
        ext_ids_to_wipe = set()
        item_ids_to_wipe = set()

        if ext_id:
            ext_ids_to_wipe.add(ext_id)
            clean_ext = str(ext_id).replace("metron_series_", "").replace("metron_issue_", "").replace("cv_vol_", "").replace("cv_issue_", "").replace("tvm-ep-", "").replace("tvm_", "").replace("4050-", "").replace("4000-", "")
            if clean_ext:
                ext_ids_to_wipe.add(clean_ext)
                ext_ids_to_wipe.add(f"metron_series_{clean_ext}")
                ext_ids_to_wipe.add(f"cv_vol_{clean_ext}")
                ext_ids_to_wipe.add(f"4050-{clean_ext}")
                ext_ids_to_wipe.add(f"tvm_{clean_ext}")

        # If it was a comic volume, fetch all issues to wipe their history & progress
        if item_type == "comic" or (ext_id and ("cv_vol_" in str(ext_id) or "metron_series_" in str(ext_id) or "4050-" in str(ext_id))):
            try:
                from app.services.metron import MetronService
                cv_issues = MetronService.get_comic_volume_issues(ext_id)
                if cv_issues:
                    for iss in cv_issues:
                        i_id = iss.get("id")
                        if i_id:
                            str_id = str(i_id).replace("cv_issue_", "").replace("metron_issue_", "").replace("4000-", "")
                            ext_ids_to_wipe.add(f"metron_issue_{str_id}")
                            ext_ids_to_wipe.add(f"cv_issue_{str_id}")
                            ext_ids_to_wipe.add(f"cv_issue_metron_issue_{str_id}")
                            ext_ids_to_wipe.add(f"4000-{str_id}")
                            ext_ids_to_wipe.add(str_id)
                        if iss.get("external_id"):
                            ext_ids_to_wipe.add(str(iss.get("external_id")))
            except Exception as e:
                print(f"Error fetching comic issues to wipe history: {e}")

        # If it was a series/anime, fetch all episodes to wipe their history & progress
        elif item_type in ["series", "anime"] or (ext_id and ("tvm" in str(ext_id))):
            try:
                from app.services.tvmaze import TVMazeService
                tvm_eps = TVMazeService.get_all_episodes(ext_id)
                if tvm_eps:
                    for ep in tvm_eps:
                        e_id = ep.get("id")
                        if e_id:
                            str_id = str(e_id).replace("tvm-ep-", "")
                            ext_ids_to_wipe.add(f"tvm-ep-{str_id}")
                            ext_ids_to_wipe.add(str_id)
                        if ep.get("external_id"):
                            ext_ids_to_wipe.add(str(ep.get("external_id")))
            except Exception as e:
                print(f"Error fetching series episodes to wipe history: {e}")

        # If it was linked to a private tracking list, collect all its items
        if tracking_list_id:
            list_items = db.query(ListItem).filter(ListItem.list_id == tracking_list_id).all()
            for it in list_items:
                item_ids_to_wipe.add(it.id)
                if it.external_id:
                    ext_ids_to_wipe.add(it.external_id)
                    clean_it = str(it.external_id).replace("cv_issue_", "").replace("tvm-ep-", "")
                    ext_ids_to_wipe.add(clean_it)
                    if it.external_id.startswith("cv_issue_"):
                        ext_ids_to_wipe.add(f"4000-{clean_it}")
                    elif it.external_id.startswith("tvm-ep-"):
                        ext_ids_to_wipe.add(f"tvm-ep-{clean_it}")

        # Wipe ItemProgress, ConsumptionHistory, and MediaReview
        if ext_ids_to_wipe:
            ext_list = list(ext_ids_to_wipe)
            # Also find any guide ListItem rows matching these external_ids so per-guide progress is unmarked too
            matching_guide_item_ids = [
                r[0] for r in db.query(ListItem.id).filter(
                    ListItem.external_id.in_(ext_list)
                ).all()
            ]
            item_ids_to_wipe.update(matching_guide_item_ids)
            if item_type == "comic" and lib_item.title:
                title_clean = lib_item.title.strip()
                if title_clean:
                    title_guide_ids = [
                        r[0] for r in db.query(ListItem.id).filter(
                            ListItem.item_type == ItemTypeEnum.COMIC,
                            ListItem.title.ilike(f"{title_clean}%")
                        ).all()
                    ]
                    item_ids_to_wipe.update(title_guide_ids)
            db.query(ItemProgress).filter(
                ItemProgress.user_id == current_user.id,
                ItemProgress.external_id.in_(ext_list)
            ).delete(synchronize_session=False)
            db.query(ConsumptionHistory).filter(
                ConsumptionHistory.user_id == current_user.id,
                ConsumptionHistory.external_id.in_(ext_list)
            ).delete(synchronize_session=False)
            # Wipe official root reviews with ratings, preserving community comments
            reviews_to_wipe = db.query(MediaReview).filter(
                MediaReview.user_id == current_user.id,
                MediaReview.external_id.in_(ext_list),
                MediaReview.parent_id.is_(None),
                MediaReview.rating.isnot(None)
            ).all()
            for r_wipe in reviews_to_wipe:
                has_replies = db.query(MediaReview).filter(MediaReview.parent_id == r_wipe.id).count() > 0
                if has_replies:
                    r_wipe.is_deleted = True
                    r_wipe.rating = None
                    r_wipe.content = None
                    r_wipe.media_url = None
                    r_wipe.media_type = None
                else:
                    db.delete(r_wipe)
            # Delete loose episode/issue cards from library if any
            db.query(UserLibraryItem).filter(
                UserLibraryItem.user_id == current_user.id,
                UserLibraryItem.external_id.in_(ext_list),
                UserLibraryItem.id != lib_item.id
            ).delete(synchronize_session=False)

        if item_ids_to_wipe:
            it_list = list(item_ids_to_wipe)
            db.query(ItemProgress).filter(
                ItemProgress.user_id == current_user.id,
                ItemProgress.list_item_id.in_(it_list)
            ).delete(synchronize_session=False)
            db.query(ConsumptionHistory).filter(
                ConsumptionHistory.user_id == current_user.id,
                ConsumptionHistory.list_item_id.in_(it_list)
            ).delete(synchronize_session=False)

    # Only delete the associated tracking list if delete_history is True
    if delete_history and str(item_type).lower() == "manga" and lib_item.external_id:
        from app.models.activity import UserActivityLog
        ch_prefix = f"manga-ch-{lib_item.external_id}-%"
        db.query(ItemProgress).filter(
            ItemProgress.user_id == current_user.id,
            ItemProgress.external_id.like(ch_prefix)
        ).delete(synchronize_session=False)
        db.query(ConsumptionHistory).filter(
            ConsumptionHistory.user_id == current_user.id,
            ConsumptionHistory.external_id.like(ch_prefix)
        ).delete(synchronize_session=False)
        db.query(UserActivityLog).filter(
            UserActivityLog.user_id == current_user.id,
            UserActivityLog.external_id.like(ch_prefix)
        ).delete(synchronize_session=False)

    if delete_history and tracking_list_id:
        private_list = db.query(ReadingList).filter(ReadingList.id == tracking_list_id).first()
        if private_list:
            db.delete(private_list)

    # Also remove any duplicate/alias shadow 'from_guide' library row for the same title & type
    if lib_item.title:
        db.query(UserLibraryItem).filter(
            UserLibraryItem.user_id == current_user.id,
            UserLibraryItem.item_type == item_type,
            UserLibraryItem.custom_badge == "from_guide",
            UserLibraryItem.id != lib_item.id,
            func.lower(UserLibraryItem.title) == lib_item.title.strip().lower()
        ).delete(synchronize_session=False)
            
    db.delete(lib_item)
    db.commit()
    return None

class ReportMediaRequest(BaseModel):
    item_type: str
    external_id: str
    title: Optional[str] = None
    image_url: Optional[str] = None
    reason: str

@router.post("/report-media")
def report_media_item(
    body: ReportMediaRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    from app.models.social import MediaItemReport
    report = MediaItemReport(
        user_id=current_user.id,
        item_type=body.item_type,
        external_id=body.external_id,
        title=body.title,
        image_url=body.image_url,
        reason=body.reason
    )
    db.add(report)
    db.commit()
    return {"success": True, "message": "Report submitted for administrator review."}
