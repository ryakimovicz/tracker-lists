import difflib
import json
import logging
import re
import threading
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import SessionLocal
from app.models.consumption import ConsumptionHistory
from app.models.import_job import ImportJob
from app.models.item_progress import ItemProgress
from app.models.library import UserLibraryItem, UserLibraryStatusEnum
from app.models.list import ReadingList, VisibilityEnum
from app.models.list_item import ItemTypeEnum, ListItem
from app.models.review import MediaReview
from app.services.anilist import AnilistService
from app.services.books import BookSearchService
from app.services.igdb import IGDBService
from app.services.import_parsers import NormalizedImportItem, normalize_status_for_type
from app.services.metron import MetronService
from app.services.trakt import TraktService
from app.services.translation import translate_query_to_english_if_needed
from app.services.tvmaze import TVMazeService, extract_network_or_platform

logger = logging.getLogger(__name__)

# Track job IDs actively executing in this Python process so jobs orphaned by a server restart
# or hot-reload are automatically detected and unstuck instead of hanging in "running" forever.
_ACTIVE_JOB_IDS: set = set()
_ACTIVE_JOB_LOCK = threading.Lock()


def is_import_job_running(job_id: int) -> bool:
    with _ACTIVE_JOB_LOCK:
        return job_id in _ACTIVE_JOB_IDS


def reconcile_stale_import_job(db: Session, job: Optional[ImportJob]) -> Optional[ImportJob]:
    """If a DB job says pending/running but no worker thread is alive in this process, mark it cancelled."""
    if not job or job.status not in ("pending", "running"):
        return job
    if is_import_job_running(job.id):
        return job
    job.status = "cancelled"
    job.current_item_title = None
    if not job.error_message:
        job.error_message = "Import interrupted by server restart. Re-upload with 'Keep existing unchanged' to continue."
    job.finished_at = datetime.now(timezone.utc)
    db.commit()
    return job


def _norm_title(s: str) -> str:
    s = (s or "").lower().strip()
    s = re.sub(r"\s*\(\d{4}\)\s*$", "", s)
    s = re.sub(r"^(the|a|an|el|la|los|las)\s+", "", s)
    # Preserve Unicode letters/digits (Japanese, Korean, Spanish accents, etc.)
    s = re.sub(r"[^\w\s]", " ", s, flags=re.UNICODE)
    return " ".join(s.split())


def _has_non_latin(s: str) -> bool:
    for ch in (s or ""):
        cp = ord(ch)
        if (
            0x3040 <= cp <= 0x30FF  # Hiragana & Katakana
            or 0x4E00 <= cp <= 0x9FFF  # CJK Unified Ideographs
            or 0xAC00 <= cp <= 0xD7AF  # Hangul
            or 0x0400 <= cp <= 0x04FF  # Cyrillic
        ):
            return True
    return False


def _clean_search_title(raw_title: str) -> Tuple[str, Optional[int], Optional[str]]:
    """
    Strip trailing '(YYYY)' from titles like 'The Flash (2014)' so API search works cleanly,
    and extract any parenthetical alternate title like 'The Pretenders (Los simuladores)'.
    Returns (clean_title, extracted_year, alt_parenthetical_title).
    """
    s = (raw_title or "").strip()
    extracted_year: Optional[int] = None
    alt_paren: Optional[str] = None

    # Trailing (YYYY)
    m_yr = re.search(r"\s*\((19\d\d|20\d\d)\)\s*$", s)
    if m_yr:
        extracted_year = int(m_yr.group(1))
        s = s[: m_yr.start()].strip()

    # Trailing (Alt Title) such as "The Pretenders (Los simuladores)"
    m_alt = re.search(r"\s*\(([^()]{2,80})\)\s*$", s)
    if m_alt:
        candidate_alt = m_alt.group(1).strip()
        if not re.fullmatch(r"\d{4}", candidate_alt) and candidate_alt.lower() not in ("us", "uk", "jp", "es", "tv", "ova", "oad"):
            alt_paren = candidate_alt
            s = s[: m_alt.start()].strip()

    return s or (raw_title or "").strip(), extracted_year, alt_paren


def _wait_tvmaze_slot() -> None:
    """
    Politely pace background TVMaze requests below the 18 req/10s sliding window so the
    background importer NEVER hits TVMazeService's interactive 1.5s fast-fail guard.
    """
    for _ in range(25):
        sleep_s = 0.0
        with TVMazeService._rate_limit_lock:
            now = time.time()
            if TVMazeService._blocked_until > now:
                sleep_s = min(TVMazeService._blocked_until - now + 0.15, 16.0)
            else:
                while TVMazeService._request_timestamps and TVMazeService._request_timestamps[0] <= now - 10.0:
                    TVMazeService._request_timestamps.popleft()
                if len(TVMazeService._request_timestamps) >= 15:
                    sleep_s = max(0.25, 10.0 - (now - TVMazeService._request_timestamps[0]) + 0.15)
        if sleep_s <= 0:
            return
        time.sleep(min(sleep_s, 3.0))


def _extract_year(val: Optional[str]) -> Optional[int]:
    if not val:
        return None
    m = re.search(r"\b(19\d\d|20\d\d)\b", str(val))
    return int(m.group(1)) if m else None


def _parse_iso_dt(val: Optional[str]) -> Optional[datetime]:
    if not val:
        return None
    try:
        return datetime.fromisoformat(str(val).replace("Z", "+00:00"))
    except Exception:
        return None


def _score_title_pair(query_title: str, query_year: Optional[int], query_creator: Optional[str], cand_title: str, cand_year: Optional[int], cand_creator: Optional[str] = None) -> float:
    nt_q = _norm_title(query_title)
    nt_c = _norm_title(cand_title)
    if not nt_q or not nt_c:
        return 0.0

    if nt_q == nt_c:
        score = 1.0
    else:
        score = difflib.SequenceMatcher(None, nt_q, nt_c).ratio()
        if nt_q in nt_c or nt_c in nt_q:
            score = max(score, 0.80)

    # Year boost / penalty (crucial to distinguish remakes like The Office 2005 vs 2001)
    if query_year and cand_year:
        diff = abs(query_year - cand_year)
        if diff == 0:
            score += 0.25
        elif diff == 1:
            score += 0.15
        elif diff >= 5:
            score -= 0.22

    # Creator / author / publisher boost
    if query_creator and cand_creator:
        c_sim = difflib.SequenceMatcher(None, query_creator.lower(), cand_creator.lower()).ratio()
        if c_sim >= 0.65:
            score += 0.15

    return score


def _score_candidate(item: NormalizedImportItem, cand_title: str, cand_year: Optional[int], cand_creator: Optional[str] = None) -> float:
    return _score_title_pair(item.title, item.year, item.creator, cand_title, cand_year, cand_creator)


def _tvmaze_lookup_by_id(imdb_id: Optional[str], tvdb_id: Optional[str], item_type: str) -> Optional[Dict[str, Any]]:
    data = None
    if tvdb_id and str(tvdb_id).isdigit():
        _wait_tvmaze_slot()
        data = TVMazeService._tvmaze_request(f"https://api.tvmaze.com/lookup/shows?thetvdb={tvdb_id}", timeout=5)
    if not data and imdb_id and str(imdb_id).startswith("tt"):
        _wait_tvmaze_slot()
        data = TVMazeService._tvmaze_request(f"https://api.tvmaze.com/lookup/shows?imdb={imdb_id}", timeout=5)
    if not data or not isinstance(data, dict) or not data.get("id"):
        return None

    img = data.get("image") or {}
    genres = [str(g).lower() for g in (data.get("genres") or [])]
    lang = str(data.get("language") or "").lower()
    is_anime_show = ("anime" in genres) or (lang == "japanese")
    resolved_type = "anime" if is_anime_show else "series"
    externals = data.get("externals") or {}
    return {
        "external_id": f"tvm_{data['id']}",
        "title": data.get("name") or "",
        "item_type": resolved_type,
        "image_url": img.get("original") or img.get("medium"),
        "release_date": data.get("premiered"),
        "imdb_id": externals.get("imdb"),
        "status_meta": data.get("status"),
        "creator": extract_network_or_platform(data),
    }


def _wait_trakt_slot() -> None:
    """
    Politely pace background Trakt requests so large IMDb/Letterboxd movie imports
    wait cleanly for Trakt's rate-limit window instead of dropping clusters of movies.
    """
    for _ in range(40):
        sleep_s = 0.0
        with TraktService._rate_limit_lock:
            now = time.time()
            if TraktService._blocked_until > now:
                sleep_s = min(TraktService._blocked_until - now + 0.25, 30.0)
            else:
                while TraktService._request_timestamps and TraktService._request_timestamps[0] <= now - 300.0:
                    TraktService._request_timestamps.popleft()
                if len(TraktService._request_timestamps) >= 460:
                    sleep_s = max(0.5, 300.0 - (now - TraktService._request_timestamps[0]) + 0.25)
                elif TraktService._request_timestamps:
                    gap = (TraktService._request_timestamps[-1] + 0.25) - now
                    if gap > 0:
                        sleep_s = gap
        if sleep_s <= 0:
            return
        time.sleep(min(sleep_s, 3.0))


def _wait_anilist_slot() -> None:
    """
    Politely pace background AniList requests below the 24 req/60s sliding window so the
    background importer never hits AnilistService's interactive fast-fail guard.
    """
    for _ in range(30):
        sleep_s = 0.0
        with AnilistService._anilist_lock:
            now = time.time()
            if AnilistService._anilist_blocked_until > now:
                sleep_s = min(AnilistService._anilist_blocked_until - now + 0.25, 65.0)
            else:
                while AnilistService._anilist_timestamps and AnilistService._anilist_timestamps[0] <= now - 60.0:
                    AnilistService._anilist_timestamps.popleft()
                if len(AnilistService._anilist_timestamps) >= 20:
                    sleep_s = max(0.8, 60.0 - (now - AnilistService._anilist_timestamps[0]) + 0.2)
                elif AnilistService._anilist_timestamps:
                    gap = (AnilistService._anilist_timestamps[-1] + 0.78) - now
                    if gap > 0:
                        sleep_s = gap
        if sleep_s <= 0:
            return
        time.sleep(min(sleep_s, 3.0))


def _format_anilist_manga_media(media: Dict[str, Any]) -> Dict[str, Any]:
    t_obj = media.get("title") or {}
    title = t_obj.get("english") or t_obj.get("romaji") or t_obj.get("native") or ""
    cov = media.get("coverImage") or {}
    sd = media.get("startDate") or {}
    rd = f"{sd['year']:04d}-{(sd.get('month') or 1):02d}-{(sd.get('day') or 1):02d}" if sd.get("year") else None
    return {
        "external_id": str(media["id"]),
        "title": title,
        "item_type": "manga",
        "image_url": cov.get("extraLarge") or cov.get("large"),
        "release_date": rd,
        "total_pages": media.get("chapters"),
    }


def _prefetch_anilist_manga_batch(raw_items: List[Dict[str, Any]]) -> Tuple[Dict[int, Dict[str, Any]], Dict[int, Dict[str, Any]]]:
    """
    Resolve up to 50 MAL/AniList manga IDs per single AniList GraphQL Page request.
    Turns 69 manga MAL exports from 69+ rate-limited calls into 2 instant calls (~0.8s).
    """
    by_al: Dict[int, Dict[str, Any]] = {}
    by_mal: Dict[int, Dict[str, Any]] = {}

    al_ids = sorted({int(r["anilist_id"]) for r in raw_items if r.get("item_type") == "manga" and r.get("anilist_id")})
    mal_ids = sorted({int(r["mal_id"]) for r in raw_items if r.get("item_type") == "manga" and r.get("mal_id") and not r.get("anilist_id")})

    def _run_batch(field_name: str, id_list: List[int]) -> None:
        query = f"""
        query ($ids: [Int]) {{
          Page(perPage: 50) {{
            media({field_name}: $ids, type: MANGA) {{
              id
              idMal
              title {{ english romaji native }}
              coverImage {{ large extraLarge }}
              startDate {{ year month day }}
              chapters
            }}
          }}
        }}
        """
        for start in range(0, len(id_list), 50):
            chunk = id_list[start : start + 50]
            _wait_anilist_slot()
            res = AnilistService._graphql_request(query, {"ids": chunk}, timeout=10)
            media_list = (res or {}).get("data", {}).get("Page", {}).get("media") if isinstance(res, dict) else None
            if not isinstance(media_list, list):
                continue
            for m in media_list:
                if not isinstance(m, dict) or not m.get("id"):
                    continue
                formatted = _format_anilist_manga_media(m)
                by_al[int(m["id"])] = formatted
                if m.get("idMal"):
                    by_mal[int(m["idMal"])] = formatted

    if al_ids:
        _run_batch("id_in", al_ids)
    if mal_ids:
        _run_batch("idMal_in", mal_ids)

    return by_al, by_mal


def _prefetch_openlibrary_books_batch(raw_items: List[Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
    """
    Resolve up to 50 book ISBNs per single Open Library /api/books batch request.
    Turns 1,000+ Goodreads/StoryGraph books from ~35 minutes into ~15 seconds.
    """
    by_isbn: Dict[str, Dict[str, Any]] = {}
    isbns = sorted({
        str(r["isbn"]).strip().upper()
        for r in raw_items
        if r.get("isbn") and r.get("item_type") in ("book", "manga", "comic")
    })
    if not isbns:
        return by_isbn

    for start in range(0, len(isbns), 50):
        chunk = isbns[start : start + 50]
        if not BookSearchService._rate_limit_ol():
            time.sleep(1.0)
            if not BookSearchService._rate_limit_ol():
                continue
        bibkeys = ",".join(f"ISBN:{code}" for code in chunk)
        url = f"https://openlibrary.org/api/books?bibkeys={urllib.parse.quote(bibkeys, safe=':,')}&jscmd=details&format=json"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": settings.USER_AGENT})
            with urllib.request.urlopen(req, timeout=12) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="replace"))
        except Exception as err:
            logger.debug(f"Open Library batch ISBN lookup failed: {err}")
            continue

        if not isinstance(data, dict):
            continue
        for bib_key, entry in data.items():
            if not isinstance(entry, dict):
                continue
            code = str(bib_key).replace("ISBN:", "").strip().upper()
            details = entry.get("details") if isinstance(entry.get("details"), dict) else {}
            title = details.get("title")
            if not title:
                continue

            # Prefer canonical Open Library work key (openlibrary-OL...W), fallback to edition key
            raw_key = ""
            works = details.get("works")
            if isinstance(works, list) and works and isinstance(works[0], dict) and works[0].get("key"):
                raw_key = str(works[0]["key"]).replace("/works/", "").strip()
            if not raw_key and details.get("key"):
                raw_key = str(details["key"]).replace("/books/", "").replace("/works/", "").strip()
            if not raw_key:
                raw_key = code
            ext_id = f"openlibrary-{raw_key}"

            covers = details.get("covers")
            image_url = None
            if isinstance(covers, list) and covers and covers[0] and int(covers[0]) > 0:
                image_url = f"https://covers.openlibrary.org/b/id/{covers[0]}-L.jpg"
            elif entry.get("thumbnail_url"):
                image_url = str(entry["thumbnail_url"]).replace("-S.jpg", "-L.jpg")
            else:
                image_url = f"https://covers.openlibrary.org/b/isbn/{code}-L.jpg"

            pub_year = _extract_year(details.get("publish_date"))
            pages = details.get("number_of_pages")
            by_isbn[code] = {
                "external_id": ext_id,
                "title": str(title).strip(),
                "item_type": "book",
                "image_url": image_url,
                "release_date": str(pub_year) if pub_year else None,
                "total_pages": int(pages) if pages and str(pages).isdigit() else None,
            }

    return by_isbn


def _anilist_lookup_manga_by_id(anilist_id: Optional[int], mal_id: Optional[int]) -> Optional[Dict[str, Any]]:
    if not anilist_id and not mal_id:
        return None
    var_name = "id" if anilist_id else "idMal"
    var_val = anilist_id or mal_id
    query = f"""
    query ($val: Int) {{
      Media({var_name}: $val, type: MANGA) {{
        id
        title {{ english romaji native }}
        coverImage {{ large extraLarge }}
        startDate {{ year month day }}
        chapters
      }}
    }}
    """
    _wait_anilist_slot()
    res = AnilistService._graphql_request(query, {"val": int(var_val)}, timeout=6)
    media = (res or {}).get("data", {}).get("Media") if isinstance(res, dict) else None
    if not media or not media.get("id"):
        return None
    return _format_anilist_manga_media(media)


def resolve_import_item(
    db: Session,
    item: NormalizedImportItem,
    prefetched_manga_by_al: Optional[Dict[int, Dict[str, Any]]] = None,
    prefetched_manga_by_mal: Optional[Dict[int, Dict[str, Any]]] = None,
    prefetched_books_by_isbn: Optional[Dict[str, Dict[str, Any]]] = None,
) -> Tuple[Optional[Dict[str, Any]], bool]:
    """
    4-level entity resolution cascade.
    Returns (resolved_media_dict, used_external_api).
    """
    t = item.item_type

    # --- Level 2 fast-path FIRST when no universal ID needs fresh conversion: check local Pathd DB ---
    if item.imdb_id:
        local_imdb = db.query(UserLibraryItem).filter(
            UserLibraryItem.imdb_id == item.imdb_id,
            UserLibraryItem.external_id.isnot(None),
        ).order_by(UserLibraryItem.id.desc()).first()
        if local_imdb and local_imdb.external_id:
            return {
                "external_id": local_imdb.external_id,
                "title": local_imdb.title,
                "item_type": local_imdb.item_type if local_imdb.item_type in ("series", "anime") and t in ("series", "anime") else t,
                "image_url": local_imdb.image_url,
                "release_date": local_imdb.release_date,
                "imdb_id": local_imdb.imdb_id,
            }, False

    # --- Level 1: Universal ID direct lookup ---
    if t == "movie" and item.imdb_id:
        _wait_trakt_slot()
        detail = TraktService.get_movie_detail(item.imdb_id)
        if detail and getattr(detail, "external_id", None):
            return {
                "external_id": detail.external_id,
                "title": detail.title,
                "item_type": "movie",
                "image_url": detail.image_url,
                "release_date": detail.release_date,
                "imdb_id": detail.imdb_id or item.imdb_id,
            }, True

    if t in ("series", "anime") and (item.tvdb_id or item.imdb_id):
        found = _tvmaze_lookup_by_id(item.imdb_id, item.tvdb_id, t)
        if found:
            return found, True

    if t == "manga" and (item.anilist_id or item.mal_id):
        if item.anilist_id and prefetched_manga_by_al and int(item.anilist_id) in prefetched_manga_by_al:
            return prefetched_manga_by_al[int(item.anilist_id)], False
        if item.mal_id and prefetched_manga_by_mal and int(item.mal_id) in prefetched_manga_by_mal:
            return prefetched_manga_by_mal[int(item.mal_id)], False
        found = _anilist_lookup_manga_by_id(item.anilist_id, item.mal_id)
        if found:
            return found, True

    if t == "book" and item.isbn:
        isbn_key = str(item.isbn).strip().upper()
        if prefetched_books_by_isbn and isbn_key in prefetched_books_by_isbn:
            return prefetched_books_by_isbn[isbn_key], False
        books = BookSearchService.search_books(item.isbn) or []
        if books:
            b = books[0]
            return {
                "external_id": b.external_id,
                "title": b.title,
                "item_type": "book",
                "image_url": b.image_url,
                "release_date": b.release_date,
                "total_pages": b.page_count,
            }, True

    # --- Level 2: Local Pathd DB lookup by exact normalized title + item_type (+ year) ---
    local_candidates = db.query(UserLibraryItem).filter(
        func.lower(UserLibraryItem.title) == item.title.lower(),
        UserLibraryItem.external_id.isnot(None),
    ).limit(10).all()
    best_local = None
    best_local_score = 0.0
    for lc in local_candidates:
        same_type = (lc.item_type == t) or (lc.item_type in ("series", "anime") and t in ("series", "anime"))
        if not same_type:
            continue
        sc = _score_candidate(item, lc.title, _extract_year(lc.release_date))
        if sc > best_local_score:
            best_local_score = sc
            best_local = lc
    if best_local and best_local_score >= 0.90:
        return {
            "external_id": best_local.external_id,
            "title": best_local.title,
            "item_type": best_local.item_type if best_local.item_type in ("series", "anime") else t,
            "image_url": best_local.image_url,
            "release_date": best_local.release_date,
            "imdb_id": best_local.imdb_id,
            "total_pages": best_local.total_pages,
        }, False

    # --- Level 3: Scored external search via Pathd's own service ---
    clean_title, extracted_year, alt_paren = _clean_search_title(item.title)
    effective_year = item.year or extracted_year
    query_variants = [clean_title]
    if alt_paren and alt_paren.lower() != clean_title.lower():
        query_variants.append(alt_paren)

    def _pick_best(cands: list, min_score: float = 0.68, extra_titles: Optional[List[str]] = None):
        titles_to_check = list(query_variants)
        if extra_titles:
            titles_to_check.extend([et for et in extra_titles if et])
        b_cand = None
        b_score = 0.0
        for c in cands:
            c_year = _extract_year(c.release_date)
            c_creator = getattr(c, "creator", None)
            sc = max(
                (_score_title_pair(qt, effective_year, item.creator, c.title, c_year, c_creator) for qt in titles_to_check),
                default=0.0,
            )
            if sc > b_score:
                b_score = sc
                b_cand = c
        if b_cand and b_score >= min_score:
            return b_cand, b_score
        return None, b_score

    def _pick_best_tvmaze_with_akas(cands: list, extra_titles: Optional[List[str]] = None):
        """Check official TVMaze AKAs for top 2 candidates (catches English titles vs Japanese/Spanish originals)."""
        titles_to_check = list(query_variants)
        if extra_titles:
            titles_to_check.extend([et for et in extra_titles if et])
        b_cand = None
        b_score = 0.0
        for c in cands[:2]:
            raw_id = str(getattr(c, "external_id", "") or "").replace("tvm_", "")
            if not raw_id.isdigit():
                continue
            _wait_tvmaze_slot()
            akas = TVMazeService.get_show_akas(int(raw_id)) or []
            c_year = _extract_year(c.release_date)
            c_creator = getattr(c, "creator", None)
            for aka in akas:
                aka_name = aka.get("name") if isinstance(aka, dict) else None
                if not aka_name:
                    continue
                sc = max(
                    (_score_title_pair(qt, effective_year, item.creator, aka_name, c_year, c_creator) for qt in titles_to_check),
                    default=0.0,
                )
                if sc > b_score:
                    b_score = sc
                    b_cand = c
        if b_cand and b_score >= 0.72:
            return b_cand, b_score
        return None, b_score

    def _search_tvmaze(q: str) -> list:
        _wait_tvmaze_slot()
        return TVMazeService.search_shows(q, is_anime=None) or []

    candidates = []
    extra_en_titles: List[str] = []
    if t == "movie":
        if alt_paren:
            _wait_trakt_slot()
            candidates = TraktService.search_movies(alt_paren) or []
        if not candidates:
            _wait_trakt_slot()
            candidates = TraktService.search_movies(clean_title) or []
    elif t in ("series", "anime"):
        # Search TVMaze without filtering by anime/series so TV Time, Trakt, IMDb, and MAL
        # automatically classify each show as 'anime' or 'series' using Pathd's exact rule.
        # If a parenthetical original title exists (e.g. "The Pretenders (Los simuladores)"),
        # try it first so we don't accidentally match an unrelated English title ("The Pretender").
        if alt_paren:
            alt_first = _search_tvmaze(alt_paren)
            alt_hit, alt_sc = _pick_best(alt_first, 0.85)
            if alt_hit:
                candidates = alt_first
        if not candidates:
            candidates = _search_tvmaze(clean_title)
    elif t == "book":
        q_book = f"{clean_title} {item.creator}" if item.creator else clean_title
        candidates = BookSearchService.search_books(q_book) or []
        if not candidates and item.creator:
            candidates = BookSearchService.search_books(clean_title) or []
    elif t == "comic":
        candidates = MetronService.search_comics(clean_title) or []
    elif t == "manga":
        _wait_anilist_slot()
        candidates = AnilistService.search_manga(clean_title) or []
    elif t == "game":
        candidates = IGDBService.search_games(clean_title) or []

    best_cand, _ = _pick_best(candidates, 0.68)

    # For series/anime: if alt_paren exists and didn't match yet, also search alt_paren directly
    if not best_cand and t in ("series", "anime") and alt_paren:
        alt_cands = _search_tvmaze(alt_paren)
        best_cand, _ = _pick_best(alt_cands, 0.68)
        if not best_cand and alt_cands:
            best_cand, _ = _pick_best_tvmaze_with_akas(alt_cands)

    # For series/anime: verify top TVMaze candidates against their official AKAs
    # (catches English anime titles like 'The Devil Is a Part-Timer!' vs 'Hataraku Maou-sama!' and 'Paco's Men' vs 'Los hombres de Paco')
    if not best_cand and t in ("series", "anime") and candidates:
        best_cand, _ = _pick_best_tvmaze_with_akas(candidates)

    # For series/anime with colon subtitles (e.g. 'TONIKAWA: Over the Moon for You', 'Nisekoi: False Love'),
    # retry searching the prefix before ':' and verify against title + AKAs
    if not best_cand and t in ("series", "anime") and ":" in clean_title:
        prefix = clean_title.split(":", 1)[0].strip()
        if len(prefix) >= 4:
            prefix_cands = _search_tvmaze(prefix)
            best_cand, _ = _pick_best(prefix_cands, 0.72, extra_titles=[prefix])
            if not best_cand and prefix_cands:
                best_cand, _ = _pick_best_tvmaze_with_akas(prefix_cands, extra_titles=[prefix])

    # Non-Latin (Japanese/Korean/Chinese/Cyrillic) translation fallback
    if not best_cand and _has_non_latin(clean_title):
        try:
            en_translated, _ = translate_query_to_english_if_needed(None, clean_title)
        except Exception:
            en_translated = None
        if en_translated and en_translated.strip():
            en_clean = en_translated.strip()
            extra_en_titles.append(en_clean)
            if t == "movie":
                _wait_trakt_slot()
                tr_cands = TraktService.search_movies(en_clean) or []
                best_cand, _ = _pick_best(tr_cands, 0.68, extra_titles=extra_en_titles)
            elif t in ("series", "anime"):
                tr_cands = _search_tvmaze(en_clean)
                best_cand, _ = _pick_best(tr_cands, 0.68, extra_titles=extra_en_titles)
                if not best_cand and tr_cands:
                    best_cand, _ = _pick_best_tvmaze_with_akas(tr_cands, extra_titles=extra_en_titles)
            elif t == "manga":
                _wait_anilist_slot()
                tr_cands = AnilistService.search_manga(en_clean) or []
                best_cand, _ = _pick_best(tr_cands, 0.68, extra_titles=extra_en_titles)

    if best_cand:
        resolved_type = best_cand.item_type if best_cand.item_type in ("series", "anime") and t in ("series", "anime") else t
        return {
            "external_id": best_cand.external_id,
            "title": best_cand.title,
            "item_type": resolved_type,
            "image_url": best_cand.image_url,
            "release_date": best_cand.release_date,
            "imdb_id": getattr(best_cand, "imdb_id", None) or item.imdb_id,
            "status_meta": getattr(best_cand, "status", None),
            "total_pages": getattr(best_cand, "chapters", None) or getattr(best_cand, "page_count", None),
        }, True

    # --- Cross-category fallbacks for platforms that mix types ---
    # 1. Anime movies (e.g., MAL/AniList entries without explicit Movie format) -> Trakt movies
    if t == "anime":
        _wait_trakt_slot()
        movie_cands = TraktService.search_movies(clean_title) or []
        fb_movie, _ = _pick_best(movie_cands, 0.85, extra_titles=extra_en_titles)
        if fb_movie:
            return {
                "external_id": fb_movie.external_id,
                "title": fb_movie.title,
                "item_type": "movie",
                "image_url": fb_movie.image_url,
                "release_date": fb_movie.release_date,
                "imdb_id": getattr(fb_movie, "imdb_id", None) or item.imdb_id,
            }, True

    # 2. Limited series / miniseries logged in Letterboxd or movie lists -> TVMaze (series/anime)
    if t == "movie":
        tv_query = extra_en_titles[0] if extra_en_titles else clean_title
        tv_cands = _search_tvmaze(tv_query)
        fb_tv, _ = _pick_best(tv_cands, 0.88, extra_titles=extra_en_titles)
        if fb_tv:
            return {
                "external_id": fb_tv.external_id,
                "title": fb_tv.title,
                "item_type": fb_tv.item_type if fb_tv.item_type in ("series", "anime") else "series",
                "image_url": fb_tv.image_url,
                "release_date": fb_tv.release_date,
                "imdb_id": getattr(fb_tv, "imdb_id", None) or item.imdb_id,
            }, True

    # 3. Goodreads/StoryGraph item tagged as manga/comic that didn't match AniList/Metron -> Book fallback via ISBN
    if t in ("manga", "comic") and item.isbn:
        isbn_key = str(item.isbn).strip().upper()
        if prefetched_books_by_isbn and isbn_key in prefetched_books_by_isbn:
            return prefetched_books_by_isbn[isbn_key], False
        books = BookSearchService.search_books(item.isbn) or []
        if books:
            b = books[0]
            return {
                "external_id": b.external_id,
                "title": b.title,
                "item_type": "book",
                "image_url": b.image_url,
                "release_date": b.release_date,
                "total_pages": b.page_count,
            }, True

    return None, True


def _ensure_tracking_list(db: Session, user_id: int, lib_item: UserLibraryItem) -> int:
    if lib_item.tracking_list_id:
        return lib_item.tracking_list_id
    rl = ReadingList(
        title=f"Tracker: {lib_item.title}",
        description=f"Auto-generated tracking list for {lib_item.title}",
        creator_id=user_id,
        visibility=VisibilityEnum.PRIVATE,
    )
    db.add(rl)
    db.flush()
    lib_item.tracking_list_id = rl.id
    return rl.id


def _sync_imported_series_episodes(
    db: Session,
    user_id: int,
    lib_item: UserLibraryItem,
    item: NormalizedImportItem,
    prefetched_eps: Optional[List[dict]] = None,
    show_status_meta: Optional[str] = None,
) -> bool:
    """Create ListItem + ItemProgress rows for imported series/anime episodes without spamming activity.
    Also promotes ended series/anime from 'watching' to 'completed' when all regular aired episodes are watched.
    Returns True if at least one episode or status was updated."""
    need_episodes = bool(item.watched_episodes) or bool(item.episodes_watched_count) or item.status == "completed"
    if not need_episodes or not lib_item.external_id or not str(lib_item.external_id).startswith("tvm_"):
        return False

    all_eps = prefetched_eps if prefetched_eps is not None else (TVMazeService.get_all_episodes(lib_item.external_id) or [])
    if not all_eps:
        return False

    now_dt = datetime.now(timezone.utc)
    now_date = now_dt.strftime("%Y-%m-%d")

    def is_regular_aired(ep: dict) -> bool:
        if ep.get("is_extra") or ep.get("ep_type") in ("insignificant_special", "significant_special") or ep.get("is_significant_special"):
            return False
        if (ep.get("season_number") or 0) <= 0 or ep.get("episode_number") is None:
            return False
        astamp = ep.get("airstamp")
        if astamp:
            try:
                return datetime.fromisoformat(astamp.replace("Z", "+00:00")) <= now_dt
            except Exception:
                pass
        ad = ep.get("air_date") or ep.get("airdate")
        return bool(ad) and str(ad) <= now_date

    regular_aired = sorted(
        [e for e in all_eps if is_regular_aired(e)],
        key=lambda e: (e.get("season_number") or 1, e.get("episode_number") or 0),
    )

    # Determine which episodes to mark
    eps_to_mark: List[Tuple[dict, Optional[datetime]]] = []
    if item.watched_episodes:
        watched_lookup: Dict[Tuple[int, int], Optional[datetime]] = {}
        for we in item.watched_episodes:
            key = (int(we["season"]), int(we["episode"]))
            watched_lookup[key] = _parse_iso_dt(we.get("watched_at"))
        for ep in all_eps:
            key = (int(ep.get("season_number") or 0), int(ep.get("episode_number") or 0))
            if key in watched_lookup:
                eps_to_mark.append((ep, watched_lookup[key]))
    elif item.status == "completed":
        comp_dt = _parse_iso_dt(item.completed_at) or now_dt
        eps_to_mark = [(ep, comp_dt) for ep in regular_aired]
    elif item.episodes_watched_count and item.episodes_watched_count > 0:
        eps_to_mark = [(ep, now_dt) for ep in regular_aired[: item.episodes_watched_count]]

    if not eps_to_mark:
        return False

    tracking_list_id = _ensure_tracking_list(db, user_id, lib_item)

    existing_list_items = {
        li.external_id: li
        for li in db.query(ListItem).filter(ListItem.list_id == tracking_list_id).all()
        if li.external_id
    }
    existing_progress = {
        p.external_id: p
        for p in db.query(ItemProgress).filter(
            ItemProgress.user_id == user_id,
            ItemProgress.external_id.in_([f"tvm-ep-{ep.get('id')}" for ep, _ in eps_to_mark if ep.get("id")]),
        ).all()
        if p.external_id
    }

    order_idx = len(existing_list_items)
    last_title = None
    latest_watched_dt: Optional[datetime] = None
    changed = False
    for ep, watched_dt in eps_to_mark:
        ep_id = ep.get("id")
        if not ep_id:
            continue
        ext_id = f"tvm-ep-{ep_id}"
        s_num = int(ep.get("season_number") or 1)
        e_num = int(ep.get("episode_number") or 1)
        ep_title = f"{lib_item.title} - S{s_num:02d}E{e_num:02d} - {ep.get('name') or 'Untitled'}"

        ep_rt = ep.get("runtime")
        ep_rt_int = int(ep_rt) if isinstance(ep_rt, (int, float)) and ep_rt > 0 else None
        li = existing_list_items.get(ext_id)
        if not li:
            order_idx += 1
            li = ListItem(
                list_id=tracking_list_id,
                order_index=order_idx,
                item_type=ItemTypeEnum.SERIES,
                external_id=ext_id,
                title=ep_title,
                image_url=ep.get("still_path"),
                section=f"Season {s_num}",
                runtime_minutes=ep_rt_int,
            )
            db.add(li)
            db.flush()
            existing_list_items[ext_id] = li
            changed = True
        elif li.runtime_minutes is None and ep_rt_int is not None:
            li.runtime_minutes = ep_rt_int

        prog = existing_progress.get(ext_id)
        dt_val = watched_dt or now_dt
        if watched_dt and (latest_watched_dt is None or watched_dt > latest_watched_dt):
            latest_watched_dt = watched_dt
        if prog:
            if not prog.is_completed:
                prog.is_completed = True
                prog.completed_at = dt_val
                changed = True
        else:
            prog = ItemProgress(
                user_id=user_id,
                item_type=ItemTypeEnum.SERIES,
                external_id=ext_id,
                list_item_id=li.id,
                is_completed=True,
                is_skipped=False,
                completed_at=dt_val,
            )
            db.add(prog)
            existing_progress[ext_id] = prog
            changed = True

        last_title = ep_title

    if last_title and (changed or not lib_item.last_seen_episode):
        lib_item.last_seen_episode = last_title

    # Auto-promote ended series/anime to 'completed' ("Terminada") when all regular aired episodes are watched
    # (matches ItemDetailsModal's exact rule so imported completed shows don't stay stuck as "Al día").
    is_ended = str(show_status_meta or "").lower() in ("ended", "canceled", "cancelled", "finished")
    if is_ended and regular_aired and lib_item.status not in (UserLibraryStatusEnum.COMPLETED, UserLibraryStatusEnum.DROPPED):
        reg_ext_ids = [f"tvm-ep-{e.get('id')}" for e in regular_aired if e.get("id")]
        if reg_ext_ids:
            # Check both newly-marked episodes and any previously completed progress rows in DB
            completed_reg_ids = {
                eid for eid in reg_ext_ids
                if existing_progress.get(eid) and existing_progress[eid].is_completed
            }
            missing_ids = [eid for eid in reg_ext_ids if eid not in completed_reg_ids]
            if missing_ids:
                db_done = db.query(ItemProgress.external_id).filter(
                    ItemProgress.user_id == user_id,
                    ItemProgress.external_id.in_(missing_ids),
                    ItemProgress.is_completed.is_(True),
                ).all()
                completed_reg_ids.update(r[0] for r in db_done if r[0])
            if len(completed_reg_ids) >= len(reg_ext_ids):
                lib_item.status = UserLibraryStatusEnum.COMPLETED
                if not lib_item.completed_at:
                    lib_item.completed_at = latest_watched_dt or now_dt
                changed = True

    return changed


def _upsert_consumption_history(
    db: Session,
    user_id: int,
    item_type: str,
    external_id: str,
    item: NormalizedImportItem,
    final_status: str,
) -> bool:
    is_done = final_status in ("completed", "read")
    raw_dates = [_parse_iso_dt(d) for d in item.consumption_dates if d]
    # Deduplicate same-day timestamps (common when exports include both rating + watch rows)
    seen_days = set()
    dates: List[datetime] = []
    for d in raw_dates:
        if d is None:
            continue
        day_key = (d.year, d.month, d.day)
        if day_key not in seen_days:
            seen_days.add(day_key)
            dates.append(d)
    if not dates and is_done:
        dates = [_parse_iso_dt(item.completed_at) or datetime.now(timezone.utc)]

    # Append extra rewatches if export only gave a count without dates
    if is_done and item.rewatch_count > 0 and len(dates) <= 1:
        base_dt = dates[0] if dates else datetime.now(timezone.utc)
        for _ in range(min(item.rewatch_count, 20)):
            dates.append(base_dt)

    if not dates:
        return False

    existing_count = db.query(ConsumptionHistory).filter(
        ConsumptionHistory.user_id == user_id,
        ConsumptionHistory.external_id == external_id,
    ).count()

    # Only add rows beyond what already exists so re-importing doesn't inflate re-consumptions
    needed = len(dates) - existing_count
    if needed <= 0:
        return False

    for dt in dates[-needed:]:
        db.add(ConsumptionHistory(
            user_id=user_id,
            item_type=item_type,
            external_id=external_id,
            consumed_at=dt,
            is_hundred_percent=bool(item.is_hundred_percent),
        ))
    return True


def _upsert_rating_review(
    db: Session,
    user_id: int,
    resolved: Dict[str, Any],
    item: NormalizedImportItem,
) -> bool:
    if item.rating is None and not item.review_text:
        return False
    existing = db.query(MediaReview).filter(
        MediaReview.user_id == user_id,
        MediaReview.external_id == resolved["external_id"],
        MediaReview.parent_id.is_(None),
    ).first()
    if existing:
        changed = False
        if existing.rating is None and item.rating is not None:
            existing.rating = item.rating
            changed = True
        if not existing.content and item.review_text:
            existing.content = item.review_text
            changed = True
        return changed
    else:
        db.add(MediaReview(
            user_id=user_id,
            item_type=resolved["item_type"],
            external_id=resolved["external_id"],
            rating=item.rating,
            content=item.review_text or None,
            is_spoiler=False,
        ))
        return True


def run_import_job_background(job_id: int, normalized_items: List[Dict[str, Any]]) -> None:
    """Background worker that processes an ImportJob item-by-item with live DB progress updates."""
    db = SessionLocal()
    try:
        job = db.query(ImportJob).filter(ImportJob.id == job_id).first()
        if not job:
            return

        job.status = "running"
        job.total_items = len(normalized_items)
        db.commit()

        user_id = job.user_id
        conflict_mode = job.conflict_mode or "skip"
        failed_items: List[Dict[str, Any]] = []
        cat_imported: Dict[str, int] = {}

        # Preload existing user library for O(1) duplicate checks
        existing_lib = db.query(UserLibraryItem).filter(UserLibraryItem.user_id == user_id).all()
        by_ext: Dict[str, UserLibraryItem] = {li.external_id: li for li in existing_lib if li.external_id}
        by_imdb: Dict[str, UserLibraryItem] = {li.imdb_id: li for li in existing_lib if li.imdb_id}

        # Batch-resolve AniList/MAL manga IDs & Open Library book ISBNs up front (50 IDs per 1 call)
        prefetched_manga_by_al, prefetched_manga_by_mal = _prefetch_anilist_manga_batch(normalized_items)
        prefetched_books_by_isbn = _prefetch_openlibrary_books_batch(normalized_items)

        for idx, raw in enumerate(normalized_items):
            # Periodically check for cancellation
            if idx % 5 == 0:
                db.refresh(job)
                if job.cancel_requested:
                    job.status = "cancelled"
                    job.finished_at = datetime.now(timezone.utc)
                    job.summary_json = json.dumps({"by_category": cat_imported})
                    job.failed_items_json = json.dumps(failed_items[:200])
                    db.commit()
                    return

            item = NormalizedImportItem(**raw)

            try:
                # Perform ALL external HTTP lookups BEFORE mutating any ORM rows so we never hold
                # a DB write transaction (SQLite write lock / Postgres pool connection) across network I/O.
                resolved, used_ext_api = resolve_import_item(
                    db,
                    item,
                    prefetched_manga_by_al=prefetched_manga_by_al,
                    prefetched_manga_by_mal=prefetched_manga_by_mal,
                    prefetched_books_by_isbn=prefetched_books_by_isbn,
                )
                if not resolved or not resolved.get("external_id"):
                    job.current_item_title = item.title[:280]
                    job.failed_count += 1
                    failed_items.append({
                        "title": item.title,
                        "item_type": item.item_type,
                        "year": item.year,
                        "reason": "no_match",
                    })
                    job.processed_items = idx + 1
                    db.commit()
                    if used_ext_api:
                        time.sleep(0.15)
                    continue

                ext_id = str(resolved["external_id"])
                resolved_type = str(resolved["item_type"])
                final_status = normalize_status_for_type(item.status, resolved_type)
                status_enum = UserLibraryStatusEnum(final_status)
                comp_dt = _parse_iso_dt(item.completed_at) if final_status in ("completed", "read") else None

                existing_row = by_ext.get(ext_id) or (by_imdb.get(resolved.get("imdb_id")) if resolved.get("imdb_id") else None)

                if existing_row and conflict_mode == "skip":
                    job.current_item_title = item.title[:280]
                    job.skipped_count += 1
                    job.processed_items = idx + 1
                    db.commit()
                    if used_ext_api:
                        time.sleep(0.12)
                    continue

                # Prefetch TVMaze episodes & show status BEFORE opening the DB write transaction
                prefetched_eps: Optional[List[dict]] = None
                show_status_meta: Optional[str] = resolved.get("status_meta")
                if (
                    resolved_type in ("series", "anime")
                    and ext_id.startswith("tvm_")
                    and (bool(item.watched_episodes) or bool(item.episodes_watched_count) or item.status == "completed")
                ):
                    _wait_tvmaze_slot()
                    prefetched_eps = TVMazeService.get_all_episodes(ext_id) or []
                    if not show_status_meta:
                        _wait_tvmaze_slot()
                        detail_meta = TVMazeService.get_series_detail(ext_id)
                        if isinstance(detail_meta, dict):
                            show_status_meta = detail_meta.get("status")

                job.current_item_title = item.title[:280]

                if existing_row:
                    # merge mode: fill missing metadata/ratings/episodes without downgrading completed items
                    did_change = False
                    if not existing_row.completed_at and comp_dt:
                        existing_row.completed_at = comp_dt
                        did_change = True
                    if not existing_row.release_date and resolved.get("release_date"):
                        existing_row.release_date = resolved["release_date"]
                        did_change = True
                    if item.pages_read and (existing_row.pages_read or 0) < item.pages_read:
                        existing_row.pages_read = item.pages_read
                        did_change = True
                    if item.total_pages and not existing_row.total_pages:
                        existing_row.total_pages = item.total_pages
                        did_change = True
                    if item.is_hundred_percent and not existing_row.is_hundred_percent:
                        existing_row.is_hundred_percent = True
                        did_change = True
                    if resolved_type in ("series", "anime"):
                        if _sync_imported_series_episodes(db, user_id, existing_row, item, prefetched_eps=prefetched_eps, show_status_meta=show_status_meta):
                            did_change = True
                    effective_status = existing_row.status.value if hasattr(existing_row.status, "value") else str(existing_row.status)
                    if _upsert_consumption_history(db, user_id, resolved_type, ext_id, item, effective_status):
                        did_change = True
                    if _upsert_rating_review(db, user_id, resolved, item):
                        did_change = True
                    if did_change:
                        job.updated_count += 1
                    else:
                        job.skipped_count += 1
                else:
                    new_row = UserLibraryItem(
                        user_id=user_id,
                        item_type=resolved_type,
                        external_id=ext_id,
                        imdb_id=resolved.get("imdb_id"),
                        title=resolved["title"],
                        image_url=resolved.get("image_url"),
                        status=status_enum,
                        release_date=resolved.get("release_date"),
                        completed_at=comp_dt or (datetime.now(timezone.utc) if final_status in ("completed", "read") else None),
                        pages_read=item.pages_read or 0,
                        total_pages=item.total_pages or resolved.get("total_pages"),
                        is_hundred_percent=bool(item.is_hundred_percent),
                    )
                    db.add(new_row)
                    db.flush()
                    by_ext[ext_id] = new_row
                    if new_row.imdb_id:
                        by_imdb[new_row.imdb_id] = new_row

                    if resolved_type in ("series", "anime"):
                        _sync_imported_series_episodes(db, user_id, new_row, item, prefetched_eps=prefetched_eps, show_status_meta=show_status_meta)
                    effective_status = new_row.status.value if hasattr(new_row.status, "value") else str(new_row.status)
                    _upsert_consumption_history(db, user_id, resolved_type, ext_id, item, effective_status)
                    _upsert_rating_review(db, user_id, resolved, item)

                    job.imported_count += 1
                    cat_imported[resolved_type] = cat_imported.get(resolved_type, 0) + 1

                job.processed_items = idx + 1
                db.commit()

                if used_ext_api:
                    time.sleep(0.15)
            except Exception as item_err:
                db.rollback()
                logger.warning(f"Import job {job_id} item '{item.title}' failed: {item_err}")
                job = db.query(ImportJob).filter(ImportJob.id == job_id).first()
                if not job:
                    return
                job.failed_count += 1
                job.processed_items = idx + 1
                failed_items.append({
                    "title": item.title,
                    "item_type": item.item_type,
                    "year": item.year,
                    "reason": "error",
                })
                db.commit()

        job.status = "completed"
        job.current_item_title = None
        job.finished_at = datetime.now(timezone.utc)
        job.summary_json = json.dumps({"by_category": cat_imported})
        job.failed_items_json = json.dumps(failed_items[:200])
        db.commit()
    except Exception as fatal_err:
        logger.error(f"Import job {job_id} fatal error: {fatal_err}", exc_info=True)
        try:
            db.rollback()
            job = db.query(ImportJob).filter(ImportJob.id == job_id).first()
            if job:
                job.status = "failed"
                job.error_message = str(fatal_err)[:500]
                job.finished_at = datetime.now(timezone.utc)
                db.commit()
        except Exception:
            pass
    finally:
        with _ACTIVE_JOB_LOCK:
            _ACTIVE_JOB_IDS.discard(job_id)
        db.close()


def launch_import_job_thread(job_id: int, normalized_items: List[Dict[str, Any]]) -> None:
    with _ACTIVE_JOB_LOCK:
        _ACTIVE_JOB_IDS.add(job_id)
    t = threading.Thread(
        target=run_import_job_background,
        args=(job_id, normalized_items),
        daemon=True,
        name=f"pathd-import-{job_id}",
    )
    t.start()
