from typing import List, Optional
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.core.database import get_db
from app.api.deps import get_current_user, get_current_user_optional
from app.models.user import User
from app.models.library import UserLibraryItem
from app.models.activity import UserActivityLog
from app.models.review import MediaReview, MediaReviewVote, MediaReviewReport
from app.schemas.review import MediaReviewCreate, MediaReviewResponse, ReviewReportCreate

router = APIRouter()

from app.models.social import ActivityLike, Notification
import re
import json

@router.post("/{review_id}/vote")
def toggle_review_vote(
    review_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    review = db.query(MediaReview).filter(MediaReview.id == review_id).first()
    if not review:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Review not found")

    if review.user_id == current_user.id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot like your own review or comment")

    vote = db.query(MediaReviewVote).filter(
        MediaReviewVote.user_id == current_user.id,
        MediaReviewVote.review_id == review_id
    ).first()

    # Find associated social activity logs for this review if any
    acts = db.query(UserActivityLog).filter(
        UserActivityLog.entity_id == str(review.id),
        UserActivityLog.activity_type.in_(["item_reviewed", "item_rated"])
    ).all()

    if vote:
        db.delete(vote)
        # Also remove corresponding ActivityLike records
        for act in acts:
            db.query(ActivityLike).filter(
                ActivityLike.activity_id == act.id,
                ActivityLike.user_id == current_user.id
            ).delete(synchronize_session=False)

        db.commit()
        votes_count = db.query(MediaReviewVote).filter(MediaReviewVote.review_id == review_id).count()
        return {"message": "Upvote removed", "is_voted": False, "is_voted_by_me": False, "vote_count": votes_count}
    else:
        vote = MediaReviewVote(user_id=current_user.id, review_id=review_id)
        db.add(vote)
        # Also sync to ActivityLike records so Social feed reflects it
        for act in acts:
            existing_act_like = db.query(ActivityLike).filter(
                ActivityLike.activity_id == act.id,
                ActivityLike.user_id == current_user.id
            ).first()
            if not existing_act_like:
                db.add(ActivityLike(activity_id=act.id, user_id=current_user.id))

        db.commit()
        votes_count = db.query(MediaReviewVote).filter(MediaReviewVote.review_id == review_id).count()
        return {"message": "Review upvoted", "is_voted": True, "is_voted_by_me": True, "vote_count": votes_count}

class ReportByItemRequest(BaseModel):
    user_id: int
    external_id: str
    reason: str


@router.post("/report-by-item", status_code=status.HTTP_201_CREATED)
def report_review_by_item(
    report_in: ReportByItemRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    review = db.query(MediaReview).filter(
        MediaReview.user_id == report_in.user_id,
        MediaReview.external_id == report_in.external_id,
        MediaReview.content.isnot(None),
        MediaReview.content != "",
    ).order_by(MediaReview.created_at.desc()).first()
    if not review:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Review not found."
        )
    existing_report = db.query(MediaReviewReport).filter(
        MediaReviewReport.user_id == current_user.id,
        MediaReviewReport.review_id == review.id
    ).first()
    if existing_report:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You have already reported this content."
        )
    reason_clean = (report_in.reason or "").strip()
    if not reason_clean:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please provide a reason for the report.")
    report = MediaReviewReport(
        user_id=current_user.id,
        review_id=review.id,
        reason=reason_clean
    )
    db.add(report)
    db.commit()
    return {"message": "Report submitted successfully"}


@router.post("/{review_id}/report", status_code=status.HTTP_201_CREATED)
def report_review(
    review_id: int,
    report_in: ReviewReportCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    review = db.query(MediaReview).filter(MediaReview.id == review_id).first()
    if not review or getattr(review, "is_deleted", False):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Review not found")

    if review.parent_id is None and not (review.content or "").strip() and not review.media_url:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Rating-only reviews without text cannot be reported."
        )

    existing_report = db.query(MediaReviewReport).filter(
        MediaReviewReport.user_id == current_user.id,
        MediaReviewReport.review_id == review_id
    ).first()

    if existing_report:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You have already reported this content."
        )

    reason_clean = (report_in.reason or "").strip()
    if not reason_clean:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please provide a reason for the report.")

    report = MediaReviewReport(
        user_id=current_user.id,
        review_id=review_id,
        reason=reason_clean
    )
    db.add(report)
    db.commit()
    return {"message": "Report submitted successfully"}

@router.put("/{review_id}", response_model=MediaReviewResponse)
def edit_review_or_reply(
    review_id: int,
    review_in: MediaReviewCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    review = db.query(MediaReview).filter(MediaReview.id == review_id).first()
    if not review:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Review not found")

    if review.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to edit this comment")

    created_time = review.created_at
    if created_time.tzinfo is None:
        created_time = created_time.replace(tzinfo=timezone.utc)

    if (datetime.now(timezone.utc) - created_time).total_seconds() > 1800:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Los comentarios y respuestas solo pueden editarse dentro de los primeros 30 minutos de haber sido publicados."
        )

    fields_set = review_in.model_fields_set if hasattr(review_in, 'model_fields_set') else set(getattr(review_in, '__fields_set__', []))
    if "content" in fields_set:
        is_comment_or_reply = review.parent_id is not None or review.rating is None
        max_len = 2000 if is_comment_or_reply else 5000
        if review_in.content and len(review_in.content) > max_len:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Content exceeds maximum length of {max_len} characters"
            )
        review.content = review_in.content
        review.is_edited = datetime.now(timezone.utc)
    if "media_url" in fields_set:
        review.media_url = review_in.media_url
        review.is_edited = datetime.now(timezone.utc)
    if "media_type" in fields_set:
        review.media_type = review_in.media_type
    if "rating" in fields_set and review.parent_id is None:
        review.rating = review_in.rating
    if "is_spoiler" in fields_set:
        review.is_spoiler = bool(review_in.is_spoiler)

    db.commit()
    db.refresh(review)

    votes_count = db.query(MediaReviewVote).filter(MediaReviewVote.review_id == review.id).count()
    is_voted = db.query(MediaReviewVote).filter(
        MediaReviewVote.review_id == review.id,
        MediaReviewVote.user_id == current_user.id
    ).first() is not None

    return MediaReviewResponse(
        id=review.id,
        user_id=review.user_id,
        username=current_user.username,
        photo_url=current_user.photo_url,
        item_type=review.item_type,
        external_id=review.external_id,
        rating=review.rating,
        content=review.content,
        media_url=review.media_url,
        media_type=review.media_type,
        parent_id=review.parent_id,
        is_edited=review.is_edited,
        is_deleted=review.is_deleted,
        is_spoiler=bool(review.is_spoiler),
        created_at=review.created_at,
        vote_count=votes_count,
        is_voted_by_me=is_voted
    )

@router.delete("/{review_id}", status_code=status.HTTP_200_OK)
def delete_review_or_comment(
    review_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    review = db.query(MediaReview).filter(MediaReview.id == review_id).first()
    if not review:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Review not found")

    if review.user_id != current_user.id and not current_user.is_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to delete this comment")

    from app.services.activity_service import ActivityService

    # Check if this comment/review has replies
    has_replies = db.query(MediaReview).filter(MediaReview.parent_id == review.id).count() > 0

    review_id_val = review.id
    if has_replies:
        # Soft delete: wipe content and media, flag as deleted to preserve child replies
        review.is_deleted = True
        review.content = None
        review.media_url = None
        review.media_type = None
        review.rating = None
        db.commit()
    else:
        # Hard delete if it has no children
        parent_id_val = review.parent_id
        db.delete(review)
        db.commit()

        # If parent was soft-deleted and now has no other remaining replies, clean up parent
        if parent_id_val:
            parent = db.query(MediaReview).filter(MediaReview.id == parent_id_val).first()
            if parent and parent.is_deleted:
                other_replies = db.query(MediaReview).filter(MediaReview.parent_id == parent_id_val).count()
                if other_replies == 0:
                    db.delete(parent)
                    db.commit()

    # Clean up associated activity feed events if deleted
    ActivityService.delete_activity(
        db=db,
        user_id=review.user_id,
        activity_type="item_reviewed",
        entity_id=str(review_id_val)
    )
    ActivityService.delete_activity(
        db=db,
        user_id=review.user_id,
        activity_type="item_rated",
        entity_id=str(review_id_val)
    )
    return {"message": "Deleted successfully", "is_deleted": has_replies}

def resolve_equivalent_external_ids(item_type: str, external_id: str, db: Session) -> tuple[List[str], Optional[str]]:
    type_lower = item_type.lower().strip()
    clean_id = str(external_id).strip()
    candidates = {clean_id}
    canonical_id = None

    if type_lower == "movie":
        # 1. Expand IMDb / OMDB variations
        if clean_id.startswith("omdb_"):
            raw_imdb = clean_id.replace("omdb_", "").strip()
            candidates.add(raw_imdb)
        elif clean_id.startswith("tt"):
            candidates.add(f"omdb_{clean_id}")

        # 2. Check UserLibraryItem database records for known mappings
        matched_items = db.query(UserLibraryItem).filter(
            UserLibraryItem.item_type == "movie",
            (UserLibraryItem.external_id.in_(list(candidates)) | UserLibraryItem.imdb_id.in_(list(candidates)))
        ).all()
        for it in matched_items:
            if it.external_id:
                candidates.add(it.external_id)
                if it.external_id.startswith("trakt_"):
                    canonical_id = it.external_id
            if it.imdb_id:
                candidates.add(it.imdb_id)
                candidates.add(f"omdb_{it.imdb_id}")

        # 3. Check TraktService detail lookup/cache
        try:
            from app.services.trakt import TraktService
            m_detail = TraktService.get_movie_detail(clean_id)
            if m_detail:
                if m_detail.external_id:
                    candidates.add(m_detail.external_id)
                    if m_detail.external_id.startswith("trakt_"):
                        canonical_id = m_detail.external_id
                if m_detail.imdb_id:
                    candidates.add(m_detail.imdb_id)
                    candidates.add(f"omdb_{m_detail.imdb_id}")
        except Exception:
            pass

        if clean_id.startswith("trakt_"):
            canonical_id = clean_id

    elif type_lower == "comic":
        clean_num = clean_id.replace("cv_issue_metron_issue_", "").replace("cv_vol_", "").replace("metron_series_", "").replace("cv_issue_", "").replace("metron_issue_", "").replace("cv_", "")
        if clean_id.startswith("cv_vol_") or clean_id.startswith("metron_series_"):
            candidates.add(f"cv_vol_{clean_num}")
            candidates.add(f"metron_series_{clean_num}")
            candidates.add(f"cv_{clean_num}")
            candidates.add(clean_num)
            try:
                from app.services.metron import MetronService
                d = MetronService.get_comic_volume_detail(clean_id)
                if d:
                    if d.get("metron_id"):
                        candidates.add(d["metron_id"])
                    if d.get("cv_id"):
                        candidates.add(d["cv_id"])
            except Exception:
                pass
        elif clean_id.startswith("cv_issue_") or clean_id.startswith("metron_issue_"):
            candidates.add(f"cv_issue_{clean_num}")
            candidates.add(f"metron_issue_{clean_num}")
            candidates.add(f"cv_issue_metron_issue_{clean_num}")
            candidates.add(clean_num)

    return list(candidates), canonical_id

@router.get("/{item_type}/{external_id}", response_model=List[MediaReviewResponse])
def get_item_reviews(
    item_type: str,
    external_id: str,
    skip: int = 0,
    limit: int = 200,
    current_user: Optional[User] = Depends(get_current_user_optional),
    db: Session = Depends(get_db)
):
    item_type_lower = item_type.lower()
    candidates, canonical_id = resolve_equivalent_external_ids(item_type_lower, external_id, db)

    reviews = db.query(MediaReview).filter(
        MediaReview.item_type == item_type_lower,
        MediaReview.external_id.in_(candidates)
    ).order_by(MediaReview.created_at.asc()).offset(skip).limit(limit).all()

    # Auto-heal: If any reviews were saved under legacy aliases and we have a canonical_id, migrate them
    target_ext = canonical_id or external_id
    needs_commit = False
    for r in reviews:
        if canonical_id and r.external_id != canonical_id:
            r.external_id = canonical_id
            needs_commit = True
    if needs_commit:
        try:
            db.commit()
        except Exception:
            db.rollback()

    response_list = []
    for r in reviews:
        votes_count = db.query(MediaReviewVote).filter(MediaReviewVote.review_id == r.id).count() if not r.is_deleted else 0
        is_voted = False
        if current_user and not r.is_deleted:
            is_voted = db.query(MediaReviewVote).filter(
                MediaReviewVote.review_id == r.id,
                MediaReviewVote.user_id == current_user.id
            ).first() is not None

        response_list.append(
            MediaReviewResponse(
                id=r.id,
                user_id=r.user_id,
                username=r.user.username if r.user else "Deleted User",
                photo_url=r.user.photo_url if (r.user and not r.is_deleted) else None,
                item_type=r.item_type,
                external_id=external_id,
                rating=r.rating if not r.is_deleted else None,
                content=r.content,
                media_url=r.media_url if not r.is_deleted else None,
                media_type=r.media_type if not r.is_deleted else None,
                parent_id=r.parent_id,
                is_edited=r.is_edited if not r.is_deleted else None,
                is_deleted=bool(r.is_deleted),
                is_spoiler=bool(getattr(r, 'is_spoiler', False)),
                created_at=r.created_at,
                vote_count=votes_count,
                is_voted_by_me=is_voted
            )
        )
    return response_list

@router.post("/{item_type}/{external_id}", response_model=MediaReviewResponse)
def create_or_update_review(
    item_type: str,
    external_id: str,
    review_in: MediaReviewCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    item_type_lower = item_type.lower()
    valid_types = {"comic", "manga", "book", "movie", "series", "game", "anime", "music", "episode", "guide", "app"}
    if item_type_lower not in valid_types:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid media type. Must be one of {valid_types}"
        )

    candidates, canonical_id = resolve_equivalent_external_ids(item_type_lower, external_id, db)
    target_external_id = canonical_id or external_id

    if item_type_lower == "guide" and review_in.parent_id is None and review_in.rating is not None:
        from app.models.reading_list import ReadingList
        try:
            guide_id_int = int(str(target_external_id).strip())
        except ValueError:
            guide_id_int = None
        if guide_id_int is not None:
            guide_obj = db.query(ReadingList).filter(ReadingList.id == guide_id_int).first()
            if guide_obj and guide_obj.creator_id == current_user.id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You cannot rate or review your own guide"
                )

    # Find the title and image if it exists in the library, otherwise use a placeholder or provided fields
    resolved_title = review_in.item_title
    resolved_image = review_in.image_url
    act_meta = {}
    if review_in.metadata_json:
        try:
            act_meta = json.loads(review_in.metadata_json) if isinstance(review_in.metadata_json, str) else dict(review_in.metadata_json)
        except Exception:
            pass

    if not resolved_title or not resolved_image:
        lib_item = db.query(UserLibraryItem).filter(
            UserLibraryItem.user_id == current_user.id,
            UserLibraryItem.item_type == item_type_lower,
            UserLibraryItem.external_id.in_(candidates)
        ).first()
        if lib_item:
            if not resolved_title:
                resolved_title = lib_item.title
            if not resolved_image:
                resolved_image = lib_item.image_url

    # If still not resolved and it's an episode or comic issue, check ListItem
    if not resolved_title or not resolved_image:
        from app.models.list_item import ListItem
        li = db.query(ListItem).filter(ListItem.external_id.in_(candidates)).first()
        if li:
            if not resolved_title:
                resolved_title = li.title
            if not resolved_image:
                resolved_image = li.image_url

    if not resolved_title:
        resolved_title = f"{item_type_lower.capitalize()} ({target_external_id})"

    # Handle Threaded Replies (when parent_id is provided)
    if review_in.parent_id:
        if review_in.content and len(review_in.content) > 2000:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Reply exceeds maximum length of 2000 characters")
        parent_rev = db.query(MediaReview).filter(
            MediaReview.id == review_in.parent_id,
            MediaReview.external_id.in_(candidates)
        ).first()
        if not parent_rev:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Parent comment not found")

        # Ensure only 1 level of nesting: always attach reply to the top-level root comment
        curr = parent_rev
        while curr.parent_id is not None:
            root = db.query(MediaReview).filter(MediaReview.id == curr.parent_id).first()
            if not root:
                break
            curr = root
        effective_parent_id = curr.id

        reply_review = MediaReview(
            user_id=current_user.id,
            parent_id=effective_parent_id,
            item_type=item_type_lower,
            external_id=target_external_id,
            rating=None,
            content=review_in.content,
            media_url=review_in.media_url,
            media_type=review_in.media_type,
            is_spoiler=bool(review_in.is_spoiler),
            created_at=datetime.now(timezone.utc)
        )
        db.add(reply_review)

        # Notify parent review author if not self
        if parent_rev.user_id != current_user.id:
            raw_snippet = str(review_in.content or '')[:60].replace('"', '')
            reply_notif = Notification(
                recipient_id=parent_rev.user_id,
                actor_id=current_user.id,
                notification_type="comment_reply",
                entity_type="item",
                entity_id=f"{item_type_lower}/{target_external_id}",
                extra_data_json=json.dumps({"snippet": raw_snippet, "item_title": resolved_title or target_external_id, "item_type": item_type_lower, "external_id": target_external_id})
            )
            db.add(reply_notif)

        # Detect @mentions in reply content
        if review_in.content:
            mentioned_usernames = set(re.findall(r'@([a-zA-Z0-9_]+)', review_in.content))
            if mentioned_usernames:
                mentioned_users = db.query(User).filter(User.username.in_(list(mentioned_usernames))).all()
                raw_snippet = str(review_in.content)[:60].replace('"', '')
                for m_user in mentioned_users:
                    if m_user.id != current_user.id and m_user.id != parent_rev.user_id:
                        mention_notif = Notification(
                            recipient_id=m_user.id,
                            actor_id=current_user.id,
                            notification_type="mention",
                            entity_type="item",
                            entity_id=f"{item_type_lower}/{target_external_id}",
                            extra_data_json=json.dumps({"snippet": raw_snippet, "item_title": resolved_title or target_external_id, "item_type": item_type_lower, "external_id": target_external_id})
                        )
                        db.add(mention_notif)

        db.commit()
        db.refresh(reply_review)

        return MediaReviewResponse(
            id=reply_review.id,
            user_id=reply_review.user_id,
            username=current_user.username,
            photo_url=current_user.photo_url,
            item_type=reply_review.item_type,
            external_id=external_id,
            rating=None,
            content=reply_review.content,
            media_url=reply_review.media_url,
            media_type=reply_review.media_type,
            parent_id=reply_review.parent_id,
            is_spoiler=bool(reply_review.is_spoiler),
            created_at=reply_review.created_at,
            vote_count=0,
            is_voted_by_me=False
        )

    # If marked explicitly as a community comment (or has media / no rating in a comment context)
    if review_in.is_comment:
        if review_in.content and len(review_in.content) > 2000:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Comment exceeds maximum length of 2000 characters")
        comment_record = MediaReview(
            user_id=current_user.id,
            parent_id=None,
            item_type=item_type_lower,
            external_id=target_external_id,
            rating=None,
            content=review_in.content,
            media_url=review_in.media_url,
            media_type=review_in.media_type,
            is_spoiler=bool(review_in.is_spoiler),
            created_at=datetime.now(timezone.utc)
        )
        db.add(comment_record)

        # Detect @mentions in root comment
        if review_in.content:
            mentioned_usernames = set(re.findall(r'@([a-zA-Z0-9_]+)', review_in.content))
            if mentioned_usernames:
                mentioned_users = db.query(User).filter(User.username.in_(list(mentioned_usernames))).all()
                raw_snippet = str(review_in.content)[:60].replace('"', '')
                for m_user in mentioned_users:
                    if m_user.id != current_user.id:
                        mention_notif = Notification(
                            recipient_id=m_user.id,
                            actor_id=current_user.id,
                            notification_type="mention",
                            entity_type="item",
                            entity_id=f"{item_type_lower}/{target_external_id}",
                            extra_data_json=json.dumps({"snippet": raw_snippet, "item_title": resolved_title or target_external_id, "item_type": item_type_lower, "external_id": target_external_id})
                        )
                        db.add(mention_notif)

        db.commit()
        db.refresh(comment_record)

        return MediaReviewResponse(
            id=comment_record.id,
            user_id=comment_record.user_id,
            username=current_user.username,
            photo_url=current_user.photo_url,
            item_type=comment_record.item_type,
            external_id=external_id,
            rating=None,
            content=comment_record.content,
            media_url=comment_record.media_url,
            media_type=comment_record.media_type,
            parent_id=None,
            is_edited=None,
            is_spoiler=bool(comment_record.is_spoiler),
            created_at=comment_record.created_at,
            vote_count=0,
            is_voted_by_me=False
        )

    # Handle Top-Level Official Review (parent_id is None, rating or review text) - 1 per user per media item
    # Target existing review: either an existing record with rating is not None or review that was not a pure comment
    review = db.query(MediaReview).filter(
        MediaReview.user_id == current_user.id,
        MediaReview.item_type == item_type_lower,
        MediaReview.external_id.in_(candidates),
        MediaReview.parent_id.is_(None),
        MediaReview.rating.isnot(None)
    ).first()

    # Fallback to any root record without parent_id if only 1 exists
    if not review:
        review = db.query(MediaReview).filter(
            MediaReview.user_id == current_user.id,
            MediaReview.item_type == item_type_lower,
            MediaReview.external_id.in_(candidates),
            MediaReview.parent_id.is_(None)
        ).first()

    fields_set = review_in.model_fields_set if hasattr(review_in, 'model_fields_set') else set(getattr(review_in, '__fields_set__', []))

    if review:
        review.external_id = target_external_id
        if "rating" in fields_set:
            review.rating = review_in.rating
        if "content" in fields_set:
            review.content = review_in.content
        if "media_url" in fields_set:
            review.media_url = review_in.media_url
        if "media_type" in fields_set:
            review.media_type = review_in.media_type
        if "is_spoiler" in fields_set:
            review.is_spoiler = bool(review_in.is_spoiler)
    else:
        review = MediaReview(
            user_id=current_user.id,
            parent_id=None,
            item_type=item_type_lower,
            external_id=target_external_id,
            rating=review_in.rating,
            content=review_in.content,
            media_url=review_in.media_url,
            media_type=review_in.media_type,
            is_spoiler=bool(review_in.is_spoiler),
            created_at=datetime.now(timezone.utc)
        )
        db.add(review)

    db.commit()
    db.refresh(review)

    from app.services.activity_service import ActivityService

    # Delete any previous activity for this review to prevent duplicates
    ActivityService.delete_activity(db=db, user_id=current_user.id, activity_type="item_rated", entity_id=str(review.id))
    ActivityService.delete_activity(db=db, user_id=current_user.id, activity_type="item_reviewed", entity_id=str(review.id))

    has_rating = review_in.rating is not None and review_in.rating > 0
    has_content = bool(review_in.content and review_in.content.strip())

    if has_content:
        # Single unified event for review (contains text and optional rating)
        meta = {"rating": review_in.rating} if has_rating else {}
        if bool(review.is_spoiler):
            meta["is_spoiler"] = True
        if act_meta:
            meta.update(act_meta)
        ActivityService.record_activity(
            db=db,
            user_id=current_user.id,
            activity_type="item_reviewed",
            item_title=resolved_title,
            item_type=item_type_lower,
            external_id=external_id,
            image_url=resolved_image,
            entity_id=str(review.id),
            details=review_in.content[:150],
            metadata=meta
        )
    elif has_rating:
        # Only rated with stars, no written review
        meta = dict(act_meta) if act_meta else None
        ActivityService.record_activity(
            db=db,
            user_id=current_user.id,
            activity_type="item_rated",
            item_title=resolved_title,
            item_type=item_type_lower,
            external_id=external_id,
            image_url=resolved_image,
            entity_id=str(review.id),
            details=str(review_in.rating),
            metadata=meta
        )

    # Return with mapped fields
    votes_count = db.query(MediaReviewVote).filter(MediaReviewVote.review_id == review.id).count()
    is_voted = db.query(MediaReviewVote).filter(
        MediaReviewVote.review_id == review.id,
        MediaReviewVote.user_id == current_user.id
    ).first() is not None

    return MediaReviewResponse(
        id=review.id,
        user_id=review.user_id,
        username=current_user.username,
        photo_url=current_user.photo_url,
        item_type=review.item_type,
        external_id=review.external_id,
        rating=review.rating,
        content=review.content,
        media_url=review.media_url,
        media_type=review.media_type,
        parent_id=review.parent_id,
        is_edited=review.is_edited,
        is_deleted=review.is_deleted,
        is_spoiler=bool(review.is_spoiler),
        created_at=review.created_at,
        vote_count=votes_count,
        is_voted_by_me=is_voted
    )
