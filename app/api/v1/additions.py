import copy
from typing import Dict, List, Optional, Set, Tuple
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy import func, or_
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.api.deps import get_current_user, get_current_user_optional
from app.api.v1.users import get_effective_plan_tier
from app.models.user import User
from app.models.list import ReadingList, VisibilityEnum
from app.models.list_item import ListItem
from app.models.saved_list import SavedList
from app.models.addition import (
    ListAddition,
    ListAdditionItem,
    UserAdoptedAddition,
    AdditionVote,
    AdditionComment,
    AdditionCommentVote,
    AdditionReport,
    AdditionCommentReport,
)
from app.models.item_progress import ItemProgress
from app.schemas.addition import (
    ListAdditionCreate,
    ListAdditionUpdate,
    ListAdditionResponse,
    ListAdditionItemCreate,
    ListAdditionItemResponse,
    AdditionRateRequest,
    AdditionAdoptRequest,
    AdditionItemProgressUpdate,
    AdditionCommentCreate,
    AdditionCommentResponse,
    AdditionReportCreate,
)

router = APIRouter()


def _is_premium_user(user: Optional[User]) -> bool:
    if not user:
        return False
    return get_effective_plan_tier(user) == "premium"


def _assert_addition_visible(
    db: Session,
    addition: ListAddition,
    current_user: Optional[User],
) -> ReadingList:
    """
    Ensure the parent guide and extension are visible to current_user.
    Private extensions and extensions on private/draft guides are strictly
    accessible only to their creator; everyone else receives 404 to prevent ID probing.
    """
    reading_list = db.query(ReadingList).filter(ReadingList.id == addition.list_id).first()
    if not reading_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extension not found")

    if reading_list.visibility in (VisibilityEnum.PRIVATE, VisibilityEnum.DRAFT):
        if not current_user or reading_list.creator_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extension not found")

    vis = addition.visibility or ("public" if addition.is_shared else "private")
    if vis == "private":
        if not current_user or addition.user_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extension not found")

    return reading_list


def _get_user_active_and_paused_additions(
    db: Session,
    user: Optional[User],
    list_id: int,
) -> Tuple[bool, Set[int], Set[int], Set[int]]:
    """
    Returns (is_following_list, all_adopted_ids, active_ids, paused_by_plan_ids).
    An adoption is active ONLY while the user follows the guide (SavedList) and
    the extension is visible to them (not another user's private extension).
    Free/Pack users can have at most 1 active extension per guide; Premium unlimited.
    """
    if not user:
        return False, set(), set(), set()

    is_following = db.query(SavedList.id).filter(
        SavedList.user_id == user.id,
        SavedList.list_id == list_id,
    ).first() is not None

    rows = (
        db.query(UserAdoptedAddition.addition_id, ListAddition.visibility, ListAddition.user_id)
        .join(ListAddition, ListAddition.id == UserAdoptedAddition.addition_id)
        .filter(
            UserAdoptedAddition.user_id == user.id,
            ListAddition.list_id == list_id,
        )
        .order_by(UserAdoptedAddition.created_at.asc(), UserAdoptedAddition.id.asc())
        .all()
    )

    if not is_following:
        return False, set(), set(), set()

    all_adopted_ids = {r[0] for r in rows}

    eligible_ids = [
        r[0] for r in rows
        if r[1] != "private" or r[2] == user.id
    ]

    if _is_premium_user(user):
        return True, all_adopted_ids, set(eligible_ids), set()

    active_ids = set(eligible_ids[:1])
    paused_ids = set(eligible_ids[1:])
    return True, all_adopted_ids, active_ids, paused_ids


def _count_active_adopters(
    db: Session,
    addition_id: int,
    list_id: int,
    exclude_user_id: Optional[int] = None,
) -> int:
    q = (
        db.query(func.count(UserAdoptedAddition.id))
        .join(
            SavedList,
            (SavedList.user_id == UserAdoptedAddition.user_id)
            & (SavedList.list_id == list_id),
        )
        .filter(UserAdoptedAddition.addition_id == addition_id)
    )
    if exclude_user_id is not None:
        q = q.filter(UserAdoptedAddition.user_id != exclude_user_id)
    return int(q.scalar() or 0)


def _get_item_progress_map(
    db: Session,
    user_id: Optional[int],
    items: List[ListAdditionItem],
) -> Dict[int, Tuple[bool, bool]]:
    """Return {addition_item_id: (is_completed, is_skipped)} merging direct + global external_id progress."""
    if not user_id or not items:
        return {}

    item_ids = [it.id for it in items]
    direct_rows = db.query(
        ItemProgress.addition_item_id,
        ItemProgress.is_completed,
        ItemProgress.is_skipped,
    ).filter(
        ItemProgress.user_id == user_id,
        ItemProgress.addition_item_id.in_(item_ids),
    ).all()

    direct_map: Dict[int, Tuple[bool, bool]] = {
        aid: (bool(comp), bool(skip)) for aid, comp, skip in direct_rows if aid is not None
    }

    ext_pairs = [
        (it.item_type.value if hasattr(it.item_type, "value") else str(it.item_type), it.external_id)
        for it in items
        if it.external_id
    ]
    global_completed: Set[Tuple[str, str]] = set()
    if ext_pairs:
        ext_ids = list({p[1] for p in ext_pairs})
        g_rows = db.query(ItemProgress.item_type, ItemProgress.external_id).filter(
            ItemProgress.user_id == user_id,
            ItemProgress.is_completed == True,
            ItemProgress.external_id.in_(ext_ids),
        ).all()
        for t_val, ext_val in g_rows:
            if t_val and ext_val:
                global_completed.add((str(t_val), str(ext_val)))

    result: Dict[int, Tuple[bool, bool]] = {}
    for it in items:
        if it.id in direct_map:
            comp, skip = direct_map[it.id]
        else:
            comp, skip = False, False
            if it.external_id:
                t_str = it.item_type.value if hasattr(it.item_type, "value") else str(it.item_type)
                if (t_str, str(it.external_id)) in global_completed:
                    comp = True
        result[it.id] = (comp, skip)
    return result


def _remap_patch_item_ids(flow_patches: List[dict], client_to_db: Dict[str, int]) -> List[dict]:
    """Replace client_id references inside flow_patches elements with real integer ListAdditionItem IDs."""
    remapped = copy.deepcopy(flow_patches or [])

    def _remap_items_list(arr):
        if not isinstance(arr, list):
            return
        for entry in arr:
            if isinstance(entry, dict):
                raw_id = entry.get("id")
                cid = entry.get("client_id")
                if cid and str(cid) in client_to_db:
                    entry["id"] = client_to_db[str(cid)]
                    entry.pop("client_id", None)
                elif isinstance(raw_id, str) and raw_id in client_to_db:
                    entry["id"] = client_to_db[raw_id]

    for patch in remapped:
        if not isinstance(patch, dict):
            continue
        el = patch.get("element")
        if not isinstance(el, dict):
            continue
        _remap_items_list(el.get("items"))
        for sub in el.get("subblocks") or []:
            if isinstance(sub, dict):
                _remap_items_list(sub.get("items"))
                _remap_items_list(sub.get("after_items"))
        for blk in el.get("blocks") or []:
            if isinstance(blk, dict):
                _remap_items_list(blk.get("items"))
                for sub in blk.get("subblocks") or []:
                    if isinstance(sub, dict):
                        _remap_items_list(sub.get("items"))
                        _remap_items_list(sub.get("after_items"))
    return remapped


def _serialize_addition(
    db: Session,
    addition: ListAddition,
    current_user: Optional[User],
    all_adopted_ids: Set[int],
    active_ids: Set[int],
    paused_ids: Set[int],
) -> ListAdditionResponse:
    votes = db.query(AdditionVote.user_id, AdditionVote.rating).filter(
        AdditionVote.addition_id == addition.id
    ).all()
    vote_count = len(votes)
    avg_rating = round(sum((r or 5) for _, r in votes) / vote_count, 2) if vote_count > 0 else 0.0
    user_rating = None
    if current_user:
        for uid, r in votes:
            if uid == current_user.id:
                user_rating = int(r or 5)
                break

    adopters_count = _count_active_adopters(db, addition.id, addition.list_id)
    external_active_adopters_count = _count_active_adopters(
        db, addition.id, addition.list_id, exclude_user_id=addition.user_id
    )
    comments_count = int(
        db.query(func.count(AdditionComment.id)).filter(
            AdditionComment.addition_id == addition.id,
            AdditionComment.is_deleted == False,
        ).scalar() or 0
    )

    items = list(addition.items or [])
    prog_map = _get_item_progress_map(db, current_user.id if current_user else None, items)
    consumed_ext_ids: Set[str] = set()
    if current_user and items:
        from app.api.v1.lists import _get_user_consumed_external_ids
        cand_ext_ids = [it.external_id for it in items if it.external_id]
        if cand_ext_ids:
            consumed_ext_ids = _get_user_consumed_external_ids(db, current_user.id, cand_ext_ids)
    item_responses = [
        ListAdditionItemResponse(
            id=it.id,
            addition_id=it.addition_id,
            after_item_id=it.after_item_id,
            item_type=it.item_type,
            external_id=it.external_id,
            title=it.title,
            image_url=it.image_url,
            custom_notes=it.custom_notes,
            section=it.section,
            order_index=it.order_index,
            importance_rank=it.importance_rank,
            metadata_label=it.metadata_label,
            is_completed=prog_map.get(it.id, (False, False))[0],
            is_skipped=prog_map.get(it.id, (False, False))[1],
            already_consumed=bool(it.external_id and it.external_id in consumed_ext_ids),
        )
        for it in items
    ]

    vis = addition.visibility or ("public" if addition.is_shared else "private")
    return ListAdditionResponse(
        id=addition.id,
        list_id=addition.list_id,
        user_id=addition.user_id,
        username=addition.user.username if addition.user else "Unknown",
        user_photo_url=addition.user.photo_url if addition.user else None,
        title=addition.title,
        description=addition.description,
        visibility=vis,
        is_shared=(vis == "public"),
        flow_patches=addition.flow_patches if isinstance(addition.flow_patches, list) else [],
        created_at=addition.created_at,
        updated_at=addition.updated_at,
        vote_count=vote_count,
        average_rating=avg_rating,
        user_rating=user_rating,
        is_voted_by_me=(user_rating is not None),
        adopters_count=adopters_count,
        external_active_adopters_count=external_active_adopters_count,
        comments_count=comments_count,
        is_adopted=(addition.id in all_adopted_ids),
        is_active_for_me=(addition.id in active_ids),
        is_paused_by_plan=(addition.id in paused_ids),
        items=item_responses,
    )


# --- 1. Create / Update / Delete Extensions ---

@router.post("/lists/{list_id}/additions", response_model=ListAdditionResponse, status_code=status.HTTP_201_CREATED)
def create_list_addition(
    list_id: int,
    addition_in: ListAdditionCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    is_premium = _is_premium_user(current_user)

    reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
    if not reading_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Guide not found")

    if reading_list.visibility in (VisibilityEnum.PRIVATE, VisibilityEnum.DRAFT) and reading_list.creator_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cannot create extensions for a private guide you do not own",
        )

    is_following_guide = db.query(SavedList.id).filter(
        SavedList.user_id == current_user.id,
        SavedList.list_id == list_id,
    ).first() is not None
    if not is_following_guide:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You must follow this guide before creating an extension.",
        )

    vis = addition_in.visibility
    if addition_in.is_shared is not None and addition_in.visibility == "public" and not addition_in.is_shared:
        vis = "private"
    if not is_premium:
        # Only Premium users can create private or unlisted extensions; public extensions are free for all users
        vis = "public"

    now_dt = datetime.now(timezone.utc)
    addition = ListAddition(
        list_id=list_id,
        user_id=current_user.id,
        title=addition_in.title.strip(),
        description=addition_in.description.strip() if addition_in.description else None,
        visibility=vis,
        is_shared=(vis == "public"),
        flow_patches=[],
        created_at=now_dt,
        updated_at=now_dt,
    )
    db.add(addition)
    db.flush()

    client_to_db: Dict[str, int] = {}
    for idx, item_in in enumerate(addition_in.items or []):
        new_item = ListAdditionItem(
            addition_id=addition.id,
            after_item_id=item_in.after_item_id,
            order_index=item_in.order_index if item_in.order_index is not None else idx,
            item_type=item_in.item_type,
            external_id=item_in.external_id,
            title=item_in.title.strip(),
            image_url=item_in.image_url,
            custom_notes=item_in.custom_notes,
            section=item_in.section,
            importance_rank=item_in.importance_rank,
            metadata_label=item_in.metadata_label,
        )
        db.add(new_item)
        db.flush()
        if item_in.client_id:
            client_to_db[str(item_in.client_id)] = new_item.id

    addition.flow_patches = _remap_patch_item_ids(addition_in.flow_patches, client_to_db)

    # Auto-adopt for the creator if Premium, or if Free/Pack user has no active extension on this guide yet
    should_auto_adopt = is_premium
    if not should_auto_adopt:
        has_active_ext = (
            db.query(UserAdoptedAddition.id)
            .join(ListAddition, ListAddition.id == UserAdoptedAddition.addition_id)
            .filter(
                UserAdoptedAddition.user_id == current_user.id,
                ListAddition.list_id == list_id,
            )
            .first()
            is not None
        )
        should_auto_adopt = not has_active_ext
    if should_auto_adopt:
        db.add(UserAdoptedAddition(user_id=current_user.id, addition_id=addition.id))
    db.commit()
    db.refresh(addition)

    _, all_adopted, active_ids, paused_ids = _get_user_active_and_paused_additions(db, current_user, list_id)
    return _serialize_addition(db, addition, current_user, all_adopted, active_ids, paused_ids)


@router.put("/additions/{addition_id}", response_model=ListAdditionResponse)
def update_list_addition(
    addition_id: int,
    addition_in: ListAdditionUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    addition = db.query(ListAddition).options(
        joinedload(ListAddition.user),
        joinedload(ListAddition.items),
    ).filter(ListAddition.id == addition_id).first()
    if not addition:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extension not found")

    if addition.user_id != current_user.id and not getattr(current_user, "is_admin", False):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to edit this extension")

    is_premium = _is_premium_user(current_user) or bool(getattr(current_user, "is_admin", False))
    old_vis = addition.visibility or ("public" if addition.is_shared else "private")
    if addition_in.visibility is not None:
        if not is_premium and addition_in.visibility in ("private", "unlisted") and addition_in.visibility != old_vis:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Private and unlisted extensions require Pathd Premium.",
            )
        if old_vis in ("public", "unlisted") and addition_in.visibility == "private":
            ext_adopters = _count_active_adopters(
                db, addition.id, addition.list_id, exclude_user_id=addition.user_id
            )
            if ext_adopters > 0:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Cannot make this extension private while other users have it active in their guide.",
                )
        addition.visibility = addition_in.visibility
        addition.is_shared = (addition_in.visibility == "public")

    if addition_in.title is not None:
        addition.title = addition_in.title.strip()
    if addition_in.description is not None:
        addition.description = addition_in.description.strip() if addition_in.description else None

    client_to_db: Dict[str, int] = {}
    if addition_in.items is not None:
        existing_map = {it.id: it for it in (addition.items or [])}
        kept_ids: Set[int] = set()

        for idx, item_in in enumerate(addition_in.items):
            if item_in.id and item_in.id in existing_map:
                existing_it = existing_map[item_in.id]
                existing_it.order_index = item_in.order_index if item_in.order_index is not None else idx
                existing_it.item_type = item_in.item_type
                existing_it.external_id = item_in.external_id
                existing_it.title = item_in.title.strip()
                existing_it.image_url = item_in.image_url
                existing_it.custom_notes = item_in.custom_notes
                existing_it.section = item_in.section
                existing_it.importance_rank = item_in.importance_rank
                existing_it.metadata_label = item_in.metadata_label
                kept_ids.add(existing_it.id)
                if item_in.client_id:
                    client_to_db[str(item_in.client_id)] = existing_it.id
            else:
                new_item = ListAdditionItem(
                    addition_id=addition.id,
                    after_item_id=item_in.after_item_id,
                    order_index=item_in.order_index if item_in.order_index is not None else idx,
                    item_type=item_in.item_type,
                    external_id=item_in.external_id,
                    title=item_in.title.strip(),
                    image_url=item_in.image_url,
                    custom_notes=item_in.custom_notes,
                    section=item_in.section,
                    importance_rank=item_in.importance_rank,
                    metadata_label=item_in.metadata_label,
                )
                db.add(new_item)
                db.flush()
                kept_ids.add(new_item.id)
                if item_in.client_id:
                    client_to_db[str(item_in.client_id)] = new_item.id

        for old_id, old_it in existing_map.items():
            if old_id not in kept_ids:
                db.delete(old_it)

    if addition_in.flow_patches is not None:
        addition.flow_patches = _remap_patch_item_ids(addition_in.flow_patches, client_to_db)

    addition.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(addition)

    _, all_adopted, active_ids, paused_ids = _get_user_active_and_paused_additions(db, current_user, addition.list_id)
    return _serialize_addition(db, addition, current_user, all_adopted, active_ids, paused_ids)


@router.delete("/additions/{addition_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_list_addition(
    addition_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    addition = db.query(ListAddition).filter(ListAddition.id == addition_id).first()
    if not addition:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extension not found")
    if addition.user_id != current_user.id and not getattr(current_user, "is_admin", False):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to delete this extension")
    db.delete(addition)
    db.commit()


@router.post("/additions/{addition_id}/items", response_model=ListAdditionItemResponse, status_code=status.HTTP_201_CREATED)
def add_item_to_addition(
    addition_id: int,
    item_in: ListAdditionItemCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    addition = db.query(ListAddition).filter(
        ListAddition.id == addition_id,
        ListAddition.user_id == current_user.id,
    ).first()
    if not addition:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extension not found or access denied")

    if not _is_premium_user(current_user) and not getattr(current_user, "is_admin", False):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Premium required to edit extensions")

    if item_in.after_item_id:
        anchor = db.query(ListItem).filter(
            ListItem.id == item_in.after_item_id,
            ListItem.list_id == addition.list_id,
        ).first()
        if not anchor:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Anchor item does not exist in this guide")

    addition_item = ListAdditionItem(
        addition_id=addition_id,
        after_item_id=item_in.after_item_id,
        order_index=item_in.order_index,
        item_type=item_in.item_type,
        external_id=item_in.external_id,
        title=item_in.title.strip(),
        image_url=item_in.image_url,
        custom_notes=item_in.custom_notes,
        section=item_in.section,
        importance_rank=item_in.importance_rank,
        metadata_label=item_in.metadata_label,
    )
    db.add(addition_item)
    db.commit()
    db.refresh(addition_item)
    return addition_item


# --- 2. Explore, Search, Get, Adopt & Remove Extensions ---

@router.get("/lists/{list_id}/additions", response_model=List[ListAdditionResponse])
@router.get("/lists/{list_id}/additions/community", response_model=List[ListAdditionResponse])
def get_list_additions(
    list_id: int,
    q: Optional[str] = Query(None, max_length=120),
    sort: str = Query("top", pattern="^(top|popular|recent)$"),
    only_active: bool = Query(False),
    skip: int = 0,
    limit: int = 50,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
    if not reading_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Guide not found")

    if reading_list.visibility in (VisibilityEnum.PRIVATE, VisibilityEnum.DRAFT):
        if not current_user or reading_list.creator_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot view extensions for a private guide")

    _, all_adopted, active_ids, paused_ids = _get_user_active_and_paused_additions(db, current_user, list_id)

    query = db.query(ListAddition).options(
        joinedload(ListAddition.user),
        joinedload(ListAddition.items),
    ).filter(ListAddition.list_id == list_id)

    if only_active:
        if not active_ids:
            return []
        query = query.filter(ListAddition.id.in_(list(active_ids)))
    else:
        if current_user:
            adopted_list = list(all_adopted)
            vis_conditions = [
                ListAddition.visibility == "public",
                ListAddition.user_id == current_user.id,
            ]
            if adopted_list:
                vis_conditions.append(
                    (ListAddition.id.in_(adopted_list)) & (ListAddition.visibility != "private")
                )
            query = query.filter(or_(*vis_conditions))
        else:
            query = query.filter(ListAddition.visibility == "public")

    additions = query.all()

    if q and q.strip():
        needle = q.strip().lower()
        additions = [
            a for a in additions
            if needle in (a.title or "").lower()
            or needle in (a.description or "").lower()
            or needle in ((a.user.username if a.user else "") or "").lower()
        ]

    results = [
        _serialize_addition(db, add, current_user, all_adopted, active_ids, paused_ids)
        for add in additions
    ]

    if sort == "popular":
        results.sort(key=lambda x: (x.adopters_count, x.average_rating, x.vote_count), reverse=True)
    elif sort == "recent":
        results.sort(key=lambda x: x.created_at, reverse=True)
    else:
        # Community "top" ranking: Bayesian-weighted rating + active adoption
        results.sort(
            key=lambda x: (
                (x.average_rating * x.vote_count + 3.5 * 2) / (x.vote_count + 2) if x.vote_count > 0 else 0.0,
                x.adopters_count,
                x.vote_count,
                x.created_at.timestamp(),
            ),
            reverse=True,
        )

    return results[skip : skip + limit]


@router.get("/additions/{addition_id}", response_model=ListAdditionResponse)
def get_single_addition(
    addition_id: int,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    addition = db.query(ListAddition).options(
        joinedload(ListAddition.user),
        joinedload(ListAddition.items),
    ).filter(ListAddition.id == addition_id).first()
    if not addition:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extension not found")

    _assert_addition_visible(db, addition, current_user)

    _, all_adopted, active_ids, paused_ids = _get_user_active_and_paused_additions(db, current_user, addition.list_id)
    return _serialize_addition(db, addition, current_user, all_adopted, active_ids, paused_ids)


@router.post("/additions/{addition_id}/adopt")
def adopt_addition(
    addition_id: int,
    body: Optional[AdditionAdoptRequest] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    addition = db.query(ListAddition).filter(ListAddition.id == addition_id).first()
    if not addition:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extension not found")

    _assert_addition_visible(db, addition, current_user)

    is_premium = _is_premium_user(current_user)

    # Ensure user follows the base guide (unlimited followed guides for all plans)
    existing_save = db.query(SavedList).filter(
        SavedList.user_id == current_user.id,
        SavedList.list_id == addition.list_id,
    ).first()
    auto_followed_guide = False
    if not existing_save:
        db.add(SavedList(user_id=current_user.id, list_id=addition.list_id))
        db.flush()
        auto_followed_guide = True

    existing_adoption = db.query(UserAdoptedAddition).filter(
        UserAdoptedAddition.user_id == current_user.id,
        UserAdoptedAddition.addition_id == addition_id,
    ).first()

    replace_id = body.replace_addition_id if body else None

    if not is_premium:
        other_adoptions = (
            db.query(UserAdoptedAddition)
            .join(ListAddition, ListAddition.id == UserAdoptedAddition.addition_id)
            .filter(
                UserAdoptedAddition.user_id == current_user.id,
                ListAddition.list_id == addition.list_id,
                UserAdoptedAddition.addition_id != addition_id,
            )
            .all()
        )
        if len(other_adoptions) >= 1:
            if replace_id:
                target_to_remove = next((a for a in other_adoptions if a.addition_id == replace_id), None)
                if target_to_remove:
                    db.delete(target_to_remove)
                    db.flush()
                else:
                    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extension to replace not found")
            else:
                active_ext = db.query(ListAddition).filter(ListAddition.id == other_adoptions[0].addition_id).first()
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail={
                        "code": "EXTENSION_LIMIT_REACHED",
                        "message": "Free and Pack plans allow 1 active extension per guide. Replace your active extension or upgrade to Premium for unlimited extensions.",
                        "active_addition_id": other_adoptions[0].addition_id,
                        "active_addition_title": active_ext.title if active_ext else "",
                    },
                )

    if not existing_adoption:
        db.add(UserAdoptedAddition(user_id=current_user.id, addition_id=addition_id))

    db.commit()
    return {
        "message": "Extension adopted successfully",
        "auto_followed_guide": auto_followed_guide,
        "addition_id": addition_id,
    }


@router.delete("/additions/{addition_id}/adopt", status_code=status.HTTP_204_NO_CONTENT)
def remove_adopted_addition(
    addition_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    adoption = db.query(UserAdoptedAddition).filter(
        UserAdoptedAddition.user_id == current_user.id,
        UserAdoptedAddition.addition_id == addition_id,
    ).first()
    if not adoption:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extension is not adopted")

    db.delete(adoption)
    db.commit()


# --- 3. Tracking / Progress for Extension Items ---

@router.post("/items/{item_id}/progress")
@router.post("/additions/items/{item_id}/progress")
def update_addition_item_progress(
    item_id: int,
    body: AdditionItemProgressUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    add_item = db.query(ListAdditionItem).filter(ListAdditionItem.id == item_id).first()
    if not add_item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extension item not found")

    addition = db.query(ListAddition).filter(ListAddition.id == add_item.addition_id).first()
    if not addition:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extension not found")

    _assert_addition_visible(db, addition, current_user)

    from app.models.saved_list import SavedList
    is_following_guide = db.query(SavedList.id).filter(
        SavedList.user_id == current_user.id,
        SavedList.list_id == addition.list_id,
    ).first()
    if not is_following_guide:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You must follow this guide to track progress",
        )

    now_dt = datetime.now(timezone.utc)
    prog = db.query(ItemProgress).filter(
        ItemProgress.user_id == current_user.id,
        ItemProgress.addition_item_id == item_id,
    ).first()

    if not prog:
        prog = ItemProgress(
            user_id=current_user.id,
            addition_item_id=item_id,
            is_completed=False,
            is_skipped=False,
        )
        db.add(prog)

    if body.is_completed is not None:
        prog.is_completed = bool(body.is_completed)
        if prog.is_completed:
            prog.is_skipped = False
            prog.completed_at = now_dt
        else:
            prog.completed_at = None

    if body.is_skipped is not None:
        prog.is_skipped = bool(body.is_skipped)
        if prog.is_skipped:
            prog.is_completed = False
            prog.completed_at = None

    # Sync global completion for external media items when completed (skip manual/custom items)
    t_str_check = add_item.item_type.value if hasattr(add_item.item_type, "value") else str(add_item.item_type)
    if (
        prog.is_completed
        and add_item.external_id
        and not str(add_item.external_id).strip().startswith("manual-")
        and t_str_check.lower() != "custom"
    ):
        t_str = add_item.item_type.value if hasattr(add_item.item_type, "value") else str(add_item.item_type)
        existing_global = db.query(ItemProgress).filter(
            ItemProgress.user_id == current_user.id,
            ItemProgress.item_type == t_str,
            ItemProgress.external_id == add_item.external_id,
        ).first()
        if existing_global:
            existing_global.is_completed = True
            existing_global.is_skipped = False
            existing_global.completed_at = now_dt
        else:
            db.add(ItemProgress(
                user_id=current_user.id,
                item_type=t_str,
                external_id=add_item.external_id,
                is_completed=True,
                is_skipped=False,
                completed_at=now_dt,
            ))

    db.commit()
    return {
        "addition_item_id": item_id,
        "is_completed": bool(prog.is_completed),
        "is_skipped": bool(prog.is_skipped),
    }


# --- 4. Ratings, Comments & Reports ---

@router.post("/additions/{addition_id}/rate")
def rate_addition(
    addition_id: int,
    body: AdditionRateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    addition = db.query(ListAddition).filter(ListAddition.id == addition_id).first()
    if not addition:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extension not found")

    _assert_addition_visible(db, addition, current_user)

    vote = db.query(AdditionVote).filter(
        AdditionVote.user_id == current_user.id,
        AdditionVote.addition_id == addition_id,
    ).first()
    if vote:
        vote.rating = body.rating
    else:
        db.add(AdditionVote(user_id=current_user.id, addition_id=addition_id, rating=body.rating))
    db.commit()

    votes = db.query(AdditionVote.rating).filter(AdditionVote.addition_id == addition_id).all()
    count = len(votes)
    avg = round(sum((r[0] or 5) for r in votes) / count, 2) if count > 0 else 0.0
    return {"rating": body.rating, "average_rating": avg, "vote_count": count}


@router.post("/additions/{addition_id}/vote")
def toggle_addition_vote(
    addition_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    addition = db.query(ListAddition).filter(ListAddition.id == addition_id).first()
    if not addition:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extension not found")

    _assert_addition_visible(db, addition, current_user)

    if addition.user_id == current_user.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot like your own extension")

    existing_vote = db.query(AdditionVote).filter(
        AdditionVote.user_id == current_user.id,
        AdditionVote.addition_id == addition_id,
    ).first()
    if existing_vote:
        db.delete(existing_vote)
        db.commit()
        count = db.query(AdditionVote).filter(AdditionVote.addition_id == addition_id).count()
        return {"message": "Vote removed", "voted": False, "vote_count": count}
    db.add(AdditionVote(user_id=current_user.id, addition_id=addition_id, rating=5))
    db.commit()
    count = db.query(AdditionVote).filter(AdditionVote.addition_id == addition_id).count()
    return {"message": "Vote added", "voted": True, "vote_count": count}


@router.get("/additions/{addition_id}/comments", response_model=List[AdditionCommentResponse])
def get_addition_comments(
    addition_id: int,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
):
    addition = db.query(ListAddition).filter(ListAddition.id == addition_id).first()
    if not addition:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extension not found")
    _assert_addition_visible(db, addition, current_user)

    all_comments = (
        db.query(AdditionComment)
        .options(joinedload(AdditionComment.user))
        .filter(AdditionComment.addition_id == addition_id)
        .order_by(AdditionComment.created_at.asc())
        .all()
    )

    comment_ids = [c.id for c in all_comments]
    vote_counts_map: Dict[int, int] = {}
    my_voted_comment_ids = set()
    if comment_ids:
        rows = (
            db.query(AdditionCommentVote.comment_id, func.count(AdditionCommentVote.id))
            .filter(AdditionCommentVote.comment_id.in_(comment_ids))
            .group_by(AdditionCommentVote.comment_id)
            .all()
        )
        vote_counts_map = {cid: int(cnt) for cid, cnt in rows}
        if current_user:
            my_rows = (
                db.query(AdditionCommentVote.comment_id)
                .filter(
                    AdditionCommentVote.comment_id.in_(comment_ids),
                    AdditionCommentVote.user_id == current_user.id,
                )
                .all()
            )
            my_voted_comment_ids = {cid for (cid,) in my_rows}

    by_id: Dict[int, AdditionCommentResponse] = {}
    roots: List[AdditionCommentResponse] = []
    for c in all_comments:
        by_id[c.id] = AdditionCommentResponse(
            id=c.id,
            user_id=c.user_id,
            username=c.user.username if c.user else "Unknown",
            user_photo_url=c.user.photo_url if c.user else None,
            addition_id=c.addition_id,
            parent_id=c.parent_id,
            content="[Deleted]" if c.is_deleted else (c.content or ""),
            media_url=None if c.is_deleted else getattr(c, "media_url", None),
            media_type=None if c.is_deleted else getattr(c, "media_type", None),
            audio_url=None if c.is_deleted else getattr(c, "audio_url", None),
            is_spoiler=False if c.is_deleted else bool(getattr(c, "is_spoiler", False)),
            is_deleted=bool(c.is_deleted),
            votes_count=0 if c.is_deleted else vote_counts_map.get(c.id, 0),
            is_voted_by_me=False if c.is_deleted else (c.id in my_voted_comment_ids),
            created_at=c.created_at,
            replies=[],
        )

    for c in all_comments:
        node = by_id[c.id]
        if c.parent_id and c.parent_id in by_id:
            by_id[c.parent_id].replies.append(node)
        else:
            roots.append(node)

    # Filter out soft-deleted leaves with no non-deleted replies
    def _has_live(node: AdditionCommentResponse) -> bool:
        node.replies = [r for r in node.replies if _has_live(r)]
        return (not node.is_deleted) or len(node.replies) > 0

    return [r for r in roots if _has_live(r)]


@router.post("/additions/{addition_id}/comments", response_model=AdditionCommentResponse, status_code=status.HTTP_201_CREATED)
def add_addition_comment(
    addition_id: int,
    comment_in: AdditionCommentCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    addition = db.query(ListAddition).filter(ListAddition.id == addition_id).first()
    if not addition:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extension not found")

    _assert_addition_visible(db, addition, current_user)

    clean_content = (comment_in.content or "").strip()
    if not clean_content and not comment_in.media_url:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Comment must contain text or media")

    effective_parent_id = None
    if comment_in.parent_id:
        parent = db.query(AdditionComment).filter(
            AdditionComment.id == comment_in.parent_id,
            AdditionComment.addition_id == addition_id,
        ).first()
        if not parent:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Parent comment not found")
        curr = parent
        while curr.parent_id is not None:
            root = db.query(AdditionComment).filter(AdditionComment.id == curr.parent_id).first()
            if not root:
                break
            curr = root
        effective_parent_id = curr.id

    comment = AdditionComment(
        user_id=current_user.id,
        addition_id=addition_id,
        parent_id=effective_parent_id,
        content=clean_content,
        media_url=comment_in.media_url,
        media_type=comment_in.media_type,
        audio_url=comment_in.audio_url,
        is_spoiler=bool(comment_in.is_spoiler),
        created_at=datetime.now(timezone.utc),
    )
    db.add(comment)
    db.commit()
    db.refresh(comment)

    return AdditionCommentResponse(
        id=comment.id,
        user_id=comment.user_id,
        username=current_user.username,
        user_photo_url=current_user.photo_url,
        addition_id=comment.addition_id,
        parent_id=comment.parent_id,
        content=comment.content or "",
        media_url=comment.media_url,
        media_type=comment.media_type,
        audio_url=comment.audio_url,
        is_spoiler=bool(comment.is_spoiler),
        is_deleted=False,
        created_at=comment.created_at,
        replies=[],
    )


@router.delete("/additions/comments/{comment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_addition_comment(
    comment_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    comment = db.query(AdditionComment).filter(AdditionComment.id == comment_id).first()
    if not comment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Comment not found")
    if comment.user_id != current_user.id and not getattr(current_user, "is_admin", False):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to delete this comment")

    # Clean up reports and votes for this comment
    db.query(AdditionCommentReport).filter(AdditionCommentReport.comment_id == comment_id).delete()
    db.query(AdditionCommentVote).filter(AdditionCommentVote.comment_id == comment_id).delete()

    has_replies = db.query(AdditionComment.id).filter(AdditionComment.parent_id == comment_id).first() is not None
    if has_replies:
        comment.is_deleted = True
        comment.content = "[Deleted]"
        comment.media_url = None
        comment.media_type = None
        comment.audio_url = None
        comment.is_spoiler = False
    else:
        db.delete(comment)
    db.commit()


@router.post("/additions/comments/{comment_id}/vote")
def toggle_addition_comment_vote(
    comment_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    comment = db.query(AdditionComment).filter(AdditionComment.id == comment_id).first()
    if not comment or comment.is_deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Comment not found")

    addition = db.query(ListAddition).filter(ListAddition.id == comment.addition_id).first()
    if not addition:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extension not found")
    _assert_addition_visible(db, addition, current_user)

    if comment.user_id == current_user.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot like your own comment")

    existing = db.query(AdditionCommentVote).filter(
        AdditionCommentVote.user_id == current_user.id,
        AdditionCommentVote.comment_id == comment_id,
    ).first()
    if existing:
        db.delete(existing)
        is_voted = False
    else:
        db.add(AdditionCommentVote(user_id=current_user.id, comment_id=comment_id))
        is_voted = True
    db.commit()

    votes_count = int(
        db.query(func.count(AdditionCommentVote.id))
        .filter(AdditionCommentVote.comment_id == comment_id)
        .scalar() or 0
    )
    return {"votes_count": votes_count, "is_voted_by_me": is_voted}


@router.post("/additions/{addition_id}/report", status_code=status.HTTP_201_CREATED)
def report_addition(
    addition_id: int,
    body: AdditionReportCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    addition = db.query(ListAddition).filter(ListAddition.id == addition_id).first()
    if not addition:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Extension not found")
    _assert_addition_visible(db, addition, current_user)

    existing = db.query(AdditionReport).filter(
        AdditionReport.user_id == current_user.id,
        AdditionReport.addition_id == addition_id,
    ).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You have already reported this extension")

    db.add(AdditionReport(user_id=current_user.id, addition_id=addition_id, reason=body.reason.strip()))
    db.commit()
    return {"message": "Report submitted"}


@router.post("/additions/comments/{comment_id}/report", status_code=status.HTTP_201_CREATED)
def report_addition_comment(
    comment_id: int,
    body: AdditionReportCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    comment = db.query(AdditionComment).filter(AdditionComment.id == comment_id).first()
    if not comment or comment.is_deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Comment not found")

    addition = db.query(ListAddition).filter(ListAddition.id == comment.addition_id).first()
    if not addition:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Comment not found")
    _assert_addition_visible(db, addition, current_user)

    existing = db.query(AdditionCommentReport).filter(
        AdditionCommentReport.user_id == current_user.id,
        AdditionCommentReport.comment_id == comment_id,
    ).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You have already reported this comment")

    db.add(AdditionCommentReport(user_id=current_user.id, comment_id=comment_id, reason=body.reason.strip()))
    db.commit()
    return {"message": "Report submitted"}
