from typing import List, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, status, Request, BackgroundTasks
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.api.deps import get_current_admin
from app.models.user import User
from app.models.list import ReadingList
from app.models.library import UserLibraryItem
from app.models.social import ListReport, Comment, CommentReport

from app.models.review import MediaReview, MediaReviewReport
from app.services.email import EmailService
from pydantic import BaseModel

router = APIRouter()

@router.get("/reports", response_model=Dict[str, List[Any]])
def get_all_reports(
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """
    Returns lists of active reports grouped by type (media, lists, comments, reviews),
    eager-loading related entities to avoid N+1 queries.
    """
    from sqlalchemy.orm import joinedload
    from app.models.social import MediaItemReport, BlockedMediaItem, BlockedFranchise, ActivityComment, ActivityCommentReport

    media_reports = db.query(MediaItemReport).options(
        joinedload(MediaItemReport.user)
    ).order_by(MediaItemReport.created_at.desc()).all()

    list_reports = db.query(ListReport).options(
        joinedload(ListReport.user),
        joinedload(ListReport.reading_list).joinedload(ReadingList.creator)
    ).order_by(ListReport.created_at.desc()).all()

    comment_reports = db.query(CommentReport).options(
        joinedload(CommentReport.user),
        joinedload(CommentReport.comment).joinedload(Comment.user),
        joinedload(CommentReport.comment).joinedload(Comment.reading_list)
    ).order_by(CommentReport.created_at.desc()).all()

    act_comment_reports = db.query(ActivityCommentReport).options(
        joinedload(ActivityCommentReport.user),
        joinedload(ActivityCommentReport.comment).joinedload(ActivityComment.user)
    ).order_by(ActivityCommentReport.created_at.desc()).all()

    review_reports = db.query(MediaReviewReport).options(
        joinedload(MediaReviewReport.user),
        joinedload(MediaReviewReport.review).joinedload(MediaReview.user)
    ).order_by(MediaReviewReport.created_at.desc()).all()

    blocked_items = db.query(BlockedMediaItem).order_by(BlockedMediaItem.created_at.desc()).all()
    blocked_franchises = db.query(BlockedFranchise).order_by(BlockedFranchise.created_at.desc()).all()

    # Batch-resolve guide titles for guide reviews (MediaReview with item_type == "guide")
    guide_review_ids = set()
    for r in review_reports:
        rev = r.review
        if rev and str(rev.item_type or "").lower() == "guide" and str(rev.external_id or "").isdigit():
            guide_review_ids.add(int(rev.external_id))
    guide_titles_map = {}
    if guide_review_ids:
        for gid, gtitle in db.query(ReadingList.id, ReadingList.title).filter(ReadingList.id.in_(guide_review_ids)).all():
            guide_titles_map[gid] = gtitle

    formatted_media = []
    for r in media_reports:
        formatted_media.append({
            "report_id": r.id,
            "item_type": r.item_type,
            "external_id": r.external_id,
            "title": r.title or "Sin título",
            "image_url": r.image_url,
            "reporter_username": r.user.username if r.user else "Unknown",
            "reason": r.reason,
            "created_at": r.created_at
        })

    formatted_blocked = []
    for b in blocked_items:
        formatted_blocked.append({
            "id": b.id,
            "item_type": b.item_type,
            "external_id": b.external_id,
            "title": b.title or "Sin título",
            "reason": b.reason,
            "created_at": b.created_at
        })

    formatted_blocked_franchises = []
    for bf in blocked_franchises:
        formatted_blocked_franchises.append({
            "id": bf.id,
            "target_type": bf.target_type,
            "target_id": bf.target_id,
            "name": bf.name,
            "item_type": bf.item_type,
            "reason": getattr(bf, "reason", None),
            "created_at": bf.created_at
        })

    formatted_lists = []
    for r in list_reports:
        rl = r.reading_list
        creator = rl.creator if rl else None
        formatted_lists.append({
            "report_id": r.id,
            "list_id": r.list_id,
            "list_title": rl.title if rl else None,
            "author_id": creator.id if creator else None,
            "author_username": creator.username if creator else None,
            "reporter_username": r.user.username if r.user else "Unknown",
            "reason": r.reason,
            "created_at": r.created_at
        })

    formatted_comments = []
    for r in comment_reports:
        c = r.comment
        author = c.user if c else None
        rl = c.reading_list if c else None
        formatted_comments.append({
            "report_id": r.id,
            "comment_id": r.comment_id,
            "comment_type": "guide",
            "is_reply": bool(c and c.parent_id),
            "list_id": c.list_id if c else None,
            "guide_title": rl.title if rl else None,
            "comment_content": c.content if (c and not getattr(c, 'is_deleted', False)) else "[Eliminado]",
            "media_url": None,
            "media_type": None,
            "audio_url": None,
            "author_id": author.id if author else None,
            "author_username": author.username if author else "Desconocido",
            "reporter_username": r.user.username if r.user else "Unknown",
            "reason": r.reason,
            "created_at": r.created_at
        })

    for r in act_comment_reports:
        ac = r.comment
        author = ac.user if ac else None
        is_del = not ac or getattr(ac, 'is_deleted', False)
        formatted_comments.append({
            "report_id": r.id,
            "comment_id": r.comment_id,
            "comment_type": "activity",
            "is_reply": bool(ac and ac.parent_id),
            "activity_id": ac.activity_id if ac else None,
            "comment_content": (ac.content or "") if not is_del else "[Eliminado]",
            "media_url": ac.media_url if not is_del else None,
            "media_type": ac.media_type if not is_del else None,
            "audio_url": ac.audio_url if not is_del else None,
            "author_id": author.id if author else None,
            "author_username": author.username if author else "Desconocido",
            "reporter_username": r.user.username if r.user else "Unknown",
            "reason": r.reason,
            "created_at": r.created_at
        })

    formatted_reviews = []
    for r in review_reports:
        rev = r.review
        author = rev.user if rev else None
        is_del = not rev or getattr(rev, 'is_deleted', False)
        is_media_comment = bool(rev and (rev.parent_id is not None or rev.rating is None))

        if is_media_comment:
            formatted_comments.append({
                "report_id": r.id,
                "comment_id": r.review_id,
                "comment_type": "media_reply" if (rev and rev.parent_id is not None) else "media_comment",
                "is_reply": bool(rev and rev.parent_id is not None),
                "item_type": rev.item_type if rev else None,
                "external_id": rev.external_id if rev else None,
                "comment_content": (rev.content or "") if not is_del else "[Eliminado]",
                "media_url": rev.media_url if not is_del else None,
                "media_type": rev.media_type if not is_del else None,
                "audio_url": None,
                "author_id": author.id if author else None,
                "author_username": author.username if author else "Desconocido",
                "reporter_username": r.user.username if r.user else "Unknown",
                "reason": r.reason,
                "created_at": r.created_at
            })
        else:
            is_guide_rev = bool(rev and str(rev.item_type or "").lower() == "guide")
            gid = int(rev.external_id) if (is_guide_rev and str(rev.external_id or "").isdigit()) else None
            formatted_reviews.append({
                "report_id": r.id,
                "review_id": r.review_id,
                "review_scope": "guide" if is_guide_rev else "media",
                "guide_id": gid,
                "guide_title": guide_titles_map.get(gid) if gid else None,
                "rating": rev.rating if (rev and not is_del) else None,
                "review_content": (rev.content or "") if not is_del else "[Eliminado]",
                "media_url": rev.media_url if not is_del else None,
                "media_type": rev.media_type if not is_del else None,
                "item_type": rev.item_type if rev else None,
                "external_id": rev.external_id if rev else None,
                "author_id": author.id if author else None,
                "author_username": author.username if author else "Desconocido",
                "reporter_username": r.user.username if r.user else "Unknown",
                "reason": r.reason,
                "created_at": r.created_at
            })

    from app.models.addition import ListAddition, AdditionComment, AdditionReport, AdditionCommentReport

    addition_reports = db.query(AdditionReport).options(
        joinedload(AdditionReport.user),
        joinedload(AdditionReport.addition).joinedload(ListAddition.user),
        joinedload(AdditionReport.addition).joinedload(ListAddition.reading_list),
    ).order_by(AdditionReport.created_at.desc()).all()

    addition_comment_reports = db.query(AdditionCommentReport).options(
        joinedload(AdditionCommentReport.user),
        joinedload(AdditionCommentReport.comment).joinedload(AdditionComment.user),
        joinedload(AdditionCommentReport.comment).joinedload(AdditionComment.addition),
    ).order_by(AdditionCommentReport.created_at.desc()).all()

    formatted_extensions = []
    for r in addition_reports:
        ext = r.addition
        author = ext.user if ext else None
        guide = ext.reading_list if ext else None
        formatted_extensions.append({
            "report_id": r.id,
            "extension_id": r.addition_id,
            "extension_title": ext.title if ext else "[Eliminada]",
            "guide_id": ext.list_id if ext else None,
            "guide_title": guide.title if guide else None,
            "author_id": author.id if author else None,
            "author_username": author.username if author else "Desconocido",
            "reporter_username": r.user.username if r.user else "Unknown",
            "reason": r.reason,
            "created_at": r.created_at,
        })

    for r in addition_comment_reports:
        ac = r.comment
        author = ac.user if ac else None
        ext = ac.addition if ac else None
        is_del = not ac or getattr(ac, "is_deleted", False)
        formatted_comments.append({
            "report_id": r.id,
            "comment_id": r.comment_id,
            "comment_type": "extension_comment",
            "is_reply": bool(ac and ac.parent_id is not None),
            "guide_id": ext.list_id if ext else None,
            "guide_title": f"Extensión: {ext.title}" if ext else None,
            "comment_content": (ac.content or "") if not is_del else "[Eliminado]",
            "media_url": None,
            "media_type": None,
            "audio_url": None,
            "author_id": author.id if author else None,
            "author_username": author.username if author else "Desconocido",
            "reporter_username": r.user.username if r.user else "Unknown",
            "reason": r.reason,
            "created_at": r.created_at,
        })

    formatted_comments.sort(key=lambda x: x["created_at"], reverse=True)

    from app.models.social import UserReport
    user_report_rows = db.query(UserReport).options(
        joinedload(UserReport.reporter),
        joinedload(UserReport.reported_user),
    ).order_by(UserReport.created_at.desc()).all()
    formatted_users = [
        {
            "id": r.id,
            "reporter_id": r.reporter_id,
            "reporter_username": r.reporter.username if r.reporter else "Unknown",
            "reported_user_id": r.reported_user_id,
            "reported_username": r.reported_user.username if r.reported_user else "Unknown",
            "reason": r.reason,
            "details": r.details,
            "created_at": r.created_at,
        }
        for r in user_report_rows
    ]

    return {
        "media": formatted_media,
        "blocked_media": formatted_blocked,
        "blocked_franchises": formatted_blocked_franchises,
        "lists": formatted_lists,
        "extensions": formatted_extensions,
        "comments": formatted_comments,
        "reviews": formatted_reviews,
        "users": formatted_users,
    }

class BanMediaRequest(BaseModel):
    item_type: str
    external_id: str
    title: str = None
    reason: str = None

@router.post("/media/ban")
def admin_ban_media(
    body: BanMediaRequest,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    from app.models.social import BlockedMediaItem, MediaItemReport
    from app.models.library import UserLibraryItem
    from app.models.list_item import ListItem
    from app.models.review import MediaReview

    try:
        # Check if already blocked
        existing = db.query(BlockedMediaItem).filter(BlockedMediaItem.external_id == body.external_id).first()
        if not existing:
            blocked = BlockedMediaItem(
                item_type=body.item_type,
                external_id=body.external_id,
                title=body.title,
                reason=body.reason or "Contenido inapropiado / explícito"
            )
            db.add(blocked)

        # Purge from all user libraries
        try:
            db.query(UserLibraryItem).filter(
                UserLibraryItem.external_id == body.external_id
            ).delete(synchronize_session=False)
        except Exception as e:
            print(f"Notice purging user_library_items: {e}")

        # Purge from all lists
        try:
            db.query(ListItem).filter(
                ListItem.external_id == body.external_id
            ).delete(synchronize_session=False)
        except Exception as e:
            print(f"Notice purging list_items: {e}")

        # Purge reviews
        try:
            db.query(MediaReview).filter(
                MediaReview.external_id == body.external_id
            ).delete(synchronize_session=False)
        except Exception as e:
            print(f"Notice purging media_reviews: {e}")

        # Delete all reports for this media
        try:
            db.query(MediaItemReport).filter(MediaItemReport.external_id == body.external_id).delete(synchronize_session=False)
        except Exception as e:
            print(f"Notice purging media_item_reports: {e}")

        db.commit()
        return {"success": True, "message": f"La obra '{body.title or body.external_id}' fue bloqueada y eliminada de todo el sistema."}
    except Exception as err:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error al banear obra: {str(err)}"
        )

@router.delete("/media/unban/{blocked_id}")
def admin_unban_media(
    blocked_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    from app.models.social import BlockedMediaItem
    blocked = db.query(BlockedMediaItem).filter(BlockedMediaItem.id == blocked_id).first()
    if not blocked:
        raise HTTPException(status_code=404, detail="Obra bloqueada no encontrada.")
    db.delete(blocked)
    db.commit()
    return {"success": True, "message": "La obra fue desbloqueada del sistema."}

@router.get("/franchises/search")
def admin_search_franchises(
    query: str,
    item_type: str = "comic",
    current_admin: User = Depends(get_current_admin)
):
    """
    Searches sagas/volumes and publishers by name in external APIs (Metron)
    to allow the admin to select and ban by ID.
    """
    import urllib.request, urllib.parse, json
    from app.core.config import settings
    
    if not query or len(query.strip()) < 2:
        return []

    results = []
    if item_type in ("comic", "manga"):
        from app.services.metron import _metron_request
        try:
            s_data = _metron_request("series/", {"name": query.strip(), "limit": 10})
            if s_data and s_data.get("results"):
                for it in s_data["results"]:
                    sid = it.get("id")
                    pub = it.get("publisher", {})
                    pub_name = pub.get("name") if isinstance(pub, dict) else None
                    results.append({
                        "target_type": "series",
                        "target_id": f"metron_series_{sid}",
                        "raw_id": sid,
                        "name": it.get("series") or "Sin nombre",
                        "publisher": pub_name,
                        "count_of_issues": it.get("issue_count"),
                        "start_year": it.get("year_began"),
                        "image_url": None,
                        "item_type": item_type
                    })
            p_data = _metron_request("publisher/", {"name": query.strip(), "limit": 4})
            if p_data and p_data.get("results"):
                for pub in p_data["results"]:
                    pid = pub.get("id")
                    results.append({
                        "target_type": "publisher",
                        "target_id": f"metron_publisher_{pid}",
                        "raw_id": pid,
                        "name": pub.get("name") or "Sin nombre",
                        "publisher": None,
                        "count_of_issues": None,
                        "start_year": None,
                        "image_url": pub.get("image"),
                        "item_type": item_type
                    })
        except Exception as e:
            print(f"Admin search franchises error: {e}")

    return results

@router.get("/franchises/resolve-from-media")
def admin_resolve_franchise_from_media(
    external_id: str,
    item_type: str = "comic",
    title: str = None,
    current_admin: User = Depends(get_current_admin)
):
    """
    Given a reported media item's external_id and title, resolves its parent Saga / Volume / Publisher
    so the admin can ban the entire franchise with one click.
    """
    import urllib.request, urllib.parse, re, json

    def clean_saga_name(t: str) -> str:
        if not t:
            return ""
        clean = re.sub(r'\s*#\s*\d+.*$', '', t)
        clean = re.sub(r'\s*No\.\s*\d+.*$', '', clean, flags=re.IGNORECASE)
        clean = re.sub(r'\s*\(.*?\)', '', clean)
        clean = re.sub(r'\s*Vol(ume|\.|\s*)\s*\d+.*$', '', clean, flags=re.IGNORECASE)
        return clean.strip()

    resolved_candidates = []

    if item_type in ("comic", "manga"):
        from app.services.metron import _metron_request
        clean_id = external_id.replace("metron_issue_", "").replace("metron_series_", "").replace("cv_issue_", "").replace("cv_vol_", "").replace("cv_", "")
        
        # 1. If we have a comic issue ID or series ID, resolve directly from Metron
        if clean_id.isdigit():
            try:
                if "issue" in external_id:
                    iss_dt = _metron_request(f"issue/{clean_id}/")
                    if iss_dt and iss_dt.get("series"):
                        s_info = iss_dt["series"]
                        resolved_candidates.append({
                            "target_type": "series",
                            "target_id": f"metron_series_{s_info.get('id')}",
                            "name": s_info.get("name") or title,
                            "publisher": None,
                            "image_url": iss_dt.get("image"),
                            "item_type": item_type
                        })
                else:
                    s_dt = _metron_request(f"series/{clean_id}/")
                    if s_dt:
                        resolved_candidates.append({
                            "target_type": "series",
                            "target_id": f"metron_series_{s_dt.get('id')}",
                            "name": s_dt.get("series") or title,
                            "publisher": s_dt.get("publisher", {}).get("name") if isinstance(s_dt.get("publisher"), dict) else None,
                            "image_url": None,
                            "item_type": item_type
                        })
            except Exception as e:
                print(f"Error fetching series directly from Metron: {e}")

        # 2. Fallback / supplementary: search by extracted saga name in Metron series
        if not resolved_candidates and title:
            extracted_name = clean_saga_name(title)
            if extracted_name and len(extracted_name) >= 2:
                try:
                    s_data = _metron_request("series/", {"name": extracted_name, "limit": 5})
                    if s_data and s_data.get("results"):
                        for it in s_data["results"]:
                            pub = it.get("publisher", {})
                            pub_name = pub.get("name") if isinstance(pub, dict) else None
                            resolved_candidates.append({
                                "target_type": "series",
                                "target_id": f"metron_series_{it.get('id')}",
                                "name": it.get("series") or extracted_name,
                                "publisher": pub_name,
                                "image_url": None,
                                "item_type": item_type
                            })
                except Exception as e:
                    print(f"Error resolving saga name: {e}")

    # Fallback default candidate if external API returned nothing
    if not resolved_candidates and title:
        extracted_name = clean_saga_name(title)
        if extracted_name:
            resolved_candidates.append({
                "target_type": "volume",
                "target_id": f"franchise_{external_id}",
                "name": extracted_name,
                "publisher": None,
                "image_url": None,
                "item_type": item_type
            })

    return resolved_candidates

class BanFranchiseRequest(BaseModel):
    target_type: str  # 'volume', 'publisher', etc.
    target_id: str    # e.g., 'cv_volume_88907'
    name: str
    item_type: str = "comic"
    reason: str = None

@router.post("/franchises/ban")
def admin_ban_franchise(
    body: BanFranchiseRequest,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    from app.models.social import BlockedFranchise, MediaItemReport
    from app.models.library import UserLibraryItem
    from app.models.list_item import ListItem
    from app.models.review import MediaReview

    try:
        existing = db.query(BlockedFranchise).filter(
            BlockedFranchise.target_id == body.target_id
        ).first()

        if not existing:
            blocked = BlockedFranchise(
                target_type=body.target_type,
                target_id=body.target_id,
                name=body.name,
                item_type=body.item_type,
                reason=body.reason or f"Bloqueo de {body.target_type} explícito/no deseado"
            )
            db.add(blocked)

        # Purge items matching this name from library, lists, reviews and active reports
        if body.name and len(body.name.strip()) >= 3:
            name_pattern = f"%{body.name.strip()}%"
            try:
                db.query(UserLibraryItem).filter(UserLibraryItem.title.ilike(name_pattern)).delete(synchronize_session=False)
                db.query(ListItem).filter(ListItem.title.ilike(name_pattern)).delete(synchronize_session=False)
                db.query(MediaReview).filter(MediaReview.title.ilike(name_pattern)).delete(synchronize_session=False)
                # Purge all matching active media reports in one go
                db.query(MediaItemReport).filter(MediaItemReport.title.ilike(name_pattern)).delete(synchronize_session=False)
            except Exception as e:
                print(f"Notice purging matching franchise titles: {e}")

        db.commit()
        return {
            "success": True,
            "message": f"La {body.target_type} '{body.name}' ({body.target_id}) fue bloqueada. Todos sus números, entregas y reportes fueron eliminados."
        }
    except Exception as err:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error al banear saga/editorial: {str(err)}"
        )

@router.delete("/franchises/unban/{blocked_id}")
def admin_unban_franchise(
    blocked_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    from app.models.social import BlockedFranchise
    blocked = db.query(BlockedFranchise).filter(BlockedFranchise.id == blocked_id).first()
    if not blocked:
        raise HTTPException(status_code=404, detail="Saga/editorial bloqueada no encontrada.")
    db.delete(blocked)
    db.commit()
    return {"success": True, "message": f"'{blocked.name}' fue desbloqueada exitosamente."}

@router.get("/reports/users")
def admin_list_user_reports(
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    from app.models.social import UserReport
    rows = db.query(UserReport).order_by(UserReport.created_at.desc()).all()
    return [
        {
            "id": r.id,
            "reporter_id": r.reporter_id,
            "reporter_username": r.reporter.username if r.reporter else None,
            "reported_user_id": r.reported_user_id,
            "reported_username": r.reported_user.username if r.reported_user else None,
            "reason": r.reason,
            "details": r.details,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@router.delete("/reports/users/{report_id}")
def admin_dismiss_user_report(
    report_id: int,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    from app.models.social import UserReport
    report = db.query(UserReport).filter(UserReport.id == report_id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Reporte no encontrado")
    db.delete(report)
    db.commit()
    return {"status": "ok"}


@router.delete("/reports/media/{report_id}")
def admin_dismiss_media_report(
    report_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    from app.models.social import MediaItemReport
    report = db.query(MediaItemReport).filter(MediaItemReport.id == report_id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Reporte no encontrado.")
    db.delete(report)
    db.commit()
    return {"success": True, "message": "Reporte desestimado."}

@router.delete("/reports/comment/{report_id}")
def admin_dismiss_comment_report(
    report_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    from app.models.social import CommentReport
    report = db.query(CommentReport).filter(CommentReport.id == report_id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Reporte no encontrado.")
    db.delete(report)
    db.commit()
    return {"success": True, "message": "Reporte desestimado."}

@router.delete("/reports/activity-comment/{report_id}")
def admin_dismiss_activity_comment_report(
    report_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    from app.models.social import ActivityCommentReport
    report = db.query(ActivityCommentReport).filter(ActivityCommentReport.id == report_id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Reporte no encontrado.")
    db.delete(report)
    db.commit()
    return {"success": True, "message": "Reporte desestimado."}

@router.delete("/reports/review/{report_id}")
def admin_dismiss_review_report(
    report_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    from app.models.review import MediaReviewReport
    report = db.query(MediaReviewReport).filter(MediaReviewReport.id == report_id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Reporte no encontrado.")
    db.delete(report)
    db.commit()
    return {"success": True, "message": "Reporte desestimado."}

@router.delete("/reports/list/{report_id}")
def admin_dismiss_list_report(
    report_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    report = db.query(ListReport).filter(ListReport.id == report_id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Reporte no encontrado.")
    db.delete(report)
    db.commit()
    return {"success": True, "message": "Reporte desestimado."}

@router.delete("/reports/extension/{report_id}")
def admin_dismiss_extension_report(
    report_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    from app.models.addition import AdditionReport
    report = db.query(AdditionReport).filter(AdditionReport.id == report_id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Reporte no encontrado.")
    db.delete(report)
    db.commit()
    return {"success": True, "message": "Reporte desestimado."}

@router.delete("/reports/extension-comment/{report_id}")
def admin_dismiss_extension_comment_report(
    report_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    from app.models.addition import AdditionCommentReport
    report = db.query(AdditionCommentReport).filter(AdditionCommentReport.id == report_id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Reporte no encontrado.")
    db.delete(report)
    db.commit()
    return {"success": True, "message": "Reporte desestimado."}

@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_user(
    user_id: int,
    current_admin: User = Depends(get_current_admin),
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

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    if user.is_admin:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot delete an admin account")
        
    # 0. Cancel Dodo Payments subscription if active
    if user.dodo_subscription_id:
        try:
            import asyncio
            from app.api.v1.payments import cancel_dodo_subscription_direct
            try:
                loop = asyncio.get_event_loop()
                if loop.is_running():
                    asyncio.create_task(cancel_dodo_subscription_direct(user.dodo_subscription_id))
                else:
                    loop.run_until_complete(cancel_dodo_subscription_direct(user.dodo_subscription_id))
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

    # 4. Delete user (cascades to owned lists)
    db.delete(user)
    db.commit()
    return None

@router.delete("/users/{user_id}/shelf")
def admin_delete_user_shelf(
    user_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    from app.models.library import UserLibraryItem
    from app.models.consumption import ConsumptionHistory
    from app.models.activity import UserActivityLog
    from app.models.review import MediaReview, MediaReviewVote, MediaReviewReport
    from app.models.item_progress import ItemProgress
    from app.models.list import ReadingList

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")

    # 1. Fetch user shelf items (excluding music, so music is preserved)
    shelf_items = db.query(UserLibraryItem).filter(
        UserLibraryItem.user_id == user_id,
        UserLibraryItem.item_type != "music"
    ).all()

    # Track auto-generated reading lists to clean up
    tracking_list_ids = [it.tracking_list_id for it in shelf_items if it.tracking_list_id]

    # Detach tracking lists so foreign keys don't block deletion
    for it in shelf_items:
        it.tracking_list_id = None
    db.flush()

    # Delete all non-music library items (removes works, status, and favorites/destacados)
    for it in shelf_items:
        db.delete(it)
    db.flush()

    # Delete the user's private auto-generated tracking lists (e.g. series / comic tracking)
    if tracking_list_ids:
        db.query(ReadingList).filter(
            ReadingList.id.in_(tracking_list_ids),
            ReadingList.creator_id == user_id
        ).delete(synchronize_session=False)

    # 2. Wipe item progress (episodes watched, comic issues read, pages read)
    db.query(ItemProgress).filter(ItemProgress.user_id == user_id).delete(synchronize_session=False)

    # 3. Wipe consumption history (except music)
    db.query(ConsumptionHistory).filter(
        ConsumptionHistory.user_id == user_id,
        ConsumptionHistory.item_type != "music"
    ).delete(synchronize_session=False)

    # 4. Wipe user's media reviews and ratings (reseñas y valoraciones)
    user_reviews = db.query(MediaReview).filter(
        MediaReview.user_id == user_id,
        MediaReview.item_type != "music"
    ).all()
    user_review_ids = [r.id for r in user_reviews]
    if user_review_ids:
        db.query(MediaReviewVote).filter(MediaReviewVote.review_id.in_(user_review_ids)).delete(synchronize_session=False)
        db.query(MediaReviewReport).filter(MediaReviewReport.review_id.in_(user_review_ids)).delete(synchronize_session=False)
        db.query(MediaReview).filter(MediaReview.parent_id.in_(user_review_ids)).delete(synchronize_session=False)
        db.query(MediaReview).filter(MediaReview.id.in_(user_review_ids)).delete(synchronize_session=False)

    # 5. Wipe media/shelf-related activity logs for this user (preserving guide creations and general social activity)
    shelf_activity_types = [
        "item_added_to_library", "item_status_changed", "item_progress",
        "item_completed", "item_reviewed", "item_rated", "item_favorited",
        "item_unfavorited", "shelf_add", "item_added"
    ]
    db.query(UserActivityLog).filter(
        UserActivityLog.user_id == user_id,
        (
            UserActivityLog.activity_type.in_(shelf_activity_types) |
            UserActivityLog.activity_type.startswith("item_")
        ),
        UserActivityLog.item_type != "music"
    ).delete(synchronize_session=False)

    db.commit()

    return {
        "success": True,
        "message": f"Estantería de '{user.username}' eliminada por completo."
    }

@router.delete("/lists/{list_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_list(
    list_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
    if not reading_list:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reading list not found")

    list_title = reading_list.title
    db.query(ListReport).filter(ListReport.list_id == list_id).delete(synchronize_session=False)
    db.delete(reading_list)
    db.commit()
    from app.models.admin_log import record_admin_action
    record_admin_action(
        db, current_admin, "delete_list",
        target_type="list", target_id=list_id, target_label=list_title or f"Guía #{list_id}",
        details="Guía eliminada por moderación"
    )
    return None

@router.delete("/comments/{comment_id}")
def admin_delete_comment(
    comment_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    comment = db.query(Comment).filter(Comment.id == comment_id).first()
    if not comment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Comment not found")

    # Purge all pending reports for this comment (even if soft-deleted due to replies)
    db.query(CommentReport).filter(CommentReport.comment_id == comment_id).delete(synchronize_session=False)

    has_replies = db.query(Comment).filter(Comment.parent_id == comment.id).count() > 0
    if has_replies:
        comment.is_deleted = True
        comment.content = None
        db.commit()
    else:
        parent_id_val = comment.parent_id
        db.delete(comment)
        db.commit()
        if parent_id_val:
            parent = db.query(Comment).filter(Comment.id == parent_id_val).first()
            if parent and getattr(parent, 'is_deleted', False):
                if db.query(Comment).filter(Comment.parent_id == parent_id_val).count() == 0:
                    db.delete(parent)
                    db.commit()

    from app.services.activity_service import ActivityService
    ActivityService.delete_activity(
        db=db,
        user_id=comment.user_id,
        activity_type="guide_commented",
        entity_id=str(comment_id)
    )
    from app.models.admin_log import record_admin_action
    record_admin_action(
        db, current_admin, "delete_comment",
        target_type="comment", target_id=comment_id, target_label=f"Comentario guía #{comment_id}",
        details="Eliminado por moderación"
    )
    return {"success": True, "message": "Comentario eliminado."}

@router.delete("/activity-comments/{comment_id}")
def admin_delete_activity_comment(
    comment_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    from app.models.social import ActivityComment, ActivityCommentReport
    comment = db.query(ActivityComment).filter(ActivityComment.id == comment_id).first()
    if not comment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Comment not found")

    # Purge all pending reports for this activity comment (even if soft-deleted due to replies)
    db.query(ActivityCommentReport).filter(ActivityCommentReport.comment_id == comment_id).delete(synchronize_session=False)

    has_replies = db.query(ActivityComment).filter(ActivityComment.parent_id == comment.id).count() > 0
    if has_replies:
        comment.is_deleted = True
        comment.content = None
        comment.media_url = None
        comment.media_type = None
        comment.audio_url = None
        db.commit()
    else:
        parent_id_val = comment.parent_id
        db.delete(comment)
        db.commit()
        if parent_id_val:
            parent = db.query(ActivityComment).filter(ActivityComment.id == parent_id_val).first()
            if parent and getattr(parent, 'is_deleted', False):
                if db.query(ActivityComment).filter(ActivityComment.parent_id == parent_id_val).count() == 0:
                    db.delete(parent)
                    db.commit()

    from app.models.admin_log import record_admin_action
    record_admin_action(
        db, current_admin, "delete_activity_comment",
        target_type="activity_comment", target_id=comment_id, target_label=f"Comentario social #{comment_id}",
        details="Eliminado por moderación"
    )
    return {"success": True, "message": "Comentario eliminado."}

@router.delete("/reviews/{review_id}")
def admin_delete_review(
    review_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    review = db.query(MediaReview).filter(MediaReview.id == review_id).first()
    if not review:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Review not found")

    # Purge all pending reports for this review/comment (even if soft-deleted due to replies)
    db.query(MediaReviewReport).filter(MediaReviewReport.review_id == review_id).delete(synchronize_session=False)

    has_replies = db.query(MediaReview).filter(MediaReview.parent_id == review.id).count() > 0
    review_id_val = review.id
    if has_replies:
        review.is_deleted = True
        review.content = None
        review.media_url = None
        review.media_type = None
        review.rating = None
        db.commit()
    else:
        parent_id_val = review.parent_id
        db.delete(review)
        db.commit()
        if parent_id_val:
            parent = db.query(MediaReview).filter(MediaReview.id == parent_id_val).first()
            if parent and getattr(parent, 'is_deleted', False):
                if db.query(MediaReview).filter(MediaReview.parent_id == parent_id_val).count() == 0:
                    db.delete(parent)
                    db.commit()

    from app.services.activity_service import ActivityService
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
    return {"success": True, "message": "Reseña o comentario eliminado."}


# -------------------------------------------------------------
# User Management Endpoints
# -------------------------------------------------------------

from datetime import datetime, timezone, timedelta
from app.api.v1.users import check_user_is_pro, trim_downgraded_user_favorites, downgrade_user_to_free, get_effective_plan_tier

@router.get("/users")
def admin_get_users(
    q: str = "",
    plan: str = "",
    status_filter: str = "",
    page: int = 1,
    limit: int = 50,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """
    Search, filter, and paginate all registered users with admin and moderation metadata.
    """
    # Auto-downgrade any non-admin/VIP users whose pro_expires_at has passed
    now = datetime.now(timezone.utc)
    expired_users = db.query(User).filter(
        User.is_pro == True,
        User.is_admin == False,
        User.is_vip == False,
        User.pro_expires_at.isnot(None),
        User.pro_expires_at <= now
    ).all()
    if expired_users:
        for eu in expired_users:
            downgrade_user_to_free(eu, db)
        db.commit()

    query = db.query(User)
    if q.strip():
        search_term = f"%{q.strip()}%"
        query = query.filter(
            (User.username.ilike(search_term)) | (User.email.ilike(search_term))
        )

    plan_norm = (plan or "").lower().strip()
    if plan_norm == "free":
        query = query.filter(User.is_pro == False, User.is_vip == False, User.is_admin == False)
    elif plan_norm == "vip":
        query = query.filter(User.is_vip == True)
    elif plan_norm == "streaming":
        query = query.filter(User.is_pro == True, User.is_vip == False, User.is_admin == False, User.plan_tier == "streaming")
    elif plan_norm == "reading":
        query = query.filter(User.is_pro == True, User.is_vip == False, User.is_admin == False, User.plan_tier == "reading")
    elif plan_norm == "premium":
        query = query.filter(
            User.is_pro == True,
            User.is_vip == False,
            User.is_admin == False,
            ((User.plan_tier == "premium") | (User.plan_tier.is_(None)))
        )

    st_norm = (status_filter or "").lower().strip()
    if st_norm == "suspended":
        query = query.filter(User.is_suspended == True)
    elif st_norm == "cancelling":
        query = query.filter(User.is_pro == True, User.is_pro_cancelled == True)
    
    total = query.count()
    users = query.order_by(User.id.desc()).offset((page - 1) * limit).limit(limit).all()
    
    user_ids = [u.id for u in users]
    tracker_list_ids = set()
    if user_ids:
        tracker_list_rows = db.query(UserLibraryItem.tracking_list_id).filter(
            UserLibraryItem.user_id.in_(user_ids),
            UserLibraryItem.tracking_list_id.isnot(None)
        ).all()
        tracker_list_ids = {r[0] for r in tracker_list_rows if r[0]}

    real_lists_count_by_user = {}
    if user_ids:
        all_user_lists = db.query(ReadingList.creator_id, ReadingList.id).filter(
            ReadingList.creator_id.in_(user_ids)
        ).all()
        for creator_id, list_id in all_user_lists:
            if list_id not in tracker_list_ids:
                real_lists_count_by_user[creator_id] = real_lists_count_by_user.get(creator_id, 0) + 1

    formatted_users = []
    for u in users:
        formatted_users.append({
            "id": u.id,
            "username": u.username,
            "email": u.email,
            "photo_url": u.photo_url,
            "banner_url": u.banner_url,
            "created_at": u.created_at,
            "is_admin": u.is_admin,
            "is_vip": bool(u.is_vip),
            "is_pro": check_user_is_pro(u),
            "is_pro_paid": bool(u.is_pro),
            "plan_tier": get_effective_plan_tier(u),
            "billing_cycle": getattr(u, "billing_cycle", None),
            "is_pro_cancelled": bool(u.is_pro_cancelled),
            "has_active_subscription": bool(u.dodo_subscription_id and not u.is_pro_cancelled),
            "pro_expires_at": u.pro_expires_at,
            "is_suspended": bool(u.is_suspended),
            "suspended_until": (u.suspended_until.replace(tzinfo=timezone.utc).isoformat() if u.suspended_until and u.suspended_until.tzinfo is None else (u.suspended_until.isoformat() if u.suspended_until else None)),
            "suspension_reason": u.suspension_reason,
            "admin_warning": u.admin_warning,
            "admin_warning_at": u.admin_warning_at,
            "lists_count": real_lists_count_by_user.get(u.id, 0),
            "profile_color": u.profile_color
        })


    return {
        "total": total,
        "page": page,
        "limit": limit,
        "users": formatted_users
    }


class ToggleVipRequest(BaseModel):
    is_vip: bool

@router.post("/users/{user_id}/vip")
def admin_toggle_vip(
    user_id: int,
    req: ToggleVipRequest,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.is_admin:
        raise HTTPException(status_code=400, detail="Los administradores ya poseen todos los beneficios y no requieren VIP.")
        
    user.is_vip = req.is_vip
    if not req.is_vip and not user.is_pro and not user.is_admin:
        user.blur_unwatched_episodes = False
    db.commit()
    from app.models.admin_log import record_admin_action
    record_admin_action(
        db, current_admin, "toggle_vip",
        target_type="user", target_id=user.id, target_label=f"@{user.username}",
        details="VIP activado" if req.is_vip else "VIP removido"
    )
    return {"message": f"User VIP status set to {req.is_vip}", "is_vip": user.is_vip, "is_pro": check_user_is_pro(user)}


class GrantProRequest(BaseModel):
    months: int = 1
    plan_tier: str = "premium"  # streaming, reading, premium

@router.post("/users/{user_id}/grant-pro")
def admin_grant_pro(
    user_id: int,
    req: GrantProRequest,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    from app.models.admin_log import record_admin_action
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    if user.is_admin or user.is_vip:
        raise HTTPException(
            status_code=400,
            detail="Los administradores y usuarios VIP ya poseen todos los beneficios de Premium de forma permanente."
        )
    
    if req.months <= 0:
        raise HTTPException(status_code=400, detail="Months must be greater than 0")

    target_tier = (req.plan_tier or "premium").lower().strip()
    if target_tier not in ("streaming", "reading", "premium"):
        target_tier = "premium"

    now = datetime.now(timezone.utc)
    base_time = now
    if user.pro_expires_at:
        exp = user.pro_expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp > now:
            base_time = exp

    # If user had a cancelled Dodo subscription waiting for period end, detach it so Dodo's
    # expiration webhook/reconcile doesn't overwrite the gifted months.
    if user.dodo_subscription_id and user.is_pro_cancelled:
        user.dodo_subscription_id = None

    user.pro_expires_at = base_time + timedelta(days=req.months * 30)
    user.is_pro = True
    user.is_pro_cancelled = False
    user.plan_tier = target_tier
    db.commit()

    record_admin_action(
        db, current_admin, "grant_pro",
        target_type="user", target_id=user.id, target_label=f"@{user.username}",
        details=f"+{req.months} mes(es) de {target_tier} (vence {user.pro_expires_at.strftime('%Y-%m-%d')})"
    )
    return {
        "message": f"Granted {req.months} month(s) of {target_tier.capitalize()}",
        "pro_expires_at": user.pro_expires_at,
        "plan_tier": user.plan_tier,
        "is_pro": check_user_is_pro(user)
    }


class WarnUserRequest(BaseModel):
    message: str

@router.post("/users/{user_id}/warn")
def admin_warn_user(
    user_id: int,
    req: WarnUserRequest,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.is_admin:
        raise HTTPException(status_code=400, detail="Cannot warn an admin account")

    clean_msg = req.message.strip()
    user.admin_warning = clean_msg
    user.admin_warning_at = datetime.now(timezone.utc)
    user.admin_warning_seen_at = None

    # Send in-app notification to the warned user
    from app.models.social import Notification
    import json
    notif = Notification(
        recipient_id=user.id,
        actor_id=current_admin.id,
        notification_type="admin_warning",
        entity_type="moderation",
        entity_id=str(user.id),
        extra_data_json=json.dumps({"message": clean_msg})
    )
    db.add(notif)

    db.commit()
    from app.models.admin_log import record_admin_action
    record_admin_action(
        db, current_admin, "warn_user",
        target_type="user", target_id=user.id, target_label=f"@{user.username}",
        details=user.admin_warning
    )
    return {"message": "Warning sent to user", "admin_warning": user.admin_warning}


@router.delete("/users/{user_id}/warn")
def admin_clear_warning(
    user_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    prev_warning = user.admin_warning
    user.admin_warning = None
    user.admin_warning_at = None
    user.admin_warning_seen_at = None
    db.commit()
    db.refresh(user)

    record_admin_action(
        db, current_admin, "clear_warning",
        target_type="user", target_id=user.id, target_label=f"@{user.username}",
        details=prev_warning or "Cleared warning"
    )
    return {"message": "Warning cleared", "admin_warning": None, "admin_warning_at": None}


@router.get("/users/{user_id}/warnings")
def admin_get_user_warnings(
    user_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    from app.models.admin_log import AdminAuditLog
    logs = (
        db.query(AdminAuditLog)
        .filter(
            AdminAuditLog.target_type == "user",
            AdminAuditLog.target_id == user_id,
            AdminAuditLog.action.in_(["warn_user", "clear_warning"])
        )
        .order_by(AdminAuditLog.created_at.desc())
        .limit(50)
        .all()
    )
    return [
        {
            "id": log.id,
            "action": log.action,
            "details": log.details,
            "admin_username": log.admin_username,
            "created_at": log.created_at.isoformat() if log.created_at else None,
        }
        for log in logs
    ]


class SuspendUserRequest(BaseModel):
    duration_value: int | None = None
    duration_unit: str = "days"  # "hours", "days", "weeks", "months", "years", "permanent"
    value: int | None = None
    unit: str | None = None
    reason: str = ""

@router.post("/users/{user_id}/suspend")
def admin_suspend_user(
    user_id: int,
    req: SuspendUserRequest,
    background_tasks: BackgroundTasks,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.is_admin:
        raise HTTPException(status_code=400, detail="Cannot suspend an admin account")

    user.is_suspended = True
    user.suspension_reason = req.reason.strip() or "Violación de las Normas de la Comunidad"
    
    dur_val = req.duration_value if req.duration_value is not None else req.value
    dur_unit = req.unit if req.unit else (req.duration_unit or "days")

    now = datetime.now(timezone.utc)
    if dur_unit == "permanent" or dur_val is None or dur_val <= 0:
        user.suspended_until = None
    elif dur_unit == "hours":
        user.suspended_until = now + timedelta(hours=dur_val)
    elif dur_unit == "weeks":
        user.suspended_until = now + timedelta(weeks=dur_val)
    elif dur_unit == "months":
        user.suspended_until = now + timedelta(days=dur_val * 30)
    elif dur_unit == "years":
        user.suspended_until = now + timedelta(days=dur_val * 365)
    else:  # default "days"
        user.suspended_until = now + timedelta(days=dur_val)

    db.commit()
    from app.models.admin_log import record_admin_action
    susp_until_str = "permanente" if not user.suspended_until else f"hasta {user.suspended_until.strftime('%Y-%m-%d')}"
    record_admin_action(
        db, current_admin, "suspend_user",
        target_type="user", target_id=user.id, target_label=f"@{user.username}",
        details=f"{user.suspension_reason} ({susp_until_str})"
    )

    # Send suspension email in background
    if user.email:
        user_lang = getattr(user, 'preferred_language', 'es') or 'es'
        background_tasks.add_task(
            EmailService.send_suspension_email,
            to_email=user.email,
            username=user.username,
            reason=user.suspension_reason,
            suspended_until=user.suspended_until,
            lang=user_lang
        )

    return {
        "message": "User suspended successfully",
        "is_suspended": True,
        "suspended_until": (user.suspended_until.replace(tzinfo=timezone.utc).isoformat() if user.suspended_until and user.suspended_until.tzinfo is None else (user.suspended_until.isoformat() if user.suspended_until else None)),
        "suspension_reason": user.suspension_reason
    }



@router.post("/users/{user_id}/unsuspend")
def admin_unsuspend_user(
    user_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    user.is_suspended = False
    user.suspended_until = None
    user.suspension_reason = None
    db.commit()
    from app.models.admin_log import record_admin_action
    record_admin_action(
        db, current_admin, "unsuspend_user",
        target_type="user", target_id=user.id, target_label=f"@{user.username}",
        details="Suspensión levantada"
    )
    return {"message": "User suspension removed", "is_suspended": False}


@router.post("/users/{user_id}/cancel-subscription")
async def admin_cancel_user_subscription(
    user_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """
    Cancels an active subscription for a specific user (only if not admin and not VIP).
    """
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if user.is_admin:
        raise HTTPException(status_code=400, detail="No aplica para cuentas de Administradores.")
    if user.is_vip:
        raise HTTPException(status_code=400, detail="No aplica para usuarios con estatus VIP.")

    sub_id = user.dodo_subscription_id
    if sub_id:
        from app.api.v1.payments import cancel_dodo_subscription_direct
        sub_info = await cancel_dodo_subscription_direct(sub_id)
        user.is_pro_cancelled = True
        if sub_info and sub_info.get("next_billing_date"):
            nb = sub_info["next_billing_date"]
            try:
                if isinstance(nb, str):
                    user.pro_expires_at = datetime.fromisoformat(nb.replace("Z", "+00:00"))
                elif isinstance(nb, datetime):
                    user.pro_expires_at = nb
            except Exception:
                pass
        db.commit()
        return {
            "message": f"Suscripción de Dodo Payments cancelada con éxito para @{user.username}. Mantendrá acceso hasta el fin de ciclo.",
            "is_pro": check_user_is_pro(user),
            "is_pro_cancelled": True,
            "pro_expires_at": user.pro_expires_at
        }
    else:
        user.is_pro = False
        user.is_pro_cancelled = False
        user.pro_expires_at = None
        user.banner_url = None
        user.background_url = None
        user.profile_color = None
        user.blur_unwatched_episodes = False
        trim_downgraded_user_favorites(db, user.id)
        db.commit()
        return {
            "message": f"Beneficio Premium cancelado para @{user.username}.",
            "is_pro": False,
            "is_pro_cancelled": False,
            "pro_expires_at": None
        }


@router.post("/users/{user_id}/revoke-pro")
def admin_revoke_user_pro(
    user_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """
    Immediately revokes Pro/Premium status from a user.
    """
    from app.models.admin_log import record_admin_action
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.is_admin or user.is_vip:
        raise HTTPException(status_code=400, detail="No aplica para Administradores ni usuarios VIP.")

    downgrade_user_to_free(user, db)
    db.commit()
    record_admin_action(
        db, current_admin, "revoke_pro",
        target_type="user", target_id=user.id, target_label=f"@{user.username}",
        details="Acceso Premium revocado inmediatamente"
    )
    return {
        "message": f"Acceso Premium revocado de forma inmediata para @{user.username}.",
        "is_pro": False,
        "is_pro_cancelled": False,
        "pro_expires_at": None
    }


@router.post("/users/{user_id}/sync-subscription")
async def admin_sync_user_subscription(
    user_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """
    Checks the real status in Dodo Payments and synchronizes with local database.
    """
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    from app.api.v1.payments import get_dodo_client
    from app.core.config import settings

    now = datetime.now(timezone.utc)

    if not user.dodo_subscription_id or not settings.DODO_PAYMENTS_API_KEY:
        if user.pro_expires_at:
            exp = user.pro_expires_at
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            if exp <= now:
                user.is_pro = False
                user.is_pro_cancelled = False
                user.pro_expires_at = None
                user.banner_url = None
                user.background_url = None
                user.profile_color = None
                user.blur_unwatched_episodes = False
                trim_downgraded_user_favorites(db, user.id)
                db.commit()
        return {
            "message": f"Estado verificado para @{user.username}.",
            "is_pro": check_user_is_pro(user),
            "is_pro_cancelled": bool(user.is_pro_cancelled),
            "pro_expires_at": user.pro_expires_at,
            "dodo_status": "none"
        }

    client = get_dodo_client()
    try:
        sub = await client.subscriptions.retrieve(subscription_id=user.dodo_subscription_id)
        sub_status = str(getattr(sub, 'status', '')).lower()
        next_billing = getattr(sub, 'next_billing_date', None) or getattr(sub, 'expires_at', None)
        cancel_at_period_end = getattr(sub, 'cancel_at_next_billing_date', False)

        if sub_status in ['cancelled', 'expired', 'failed']:
            downgrade_user_to_free(user, db)
            db.commit()
            return {
                "message": f"Suscripción en Dodo finalizada ({sub_status}). Usuario degradado al plan Gratuito.",
                "is_pro": False,
                "is_pro_cancelled": False,
                "pro_expires_at": None,
                "dodo_status": sub_status
            }
        elif sub_status in ['active', 'trialing']:
            user.is_pro = True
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
                        return {
                            "message": "El período de la suscripción ya finalizó. Usuario degradado.",
                            "is_pro": False,
                            "is_pro_cancelled": False,
                            "pro_expires_at": None,
                            "dodo_status": "period_ended"
                        }
            db.commit()
            return {
                "message": f"Suscripción sincronizada ({sub_status}).",
                "is_pro": user.is_pro,
                "is_pro_cancelled": user.is_pro_cancelled,
                "pro_expires_at": user.pro_expires_at,
                "dodo_status": sub_status
            }
        else:
            return {
                "message": f"Estado en Dodo: {sub_status}",
                "is_pro": user.is_pro,
                "is_pro_cancelled": user.is_pro_cancelled,
                "pro_expires_at": user.pro_expires_at,
                "dodo_status": sub_status
            }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error consultando Dodo Payments: {str(e)}")


from sqlalchemy import text
from app.core.security import create_access_token

class ChangeUserIdRequest(BaseModel):
    new_id: int

@router.post("/users/{user_id}/change-id")
def admin_change_user_id(
    user_id: int,
    req: ChangeUserIdRequest,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """
    Safely migrates a user to a specific new ID in cascade across all PostgreSQL/SQLite relations.
    """
    target_user = db.query(User).filter(User.id == user_id).first()
    if not target_user:
        raise HTTPException(status_code=404, detail="Usuario no encontrado.")

    new_id = req.new_id
    if new_id <= 0:
        raise HTTPException(status_code=400, detail="El nuevo ID debe ser un número entero positivo mayor a 0.")

    if new_id == target_user.id:
        return {"success": True, "message": f"El usuario ya posee el ID {new_id}.", "new_id": new_id, "access_token": None}
    
    # Verify new_id is not already in use
    existing_user = db.query(User).filter(User.id == new_id).first()
    if existing_user:
        raise HTTPException(
            status_code=400, 
            detail=f"El ID {new_id} ya está en uso por el usuario @{existing_user.username} ({existing_user.email})."
        )
    
    old_id = target_user.id
    target_username = str(target_user.username)
    is_self = (current_admin.id == old_id)
    
    from sqlalchemy import inspect
    inspector = inspect(db.bind)
    existing_tables = set(inspector.get_table_names()) if db.bind else set()
    
    all_child_refs = [
        ("user_library_items", "user_id"),
        ("item_progress", "user_id"),
        ("reading_lists", "creator_id"),
        ("saved_lists", "user_id"),
        ("consumptions", "user_id"),
        ("user_activity_logs", "user_id"),
        ("list_additions", "user_id"),
        ("addition_votes", "user_id"),
        ("addition_comments", "user_id"),
        ("list_addition_votes", "user_id"),
        ("user_adopted_additions", "user_id"),
        ("list_addition_reports", "user_id"),
        ("list_reports", "user_id"),
        ("comments", "user_id"),
        ("comment_votes", "user_id"),
        ("comment_reports", "user_id"),
        ("list_votes", "user_id"),
        ("list_ratings", "user_id"),
        ("media_reviews", "user_id"),
        ("media_review_votes", "user_id"),
        ("media_review_reports", "user_id"),
        ("follows", "follower_id"),
        ("follows", "followed_id"),
    ]
    
    child_refs = [(tbl, col) for tbl, col in all_child_refs if tbl in existing_tables]
    
    is_postgres = (db.bind.dialect.name == "postgresql") if db.bind else False
    
    try:
        # Step 1: Read existing user record
        user_row = db.execute(text("SELECT * FROM users WHERE id = :old_id"), {"old_id": old_id}).mappings().first()
        if not user_row:
            raise Exception("Usuario no encontrado.")
            
        user_dict = dict(user_row)
        user_dict["id"] = new_id
        user_dict["refresh_token"] = None
        
        # Temporarily rename old user's unique fields to avoid unique constraint collisions
        temp_username = f"__tmp_{old_id}_{user_dict['username']}"
        temp_email = f"__tmp_{old_id}_{user_dict['email']}"
        db.execute(text("UPDATE users SET username = :tu, email = :te WHERE id = :old_id"), {
            "tu": temp_username,
            "te": temp_email,
            "old_id": old_id
        })
        
        # Insert cloned user with new_id and original username/email
        cols = [k for k in user_dict.keys()]
        placeholders = [f":{k}" for k in cols]
        insert_sql = f"INSERT INTO users ({', '.join(cols)}) VALUES ({', '.join(placeholders)})"
        db.execute(text(insert_sql), user_dict)
        
        # Step 2: Relink all child relations to new_id (foreign keys remain 100% valid)
        for table, col in child_refs:
            try:
                db.execute(
                    text(f"UPDATE {table} SET {col} = :new_id WHERE {col} = :old_id"),
                    {"new_id": new_id, "old_id": old_id}
                )
            except Exception as table_err:
                print(f"Notice updating {table}.{col}: {table_err}")
                
        # Step 3: Delete old temporary user row
        db.execute(text("DELETE FROM users WHERE id = :old_id"), {"old_id": old_id})
        
        # Step 4: Adjust PostgreSQL sequence if applicable
        if is_postgres:
            try:
                db.execute(text("SELECT setval('users_id_seq', (SELECT COALESCE(MAX(id), 1) FROM users));"))
            except Exception:
                pass
            
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Error al cambiar el ID: {str(e)}")


    return {
        "success": True,
        "message": f"¡El usuario @{target_username} fue cambiado al ID {new_id} exitosamente!",
        "new_id": new_id,
        "is_self": is_self
    }


class AdminChangeUsernameRequest(BaseModel):
    username: str

@router.put("/users/{user_id}/username")
def admin_change_username(
    user_id: int,
    body: AdminChangeUsernameRequest,
    request: Request,
    background_tasks: BackgroundTasks,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    import re
    from sqlalchemy import func
    from app.services.email import EmailService

    new_username = body.username.strip()

    if len(new_username) < 3 or len(new_username) > 30:
        raise HTTPException(
            status_code=400,
            detail="El nombre de usuario debe tener entre 3 y 30 caracteres."
        )

    if not re.match(r"^[a-zA-Z0-9_\-\.]+$", new_username):
        raise HTTPException(
            status_code=400,
            detail="El nombre de usuario solo puede contener letras, números, guiones y puntos (sin espacios ni caracteres especiales)."
        )

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Usuario no encontrado.")

    is_self = (current_admin.id == user.id)

    if user.username.lower() == new_username.lower():
        # Just update capitalization if same
        user.username = new_username
        db.commit()
        return {
            "success": True,
            "message": f"Nombre de usuario actualizado a @{new_username}.",
            "new_username": new_username,
            "is_self": is_self
        }

    # Check uniqueness
    existing = db.query(User).filter(
        func.lower(User.username) == new_username.lower(),
        User.id != user_id
    ).first()
    if existing:
        raise HTTPException(
            status_code=400,
            detail=f"El nombre de usuario '@{new_username}' ya está en uso por otra cuenta."
        )

    old_username = user.username
    user_email = user.email
    user.username = new_username
    db.commit()

    # Send notification email if another user was modified by admin
    if not is_self and user_email:
        lang = getattr(user, 'preferred_language', None) or (request.headers.get("accept-language") or "es")[:2].lower()
        background_tasks.add_task(
            EmailService.send_username_changed_email,
            to_email=user_email,
            old_username=old_username,
            new_username=new_username,
            lang=lang
        )

    return {
        "success": True,
        "message": f"¡Nombre de usuario de @{old_username} cambiado a @{new_username} exitosamente!",
        "new_username": new_username,
        "is_self": is_self
    }


# -------------------------------------------------------------
# Admin Dashboard Metrics, Audit Log, and External APIs Health
# -------------------------------------------------------------

@router.get("/metrics")
def admin_get_metrics(
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    from app.models.social import MediaItemReport, ActivityComment, ActivityCommentReport
    from app.models.list import VisibilityEnum

    now = datetime.now(timezone.utc)
    cutoff_24h = now - timedelta(hours=24)
    cutoff_7d = now - timedelta(days=7)
    cutoff_30d = now - timedelta(days=30)

    all_users = db.query(User).all()
    total_users = len(all_users)
    new_24h = 0
    new_7d = 0
    new_30d = 0
    plans = {"free": 0, "streaming": 0, "reading": 0, "premium": 0, "vip": 0}
    suspended_count = 0
    cancelling_count = 0
    estimated_mrr = 0.0

    for u in all_users:
        created = u.created_at
        if created:
            if created.tzinfo is None:
                created = created.replace(tzinfo=timezone.utc)
            if created >= cutoff_24h:
                new_24h += 1
            if created >= cutoff_7d:
                new_7d += 1
            if created >= cutoff_30d:
                new_30d += 1

        if u.is_suspended:
            suspended_count += 1
        if u.is_pro and u.is_pro_cancelled:
            cancelling_count += 1

        if u.is_vip or u.is_admin:
            plans["vip"] += 1
        elif check_user_is_pro(u):
            tier = get_effective_plan_tier(u)
            if tier in ("streaming", "reading", "premium"):
                plans[tier] += 1
            else:
                plans["premium"] += 1
            # Count MRR only for paying Dodo subscriptions
            if u.dodo_subscription_id:
                cycle = (getattr(u, "billing_cycle", None) or "monthly").lower()
                if tier in ("streaming", "reading"):
                    estimated_mrr += 1.99
                elif cycle == "annual":
                    estimated_mrr += 2.50
                else:
                    estimated_mrr += 3.99
        else:
            plans["free"] += 1

    tracker_ids_q = db.query(UserLibraryItem.tracking_list_id).filter(UserLibraryItem.tracking_list_id.isnot(None))
    total_guides = db.query(ReadingList).filter(
        ReadingList.visibility != VisibilityEnum.DRAFT,
        ~ReadingList.id.in_(tracker_ids_q)
    ).count()
    total_reviews = db.query(MediaReview).filter(
        MediaReview.parent_id.is_(None),
        MediaReview.rating.isnot(None),
        MediaReview.is_deleted == False
    ).count()
    total_comments = (
        db.query(Comment).filter(Comment.is_deleted == False).count()
        + db.query(ActivityComment).filter(ActivityComment.is_deleted == False).count()
        + db.query(MediaReview).filter(
            ((MediaReview.parent_id.isnot(None)) | (MediaReview.rating.is_(None))),
            MediaReview.is_deleted == False
        ).count()
    )

    pending_media = db.query(MediaItemReport).count()
    pending_lists = db.query(ListReport).count()
    pending_comments = db.query(CommentReport).count() + db.query(ActivityCommentReport).count()
    pending_reviews = db.query(MediaReviewReport).count()

    return {
        "users": {
            "total": total_users,
            "new_24h": new_24h,
            "new_7d": new_7d,
            "new_30d": new_30d,
            "suspended": suspended_count,
            "cancelling": cancelling_count,
            "plans": plans,
        },
        "revenue": {
            "estimated_mrr_usd": round(estimated_mrr, 2),
        },
        "content": {
            "published_guides": total_guides,
            "reviews": total_reviews,
            "comments": total_comments,
        },
        "reports": {
            "total": pending_media + pending_lists + pending_comments + pending_reviews,
            "media": pending_media,
            "lists": pending_lists,
            "comments": pending_comments,
            "reviews": pending_reviews,
        },
    }


@router.get("/audit-logs")
def admin_get_audit_logs(
    action: str = "",
    limit: int = 80,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    from app.models.admin_log import AdminAuditLog
    q = db.query(AdminAuditLog)
    if action.strip():
        q = q.filter(AdminAuditLog.action == action.strip())
    rows = q.order_by(AdminAuditLog.created_at.desc()).limit(min(limit, 200)).all()
    return {
        "logs": [
            {
                "id": r.id,
                "admin_id": r.admin_id,
                "admin_username": r.admin_username,
                "action": r.action,
                "target_type": r.target_type,
                "target_id": r.target_id,
                "target_label": r.target_label,
                "details": r.details,
                "created_at": r.created_at,
            }
            for r in rows
        ]
    }


@router.post("/cache/clear")
def admin_clear_caches(
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    from app.models.explore_cache import ExploreGlobalCache
    from app.models.admin_log import record_admin_action
    deleted = db.query(ExploreGlobalCache).delete(synchronize_session=False)
    db.commit()
    record_admin_action(
        db, current_admin, "clear_cache",
        target_type="system", target_id="explore_cache", target_label="ExploreGlobalCache",
        details=f"{deleted} entradas limpiadas"
    )
    return {"success": True, "cleared_entries": deleted}


@router.get("/health/apis")
async def admin_check_apis_health(
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db)
):
    """
    Runs concurrent lightweight probes against all active external APIs used by Pathd
    and returns recent Dodo Payments webhook events.
    """
    import asyncio
    import time
    import httpx
    from app.core.config import settings
    from app.models.admin_log import WebhookEventLog

    async def probe(
        name: str,
        category: str,
        url: str,
        method: str = "GET",
        headers: dict | None = None,
        json_body: dict | None = None,
        auth: tuple | None = None,
        configured: bool = True,
        unconfigured_reason: str = "API key no configurada",
        accept_statuses: tuple[int, ...] = (200,),
    ) -> dict:
        if not configured:
            return {
                "name": name,
                "category": category,
                "status": "unconfigured",
                "http_status": None,
                "latency_ms": None,
                "detail": unconfigured_reason,
            }
        start = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=5.5, follow_redirects=True) as client:
                resp = await client.request(
                    method,
                    url,
                    headers=headers,
                    json=json_body,
                    auth=auth,
                )
            ms = int((time.perf_counter() - start) * 1000)
            if resp.status_code in accept_statuses:
                return {
                    "name": name,
                    "category": category,
                    "status": "ok" if ms < 2500 else "degraded",
                    "http_status": resp.status_code,
                    "latency_ms": ms,
                    "detail": "OK" if ms < 2500 else f"Lento ({ms} ms)",
                }
            return {
                "name": name,
                "category": category,
                "status": "error",
                "http_status": resp.status_code,
                "latency_ms": ms,
                "detail": f"HTTP {resp.status_code}",
            }
        except Exception as e:
            ms = int((time.perf_counter() - start) * 1000)
            return {
                "name": name,
                "category": category,
                "status": "error",
                "http_status": None,
                "latency_ms": ms,
                "detail": str(e)[:120],
            }

    async def probe_igdb() -> dict:
        client_id = getattr(settings, "TWITCH_CLIENT_ID", None) or ""
        client_secret = getattr(settings, "TWITCH_CLIENT_SECRET", None) or ""
        if not client_id or not client_secret:
            return {
                "name": "IGDB (Twitch OAuth)",
                "category": "Juegos",
                "status": "unconfigured",
                "http_status": None,
                "latency_ms": None,
                "detail": "TWITCH_CLIENT_ID / SECRET no configurados",
            }
        start = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=5.5) as client:
                tok_resp = await client.post(
                    "https://id.twitch.tv/oauth2/token",
                    params={
                        "client_id": client_id,
                        "client_secret": client_secret,
                        "grant_type": "client_credentials",
                    },
                )
                if tok_resp.status_code != 200:
                    ms = int((time.perf_counter() - start) * 1000)
                    return {
                        "name": "IGDB (Twitch OAuth)",
                        "category": "Juegos",
                        "status": "error",
                        "http_status": tok_resp.status_code,
                        "latency_ms": ms,
                        "detail": f"Twitch OAuth HTTP {tok_resp.status_code}",
                    }
                token = tok_resp.json().get("access_token")
                igdb_resp = await client.post(
                    "https://api.igdb.com/v4/games",
                    headers={"Client-ID": client_id, "Authorization": f"Bearer {token}"},
                    content="fields id,name; limit 1;",
                )
            ms = int((time.perf_counter() - start) * 1000)
            if igdb_resp.status_code == 200:
                return {
                    "name": "IGDB (Twitch OAuth)",
                    "category": "Juegos",
                    "status": "ok" if ms < 2500 else "degraded",
                    "http_status": 200,
                    "latency_ms": ms,
                    "detail": "OK",
                }
            return {
                "name": "IGDB (Twitch OAuth)",
                "category": "Juegos",
                "status": "error",
                "http_status": igdb_resp.status_code,
                "latency_ms": ms,
                "detail": f"IGDB HTTP {igdb_resp.status_code}",
            }
        except Exception as e:
            ms = int((time.perf_counter() - start) * 1000)
            return {
                "name": "IGDB (Twitch OAuth)",
                "category": "Juegos",
                "status": "error",
                "http_status": None,
                "latency_ms": ms,
                "detail": str(e)[:120],
            }

    trakt_key = getattr(settings, "TRAKT_CLIENT_ID", None) or ""
    fanart_key = getattr(settings, "FANART_API_KEY", None) or ""
    metron_token = getattr(settings, "METRON_API_TOKEN", None) or ""
    dodo_key = getattr(settings, "DODO_PAYMENTS_API_KEY", None) or ""
    dodo_env = (getattr(settings, "DODO_PAYMENTS_ENVIRONMENT", "test_mode") or "test_mode").lower()
    dodo_base = "https://live.dodopayments.com" if dodo_env == "live_mode" else "https://test.dodopayments.com"
    resend_key = getattr(settings, "RESEND_API_KEY", None) or ""

    tasks = [
        probe(
            "Trakt", "Películas y Series",
            "https://api.trakt.tv/movies/trending?limit=1",
            headers={"Content-Type": "application/json", "trakt-api-version": "2", "trakt-api-key": trakt_key},
            configured=bool(trakt_key),
            unconfigured_reason="TRAKT_CLIENT_ID no configurado",
        ),
        probe(
            "TVMaze", "Series y Episodios",
            "https://api.tvmaze.com/shows/1",
        ),
        probe(
            "AniList", "Anime y Manga",
            "https://graphql.anilist.co",
            method="POST",
            headers={"Content-Type": "application/json", "Accept": "application/json"},
            json_body={"query": "{ Page(perPage: 1) { media { id } } }"},
        ),
        probe(
            "Open Library", "Libros",
            "https://openlibrary.org/search.json?q=dune&limit=1",
            headers={"User-Agent": "Pathd/1.0 (https://pathd.net)"},
        ),
        probe(
            "Inventaire", "Libros / Ediciones",
            "https://inventaire.io/api/search?types=works&search=dune&limit=1",
            headers={"User-Agent": "Pathd/1.0 (https://pathd.net)"},
        ),
        probe(
            "Metron", "Cómics",
            "https://metron.cloud/api/publisher/?page_size=1",
            headers={"User-Agent": "Pathd/1.0 (https://pathd.net)", "Authorization": f"Bearer {metron_token}"},
            configured=bool(metron_token),
            unconfigured_reason="METRON_API_TOKEN no configurado",
        ),
        probe_igdb(),
        probe(
            "Fanart.tv", "Portadas y Fondos",
            f"https://webservice.fanart.tv/v3/movies/27205?api_key={fanart_key}",
            configured=bool(fanart_key),
            unconfigured_reason="FANART_API_KEY no configurada",
        ),
        probe(
            "Wikipedia / Wikimedia", "Metadatos y Estrenos",
            "https://en.wikipedia.org/api/rest_v1/page/summary/Cinema",
            headers={"User-Agent": "Pathd/1.0 (https://pathd.net)"},
        ),
        probe(
            "Google Translate", "Traducción",
            "https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=es&dt=t&q=hello",
        ),
        probe(
            "Klipy", "GIFs y Stickers",
            "https://api.klipy.com/api/v1",
            accept_statuses=(200, 204, 401, 403, 404),
        ),
        probe(
            f"Dodo Payments ({dodo_env})", "Pagos",
            f"{dodo_base}/products?page_size=1",
            headers={"Authorization": f"Bearer {dodo_key}"},
            configured=bool(dodo_key),
            unconfigured_reason="DODO_PAYMENTS_API_KEY no configurada",
        ),
        probe(
            "Resend", "Correos",
            "https://api.resend.com/domains",
            headers={"Authorization": f"Bearer {resend_key}"},
            configured=bool(resend_key),
            unconfigured_reason="RESEND_API_KEY no configurada",
        ),
    ]

    api_results = await asyncio.gather(*tasks)

    webhooks = db.query(WebhookEventLog).order_by(WebhookEventLog.created_at.desc()).limit(30).all()
    formatted_webhooks = [
        {
            "id": w.id,
            "provider": w.provider,
            "event_type": w.event_type,
            "status": w.status,
            "user_id": w.user_id,
            "username": w.username,
            "subscription_id": w.subscription_id,
            "plan_tier": w.plan_tier,
            "detail": w.detail,
            "created_at": w.created_at,
        }
        for w in webhooks
    ]

    return {
        "checked_at": datetime.now(timezone.utc),
        "apis": api_results,
        "webhooks": formatted_webhooks,
    }

