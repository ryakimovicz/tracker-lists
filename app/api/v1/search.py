from typing import List, Dict, Tuple, Any, Optional
from fastapi import APIRouter, Query, HTTPException, status, Request, Response, Depends
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.api.deps import get_current_user, get_current_user_optional
from app.models.user import User
from app.models.list import ReadingList, VisibilityEnum
from app.services.base import SearchResultItem
from app.services.metron import MetronService
from app.services.tvmaze import TVMazeService
from app.services.trakt import TraktService
from app.services.books import BookSearchService
from app.services.igdb import IGDBService
from app.services.anilist import AnilistService
from app.core.limiter import limiter
from app.core.sfw_filter import is_safe_text, is_safe_media_item
from app.core.circuit_breaker import execute_with_circuit_breaker, get_circuit_breaker, CircuitState
from app.core.popular_cache import popular_cache
from app.core.config import settings

import re
import math
import concurrent.futures

import urllib.request
import urllib.parse
import json

router = APIRouter()

def check_category_rate_limit_status(category: str) -> Optional[dict]:
    """
    Checks if a category provider is rate limited (proactive safety fuse, 429 backoff, or open circuit breaker).
    Returns dict with {"category": category, "reason": reason, "reset_at": reset_timestamp} if limited, else None.
    """
    import time
    now = time.time()
    if category == "comic":
        metron_status = MetronService.get_rate_limit_status()
        if metron_status:
            return metron_status
    elif category == "movie":
        trakt_status = TraktService.get_rate_limit_status()
        if trakt_status:
            return trakt_status
    elif category in ("series", "anime"):
        tvm_status = TVMazeService.get_rate_limit_status(category)
        if tvm_status:
            return tvm_status
    elif category == "book":
        book_status = BookSearchService.get_rate_limit_status()
        if book_status:
            return book_status
    elif category == "game":
        igdb_status = IGDBService.get_rate_limit_status()
        if igdb_status:
            return igdb_status

    svc_map = {
        "comic": "metron",
        "book": "books",
        "manga": "anilist",
        "game": "igdb",
        "movie": "trakt",
        "anime": "tvmaze",
        "series": "tvmaze"
    }
    svc = svc_map.get(category)
    if svc:
        cb = get_circuit_breaker(svc)
        if cb.state == CircuitState.OPEN and (cb.last_failure_time + cb.recovery_timeout > now):
            return {
                "category": category,
                "reason": "cooldown",
                "reset_at": cb.last_failure_time + cb.recovery_timeout
            }
    return None

def get_query_variations(q: str, db: Optional[Session] = None) -> List[str]:
    clean_q = q.strip()
    if not clean_q:
        return []
    
    variations = [clean_q]

    # 0. Auto-detect non-English queries and append English translation so results match both
    try:
        from app.services.translation import translate_query_to_english_if_needed
        translated_en, _ = translate_query_to_english_if_needed(db, clean_q)
        if translated_en and translated_en.lower() not in [x.lower() for x in variations]:
            variations.append(translated_en)
    except Exception:
        pass
    
    # 1. Grammar variations (y / and / &)
    pattern = r'\b(y|and)\b|\s+&\s+'
    if re.search(pattern, clean_q, re.IGNORECASE):
        v1 = re.sub(pattern, ' y ', clean_q, flags=re.IGNORECASE).strip()
        v2 = re.sub(pattern, ' and ', clean_q, flags=re.IGNORECASE).strip()
        v3 = re.sub(pattern, ' & ', clean_q, flags=re.IGNORECASE).strip()
        for v in [v1, v2, v3]:
            v_norm = re.sub(r'\s+', ' ', v).strip()
            if v_norm and v_norm.lower() not in [x.lower() for x in variations]:
                variations.append(v_norm)

    # 2. Issue number / hashtag variations (e.g. "Batman #404" <-> "Batman 404")
    if "#" in clean_q:
        v_nohash = re.sub(r'\s+', ' ', clean_q.replace("#", " ")).strip()
        if v_nohash and v_nohash.lower() not in [x.lower() for x in variations]:
            variations.append(v_nohash)
    else:
        num_m = re.search(r'^(.*?)\s+(\d+)$', clean_q)
        if num_m:
            v_hash = f"{num_m.group(1).strip()} #{num_m.group(2).strip()}"
            if v_hash.lower() not in [x.lower() for x in variations]:
                variations.append(v_hash)

    # 2. Smart auto-completion / prefix expansion only for short queries (< 4 chars)
    if 2 <= len(clean_q) <= 4:
        try:
            url = f'https://suggestqueries.google.com/complete/search?client=firefox&q={urllib.parse.quote(clean_q)}'
            req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'})
            with urllib.request.urlopen(req, timeout=0.4) as res:
                data = json.loads(res.read().decode())
                if len(data) > 1 and isinstance(data[1], list):
                    for sug in data[1]:
                        sug_clean = re.sub(r'\s+(reparto|cast|pelicula|trailer|personajes|serie|libros|sin relleno|online|ver|completa|estreno)$', '', sug.strip(), flags=re.IGNORECASE).strip()
                        if sug_clean and len(sug_clean) >= 2 and sug_clean.lower() not in [x.lower() for x in variations]:
                            variations.append(sug_clean)
                            if len(variations) >= 3:
                                break
        except Exception:
            pass

    return variations

def rank_search_results(
    items: List[SearchResultItem], 
    query: str, 
    variations: List[str],
    category_order: Optional[List[str]] = None
) -> List[SearchResultItem]:
    query_clean = query.lower().strip()
    query_words = [w for w in query_clean.split() if w]
    var_terms = [v.lower().strip() for v in variations if v.lower().strip() != query_clean]

    # Normalized category order for tie-breaking
    default_cats = ["movie", "series", "anime", "book", "comic", "manga", "game", "user", "guide"]
    cat_priority: Dict[str, int] = {}
    if category_order:
        for idx, cat in enumerate(category_order):
            c_clean = str(cat).lower().strip()
            if c_clean not in cat_priority:
                cat_priority[c_clean] = idx
    for cat in default_cats:
        if cat not in cat_priority:
            cat_priority[cat] = len(cat_priority)

    query_numbers = [w for w in query_words if w.isdigit()]
    has_number_in_query = len(query_numbers) > 0

    def extract_year(item: SearchResultItem) -> int:
        rd = item.release_date or ""
        match = re.search(r'\b(19\d\d|20\d\d)\b', rd)
        if match:
            return int(match.group(1))
        title_match = re.search(r'\b(19\d\d|20\d\d)\b', item.title)
        if title_match:
            return int(title_match.group(1))
        return 0

    import unicodedata

    def _norm_search_text(s: str) -> str:
        s = unicodedata.normalize("NFD", (s or "").lower().strip())
        s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
        s = re.sub(r"\s*\(\d{4}\)", "", s)
        # Strip apostrophes ("jojo's" -> "jojos", "don't" -> "dont")
        s = re.sub(r"['’`´]", "", s)
        # Turn hyphens, colons, punctuation into spaces ("spider-man" -> "spider man", "re:zero" -> "re zero")
        s = re.sub(r"[^\w\s]", " ", s, flags=re.UNICODE)
        return " ".join(s.split())

    norm_query = _norm_search_text(query_clean)
    compact_query = norm_query.replace(" ", "")
    norm_query_words = [w for w in norm_query.split() if w]

    def score_title_text(raw_title: str) -> float:
        title_clean = raw_title.lower().strip()
        title_base = re.sub(r'\s*\(\d{4}\)$', '', title_clean).strip()
        norm_title = _norm_search_text(title_clean)
        compact_title = norm_title.replace(" ", "")
        t_score = 0.0

        # Exact match with user's original query (including apostrophe/hyphen-insensitive & collapsed forms)
        if title_clean == query_clean or title_base == query_clean or (norm_query and norm_title == norm_query) or (compact_query and compact_title == compact_query):
            t_score += 1500.0
        elif title_clean.startswith(query_clean) or title_base.startswith(query_clean) or (norm_query and norm_title.startswith(norm_query)) or (len(compact_query) >= 3 and compact_title.startswith(compact_query)):
            t_score += 800.0
        elif query_clean in title_clean or (norm_query and norm_query in norm_title) or (len(compact_query) >= 3 and compact_query in compact_title):
            t_score += 400.0

        # Query number specificity boost & penalty
        if has_number_in_query:
            title_numbers = re.findall(r'\b\d+\b', norm_title)
            if all(num in title_numbers for num in query_numbers):
                t_score += 800.0
            else:
                t_score -= 600.0

        # Exact or prefix match with expanded variations (e.g. "batman" for query "batm")
        for idx, var in enumerate(var_terms):
            var_weight = max(1.0, 4.0 - idx)
            norm_var = _norm_search_text(var)
            if title_clean == var or title_base == var or (norm_var and norm_title == norm_var):
                t_score += 1200.0 * var_weight / 4.0
            elif title_clean.startswith(var) or title_base.startswith(var) or (norm_var and norm_title.startswith(norm_var)):
                t_score += 700.0 * var_weight / 4.0
            elif var in title_clean or (norm_var and norm_var in norm_title):
                t_score += 350.0 * var_weight / 4.0

        # Word boundary and prefix matches (punctuation/apostrophe/hyphen-insensitive)
        title_words = norm_title.split()
        for tw in title_words:
            if norm_query and tw == norm_query:
                t_score += 300.0
            elif norm_query and tw.startswith(norm_query):
                t_score += 180.0
            for var in var_terms:
                nv = _norm_search_text(var)
                if nv and tw == nv:
                    t_score += 200.0
                elif nv and tw.startswith(nv):
                    t_score += 120.0

        # Multi-word prefix & overlapping word matching ("break ba" -> "Breaking Bad", "jojo biz" -> "JoJo's Bizarre")
        if norm_query_words and title_words:
            exact_hits = 0
            prefix_hits = 0
            for qw in norm_query_words:
                if qw in title_words:
                    exact_hits += 1
                elif any(tw.startswith(qw) for tw in title_words):
                    prefix_hits += 1
            t_score += exact_hits * 110.0 + prefix_hits * 75.0
            if (exact_hits + prefix_hits) == len(norm_query_words) and len(norm_query_words) >= 2:
                t_score += 320.0

        # Prefer concise/shorter titles on equivalent matches
        if len(raw_title) > 0:
            t_score += (1.0 / len(raw_title)) * 150.0

        return t_score

    def calculate_score(item: SearchResultItem):
        score = score_title_text(item.title)
        orig_title = getattr(item, "original_title", None)
        if orig_title and orig_title != item.title:
            score = max(score, score_title_text(orig_title))

        # Cosmetic DLC penalty
        if getattr(item, "badge", None) == "dlc":
            score -= 300.0

        # For comics: significant runs with many issues should rank ahead of minor 1-shots or minis
        if item.item_type == "comic" and item.page_count:
            score += min(150.0, math.log10(max(1, item.page_count) + 1) * 50.0)

        # For movies: Give full-length feature films a priority boost over minor shorts/clips in general searches
        if item.item_type == "movie":
            if item.page_count and item.page_count >= 40:
                score += 150.0
            elif item.page_count and item.page_count < 25 and not any(k in query_clean for k in ["short", "corto", "stunt", "making", "behind", "extra", "clip", "escena"]):
                score -= 100.0

        # Popularity bonus (scaled 0-100)
        score += min(item.popularity or 0.0, 100.0)

        # Subtle category preference tie-breaker (0 to 10 points bonus based on user preference)
        cat_idx = cat_priority.get(item.item_type.lower(), 99)
        score += max(0.0, 10.0 - (cat_idx * 1.0))

        # Subtle year recency tie-breaker (up to 5 points bonus for newer releases)
        yr = extract_year(item)
        if yr > 1900:
            score += min(5.0, max(0.0, (yr - 1980) * 0.1))

        return score

    items.sort(key=calculate_score, reverse=True)

    # Flood prevention & category diversity for search results:
    # Prevent identical (item_type, title_base) from monopolizing the top slots
    seen_type_title_count: Dict[Tuple[str, str], int] = {}
    primary_items = []
    secondary_items = []
    for it in items:
        t_base = re.sub(r'\s*\(\d{4}\)$', '', (it.title or "").lower().strip()).strip()
        key = (getattr(it, "item_type", "") or "", t_base)
        seen_type_title_count[key] = seen_type_title_count.get(key, 0) + 1
        max_allowed = 6 if (getattr(it, "item_type", "") == "comic" or t_base == query_clean) else 3
        if seen_type_title_count[key] <= max_allowed:
            primary_items.append(it)
        else:
            secondary_items.append(it)

    return primary_items + secondary_items

# In-memory search query cache with 15-minute TTL
_SEARCH_QUERY_CACHE: Dict[str, Tuple[float, List[SearchResultItem]]] = {}
_SEARCH_CACHE_TTL = 15 * 60  # 15 minutes

@router.get("/", response_model=List[SearchResultItem])
@limiter.limit("60/minute")
def search_media(
    request: Request,
    response: Response,
    q: str = Query(..., min_length=1, description="The search query term"),
    type: str = Query("movie", description="The type of media to search for"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_optional)
):
    # Strict SFW query check
    if not is_safe_text(q):
        return []

    type_lower = type.lower()

    if type_lower not in ["manga", "game", "movie", "anime", "series", "book", "comic"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid search type. Must be 'manga', 'game', 'movie', 'anime', 'series', 'book' or 'comic'."
        )

    # Attach rate limit headers if category is actively limited
    rate_status = check_category_rate_limit_status(type_lower)
    if rate_status:
        response.headers["X-Category-Rate-Limited"] = rate_status["category"]
        response.headers["X-Category-Rate-Limit-Reset"] = str(int(rate_status["reset_at"]))
        response.headers["X-Category-Rate-Limit-Reason"] = rate_status["reason"]
        response.headers["Access-Control-Expose-Headers"] = "X-Category-Rate-Limited, X-Category-Rate-Limit-Reset, X-Category-Rate-Limit-Reason, X-Categories-Rate-Limited"
        
    import time
    now_ts = time.time()

    # Extract language and country from Accept-Language header (e.g. 'es-AR', 'es-ES', 'es')
    accept_lang = request.headers.get("Accept-Language", "es")
    parts = accept_lang.split("-")
    client_lang = parts[0].lower() if parts else "es"
    client_country = parts[1].upper() if len(parts) > 1 else ("ES" if client_lang == "es" and "es-es" in accept_lang.lower() else "AR")

    cache_key = f"search_single_{type_lower}_{q.strip().lower()}_{client_lang}_{client_country}"
    if cache_key in _SEARCH_QUERY_CACHE:
        cache_time, cached_items = _SEARCH_QUERY_CACHE[cache_key]
        if now_ts - cache_time < _SEARCH_CACHE_TTL:
            return cached_items

    variations = [v for v in get_query_variations(q, db=db) if is_safe_text(v)]
    if not variations:
        return []
    variations = variations[:3]

    combined = []
    seen = set()
    
    def fetch_var(var):
        if type_lower == "comic":
            return execute_with_circuit_breaker("metron", MetronService.search_comics, var, fallback=[])
        elif type_lower == "book":
            return execute_with_circuit_breaker("books", BookSearchService.search_books, var, fallback=[])
        elif type_lower == "manga":
            return execute_with_circuit_breaker("anilist", AnilistService.search_manga, var, fallback=[])
        elif type_lower == "game":
            return execute_with_circuit_breaker("igdb", IGDBService.search_games, var, fallback=[])
        elif type_lower == "movie":
            return execute_with_circuit_breaker("trakt", TraktService.search_movies, var, fallback=[])
        elif type_lower == "anime":
            return execute_with_circuit_breaker("tvmaze", TVMazeService.search_shows, var, is_anime=True, lang=client_lang, country_code=client_country, fallback=[])
        elif type_lower == "series":
            return execute_with_circuit_breaker("tvmaze", TVMazeService.search_shows, var, is_anime=False, lang=client_lang, country_code=client_country, fallback=[])
        return []

    from app.models.social import BlockedMediaItem
    blocked_ids = {b.external_id for b in db.query(BlockedMediaItem.external_id).all()}

    # 1. First fetch the primary query
    primary_results = fetch_var(variations[0])
    for r in primary_results:
        if r.external_id not in seen and r.external_id not in blocked_ids and is_safe_media_item(r.title, r.description):
            seen.add(r.external_id)
            combined.append(r)

    # 2. Only if few results (< 5) and more variations exist, fetch the remaining variations
    if len(combined) < 5 and len(variations) > 1:
        with concurrent.futures.ThreadPoolExecutor(max_workers=len(variations) - 1) as executor:
            future_to_var = {executor.submit(fetch_var, var): var for var in variations[1:]}
            for future in concurrent.futures.as_completed(future_to_var):
                try:
                    res = future.result()
                    for r in res:
                        if r.external_id not in seen and r.external_id not in blocked_ids and is_safe_media_item(r.title, r.description):
                            seen.add(r.external_id)
                            combined.append(r)
                except Exception as e:
                    print(f"Error fetching var {future_to_var[future]}: {e}")

    combined = rank_search_results(combined, q, variations)
    # If no results and rate limit just got triggered during the request, attach headers
    if not combined:
        rate_status = check_category_rate_limit_status(type_lower)
        if rate_status:
            response.headers["X-Category-Rate-Limited"] = rate_status["category"]
            response.headers["X-Category-Rate-Limit-Reset"] = str(int(rate_status["reset_at"]))
            response.headers["X-Category-Rate-Limit-Reason"] = rate_status["reason"]
            response.headers["Access-Control-Expose-Headers"] = "X-Category-Rate-Limited, X-Category-Rate-Limit-Reset, X-Category-Rate-Limit-Reason, X-Categories-Rate-Limited"

    # Only cache if results were found, avoiding poisoning the 15-minute cache with circuit-breaker or rate-limit fallbacks
    if combined:
        _SEARCH_QUERY_CACHE[cache_key] = (now_ts, combined)
    return combined

@router.get("/all", response_model=List[SearchResultItem])
@limiter.limit("60/minute")
def search_all_media(
    request: Request,
    response: Response,
    q: str = Query(..., min_length=1, description="The search query term"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_optional)
):
    import time
    now_ts = time.time()
    
    accept_lang = request.headers.get("Accept-Language", "es")
    parts = accept_lang.split("-")
    client_lang = parts[0].lower() if parts else "es"
    client_country = parts[1].upper() if len(parts) > 1 else ("ES" if client_lang == "es" and "es-es" in accept_lang.lower() else "AR")

    cache_key = f"search_all_{q.strip().lower()}_{client_lang}_{client_country}"
    if cache_key in _SEARCH_QUERY_CACHE:
        cache_time, cached_items = _SEARCH_QUERY_CACHE[cache_key]
        if now_ts - cache_time < _SEARCH_CACHE_TTL:
            return cached_items
    variations = get_query_variations(q, db=db)
    combined = []
    seen = set()

    from app.models.social import BlockedMediaItem
    blocked_ids = {b.external_id for b in db.query(BlockedMediaItem.external_id).all()}

    with concurrent.futures.ThreadPoolExecutor(max_workers=max(7, len(variations) * 7)) as executor:
        futures = []
        for var in variations:
            futures.append(executor.submit(execute_with_circuit_breaker, "trakt", TraktService.search_movies, var, fallback=[]))
            futures.append(executor.submit(execute_with_circuit_breaker, "tvmaze", TVMazeService.search_shows, var, False, client_lang, client_country, fallback=[]))
            futures.append(executor.submit(execute_with_circuit_breaker, "tvmaze", TVMazeService.search_shows, var, True, client_lang, client_country, fallback=[]))
            futures.append(executor.submit(execute_with_circuit_breaker, "books", BookSearchService.search_books, var, fallback=[]))
            futures.append(executor.submit(execute_with_circuit_breaker, "metron", MetronService.search_comics, var, fallback=[]))
            futures.append(executor.submit(execute_with_circuit_breaker, "igdb", IGDBService.search_games, var, fallback=[]))
            futures.append(executor.submit(execute_with_circuit_breaker, "anilist", AnilistService.search_manga, var, fallback=[]))
            
        for future in concurrent.futures.as_completed(futures):
            try:
                res = future.result()
                for r in res:
                    if r.external_id not in seen and r.external_id not in blocked_ids:
                        seen.add(r.external_id)
                        combined.append(r)
            except Exception as e:
                print(f"Error fetching in all search: {e}")

    # Search users and guides in database for all variations
    seen_users = set()
    seen_guides = set()
    for var in variations:
        search_pattern = f"%{var.strip()}%"
        db_users = db.query(User).filter(User.username.ilike(search_pattern)).limit(20).all()
        db_guides = db.query(ReadingList).filter(
            ReadingList.visibility == VisibilityEnum.PUBLIC,
            (ReadingList.title.ilike(search_pattern) | ReadingList.description.ilike(search_pattern))
        ).limit(20).all()

        
        for u in db_users:
            if u.id not in seen_users:
                seen_users.add(u.id)
                ext_id = str(u.id)
                if ext_id not in seen:
                    seen.add(ext_id)
                    combined.append(SearchResultItem(
                        external_id=ext_id,
                        title=u.username,
                        image_url=u.photo_url or "",
                        description="Usuario de Pathd",
                        item_type="user",
                        popularity=0.0
                    ))
            
        from app.api.v1.lists import _get_guide_visible_items, _compute_user_guide_progress_map, _compute_guide_ratings_map
        guide_progress_map = _compute_user_guide_progress_map(
            db, current_user.id if current_user else None, db_guides
        )
        guide_ratings_map = _compute_guide_ratings_map(db, db_guides)
        for g in db_guides:
            if g.id not in seen_guides:
                seen_guides.add(g.id)
                ext_id = str(g.id)
                if ext_id not in seen:
                    seen.add(ext_id)
                    creator_name = g.creator.username if g.creator else "Comunidad de Pathd"
                    creator_photo = getattr(g.creator, 'photo_url', None) or getattr(g.creator, 'profile_image_url', None) if g.creator else None
                    from app.api.v1.users import check_user_is_pro
                    creator_is_pro = check_user_is_pro(g.creator) if g.creator else False
                    sec_desc = g.section_descriptions if isinstance(g.section_descriptions, dict) else {}
                    guide_accent = sec_desc.get("accent_color") if creator_is_pro else None
                    guide_banner = sec_desc.get("banner_url") if creator_is_pro else None
                    visible_items = _get_guide_visible_items(g)
                    covers = []
                    media_type_counts = {}
                    for it in visible_items:
                        if it.image_url and it.image_url not in covers and len(covers) < 4:
                            covers.append(it.image_url)
                        if it.item_type:
                            m_type = (it.item_type.value if hasattr(it.item_type, 'value') else str(it.item_type)).lower()
                            media_type_counts[m_type] = media_type_counts.get(m_type, 0) + 1
                    avg_rating = guide_ratings_map.get(g.id, (None, 0))[0]
                    saves_count = len(g.saved_by_users or [])
                    from app.services.guide_translation import get_request_lang, get_translated_guide_fields
                    tr_title, tr_desc, _ = get_translated_guide_fields(g, get_request_lang(request))
                    combined.append(SearchResultItem(
                        external_id=ext_id,
                        title=tr_title,
                        image_url=guide_banner or (covers[0] if covers else ""),
                        description=tr_desc or f"Guía creada por {creator_name}",
                        item_type="guide",
                        popularity=10.0,
                        creator=creator_name,
                        creator_photo_url=creator_photo,
                        covers=covers,
                        media_type_counts=media_type_counts,
                        accent_color=guide_accent,
                        banner_url=guide_banner,
                        items_count=len(visible_items),
                        saves_count=saves_count,
                        average_rating=avg_rating,
                        user_progress_percentage=guide_progress_map.get(g.id)
                    ))

    user_category_order = None
    if current_user and current_user.category_order:
        try:
            if current_user.category_order.startswith("["):
                user_category_order = json.loads(current_user.category_order)
            else:
                user_category_order = [c.strip() for c in current_user.category_order.split(",") if c.strip()]
        except Exception:
            user_category_order = None

    # Attach rate limited categories if any
    rate_limited_cats = []
    for cat in ["movie", "series", "anime", "book", "comic", "manga", "game"]:
        st = check_category_rate_limit_status(cat)
        if st:
            rate_limited_cats.append(f"{cat}:{st['reason']}:{int(st['reset_at'])}")
    if rate_limited_cats:
        response.headers["X-Categories-Rate-Limited"] = ",".join(rate_limited_cats)
        response.headers["Access-Control-Expose-Headers"] = "X-Category-Rate-Limited, X-Category-Rate-Limit-Reset, X-Category-Rate-Limit-Reason, X-Categories-Rate-Limited"

    combined = rank_search_results(combined, q, variations, category_order=user_category_order)
    # Only cache if results were found, avoiding poisoning the 15-minute cache with circuit-breaker or rate-limit fallbacks
    if combined:
        _SEARCH_QUERY_CACHE[cache_key] = (now_ts, combined)
    return combined


from pydantic import BaseModel as _PydanticBaseModel


class BatchSeriesEpisodesRequest(_PydanticBaseModel):
    external_ids: List[str]


@router.post("/series/batch-episodes")
def get_batch_series_episodes(req: BatchSeriesEpisodesRequest):
    """Fetch episodes for multiple series/animes concurrently in one request."""
    unique_ids: List[str] = []
    seen = set()
    for raw in (req.external_ids or []):
        sid = str(raw or "").strip()
        if sid and sid not in seen:
            seen.add(sid)
            unique_ids.append(sid)
        if len(unique_ids) >= 100:
            break

    if not unique_ids:
        return {}

    tvm_ids = [
        sid for sid in unique_ids
        if not sid.startswith(("anime_", "metron_series_", "cv_vol_", "metron_"))
    ]
    if tvm_ids:
        TVMazeService.preload_episodes_cache(tvm_ids)

    def _fetch_one(sid: str) -> Tuple[str, List[dict]]:
        try:
            if sid.startswith("anime_"):
                return sid, AnilistService.get_anime_episodes(sid) or []
            if sid.startswith("metron_series_") or sid.startswith("cv_vol_") or sid.startswith("metron_"):
                return sid, MetronService.get_comic_volume_issues(sid) or []
            return sid, TVMazeService.get_all_episodes(sid) or []
        except Exception:
            return sid, []

    results: Dict[str, List[dict]] = {}
    max_workers = min(6, len(unique_ids))
    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as executor:
        for sid, eps in executor.map(_fetch_one, unique_ids):
            results[sid] = eps
    return results


@router.get("/series/{series_id}/episodes")
def get_all_episodes(
    series_id: str,
    response: Response
):
    try:
        cat = "anime" if str(series_id).startswith("anime_") else "series"
        st = check_category_rate_limit_status(cat)
        if st:
            response.headers["X-Category-Rate-Limited"] = st["category"]
            response.headers["X-Category-Rate-Limit-Reset"] = str(int(st["reset_at"]))
            response.headers["X-Category-Rate-Limit-Reason"] = st["reason"]
            response.headers["Access-Control-Expose-Headers"] = "X-Category-Rate-Limited, X-Category-Rate-Limit-Reset, X-Category-Rate-Limit-Reason"
        if str(series_id).startswith("anime_"):
            return AnilistService.get_anime_episodes(series_id)
        episodes = TVMazeService.get_all_episodes(series_id)
        if not episodes:
            st_post = check_category_rate_limit_status(cat)
            if st_post:
                response.headers["X-Category-Rate-Limited"] = st_post["category"]
                response.headers["X-Category-Rate-Limit-Reset"] = str(int(st_post["reset_at"]))
                response.headers["X-Category-Rate-Limit-Reason"] = st_post["reason"]
                response.headers["Access-Control-Expose-Headers"] = "X-Category-Rate-Limited, X-Category-Rate-Limit-Reset, X-Category-Rate-Limit-Reason"
        return episodes
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Failed to fetch episodes: {str(e)}"
        )

@router.get("/series/{series_id}")
def get_series_detail(
    series_id: str,
    request: Request,
    response: Response
):
    try:
        cat = "anime" if str(series_id).startswith("anime_") else "series"
        st = check_category_rate_limit_status(cat)
        if st:
            response.headers["X-Category-Rate-Limited"] = st["category"]
            response.headers["X-Category-Rate-Limit-Reset"] = str(int(st["reset_at"]))
            response.headers["X-Category-Rate-Limit-Reason"] = st["reason"]
            response.headers["Access-Control-Expose-Headers"] = "X-Category-Rate-Limited, X-Category-Rate-Limit-Reset, X-Category-Rate-Limit-Reason"

        accept_lang = request.headers.get("Accept-Language", "es")
        parts = accept_lang.split("-")
        client_lang = parts[0].lower() if parts else "es"
        client_country = parts[1].upper() if len(parts) > 1 else ("ES" if client_lang == "es" and "es-es" in accept_lang.lower() else "AR")

        if str(series_id).startswith("anime_"):
            detail = AnilistService.get_anime_detail(series_id)
            if not detail:
                raise HTTPException(status_code=404, detail="Anime not found")
            return detail
        detail = TVMazeService.get_series_detail(series_id, lang=client_lang, country_code=client_country)
        if not detail:
            st_post = check_category_rate_limit_status(cat)
            if st_post:
                response.headers["X-Category-Rate-Limited"] = st_post["category"]
                response.headers["X-Category-Rate-Limit-Reset"] = str(int(st_post["reset_at"]))
                response.headers["X-Category-Rate-Limit-Reason"] = st_post["reason"]
                response.headers["Access-Control-Expose-Headers"] = "X-Category-Rate-Limited, X-Category-Rate-Limit-Reset, X-Category-Rate-Limit-Reason"
        return detail
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Failed to fetch series detail: {str(e)}"
        )

@router.get("/movies/{movie_id}")
def get_movie_detail(
    movie_id: str,
    response: Response
):
    try:
        st = check_category_rate_limit_status("movie")
        if st:
            response.headers["X-Category-Rate-Limited"] = st["category"]
            response.headers["X-Category-Rate-Limit-Reset"] = str(int(st["reset_at"]))
            response.headers["X-Category-Rate-Limit-Reason"] = st["reason"]
            response.headers["Access-Control-Expose-Headers"] = "X-Category-Rate-Limited, X-Category-Rate-Limit-Reset, X-Category-Rate-Limit-Reason"

        detail = TraktService.get_movie_detail(movie_id)
        if not detail:
            st_after = check_category_rate_limit_status("movie")
            if st_after:
                response.headers["X-Category-Rate-Limited"] = st_after["category"]
                response.headers["X-Category-Rate-Limit-Reset"] = str(int(st_after["reset_at"]))
                response.headers["X-Category-Rate-Limit-Reason"] = st_after["reason"]
                response.headers["Access-Control-Expose-Headers"] = "X-Category-Rate-Limited, X-Category-Rate-Limit-Reset, X-Category-Rate-Limit-Reason"
            raise HTTPException(status_code=404, detail="Movie not found")
        return detail
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Failed to fetch movie detail: {str(e)}"
        )

from datetime import datetime, timedelta, timezone
from sqlalchemy import func
import random
from typing import Optional, Dict, Any
from app.models.activity import UserActivityLog
from app.models.library import UserLibraryItem
from app.models.list import ReadingList
from app.models.user import User
from pydantic import BaseModel

class RecommendationResponse(BaseModel):
    for_you: List[SearchResultItem]
    trending: List[SearchResultItem]
    featured_guides: List[Dict[str, Any]]

@router.get("/explore/recommendations", response_model=RecommendationResponse)
@limiter.limit("30/minute")
def get_explore_recommendations(
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_optional)
):
    now = datetime.now(timezone.utc)
    
    # 1. TENDENCIAS GLOBALES
    # Buscamos en UserActivityLog (últimos 7 días)
    week_ago = now - timedelta(days=7)
    trending_logs = db.query(
        UserActivityLog.external_id, 
        UserActivityLog.item_type,
        UserActivityLog.item_title,
        UserActivityLog.image_url,
        func.count(UserActivityLog.id).label('count')
    ).filter(
        UserActivityLog.created_at >= week_ago,
        UserActivityLog.activity_type.in_(['shelf_add', 'item_completed', 'item_added']),
        UserActivityLog.external_id.isnot(None)
    ).group_by(
        UserActivityLog.external_id, 
        UserActivityLog.item_type,
        UserActivityLog.item_title,
        UserActivityLog.image_url
    ).order_by(func.count(UserActivityLog.id).desc()).limit(15).all()

    # Si hay pocos (arranque en frío), buscamos histórico
    if len(trending_logs) < 5:
        trending_logs = db.query(
            UserActivityLog.external_id, 
            UserActivityLog.item_type,
            UserActivityLog.item_title,
            UserActivityLog.image_url,
            func.count(UserActivityLog.id).label('count')
        ).filter(
            UserActivityLog.activity_type.in_(['shelf_add', 'item_completed', 'item_added']),
            UserActivityLog.external_id.isnot(None)
        ).group_by(
            UserActivityLog.external_id, 
            UserActivityLog.item_type,
            UserActivityLog.item_title,
            UserActivityLog.image_url
        ).order_by(func.count(UserActivityLog.id).desc()).limit(15).all()

    trending = []
    for log in trending_logs:
        trending.append(SearchResultItem(
            external_id=log.external_id,
            title=log.item_title,
            item_type=log.item_type or "unknown",
            image_url=log.image_url or "",
            description=""
        ))

    # 2. GUÍAS DESTACADAS
    # Buscamos guías públicas con más actividad reciente (últimos 30 días)
    month_ago = now - timedelta(days=30)
    featured_guide_logs = db.query(
        UserActivityLog.list_id,
        func.count(UserActivityLog.id).label('count')
    ).filter(
        UserActivityLog.created_at >= month_ago,
        UserActivityLog.activity_type.in_(['guide_followed', 'item_added', 'guide_commented']),
        UserActivityLog.list_id.isnot(None)
    ).group_by(
        UserActivityLog.list_id
    ).order_by(func.count(UserActivityLog.id).desc()).limit(10).all()

    featured_guides = []
    if not featured_guide_logs:
        # Fallback histórico
        fallback_guides = db.query(ReadingList).filter(ReadingList.visibility == VisibilityEnum.PUBLIC).limit(10).all()
        for g in fallback_guides:
            user = db.query(User).filter(User.id == g.creator_id).first()
            from app.services.guide_translation import get_request_lang, get_translated_guide_fields
            tr_title, tr_desc, _ = get_translated_guide_fields(g, get_request_lang(request))
            featured_guides.append({
                "id": g.id,
                "title": tr_title,
                "description": tr_desc,
                "creator_name": user.username if user else "Unknown"
            })
    else:
        for log in featured_guide_logs:
            g = db.query(ReadingList).filter(ReadingList.id == log.list_id, ReadingList.visibility == VisibilityEnum.PUBLIC).first()
            if g:
                user = db.query(User).filter(User.id == g.creator_id).first()
                from app.services.guide_translation import get_request_lang, get_translated_guide_fields
                tr_title, tr_desc, _ = get_translated_guide_fields(g, get_request_lang(request))
                featured_guides.append({
                    "id": g.id,
                    "title": tr_title,
                    "description": tr_desc,
                    "creator_name": user.username if user else "Unknown"
                })

    # 3. PARA TI (Filtrado Colaborativo o Fallback)
    for_you = []
    
    # Intento de filtrado colaborativo
    if current_user:
        # Obtenemos los items del usuario
        user_items = db.query(UserLibraryItem.external_id).filter(UserLibraryItem.user_id == current_user.id).all()
        user_ext_ids = [i[0] for i in user_items if i[0]]
        
        if user_ext_ids:
            # Buscamos usuarios que tengan al menos uno de esos items
            similar_users = db.query(UserLibraryItem.user_id).filter(
                UserLibraryItem.external_id.in_(user_ext_ids),
                UserLibraryItem.user_id != current_user.id
            ).distinct().all()
            sim_user_ids = [u[0] for u in similar_users]
            
            if sim_user_ids:
                # Buscamos los items más comunes de esos usuarios, que el usuario actual NO tenga
                recommended = db.query(
                    UserLibraryItem.external_id,
                    UserLibraryItem.title,
                    UserLibraryItem.item_type,
                    UserLibraryItem.image_url,
                    func.count(UserLibraryItem.id).label('count')
                ).filter(
                    UserLibraryItem.user_id.in_(sim_user_ids),
                    ~UserLibraryItem.external_id.in_(user_ext_ids)
                ).group_by(
                    UserLibraryItem.external_id,
                    UserLibraryItem.title,
                    UserLibraryItem.item_type,
                    UserLibraryItem.image_url
                ).order_by(func.count(UserLibraryItem.id).desc()).limit(15).all()
                
                for r in recommended:
                    for_you.append(SearchResultItem(
                        external_id=r.external_id,
                        title=r.title,
                        item_type=r.item_type,
                        image_url=r.image_url or "",
                        description=""
                    ))

    # Si "Para ti" está vacío (arranque en frío), rellenamos con APIs externas!
    if len(for_you) < 5:
        # Usamos consultas populares como fallback
        fallback_queries = [
            ("movie", "Avengers"),
            ("movie", "Star Wars"),
            ("anime", "Naruto"),
            ("anime", "Dragon Ball"),
            ("game", "Mario"),
            ("game", "Zelda"),
            ("series", "Breaking Bad"),
            ("series", "Game of Thrones")
        ]
        q_type, q_term = random.choice(fallback_queries)
        
        try:
            if q_type == "movie":
                results = TraktService.search_movies(q_term)
            elif q_type == "anime":
                results = TVMazeService.search_shows(q_term, is_anime=True)
            elif q_type == "game":
                results = IGDBService.search_games(q_term)
            elif q_type == "series":
                results = TVMazeService.search_shows(q_term, is_anime=False)
            else:
                results = []
                
            existing_ids = set([str(i.external_id) for i in for_you])
            existing_titles = set([i.title.lower() for i in for_you])
            added_count = 0
            for res in results:
                if str(res.external_id) not in existing_ids and res.title.lower() not in existing_titles and is_safe_media_item(res.title, res.description):
                    for_you.append(res)
                    existing_ids.add(str(res.external_id))
                    existing_titles.add(res.title.lower())
                    added_count += 1
                if added_count >= 10:
                    break
        except Exception as e:
            print(f"Error en fallback de recomendaciones: {e}")
            
    if len(for_you) < 5:
        for t in trending:
            if is_safe_media_item(t.title, t.description):
                for_you.append(t)
            
    seen = set()
    final_for_you = []
    for item in for_you:
        if item.external_id not in seen and is_safe_media_item(item.title, item.description):
            seen.add(item.external_id)
            final_for_you.append(item)

    return RecommendationResponse(
        for_you=final_for_you,
        trending=trending,
        featured_guides=featured_guides
    )

class ExploreTabsResponse(BaseModel):
    agregado: List[SearchResultItem] = []
    nuevo: List[SearchResultItem] = []
    tendencias: List[SearchResultItem] = []
    proximos: List[SearchResultItem] = []
    descubrir: List[SearchResultItem] = []

import threading
from app.core.database import SessionLocal
from app.models.explore_cache import ExploreGlobalCache

# Shared in-memory + DB persistent TTL cache for explore new, trending & upcoming items
_EXPLORE_NUEVO_CACHE: Dict[str, Tuple[float, List[SearchResultItem]]] = {}
_EXPLORE_TENDENCIAS_CACHE: Dict[str, Tuple[float, List[SearchResultItem]]] = {}
_EXPLORE_PROXIMOS_CACHE: Dict[str, Tuple[float, List[SearchResultItem]]] = {}
_EXPLORE_CACHE_TTL = 4 * 3600  # 4 hours

_EXPLORE_REFRESH_LOCK = threading.Lock()
_EXPLORE_BG_EXEC_LOCK = threading.Lock()
_EXPLORE_REFRESH_IN_PROGRESS = {"nuevo": False, "tendencias": False, "proximos": False}

def _serialize_explore_items(items: List[SearchResultItem]) -> str:
    data = []
    for x in items:
        if hasattr(x, "model_dump"):
            data.append(x.model_dump())
        else:
            data.append(x.dict())
    return json.dumps(data, ensure_ascii=False)

def _deserialize_explore_items(payload_json: str) -> List[SearchResultItem]:
    try:
        raw_list = json.loads(payload_json)
        if isinstance(raw_list, list):
            return [SearchResultItem(**item) for item in raw_list if isinstance(item, dict)]
    except Exception as e:
        print(f"Error deserializing explore cache from DB: {e}")
    return []

def _load_explore_cache_from_db(cache_key: str, mem_cache: Dict[str, Tuple[float, List[SearchResultItem]]]) -> Optional[Tuple[float, List[SearchResultItem]]]:
    db = SessionLocal()
    try:
        row = db.query(ExploreGlobalCache).filter(ExploreGlobalCache.cache_key == cache_key).first()
        if row and row.payload_json:
            mem_entry = mem_cache.get(cache_key)
            if mem_entry and mem_entry[0] >= row.updated_at and len(mem_entry[1]) > 0:
                return mem_entry
            items = _deserialize_explore_items(row.payload_json)
            if items:
                mem_cache[cache_key] = (row.updated_at, items)
                return row.updated_at, items
    except Exception as e:
        print(f"Error loading explore cache {cache_key} from DB: {e}")
    finally:
        db.close()
    return mem_cache.get(cache_key)

def _save_explore_cache_to_db(cache_key: str, updated_at: float, items: List[SearchResultItem]) -> None:
    if not items:
        return
    db = SessionLocal()
    try:
        payload_str = _serialize_explore_items(items)
        row = db.query(ExploreGlobalCache).filter(ExploreGlobalCache.cache_key == cache_key).first()
        if row:
            row.payload_json = payload_str
            row.updated_at = updated_at
        else:
            row = ExploreGlobalCache(
                cache_key=cache_key,
                payload_json=payload_str,
                updated_at=updated_at
            )
            db.add(row)
        db.commit()
    except Exception as e:
        db.rollback()
        print(f"Error saving explore cache {cache_key} to DB: {e}")
    finally:
        db.close()

_EXPLORE_EXPECTED_ITEM_TYPES = {"series", "anime", "manga", "game", "movie", "book", "comic"}

def _has_all_expected_categories(items: List[SearchResultItem]) -> bool:
    if not items:
        return False
    present_types = {x.item_type for x in items}
    return _EXPLORE_EXPECTED_ITEM_TYPES.issubset(present_types)

def _backfill_missing_explore_categories(section: str, cache_key: str, current_items: List[SearchResultItem], mem_cache: Dict[str, Tuple[float, List[SearchResultItem]]]) -> List[SearchResultItem]:
    """Fetch only the specific category providers that are missing from current_items."""
    import time
    present_types = {x.item_type for x in current_items}
    missing = _EXPLORE_EXPECTED_ITEM_TYPES - present_types
    if not missing:
        return current_items

    added: List[SearchResultItem] = []
    if section == "nuevo":
        provider_map = {
            "series": lambda: execute_with_circuit_breaker("tvmaze", lambda: [x for x in TVMazeService.get_new_shows() if is_safe_media_item(x.title, x.description)], fallback=[]),
            "anime": lambda: execute_with_circuit_breaker("tvmaze", lambda: [x for x in TVMazeService.get_new_anime() if is_safe_media_item(x.title, x.description)], fallback=[]),
            "manga": lambda: execute_with_circuit_breaker("anilist", lambda: [x for x in AnilistService.get_new_manga() if is_safe_media_item(x.title, x.description)], fallback=[]),
            "game": lambda: execute_with_circuit_breaker("igdb", lambda: [x for x in IGDBService.get_new_games() if is_safe_media_item(x.title, x.description)], fallback=[]),
            "movie": lambda: execute_with_circuit_breaker("trakt", lambda: [x for x in TraktService.get_new_movies() if is_safe_media_item(x.title, x.description)], fallback=[]),
            "book": lambda: execute_with_circuit_breaker("books", lambda: [x for x in BookSearchService.get_new_books() if is_safe_media_item(x.title, x.description)], fallback=[]),
            "comic": lambda: execute_with_circuit_breaker("metron", lambda: [x for x in MetronService.get_new_comics() if is_safe_media_item(x.title, x.description)], fallback=[]),
        }
    elif section == "proximos":
        provider_map = {
            "series": lambda: execute_with_circuit_breaker("tvmaze", lambda: [x for x in TVMazeService.get_upcoming_series() if is_safe_media_item(x.title, x.description)], fallback=[]),
            "anime": lambda: execute_with_circuit_breaker("tvmaze", lambda: [x for x in TVMazeService.get_upcoming_anime() if is_safe_media_item(x.title, x.description)], fallback=[]),
            "manga": lambda: execute_with_circuit_breaker("anilist", lambda: [x for x in AnilistService.get_upcoming_manga() if is_safe_media_item(x.title, x.description)], fallback=[]),
            "game": lambda: execute_with_circuit_breaker("igdb", lambda: [x for x in IGDBService.get_upcoming_games() if is_safe_media_item(x.title, x.description)], fallback=[]),
            "movie": lambda: execute_with_circuit_breaker("trakt", lambda: [x for x in TraktService.get_upcoming_movies() if is_safe_media_item(x.title, x.description)], fallback=[]),
            "book": lambda: execute_with_circuit_breaker("books", lambda: [x for x in BookSearchService.get_upcoming_books() if is_safe_media_item(x.title, x.description)], fallback=[]),
            "comic": lambda: execute_with_circuit_breaker("metron", lambda: [x for x in MetronService.get_upcoming_comics() if is_safe_media_item(x.title, x.description)], fallback=[]),
        }
    else:
        provider_map = {
            "series": lambda: execute_with_circuit_breaker("tvmaze", lambda: [x for x in TVMazeService.get_trending_series() if is_safe_media_item(x.title, x.description)], fallback=[]),
            "anime": lambda: execute_with_circuit_breaker("tvmaze", lambda: [x for x in TVMazeService.get_trending_anime() if is_safe_media_item(x.title, x.description)], fallback=[]),
            "manga": lambda: execute_with_circuit_breaker("anilist", lambda: [x for x in AnilistService.get_trending_manga() if is_safe_media_item(x.title, x.description)], fallback=[]),
            "game": lambda: execute_with_circuit_breaker("igdb", lambda: [x for x in IGDBService.get_trending_games() if is_safe_media_item(x.title, x.description)], fallback=[]),
            "movie": lambda: execute_with_circuit_breaker("trakt", lambda: [x for x in TraktService.get_trending_movies() if is_safe_media_item(x.title, x.description)], fallback=[]),
            "book": lambda: execute_with_circuit_breaker("books", lambda: [x for x in BookSearchService.get_trending_books() if is_safe_media_item(x.title, x.description)], fallback=[]),
            "comic": lambda: execute_with_circuit_breaker("metron", lambda: [x for x in MetronService.get_trending_comics() if is_safe_media_item(x.title, x.description)], fallback=[]),
        }

    for m_type in missing:
        fn = provider_map.get(m_type)
        if fn:
            try:
                res = fn()
                if res:
                    added.extend(res)
            except Exception as e:
                print(f"Error backfilling {section} category {m_type}: {e}")

    if added:
        updated_items = list(current_items) + added
        now_ts = time.time()
        mem_cache[cache_key] = (now_ts, updated_items)
        _save_explore_cache_to_db(cache_key, now_ts, updated_items)
        return updated_items
    return current_items

def _merge_with_previous_categories(new_items: List[SearchResultItem], prev_items: List[SearchResultItem]) -> List[SearchResultItem]:
    """If an external API temporarily failed or severely degraded for its item_type, retain previous items of that type."""
    if not prev_items:
        return new_items
    new_counts: Dict[str, int] = {}
    for x in new_items:
        new_counts[x.item_type] = new_counts.get(x.item_type, 0) + 1
    prev_counts: Dict[str, int] = {}
    for x in prev_items:
        prev_counts[x.item_type] = prev_counts.get(x.item_type, 0) + 1

    # Retain previous items for any category that returned 0 items, or severely degraded (<3 when previously >=5)
    degraded_types = {
        t for t, p_cnt in prev_counts.items()
        if new_counts.get(t, 0) == 0 or (new_counts.get(t, 0) < 3 and p_cnt >= 5)
    }
    if not degraded_types:
        return new_items

    merged = [x for x in new_items if x.item_type not in degraded_types]
    for item in prev_items:
        if item.item_type in degraded_types:
            merged.append(item)
    return merged

def _refresh_explore_nuevo_sync(cache_key: str) -> List[SearchResultItem]:
    import time
    now_ts = time.time()
    prev_items = _EXPLORE_NUEVO_CACHE.get(cache_key, (0, []))[1]
    fetched_nuevo: List[SearchResultItem] = []

    with concurrent.futures.ThreadPoolExecutor(max_workers=7) as executor:
        futures_nuevo = {
            "tv": executor.submit(lambda: execute_with_circuit_breaker("tvmaze", lambda: [x for x in TVMazeService.get_new_shows() if is_safe_media_item(x.title, x.description)], fallback=[])),
            "anime": executor.submit(lambda: execute_with_circuit_breaker("tvmaze", lambda: [x for x in TVMazeService.get_new_anime() if is_safe_media_item(x.title, x.description)], fallback=[])),
            "manga": executor.submit(lambda: execute_with_circuit_breaker("anilist", lambda: [x for x in AnilistService.get_new_manga() if is_safe_media_item(x.title, x.description)], fallback=[])),
            "games": executor.submit(lambda: execute_with_circuit_breaker("igdb", lambda: [x for x in IGDBService.get_new_games() if is_safe_media_item(x.title, x.description)], fallback=[])),
            "movies": executor.submit(lambda: execute_with_circuit_breaker("trakt", lambda: [x for x in TraktService.get_new_movies() if is_safe_media_item(x.title, x.description)], fallback=[])),
            "books": executor.submit(lambda: execute_with_circuit_breaker("books", lambda: [x for x in BookSearchService.get_new_books() if is_safe_media_item(x.title, x.description)], fallback=[])),
            "comics": executor.submit(lambda: execute_with_circuit_breaker("metron", lambda: [x for x in MetronService.get_new_comics() if is_safe_media_item(x.title, x.description)], fallback=[])),
        }
        for k, fut in futures_nuevo.items():
            try:
                res = fut.result()
                if res:
                    fetched_nuevo.extend(res)
            except Exception as e:
                print(f"Error in nuevo task {k}: {e}")

    final_items = _merge_with_previous_categories(fetched_nuevo, prev_items)
    if final_items:
        _EXPLORE_NUEVO_CACHE[cache_key] = (now_ts, final_items)
        _save_explore_cache_to_db(cache_key, now_ts, final_items)
    return final_items

def _refresh_explore_tendencias_sync(cache_key: str) -> List[SearchResultItem]:
    import time
    now_ts = time.time()
    prev_items = _EXPLORE_TENDENCIAS_CACHE.get(cache_key, (0, []))[1]
    fetched_trend: List[SearchResultItem] = []

    def _fetch_tvmaze_trending_sequential():
        # Run TV series and anime sequentially so they don't compete for TVMaze's 20 req/10s burst limit
        tv_items = execute_with_circuit_breaker(
            "tvmaze",
            lambda: [x for x in TVMazeService.get_trending_series() if is_safe_media_item(x.title, x.description)],
            fallback=[],
        )
        anime_items = execute_with_circuit_breaker(
            "tvmaze",
            lambda: [x for x in TVMazeService.get_trending_anime() if is_safe_media_item(x.title, x.description)],
            fallback=[],
        )
        return list(tv_items or []) + list(anime_items or [])

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as executor:
        futures_trend = {
            "tvmaze": executor.submit(_fetch_tvmaze_trending_sequential),
            "manga": executor.submit(lambda: execute_with_circuit_breaker("anilist", lambda: [x for x in AnilistService.get_trending_manga() if is_safe_media_item(x.title, x.description)], fallback=[])),
            "games": executor.submit(lambda: execute_with_circuit_breaker("igdb", lambda: [x for x in IGDBService.get_trending_games() if is_safe_media_item(x.title, x.description)], fallback=[])),
            "movies": executor.submit(lambda: execute_with_circuit_breaker("trakt", lambda: [x for x in TraktService.get_trending_movies() if is_safe_media_item(x.title, x.description)], fallback=[])),
            "books": executor.submit(lambda: execute_with_circuit_breaker("books", lambda: [x for x in BookSearchService.get_trending_books() if is_safe_media_item(x.title, x.description)], fallback=[])),
            "comics": executor.submit(lambda: execute_with_circuit_breaker("metron", lambda: [x for x in MetronService.get_trending_comics() if is_safe_media_item(x.title, x.description)], fallback=[])),
        }
        for k, fut in futures_trend.items():
            try:
                res = fut.result()
                if res:
                    fetched_trend.extend(res)
            except Exception as e:
                print(f"Error in tendencias task {k}: {e}")

    final_items = _merge_with_previous_categories(fetched_trend, prev_items)
    if final_items:
        _EXPLORE_TENDENCIAS_CACHE[cache_key] = (now_ts, final_items)
        _save_explore_cache_to_db(cache_key, now_ts, final_items)
    return final_items

def _refresh_explore_proximos_sync(cache_key: str) -> List[SearchResultItem]:
    import time
    now_ts = time.time()
    prev_items = _EXPLORE_PROXIMOS_CACHE.get(cache_key, (0, []))[1]
    fetched_prox: List[SearchResultItem] = []

    def _fetch_tvmaze_upcoming_sequential():
        tv_items = execute_with_circuit_breaker(
            "tvmaze",
            lambda: [x for x in TVMazeService.get_upcoming_series() if is_safe_media_item(x.title, x.description)],
            fallback=[],
        )
        anime_items = execute_with_circuit_breaker(
            "tvmaze",
            lambda: [x for x in TVMazeService.get_upcoming_anime() if is_safe_media_item(x.title, x.description)],
            fallback=[],
        )
        return list(tv_items or []) + list(anime_items or [])

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as executor:
        futures_prox = {
            "tvmaze": executor.submit(_fetch_tvmaze_upcoming_sequential),
            "manga": executor.submit(lambda: execute_with_circuit_breaker("anilist", lambda: [x for x in AnilistService.get_upcoming_manga() if is_safe_media_item(x.title, x.description)], fallback=[])),
            "games": executor.submit(lambda: execute_with_circuit_breaker("igdb", lambda: [x for x in IGDBService.get_upcoming_games() if is_safe_media_item(x.title, x.description)], fallback=[])),
            "movies": executor.submit(lambda: execute_with_circuit_breaker("trakt", lambda: [x for x in TraktService.get_upcoming_movies() if is_safe_media_item(x.title, x.description)], fallback=[])),
            "books": executor.submit(lambda: execute_with_circuit_breaker("books", lambda: [x for x in BookSearchService.get_upcoming_books() if is_safe_media_item(x.title, x.description)], fallback=[])),
            "comics": executor.submit(lambda: execute_with_circuit_breaker("metron", lambda: [x for x in MetronService.get_upcoming_comics() if is_safe_media_item(x.title, x.description)], fallback=[])),
        }
        for k, fut in futures_prox.items():
            try:
                res = fut.result()
                if res:
                    fetched_prox.extend(res)
            except Exception as e:
                print(f"Error in proximos task {k}: {e}")

    final_items = _merge_with_previous_categories(fetched_prox, prev_items)
    if final_items:
        _EXPLORE_PROXIMOS_CACHE[cache_key] = (now_ts, final_items)
        _save_explore_cache_to_db(cache_key, now_ts, final_items)
    return final_items

def _trigger_background_explore_refresh(section: str, cache_key: str) -> None:
    with _EXPLORE_REFRESH_LOCK:
        if _EXPLORE_REFRESH_IN_PROGRESS.get(section):
            return
        _EXPLORE_REFRESH_IN_PROGRESS[section] = True

    def _worker():
        try:
            with _EXPLORE_BG_EXEC_LOCK:
                if section == "nuevo":
                    _refresh_explore_nuevo_sync(cache_key)
                elif section == "tendencias":
                    _refresh_explore_tendencias_sync(cache_key)
                elif section == "proximos":
                    _refresh_explore_proximos_sync(cache_key)
        except Exception as e:
            print(f"Background explore refresh error ({section}): {e}")
        finally:
            with _EXPLORE_REFRESH_LOCK:
                _EXPLORE_REFRESH_IN_PROGRESS[section] = False

    t = threading.Thread(target=_worker, daemon=True)
    t.start()

_EXPLORE_NUEVO_CACHE_KEY = "explore_nuevo_global_v26"
_EXPLORE_TENDENCIAS_CACHE_KEY = "explore_tendencias_global_v24"
_EXPLORE_PROXIMOS_CACHE_KEY = "explore_proximos_global_v2"

def get_cached_explore_trending_snapshot() -> Tuple[float, List[SearchResultItem]]:
    """
    Returns (updated_at, trending_items) from the shared Explore Tendencias cache
    (RAM -> DB -> sync populate if empty), triggering a background refresh if stale.
    """
    import time
    now_ts = time.time()
    trend_entry = _load_explore_cache_from_db(_EXPLORE_TENDENCIAS_CACHE_KEY, _EXPLORE_TENDENCIAS_CACHE)
    if not trend_entry or not trend_entry[1]:
        with _EXPLORE_REFRESH_LOCK:
            trend_entry = _EXPLORE_TENDENCIAS_CACHE.get(_EXPLORE_TENDENCIAS_CACHE_KEY) or _load_explore_cache_from_db(
                _EXPLORE_TENDENCIAS_CACHE_KEY, _EXPLORE_TENDENCIAS_CACHE
            )
            if not trend_entry or not trend_entry[1]:
                items_t = _refresh_explore_tendencias_sync(_EXPLORE_TENDENCIAS_CACHE_KEY)
                trend_entry = (time.time(), items_t)
    elif now_ts - trend_entry[0] >= _EXPLORE_CACHE_TTL:
        _trigger_background_explore_refresh("tendencias", _EXPLORE_TENDENCIAS_CACHE_KEY)
    return trend_entry


@router.get("/explore/tabs", response_model=ExploreTabsResponse)
@limiter.limit("60/minute")
def get_explore_tabs(
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_optional)
):
    import time
    now_ts = time.time()
    agregado = []
    
    # 1. Agregado (UserLibraryItem filtered)
    if current_user:
        user_items = db.query(UserLibraryItem).filter(
            UserLibraryItem.user_id == current_user.id
        ).order_by(UserLibraryItem.id.desc()).all()
        for item in user_items:
            if not item.external_id.startswith("tvm-ep-") and is_safe_media_item(item.title):
                agregado.append(SearchResultItem(
                    external_id=item.external_id,
                    title=item.title,
                    image_url=item.image_url,
                    item_type=item.item_type,
                    status=item.status
                ))
    
    # Query current blocked items & franchises from DB for real-time instant filtering
    from app.models.social import BlockedMediaItem, BlockedFranchise
    blocked_media_ids = {b.external_id for b in db.query(BlockedMediaItem.external_id).all()}
    blocked_franchises = db.query(BlockedFranchise).all()
    blocked_franchise_names = [bf.name.lower().strip() for bf in blocked_franchises if bf.name]

    def is_item_allowed(item: SearchResultItem) -> bool:
        if item.external_id in blocked_media_ids:
            return False
        if not is_safe_media_item(item.title, item.description):
            return False
        title_lower = (item.title or "").lower()
        if any(bf_name in title_lower for bf_name in blocked_franchise_names if len(bf_name) >= 3):
            return False
        return True

    # 2. Nuevo (Global shared cache: RAM <-> DB -> Stale-While-Revalidate background refresh)
    cache_key_nuevo = _EXPLORE_NUEVO_CACHE_KEY
    nuevo_entry = _load_explore_cache_from_db(cache_key_nuevo, _EXPLORE_NUEVO_CACHE)

    # 3. Tendencias (Global shared cache: RAM <-> DB -> Stale-While-Revalidate background refresh)
    cache_key_trend = _EXPLORE_TENDENCIAS_CACHE_KEY
    trend_entry = _load_explore_cache_from_db(cache_key_trend, _EXPLORE_TENDENCIAS_CACHE)

    # 4. Próximos (Next 30 days across all categories, global shared cache: RAM <-> DB)
    cache_key_prox = _EXPLORE_PROXIMOS_CACHE_KEY
    prox_entry = _load_explore_cache_from_db(cache_key_prox, _EXPLORE_PROXIMOS_CACHE)

    # If completely empty (first ever boot on an empty DB), acquire lock so only 1 request populates it
    if not nuevo_entry or not trend_entry or not prox_entry:
        with _EXPLORE_REFRESH_LOCK:
            nuevo_entry = _EXPLORE_NUEVO_CACHE.get(cache_key_nuevo) or _load_explore_cache_from_db(cache_key_nuevo, _EXPLORE_NUEVO_CACHE)
            trend_entry = _EXPLORE_TENDENCIAS_CACHE.get(cache_key_trend) or _load_explore_cache_from_db(cache_key_trend, _EXPLORE_TENDENCIAS_CACHE)
            prox_entry = _EXPLORE_PROXIMOS_CACHE.get(cache_key_prox) or _load_explore_cache_from_db(cache_key_prox, _EXPLORE_PROXIMOS_CACHE)
            if not nuevo_entry:
                items_n = _refresh_explore_nuevo_sync(cache_key_nuevo)
                nuevo_entry = (time.time(), items_n)
            if not trend_entry:
                items_t = _refresh_explore_tendencias_sync(cache_key_trend)
                trend_entry = (time.time(), items_t)
            if not prox_entry:
                items_p = _refresh_explore_proximos_sync(cache_key_prox)
                prox_entry = (time.time(), items_p)
    else:
        # Check if any category is missing from the cached snapshot and backfill only that missing category
        if not _has_all_expected_categories(nuevo_entry[1]):
            with _EXPLORE_REFRESH_LOCK:
                updated_n = _backfill_missing_explore_categories("nuevo", cache_key_nuevo, nuevo_entry[1], _EXPLORE_NUEVO_CACHE)
                nuevo_entry = (nuevo_entry[0], updated_n)
        if not _has_all_expected_categories(trend_entry[1]):
            with _EXPLORE_REFRESH_LOCK:
                updated_t = _backfill_missing_explore_categories("tendencias", cache_key_trend, trend_entry[1], _EXPLORE_TENDENCIAS_CACHE)
                trend_entry = (trend_entry[0], updated_t)

        # Stale-While-Revalidate: serve cached items immediately (0 API calls) and refresh in background if TTL expired
        if now_ts - nuevo_entry[0] >= _EXPLORE_CACHE_TTL:
            _trigger_background_explore_refresh("nuevo", cache_key_nuevo)
        if now_ts - trend_entry[0] >= _EXPLORE_CACHE_TTL:
            _trigger_background_explore_refresh("tendencias", cache_key_trend)
        if now_ts - prox_entry[0] >= _EXPLORE_CACHE_TTL:
            _trigger_background_explore_refresh("proximos", cache_key_prox)

    nuevo = [x for x in (nuevo_entry[1] if nuevo_entry else []) if is_item_allowed(x)]
    tendencias = [x for x in (trend_entry[1] if trend_entry else []) if is_item_allowed(x)]
    proximos = [x for x in (prox_entry[1] if prox_entry else []) if is_item_allowed(x)]

    return ExploreTabsResponse(
        agregado=agregado,
        nuevo=nuevo,
        tendencias=tendencias,
        proximos=proximos,
        descubrir=[]
    )

@router.get("/game/{game_id}/relations")
def get_game_relations(
    game_id: str,
    request: Request
):
    try:
        return IGDBService.get_game_relations(game_id)
    except Exception as e:
        print(f"Error fetching game relations for {game_id}: {e}")
        return {"collections": [], "bundle_games": [], "editions": [], "dlcs": [], "parent_game": None}

@router.get("/comic/volume/{vol_id}")
def get_comic_volume_detail(
    vol_id: str,
    request: Request,
    response: Response
):
    try:
        st = check_category_rate_limit_status("comic")
        if st:
            response.headers["X-Category-Rate-Limited"] = st["category"]
            response.headers["X-Category-Rate-Limit-Reset"] = str(int(st["reset_at"]))
            response.headers["X-Category-Rate-Limit-Reason"] = st["reason"]
            response.headers["Access-Control-Expose-Headers"] = "X-Category-Rate-Limited, X-Category-Rate-Limit-Reset, X-Category-Rate-Limit-Reason"

        detail = MetronService.get_comic_volume_detail(vol_id)
        if not detail:
            raise HTTPException(status_code=404, detail="Comic volume not found")
        return detail
    except HTTPException:
        raise
    except Exception as e:
        print(f"Error fetching comic volume {vol_id}: {e}")
        raise HTTPException(status_code=400, detail=str(e))

@router.get("/comic/volume/{vol_id}/issues")
def get_comic_volume_issues(
    vol_id: str,
    request: Request,
    response: Response
):
    try:
        st = check_category_rate_limit_status("comic")
        if st:
            response.headers["X-Category-Rate-Limited"] = st["category"]
            response.headers["X-Category-Rate-Limit-Reset"] = str(int(st["reset_at"]))
            response.headers["X-Category-Rate-Limit-Reason"] = st["reason"]
            response.headers["Access-Control-Expose-Headers"] = "X-Category-Rate-Limited, X-Category-Rate-Limit-Reset, X-Category-Rate-Limit-Reason"

        return MetronService.get_comic_volume_issues(vol_id)
    except Exception as e:
        print(f"Error fetching issues for comic volume {vol_id}: {e}")
        return []

@router.get("/comic/issue/{issue_id}")
def get_comic_issue_detail(
    issue_id: str,
    request: Request,
    response: Response
):
    try:
        st = check_category_rate_limit_status("comic")
        if st:
            response.headers["X-Category-Rate-Limited"] = st["category"]
            response.headers["X-Category-Rate-Limit-Reset"] = str(int(st["reset_at"]))
            response.headers["X-Category-Rate-Limit-Reason"] = st["reason"]
            response.headers["Access-Control-Expose-Headers"] = "X-Category-Rate-Limited, X-Category-Rate-Limit-Reset, X-Category-Rate-Limit-Reason"

        detail = MetronService.get_comic_issue_detail(issue_id)
        if not detail:
            raise HTTPException(status_code=404, detail="Comic issue not found")
        return detail
    except HTTPException:
        raise
    except Exception as e:
        print(f"Error fetching comic issue {issue_id}: {e}")
        raise HTTPException(status_code=400, detail=str(e))

@router.get("/manga/{manga_id}/relations")
def get_manga_relations(
    manga_id: str,
    request: Request
):
    try:
        return AnilistService.get_manga_relations(manga_id)
    except Exception as e:
        print(f"Error fetching manga relations for {manga_id}: {e}")
        return {"sequels_prequels": [], "spin_offs_side_stories": [], "other_relations": []}


@router.get("/lookup")
def lookup_media_item(
    item_type: str = Query(..., description="Type of media (movie, series, anime, book, comic, manga, game, episode)"),
    external_id: str = Query(..., description="External ID of the media item"),
    response: Response = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user_optional)
):
    type_clean = item_type.lower().strip()
    ext_id_clean = str(external_id).strip()

    if response is not None:
        st = check_category_rate_limit_status(type_clean)
        if st:
            response.headers["X-Category-Rate-Limited"] = st["category"]
            response.headers["X-Category-Rate-Limit-Reset"] = str(int(st["reset_at"]))
            response.headers["X-Category-Rate-Limit-Reason"] = st["reason"]
            response.headers["Access-Control-Expose-Headers"] = "X-Category-Rate-Limited, X-Category-Rate-Limit-Reset, X-Category-Rate-Limit-Reason"

    # 1. First check if it already exists in the user's library or database UserLibraryItem
    existing = None
    if current_user:
        existing = db.query(UserLibraryItem).filter(
            UserLibraryItem.user_id == current_user.id,
            UserLibraryItem.external_id == ext_id_clean
        ).first()

    if not existing:
        # Check any user library item for this external_id to obtain cached title/image
        existing = db.query(UserLibraryItem).filter(
            UserLibraryItem.external_id == ext_id_clean
        ).order_by(UserLibraryItem.id.desc()).first()

    result_data = None

    # 2. Try fetching from specific service based on type
    try:
        if type_clean == "movie":
            if ext_id_clean.startswith("trakt_") or ext_id_clean.startswith("omdb_") or ext_id_clean.startswith("tt") or ext_id_clean.isdigit():
                m_detail = TraktService.get_movie_detail(ext_id_clean)
                if m_detail:
                    resolved_ext = getattr(m_detail, "external_id", ext_id_clean)
                    result_data = {
                        "external_id": resolved_ext,
                        "title": getattr(m_detail, "title", None),
                        "item_type": "movie",
                        "image_url": getattr(m_detail, "image_url", None),
                        "description": getattr(m_detail, "description", None),
                        "release_date": getattr(m_detail, "release_date", None),
                        "imdb_id": getattr(m_detail, "imdb_id", None)
                    }
                    if resolved_ext and resolved_ext.startswith("trakt_"):
                        all_old_aliases = {ext_id_clean}
                        if ext_id_clean.startswith("omdb_"):
                            all_old_aliases.add(ext_id_clean.replace("omdb_", "").strip())
                        elif ext_id_clean.startswith("tt"):
                            all_old_aliases.add(f"omdb_{ext_id_clean}")
                        if m_detail.imdb_id:
                            all_old_aliases.add(m_detail.imdb_id)
                            all_old_aliases.add(f"omdb_{m_detail.imdb_id}")
                        all_old_aliases.discard(resolved_ext)

                        if all_old_aliases:
                            try:
                                from app.models.review import MediaReview
                                from app.models.consumption import ConsumptionHistory
                                from app.models.activity import UserActivityLog
                                from app.models.list_item import ListItem
                                from app.models.social import BlockedMediaItem

                                # 1. UserLibraryItem: update or remove duplicate if already added under resolved_ext
                                old_lib_items = db.query(UserLibraryItem).filter(UserLibraryItem.external_id.in_(list(all_old_aliases))).all()
                                for old_it in old_lib_items:
                                    existing_new = db.query(UserLibraryItem).filter(
                                        UserLibraryItem.user_id == old_it.user_id,
                                        UserLibraryItem.item_type == old_it.item_type,
                                        UserLibraryItem.external_id == resolved_ext
                                    ).first()
                                    if existing_new:
                                        if not existing_new.completed_at and old_it.completed_at:
                                            existing_new.completed_at = old_it.completed_at
                                        if old_it.is_favorite:
                                            existing_new.is_favorite = True
                                        db.delete(old_it)
                                    else:
                                        old_it.external_id = resolved_ext
                                        if m_detail.imdb_id:
                                            old_it.imdb_id = m_detail.imdb_id
                                        if m_detail.image_url:
                                            old_it.image_url = m_detail.image_url

                                # 2. MediaReview: migrate reviews and ratings
                                old_revs = db.query(MediaReview).filter(MediaReview.external_id.in_(list(all_old_aliases))).all()
                                for rev in old_revs:
                                    existing_new_rev = db.query(MediaReview).filter(
                                        MediaReview.user_id == rev.user_id,
                                        MediaReview.external_id == resolved_ext,
                                        MediaReview.parent_id == rev.parent_id
                                    ).first()
                                    if existing_new_rev:
                                        if not existing_new_rev.rating and rev.rating:
                                            existing_new_rev.rating = rev.rating
                                        if not existing_new_rev.content and rev.content:
                                            existing_new_rev.content = rev.content
                                        db.delete(rev)
                                    else:
                                        rev.external_id = resolved_ext

                                # 3. ConsumptionHistory
                                db.query(ConsumptionHistory).filter(
                                    ConsumptionHistory.external_id.in_(list(all_old_aliases))
                                ).update({ConsumptionHistory.external_id: resolved_ext}, synchronize_session=False)

                                # 4. UserActivityLog
                                act_q = db.query(UserActivityLog).filter(UserActivityLog.external_id.in_(list(all_old_aliases)))
                                if m_detail.image_url:
                                    act_q.update({UserActivityLog.external_id: resolved_ext, UserActivityLog.image_url: m_detail.image_url}, synchronize_session=False)
                                else:
                                    act_q.update({UserActivityLog.external_id: resolved_ext}, synchronize_session=False)

                                # 5. ListItem
                                list_q = db.query(ListItem).filter(ListItem.external_id.in_(list(all_old_aliases)))
                                if m_detail.image_url:
                                    list_q.update({ListItem.external_id: resolved_ext, ListItem.image_url: m_detail.image_url}, synchronize_session=False)
                                else:
                                    list_q.update({ListItem.external_id: resolved_ext}, synchronize_session=False)

                                # 6. BlockedMediaItem
                                db.query(BlockedMediaItem).filter(
                                    BlockedMediaItem.external_id.in_(list(all_old_aliases))
                                ).update({BlockedMediaItem.external_id: resolved_ext}, synchronize_session=False)

                                db.commit()
                            except Exception as e:
                                db.rollback()
            elif ext_id_clean.startswith("wiki_"):
                # If we have an existing database record, attempt to resolve via title in Trakt
                search_title = existing.title if existing else None
                if search_title:
                    trakt_candidates = TraktService.search_movies(search_title)
                    if trakt_candidates:
                        best = trakt_candidates[0]
                        m_detail = TraktService.get_movie_detail(best.external_id) or best
                        result_data = {
                            "external_id": getattr(m_detail, "external_id", best.external_id),
                            "title": getattr(m_detail, "title", best.title),
                            "item_type": "movie",
                            "image_url": getattr(m_detail, "image_url", best.image_url),
                            "description": getattr(m_detail, "description", best.description),
                            "release_date": getattr(m_detail, "release_date", best.release_date)
                        }
        elif type_clean == "book":
            b_detail = BookSearchService.get_book_detail(ext_id_clean)
            if b_detail:
                result_data = {
                    "external_id": b_detail.external_id,
                    "title": b_detail.title,
                    "item_type": "book",
                    "image_url": b_detail.image_url,
                    "description": b_detail.description,
                    "release_date": b_detail.release_date
                }
        elif type_clean in ("series", "anime"):
            if ext_id_clean.startswith("anime_"):
                a_detail = AnilistService.get_anime_detail(ext_id_clean)
                if a_detail:
                    result_data = {
                        "external_id": ext_id_clean,
                        "title": a_detail.get("title"),
                        "item_type": type_clean,
                        "image_url": a_detail.get("image_url"),
                        "description": a_detail.get("description"),
                        "release_date": a_detail.get("release_date")
                    }
            else:
                s_detail = TVMazeService.get_series_detail(ext_id_clean)
                if s_detail:
                    result_data = {
                        "external_id": ext_id_clean,
                        "title": s_detail.get("name") or s_detail.get("title"),
                        "item_type": type_clean,
                        "image_url": s_detail.get("image_url"),
                        "description": s_detail.get("description") or s_detail.get("overview"),
                        "release_date": s_detail.get("first_air_date") or s_detail.get("release_date"),
                        "seasons": s_detail.get("seasons")
                    }
        elif type_clean == "comic":
            clean_comic_ext = ext_id_clean.replace("cv_issue_metron_issue_", "metron_issue_").replace("cv_vol_metron_series_", "metron_series_")
            is_issue = clean_comic_ext.startswith("cv_issue_") or clean_comic_ext.startswith("metron_issue_")
            if not is_issue:
                c_detail = MetronService.get_comic_volume_detail(clean_comic_ext)
                if c_detail:
                    result_data = {
                        "external_id": clean_comic_ext,
                        "title": c_detail.get("name") or c_detail.get("volume_name"),
                        "item_type": "comic",
                        "image_url": c_detail.get("image_url"),
                        "description": c_detail.get("overview") or "",
                        "release_date": c_detail.get("first_air_date"),
                        "start_year": c_detail.get("start_year"),
                        "is_ended": c_detail.get("is_ended"),
                        "series_status": c_detail.get("status"),
                        "seasons": c_detail.get("seasons") or [{
                            "id": 1,
                            "season_number": 1,
                            "episode_count": c_detail.get("count_of_issues") or 1,
                            "name": f"Volumen ({c_detail.get('start_year')})" if c_detail.get("start_year") else "Volumen"
                        }],
                        "count_of_issues": c_detail.get("count_of_issues")
                    }
            else:
                iss_detail = MetronService.get_comic_issue_detail(clean_comic_ext)
                if iss_detail:
                    parent = iss_detail.get("volume") or iss_detail.get("parent_series")
                    parent_name = parent.get("name") if isinstance(parent, dict) else ""
                    iss_num = iss_detail.get("issue_number")
                    iss_title = iss_detail.get("name") or (f"{parent_name} #{iss_num}" if parent_name and iss_num else f"Issue #{iss_num}")
                    result_data = {
                        "external_id": clean_comic_ext,
                        "title": iss_title,
                        "name": iss_title,
                        "item_type": "comic",
                        "image_url": iss_detail.get("image_url"),
                        "description": iss_detail.get("description") or "",
                        "parent_series": iss_detail.get("parent_series") or iss_detail.get("volume"),
                        "issue_number": iss_num,
                        "release_date": iss_detail.get("air_date") or iss_detail.get("cover_date")
                    }
        elif type_clean == "episode":
            # TVMaze episode lookup: e.g. tvm-ep-12345 or 12345
            ep_raw_id = ext_id_clean.replace("tvm-ep-", "").replace("tvm_", "").strip()
            if ep_raw_id.isdigit():
                try:
                    ep_url = f"https://api.tvmaze.com/episodes/{ep_raw_id}?embed=show"
                    req = urllib.request.Request(ep_url, headers={"User-Agent": settings.USER_AGENT})
                    with urllib.request.urlopen(req, timeout=5) as ep_res:
                        if ep_res.status == 200:
                            ep_json = json.loads(ep_res.read().decode())
                            img_obj = ep_json.get("image") or {}
                            img_url = img_obj.get("original") or img_obj.get("medium")
                            show_obj = ep_json.get("_embedded", {}).get("show") or {}
                            show_name = show_obj.get("name") or ""
                            ep_name = ep_json.get("name") or "Episode"
                            s_num = ep_json.get("season")
                            e_num = ep_json.get("number")
                            
                            s_str = f"S{s_num:02d}" if s_num is not None else ""
                            e_str = f"E{e_num:02d}" if e_num is not None else ""
                            code_str = f"{s_str}{e_str}".strip()
                            
                            full_title = f"{show_name} - {code_str} - {ep_name}" if (show_name and code_str) else (f"{show_name} - {ep_name}" if show_name else ep_name)
                            
                            parent_series = None
                            if show_obj.get("id"):
                                parent_img = (show_obj.get("image") or {}).get("original") or (show_obj.get("image") or {}).get("medium")
                                parent_series = {
                                    "external_id": f"tvm_{show_obj['id']}",
                                    "title": show_name,
                                    "image_url": parent_img,
                                    "item_type": "series"
                                }

                            result_data = {
                                "external_id": ext_id_clean,
                                "title": full_title,
                                "name": ep_name,
                                "item_type": "episode",
                                "image_url": img_url or (parent_series.get("image_url") if parent_series else None),
                                "description": ep_json.get("summary") or "",
                                "release_date": ep_json.get("airdate"),
                                "season_number": s_num,
                                "episode_number": e_num,
                                "parent_series": parent_series
                            }
                except Exception as ex:
                    print(f"Error fetching TVMaze single episode {ext_id_clean}: {ex}")
        elif type_clean == "game":
            clean_gid = ext_id_clean.replace("igdb_", "").replace("game_", "").strip()
            if clean_gid.isdigit():
                body = f"fields id, name, category, game_type, parent_game, cover.image_id, first_release_date, summary; where id = {clean_gid}; limit 1;"
                items = IGDBService._execute_query(body)
                if items:
                    g = items[0]
                    result_data = {
                        "external_id": ext_id_clean,
                        "title": g.title,
                        "item_type": "game",
                        "image_url": g.image_url,
                        "description": g.description,
                        "release_date": g.release_date
                    }
        elif type_clean == "manga":
            clean_mid = ext_id_clean.replace("manga_", "").replace("anilist_", "").strip()
            if clean_mid.isdigit():
                graphql_query = """
                query ($id: Int) {
                  Media(id: $id, type: MANGA) {
                    id
                    title { romaji english }
                    coverImage { large extraLarge }
                    description
                    startDate { year month day }
                    volumes
                    chapters
                    status
                  }
                }
                """
                al_res = AnilistService._graphql_request(graphql_query, {"id": int(clean_mid)}, timeout=5)
                if al_res and isinstance(al_res, dict):
                    m_data = al_res.get("data", {}).get("Media")
                    if m_data:
                        t_obj = m_data.get("title") or {}
                        m_title = t_obj.get("english") or t_obj.get("romaji") or "Untitled Manga"
                        cov_obj = m_data.get("coverImage") or {}
                        m_img = cov_obj.get("extraLarge") or cov_obj.get("large")
                        start_d = m_data.get("startDate") or {}
                        y, m, d = start_d.get("year"), start_d.get("month"), start_d.get("day")
                        rel_d = f"{y:04d}-{m:02d}-{d:02d}" if (y and m and d) else (str(y) if y else None)
                        result_data = {
                            "external_id": ext_id_clean,
                            "title": m_title,
                            "item_type": "manga",
                            "image_url": m_img,
                            "description": m_data.get("description") or "",
                            "release_date": rel_d,
                            "volumes": m_data.get("volumes"),
                            "chapters": m_data.get("chapters"),
                            "series_status": m_data.get("status")
                        }
    except Exception as e:
        print(f"Error fetching external item detail in lookup: {e}")

    # Fallback to database existing library item
    if not result_data and existing:
        result_data = {
            "id": existing.id if (current_user and existing.user_id == current_user.id) else None,
            "external_id": existing.external_id,
            "title": existing.title,
            "item_type": existing.item_type.value if hasattr(existing.item_type, "value") else str(existing.item_type),
            "image_url": existing.image_url,
            "release_date": existing.release_date,
            "status": existing.status.value if hasattr(existing.status, "value") else str(existing.status) if (current_user and existing.user_id == current_user.id) else None,
            "is_favorite": existing.is_favorite if (current_user and existing.user_id == current_user.id) else False,
            "completed_at": existing.completed_at.isoformat() if (current_user and existing.user_id == current_user.id and existing.completed_at) else None,
            "tracking_list_id": existing.tracking_list_id if (current_user and existing.user_id == current_user.id) else None
        }

    if not result_data:
        # Return basic placeholder with the given ID and type so modal can still load and search
        result_data = {
            "external_id": ext_id_clean,
            "title": ext_id_clean.replace("-", " ").replace("_", " ").title(),
            "item_type": type_clean
        }

    # Preserve saved cover image / release_date from UserLibraryItem or ListItem if external detail lacked one
    if not result_data.get("image_url"):
        if existing and existing.image_url:
            result_data["image_url"] = existing.image_url
        else:
            try:
                from app.models.list_item import ListItem
                saved_list_item = db.query(ListItem).filter(
                    ListItem.external_id == ext_id_clean,
                    ListItem.image_url.isnot(None),
                    ListItem.image_url != ""
                ).order_by(ListItem.id.desc()).first()
                if saved_list_item and saved_list_item.image_url:
                    result_data["image_url"] = saved_list_item.image_url
            except Exception:
                pass
    if not result_data.get("release_date") and existing and existing.release_date:
        result_data["release_date"] = existing.release_date

    # If current user has this item, attach their personal library fields
    if current_user and existing and existing.user_id == current_user.id:
        result_data["id"] = existing.id
        result_data["status"] = existing.status.value if hasattr(existing.status, "value") else str(existing.status)
        result_data["is_favorite"] = existing.is_favorite
        result_data["tracking_list_id"] = existing.tracking_list_id
        result_data["completed_at"] = existing.completed_at.isoformat() if existing.completed_at else None
        result_data["pages_read"] = existing.pages_read
        result_data["total_pages"] = existing.total_pages
        result_data["last_seen_episode"] = existing.last_seen_episode

    if response is not None:
        st_after = check_category_rate_limit_status(type_clean)
        if st_after:
            response.headers["X-Category-Rate-Limited"] = st_after["category"]
            response.headers["X-Category-Rate-Limit-Reset"] = str(int(st_after["reset_at"]))
            response.headers["X-Category-Rate-Limit-Reason"] = st_after["reason"]
            response.headers["Access-Control-Expose-Headers"] = "X-Category-Rate-Limited, X-Category-Rate-Limit-Reset, X-Category-Rate-Limit-Reason"

    return result_data


@router.get("/popular", response_model=List[SearchResultItem])
@limiter.limit("60/minute")
def get_popular_works(
    request: Request,
    media_type: Optional[str] = Query(None, description="Optional media type: movie, series, anime, book, comic, manga, game"),
    db: Session = Depends(get_db)
):
    """
    Returns server-cached popular works with instant memory response and circuit breaker fallback protection.
    Results are cached in memory with automatic resilience.
    """
    clean_type = (media_type or "all").lower().strip()
    if clean_type == "comic":
        return []

    cache_key = f"popular_works_{clean_type}"
    cached = popular_cache.get(cache_key)
    if cached:
        return cached

    popular_seed_queries = {
        "movie": ["The Dark Knight", "Inception", "Interstellar"],
        "series": ["Breaking Bad", "Stranger Things", "Severance"],
        "anime": ["Attack on Titan", "Demon Slayer", "Frieren"],
        "game": ["Elden Ring", "The Legend of Zelda", "Baldur's Gate 3"],
        "manga": ["Berserk", "One Piece", "Monster"],
        "book": ["1984", "Dune", "Cien anos de soledad"]
    }

    results: List[SearchResultItem] = []
    seen = set()

    types_to_fetch = [clean_type] if clean_type in popular_seed_queries else list(popular_seed_queries.keys())

    with concurrent.futures.ThreadPoolExecutor(max_workers=min(14, len(types_to_fetch) * 2)) as executor:
        futures = []
        for t in types_to_fetch:
            for seed in popular_seed_queries.get(t, [])[:2]:
                if t == "movie":
                    futures.append(executor.submit(execute_with_circuit_breaker, "trakt", TraktService.search_movies, seed, fallback=[]))
                elif t in ("series", "anime"):
                    is_an = (t == "anime")
                    futures.append(executor.submit(execute_with_circuit_breaker, "tvmaze", TVMazeService.search_shows, seed, is_an, fallback=[]))
                elif t == "game":
                    futures.append(executor.submit(execute_with_circuit_breaker, "igdb", IGDBService.search_games, seed, fallback=[]))
                elif t == "manga":
                    futures.append(executor.submit(execute_with_circuit_breaker, "anilist", AnilistService.search_manga, seed, fallback=[]))
                elif t == "book":
                    futures.append(executor.submit(execute_with_circuit_breaker, "books", BookSearchService.search_books, seed, fallback=[]))

        for fut in concurrent.futures.as_completed(futures):
            try:
                items = fut.result()
                for item in items:
                    if item.external_id not in seen and is_safe_media_item(item.title, item.description):
                        seen.add(item.external_id)
                        results.append(item)
            except Exception:
                pass

    if results:
        popular_cache.set(cache_key, results)
    return results





