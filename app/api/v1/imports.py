import json
import time
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.import_job import ImportJob
from app.models.user import User
from app.services.import_engine import is_import_job_running, launch_import_job_thread, reconcile_stale_import_job
from app.services.import_parsers import detect_and_parse_import

router = APIRouter()

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_IMPORT_ITEMS = 2000
_PREVIEW_TTL_SECONDS = 1800  # 30 minutes
_PREVIEW_STORE: Dict[str, Dict[str, Any]] = {}


def _prune_preview_store() -> None:
    now = time.time()
    expired = [k for k, v in _PREVIEW_STORE.items() if now - v.get("created_at", 0) > _PREVIEW_TTL_SECONDS]
    for k in expired:
        _PREVIEW_STORE.pop(k, None)


def _serialize_job(job: ImportJob) -> Dict[str, Any]:
    summary = {}
    failed_items = []
    try:
        if job.summary_json:
            summary = json.loads(job.summary_json)
    except Exception:
        pass
    try:
        if job.failed_items_json:
            failed_items = json.loads(job.failed_items_json)
    except Exception:
        pass

    return {
        "id": job.id,
        "source": job.source,
        "conflict_mode": job.conflict_mode,
        "status": job.status,
        "total_items": job.total_items,
        "processed_items": job.processed_items,
        "imported_count": job.imported_count,
        "updated_count": job.updated_count,
        "skipped_count": job.skipped_count,
        "failed_count": job.failed_count,
        "current_item_title": job.current_item_title,
        "cancel_requested": bool(job.cancel_requested),
        "error_message": job.error_message,
        "by_category": summary.get("by_category", {}),
        "failed_items": failed_items,
        "created_at": job.created_at.isoformat() if job.created_at else None,
        "finished_at": job.finished_at.isoformat() if job.finished_at else None,
    }


@router.post("/preview")
async def preview_import_file(
    file: UploadFile = File(...),
    source: Optional[str] = Form(None),
    default_type: str = Form("movie"),
    column_mapping: Optional[str] = Form(None),
    current_user: User = Depends(get_current_user),
):
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Empty file.")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="File exceeds 10 MB limit.")

    parsed_mapping: Optional[Dict[str, str]] = None
    if column_mapping:
        try:
            parsed_mapping = json.loads(column_mapping)
        except Exception:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid column_mapping JSON.")

    try:
        parsed = detect_and_parse_import(
            filename=file.filename or "upload.csv",
            raw_bytes=raw_bytes,
            source_hint=source,
            default_type=default_type,
            column_mapping=parsed_mapping,
        )
    except ValueError as ve:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(ve))
    except Exception as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Could not parse file: {e}")

    items = parsed["items"]
    truncated = False
    if len(items) > MAX_IMPORT_ITEMS:
        items = items[:MAX_IMPORT_ITEMS]
        truncated = True

    by_category: Dict[str, int] = {}
    with_ratings = 0
    with_reconsumptions = 0
    with_episodes = 0
    serialized_items: List[Dict[str, Any]] = []

    for it in items:
        d = it.to_dict()
        serialized_items.append(d)
        by_category[it.item_type] = by_category.get(it.item_type, 0) + 1
        if it.rating is not None:
            with_ratings += 1
        if len(it.consumption_dates) > 1 or it.rewatch_count > 0:
            with_reconsumptions += 1
        if it.watched_episodes or it.episodes_watched_count:
            with_episodes += 1

    _prune_preview_store()
    preview_token = str(uuid.uuid4())
    _PREVIEW_STORE[preview_token] = {
        "user_id": current_user.id,
        "source": parsed["detected_source"],
        "items": serialized_items,
        "created_at": time.time(),
    }

    return {
        "preview_token": preview_token,
        "detected_source": parsed["detected_source"],
        "total_items": len(serialized_items),
        "truncated": truncated,
        "max_items": MAX_IMPORT_ITEMS,
        "by_category": by_category,
        "with_ratings": with_ratings,
        "with_reconsumptions": with_reconsumptions,
        "with_episodes": with_episodes,
        "csv_headers": parsed.get("csv_headers", []),
        "sample_items": [
            {
                "title": d["title"],
                "item_type": d["item_type"],
                "status": d["status"],
                "year": d["year"],
                "rating": d["rating"],
                "episodes_count": len(d["watched_episodes"]) or d["episodes_watched_count"] or 0,
            }
            for d in serialized_items[:12]
        ],
    }


class StartImportRequest(BaseModel):
    preview_token: str
    conflict_mode: str = "skip"  # skip | merge


@router.post("/start")
def start_import_job(
    payload: StartImportRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    # Enforce 1 active import job per user (automatically clearing any job orphaned by a server restart)
    active = db.query(ImportJob).filter(
        ImportJob.user_id == current_user.id,
        ImportJob.status.in_(["pending", "running"]),
    ).first()
    if active:
        reconcile_stale_import_job(db, active)
    if active and active.status in ("pending", "running"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You already have an active import in progress.",
        )

    entry = _PREVIEW_STORE.pop(payload.preview_token, None)
    if not entry or entry.get("user_id") != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Import preview expired or not found. Please upload the file again.",
        )

    items = entry.get("items") or []
    if not items:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No valid items found to import.")

    conflict_mode = "merge" if payload.conflict_mode == "merge" else "skip"
    job = ImportJob(
        user_id=current_user.id,
        source=entry.get("source") or "generic_csv",
        conflict_mode=conflict_mode,
        status="pending",
        total_items=len(items),
        processed_items=0,
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    launch_import_job_thread(job.id, items)
    return _serialize_job(job)


@router.get("/jobs/latest")
def get_latest_import_job(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    job = db.query(ImportJob).filter(
        ImportJob.user_id == current_user.id
    ).order_by(ImportJob.id.desc()).first()
    if not job:
        return {"job": None}
    reconcile_stale_import_job(db, job)
    return {"job": _serialize_job(job)}


@router.get("/jobs/{job_id}")
def get_import_job_status(
    job_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    job = db.query(ImportJob).filter(
        ImportJob.id == job_id,
        ImportJob.user_id == current_user.id,
    ).first()
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Import job not found.")
    reconcile_stale_import_job(db, job)
    return _serialize_job(job)


@router.post("/jobs/{job_id}/cancel")
def cancel_import_job(
    job_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    job = db.query(ImportJob).filter(
        ImportJob.id == job_id,
        ImportJob.user_id == current_user.id,
    ).first()
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Import job not found.")
    if job.status in ("pending", "running"):
        job.cancel_requested = True
        if not is_import_job_running(job.id):
            reconcile_stale_import_job(db, job)
        else:
            db.commit()
    return _serialize_job(job)
