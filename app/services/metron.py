import json
import urllib.request
import urllib.parse
import re
import time
import math
import datetime
import logging
import os
import threading
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from typing import List, Dict, Tuple, Optional, Any
from sqlalchemy import text
from app.core.config import settings
from app.core.database import engine
from app.services.base import SearchResultItem
from app.core.sfw_filter import is_safe_media_item

logger = logging.getLogger(__name__)

USER_AGENT = settings.USER_AGENT
BASE_URL = "https://metron.cloud/api"

# Persistent DB cache (Postgres in prod, SQLite locally) shared across deploys & workers
_DB_CACHE_INITIALIZED = False
_db_cache_init_lock = threading.Lock()

def _ensure_db_cache() -> bool:
    global _DB_CACHE_INITIALIZED
    if _DB_CACHE_INITIALIZED:
        return True
    with _db_cache_init_lock:
        if _DB_CACHE_INITIALIZED:
            return True
        try:
            with engine.begin() as conn:
                conn.execute(text("""
                    CREATE TABLE IF NOT EXISTS metron_cache (
                        key TEXT PRIMARY KEY,
                        data TEXT NOT NULL,
                        updated_at DOUBLE PRECISION NOT NULL
                    )
                """))
                conn.execute(text("CREATE INDEX IF NOT EXISTS idx_metron_cache_updated ON metron_cache(updated_at)"))
            _DB_CACHE_INITIALIZED = True
            return True
        except Exception as e:
            logger.warning(f"Could not initialize metron_cache table: {e}")
            return False

_ensure_db_cache()

def _get_persistent_cache(key: str, ttl: float, allow_stale: bool = False) -> Optional[Any]:
    if not _ensure_db_cache():
        return None
    now = time.time()
    try:
        with engine.connect() as conn:
            row = conn.execute(
                text("SELECT data, updated_at FROM metron_cache WHERE key = :key"),
                {"key": key}
            ).fetchone()
            if row:
                data_json, updated_at = row[0], float(row[1])
                if allow_stale or (now - updated_at < ttl):
                    return json.loads(data_json)
    except Exception as e:
        logger.debug(f"Cache get error for key '{key}': {e}")
    return None

def _set_persistent_cache(key: str, data: Any) -> None:
    if not _ensure_db_cache():
        return
    now = time.time()
    try:
        data_json = json.dumps(data)
        with engine.begin() as conn:
            conn.execute(
                text("""
                    INSERT INTO metron_cache (key, data, updated_at)
                    VALUES (:key, :data, :updated_at)
                    ON CONFLICT (key) DO UPDATE
                    SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at
                """),
                {"key": key, "data": data_json, "updated_at": now}
            )
    except Exception as e:
        logger.debug(f"Cache set error for key '{key}': {e}")

# Cache TTLs (prolonged to respect 5,000 daily and 20/min burst limits)
_CACHE_TTL_SEARCH = 3600 * 24 * 7        # 7 days
_CACHE_TTL_SERIES = 3600 * 24 * 30       # 30 days
_CACHE_TTL_ISSUES = 3600 * 24 * 14       # 14 days
_CACHE_TTL_EXPLORE = 3600 * 4            # 4 hours

_SEARCH_CACHE: Dict[str, Tuple[float, List[SearchResultItem]]] = {}
_SERIES_DETAIL_CACHE: Dict[str, Tuple[float, Optional[dict]]] = {}
_SERIES_ISSUES_CACHE: Dict[str, Tuple[float, List[dict]]] = {}
_ISSUE_DETAIL_CACHE: Dict[str, Tuple[float, Optional[dict]]] = {}
_NEW_COMICS_CACHE: Dict[str, Tuple[float, List[SearchResultItem]]] = {}
_TRENDING_COMICS_CACHE: Dict[str, Tuple[float, List[SearchResultItem]]] = {}

_rate_limit_lock = threading.Lock()
_request_timestamps = deque()
_blocked_until: float = 0.0  # Unix timestamp until which all Metron requests are paused (circuit breaker)
_daily_blocked_until: float = 0.0  # Unix timestamp until which Metron requests are cut off if daily quota runs low

def _update_rate_limit_from_headers(headers: Any):
    """Inspect Metron rate limit headers to proactively back off before hitting 429 or exceeding daily limits."""
    global _blocked_until, _daily_blocked_until
    if not headers:
        return
    try:
        burst_rem_str = headers.get("X-Ratelimit-Burst-Remaining")
        burst_reset_str = headers.get("X-Ratelimit-Burst-Reset")
        sustained_rem_str = headers.get("X-Ratelimit-Sustained-Remaining")
        sustained_reset_str = headers.get("X-Ratelimit-Sustained-Reset")

        now = time.time()

        if burst_rem_str is not None:
            burst_rem = int(burst_rem_str)
            burst_reset = float(burst_reset_str) if burst_reset_str else 0.0
            # If 2 or fewer requests remain in this 60s burst window, proactively pause until reset
            if burst_rem <= 2 and burst_reset > now:
                with _rate_limit_lock:
                    if burst_reset + 1.0 > _blocked_until:
                        _blocked_until = burst_reset + 1.0
                        logger.warning(
                            f"Metron burst quota nearing limit ({burst_rem} remaining). "
                            f"Proactively pausing all requests for {_blocked_until - now:.1f}s until reset."
                        )

        if sustained_rem_str is not None:
            sustained_rem = int(sustained_rem_str)
            sustained_reset = float(sustained_reset_str) if sustained_reset_str else 0.0
            # Safety fuse: if fewer than 25 requests remain out of 5,000, cut off outgoing requests until reset
            if sustained_rem <= 25 and sustained_reset > now:
                with _rate_limit_lock:
                    if sustained_reset + 2.0 > _daily_blocked_until:
                        _daily_blocked_until = sustained_reset + 2.0
                        logger.critical(
                            f"Metron daily sustained limit safety fuse triggered ({sustained_rem} left). "
                            f"Suspending outgoing requests until daily reset at {datetime.datetime.fromtimestamp(_daily_blocked_until).isoformat()}."
                        )
            elif sustained_rem <= 100:
                logger.warning(f"Metron daily sustained quota running low: {sustained_rem} requests remaining today.")
    except Exception as e:
        logger.debug(f"Failed to parse Metron rate limit headers: {e}")

def _handle_429(headers: Any, url: str):
    """Handle 429 Too Many Requests by activating an immediate global circuit breaker."""
    global _blocked_until
    wait_s = 60.0
    try:
        if headers:
            burst_reset = headers.get("X-Ratelimit-Burst-Reset")
            retry_after = headers.get("Retry-After")
            if burst_reset:
                wait_s = max(float(burst_reset) - time.time(), 5.0) + 1.5
            elif retry_after:
                wait_s = float(retry_after) + 1.5
    except Exception:
        pass

    with _rate_limit_lock:
        now = time.time()
        _blocked_until = now + wait_s

    logger.error(f"Metron 429 rate limit reached for '{url}'. Global circuit breaker active for {wait_s:.1f}s. Halting requests.")

_MAX_SYNC_WAIT_SECONDS = 8.0

def _rate_limit_metron() -> bool:
    """Ensure respectful spacing and strict adherence to Metron's limits (max 16 req/min, 0.5s spacing).
    Returns False without blocking if waiting would exceed _MAX_SYNC_WAIT_SECONDS so server threads are never starved."""
    global _blocked_until
    with _rate_limit_lock:
        now = time.time()

        # 1. Honor circuit breaker / proactive backoff
        if _blocked_until > now:
            wait_time = _blocked_until - now
            if wait_time > _MAX_SYNC_WAIT_SECONDS:
                logger.info(f"Metron rate limiter fast-failing (cooldown {wait_time:.1f}s > {_MAX_SYNC_WAIT_SECONDS}s).")
                return False
            logger.info(f"Metron rate limiter holding requests for {wait_time:.1f}s...")
            time.sleep(wait_time)
            now = time.time()

        # 2. Sliding window: clean timestamps older than 60 seconds
        while _request_timestamps and _request_timestamps[0] <= now - 60.0:
            _request_timestamps.popleft()

        # 3. Controlled cap: max 16 requests per 60 seconds (Metron allows 20)
        if len(_request_timestamps) >= 16:
            sleep_needed = 60.0 - (now - _request_timestamps[0]) + 0.2
            if sleep_needed > _MAX_SYNC_WAIT_SECONDS:
                logger.info(f"Metron 16/min window full (need {sleep_needed:.1f}s), fast-failing to preserve threads.")
                return False
            if sleep_needed > 0:
                logger.info(f"Metron client rate limit pacing (16/min), waiting {sleep_needed:.1f}s...")
                time.sleep(sleep_needed)
                now = time.time()
                while _request_timestamps and _request_timestamps[0] <= now - 60.0:
                    _request_timestamps.popleft()

        # 4. Enforce minimum spacing of 0.5 seconds between consecutive requests
        if _request_timestamps:
            elapsed = now - _request_timestamps[-1]
            if elapsed < 0.5:
                time.sleep(0.5 - elapsed)
                now = time.time()

        _request_timestamps.append(now)
        return True

def _metron_request(endpoint: str, params: Optional[Dict[str, Any]] = None, timeout: int = 10) -> Optional[dict]:
    global _daily_blocked_until
    if _daily_blocked_until > time.time():
        logger.warning("Metron request aborted: daily limit safety fuse active until daily window reset.")
        return None

    token = getattr(settings, "METRON_API_TOKEN", None)
    if not token:
        logger.warning("METRON_API_TOKEN is not configured in settings")
        return None

    url = f"{BASE_URL}/{endpoint.lstrip('/')}"
    if params:
        query_str = urllib.parse.urlencode({k: v for k, v in params.items() if v is not None})
        if query_str:
            url = f"{url}?{query_str}" if "?" not in url else f"{url}&{query_str}"

    headers = {
        "Authorization": f"Bearer {token}",
        "User-Agent": USER_AGENT,
        "Accept": "application/json"
    }

    if not _rate_limit_metron():
        return None
    try:
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=timeout) as response:
            _update_rate_limit_from_headers(response.headers)
            if response.status == 200:
                return json.loads(response.read().decode())
            elif response.status == 429:
                _handle_429(response.headers, url)
                return None
    except urllib.error.HTTPError as he:
        _update_rate_limit_from_headers(he.headers)
        if he.code == 429:
            _handle_429(he.headers, url)
            return None
        logger.warning(f"Metron HTTP {he.code} for '{url}': {he}")
        return None
    except Exception as e:
        logger.warning(f"Metron request error for '{url}': {e}")
        return None

    return None

def _clean_html(raw_html: Optional[str]) -> str:
    if not raw_html:
        return ""
    clean = re.sub(r'<[^<]+?>', '', raw_html)
    return " ".join(clean.split())

def _parse_issue_num(num_val: Any) -> float:
    if num_val is None:
        return 999999.0
    try:
        return float(str(num_val).strip())
    except Exception:
        m = re.search(r'\d+', str(num_val))
        return float(m.group(0)) if m else 999999.0


class MetronService:
    """Service to search and fetch comics from Metron (https://metron.cloud), replacing Comic Vine."""

    @classmethod
    def get_rate_limit_status(cls) -> Optional[dict]:
        now = time.time()
        if _daily_blocked_until > now:
            return {
                "category": "comic",
                "reason": "daily_limit",
                "reset_at": _daily_blocked_until
            }
        if _blocked_until > now:
            return {
                "category": "comic",
                "reason": "burst_limit",
                "reset_at": _blocked_until
            }
        return None

    @staticmethod
    def parse_comic_query(query: str) -> tuple[str, Optional[int], Optional[str]]:
        """Extract (series_name, year_began, issue_number) from a comic query.

        Supports:
          - "Batman 2016" -> ("Batman", 2016, None)
          - "Batman (2016)" -> ("Batman", 2016, None)
          - "Batman (2016) #42" -> ("Batman", 2016, "42")
          - "Batman 2016 42" -> ("Batman", 2016, "42")
          - "Spider-Man 2099" -> ("Spider-Man 2099", None, None)
          - "Spider-Man 2099 (2014) #1" -> ("Spider-Man 2099", 2014, "1")
          - "Action Comics #1000" -> ("Action Comics", None, "1000")
        """
        q = " ".join((query or "").strip().split())
        if not q:
            return "", None, None

        issue_number: Optional[str] = None
        year_began: Optional[int] = None

        # 1. Explicit #issue at end
        m_hash = re.match(r"^(.*?)\s*#\s*(\d+(?:\.\d+)?)\s*$", q)
        if m_hash and m_hash.group(1).strip():
            q = m_hash.group(1).strip()
            issue_number = m_hash.group(2)

        # 2. Year in parentheses anywhere, e.g. "(2016)"
        m_paren = re.search(r"\s*\((\d{4})\)\s*", q)
        if m_paren:
            yr = int(m_paren.group(1))
            if 1930 <= yr <= 2035:
                year_began = yr
                q = (q[:m_paren.start()] + " " + q[m_paren.end():]).strip()

        # 3. Bare trailing 1-3 digit issue number (if no #issue yet)
        if issue_number is None:
            m_bare_iss = re.match(r"^(.*?)\s+(\d{1,3}(?:\.\d+)?)\s*$", q)
            if m_bare_iss and m_bare_iss.group(1).strip():
                candidate_prefix = m_bare_iss.group(1).strip()
                # Check if prefix ends with a year (e.g. "Batman 2016 42")
                m_prev_yr = re.match(r"^(.*?)\s+(\d{4})$", candidate_prefix)
                if m_prev_yr and m_prev_yr.group(1).strip():
                    yr = int(m_prev_yr.group(2))
                    if 1930 <= yr <= 2035:
                        year_began = yr
                        q = m_prev_yr.group(1).strip()
                        issue_number = m_bare_iss.group(2)
                    else:
                        q = candidate_prefix
                        issue_number = m_bare_iss.group(2)
                else:
                    q = candidate_prefix
                    issue_number = m_bare_iss.group(2)

        # 4. Standalone trailing 4-digit year (e.g. "Batman 2016")
        if year_began is None:
            m_yr = re.match(r"^(.*?)\s+(\d{4})$", q)
            if m_yr and m_yr.group(1).strip():
                yr = int(m_yr.group(2))
                if 1930 <= yr <= 2035:
                    year_began = yr
                    q = m_yr.group(1).strip()

        q = " ".join(q.split())
        q = re.sub(r"^the\s+", "", q, flags=re.IGNORECASE).strip() or q
        return q, year_began, issue_number

    @classmethod
    def search_comics(cls, query: str) -> List[SearchResultItem]:
        if not query or not query.strip():
            return []

        cleaned_query = re.sub(r"[#:;,.\-–—!?]+", " ", query)
        cleaned_query = " ".join(cleaned_query.split())
        cleaned_query = re.sub(r"^the\s+", "", cleaned_query, flags=re.IGNORECASE).strip() or cleaned_query
        cache_key = f"search_{cleaned_query.lower()}"
        now_ts = time.time()

        if cache_key in _SEARCH_CACHE:
            ts, cached_res = _SEARCH_CACHE[cache_key]
            if now_ts - ts < _CACHE_TTL_SEARCH:
                return cached_res

        cached_raw = _get_persistent_cache(cache_key, _CACHE_TTL_SEARCH)
        if cached_raw:
            items = [SearchResultItem(**item) for item in cached_raw]
            _SEARCH_CACHE[cache_key] = (now_ts, items)
            return items

        token = getattr(settings, "METRON_API_TOKEN", None)
        if not token:
            return []

        results: List[SearchResultItem] = []
        seen_ids = set()

        series_name, year_began, issue_number = cls.parse_comic_query(query)
        series_name = re.sub(r"[,;.\-–—!?]+", " ", series_name)
        series_name = " ".join(series_name.split()) or cleaned_query

        if issue_number is not None and series_name:
            # 1. Search specific issue directly (1 single call)
            iss_params = {
                "series_name": series_name,
                "number": issue_number,
                "limit": 15
            }
            if year_began is not None:
                iss_params["series_year_began"] = year_began
            issue_data = _metron_request("issue/", iss_params)
            if issue_data:
                for iss in issue_data.get("results", []):
                    iss_id = iss.get("id")
                    if not iss_id or iss_id in seen_ids:
                        continue
                    seen_ids.add(iss_id)

                    iss_title = iss.get("issue") or f"{series_name} #{issue_number}"
                    img_url = iss.get("image")
                    desc = iss.get("desc") or f"Issue #{issue_number} of {series_name}"
                    if not is_safe_media_item(iss_title, desc):
                        continue

                    cv_id = iss.get("cv_id")
                    ext_id = f"cv_issue_{cv_id}" if cv_id else f"metron_issue_{iss_id}"

                    # Retrieve publisher for issue's series
                    s_info = iss.get("series") if isinstance(iss.get("series"), dict) else {}
                    s_id = s_info.get("id")
                    pub_name = None
                    if s_id:
                        cached_pub = _get_persistent_cache(f"series_pub_{s_id}", _CACHE_TTL_SERIES)
                        if cached_pub is not None:
                            pub_name = cached_pub if cached_pub else None
                        else:
                            try:
                                s_detail = _metron_request(f"series/{s_id}/")
                                if s_detail and isinstance(s_detail, dict):
                                    p_obj = s_detail.get("publisher")
                                    if isinstance(p_obj, dict) and p_obj.get("name"):
                                        pub_name = p_obj["name"]
                                _set_persistent_cache(f"series_pub_{s_id}", pub_name or "")
                            except Exception:
                                pass

                    results.append(SearchResultItem(
                        external_id=ext_id,
                        title=iss_title,
                        image_url=img_url,
                        description=desc,
                        item_type="comic",
                        badge=f"#{issue_number}",
                        creator=pub_name,
                        release_date=iss.get("store_date") or iss.get("cover_date")
                    ))

        # 2. General series search: fetch issue #1 (for covers) AND series (for issue_count) in 2 list calls
        if not results:
            iss1_params = {
                "series_name": series_name if year_began is not None else cleaned_query,
                "number": "1",
                "limit": 30
            }
            ser_params = {
                "name": series_name if year_began is not None else cleaned_query,
                "limit": 30
            }
            if year_began is not None:
                iss1_params["series_year_began"] = year_began
                ser_params["year_began"] = year_began
            issue1_data = _metron_request("issue/", iss1_params)
            series_data = _metron_request("series/", ser_params)
            if year_began is not None and not (issue1_data and issue1_data.get("results")) and not (series_data and series_data.get("results")):
                issue1_data = _metron_request("issue/", {
                    "series_name": cleaned_query,
                    "number": "1",
                    "limit": 30
                })
                series_data = _metron_request("series/", {
                    "name": cleaned_query,
                    "limit": 30
                })

            series_counts_map = {}
            series_cv_map = {}
            series_pub_map = {}
            if series_data and series_data.get("results"):
                for s in series_data["results"]:
                    sid = s.get("id")
                    if sid:
                        if s.get("issue_count") is not None:
                            series_counts_map[sid] = s.get("issue_count")
                        if s.get("cv_id"):
                            series_cv_map[sid] = s.get("cv_id")
                        pub_name = s.get("publisher", {}).get("name") if isinstance(s.get("publisher"), dict) else None
                        if pub_name:
                            series_pub_map[sid] = pub_name

            if issue1_data and issue1_data.get("results"):
                for iss in issue1_data["results"]:
                    s_info = iss.get("series", {})
                    s_id = s_info.get("id")
                    if not s_id or f"series_{s_id}" in seen_ids:
                        continue
                    seen_ids.add(f"series_{s_id}")

                    s_name = s_info.get("name") or iss.get("issue", "").split("#")[0].strip()
                    clean_name = re.sub(r'\s*\(\d{4}\)$', '', s_name).strip()
                    s_year = s_info.get("year_began")
                    img_url = iss.get("image")
                    desc = iss.get("desc") or f"Comic series started in {s_year}."

                    if not is_safe_media_item(clean_name, desc):
                        continue

                    cv_id = s_info.get("cv_id") or series_cv_map.get(s_id)
                    ext_id = f"metron_series_{s_id}"
                    cv_ext_id = f"cv_vol_{cv_id}" if cv_id else None

                    ic = series_counts_map.get(s_id)
                    badge_val = f"{ic} {'Número' if ic == 1 else 'Números'}" if (ic is not None and ic > 0) else "Volumen"
                    pub_val = series_pub_map.get(s_id)
                    if pub_val and s_id:
                        _set_persistent_cache(f"series_pub_{s_id}", pub_val)

                    results.append(SearchResultItem(
                        external_id=ext_id,
                        title=clean_name,
                        image_url=img_url,
                        description=desc,
                        item_type="comic",
                        badge=badge_val,
                        creator=pub_val,
                        page_count=ic,
                        release_date=str(s_year) if s_year else None,
                        cv_id=cv_ext_id,
                        metron_id=ext_id
                    ))

            # 3. Fallback: if issue #1 query returned few results, use series_data (already fetched above)
            if len(results) < 3 and series_data and series_data.get("results"):
                for s in series_data["results"]:
                    s_id = s.get("id")
                    if not s_id or f"series_{s_id}" in seen_ids:
                        continue
                    seen_ids.add(f"series_{s_id}")

                    raw_title = s.get("series") or s.get("name") or ""
                    clean_title = re.sub(r'\s*\(\d{4}\)$', '', raw_title).strip()
                    s_year = s.get("year_began")
                    publisher = s.get("publisher", {}).get("name") if isinstance(s.get("publisher"), dict) else None
                    desc = f"Publisher: {publisher}. Started in {s_year}." if publisher else f"Started in {s_year}."

                    cv_id = s.get("cv_id")
                    ext_id = f"metron_series_{s_id}"
                    cv_ext_id = f"cv_vol_{cv_id}" if cv_id else None
                    ic = s.get("issue_count")
                    badge_val = f"{ic} {'Número' if ic == 1 else 'Números'}" if (ic is not None and ic > 0) else "Volumen"

                    results.append(SearchResultItem(
                        external_id=ext_id,
                        title=clean_title,
                        image_url=None,
                        description=desc,
                        item_type="comic",
                        badge=badge_val,
                        creator=publisher,
                        page_count=ic,
                        release_date=str(s_year) if s_year else None,
                        cv_id=cv_ext_id,
                        metron_id=ext_id
                    ))

        if results:
            def _comic_sort_key(item: SearchResultItem) -> float:
                t_clean = item.title.lower().strip()
                t_base = re.sub(r'\s*\(\d{4}\)', '', t_clean).replace('#', ' ').strip()
                q_clean = re.sub(r'\s*\(\d{4}\)', '', cleaned_query.lower()).replace('#', ' ').strip()
                q_num = [w for w in q_clean.split() if w.isdigit()]
                score = 0.0
                if t_base == q_clean:
                    score += 2000.0
                elif t_base.startswith(q_clean):
                    score += 1000.0
                elif q_clean in t_base:
                    score += 500.0
                if q_num:
                    if all(n in t_base.split() for n in q_num):
                        score += 800.0
                    else:
                        score -= 400.0
                if item.page_count:
                    score += min(150.0, math.log10(max(1, item.page_count) + 1) * 50.0)
                m = re.search(r'\b(19\d\d|20\d\d)\b', item.release_date or item.title or '')
                if m:
                    score += min(30.0, max(0.0, (int(m.group(1)) - 1930) * 0.3))
                return score

            results.sort(key=_comic_sort_key, reverse=True)
            _SEARCH_CACHE[cache_key] = (now_ts, results)
            _set_persistent_cache(cache_key, [item.model_dump() for item in results])
        else:
            stale_raw = _get_persistent_cache(cache_key, _CACHE_TTL_SEARCH, allow_stale=True)
            if stale_raw:
                return [SearchResultItem(**item) for item in stale_raw]

        return results

    @classmethod
    def get_comic_volume_detail(cls, vol_id: str) -> Optional[dict]:
        if not vol_id:
            return None

        clean_id = str(vol_id).strip()
        cache_key = f"detail_{clean_id.lower()}"
        now_ts = time.time()

        if cache_key in _SERIES_DETAIL_CACHE:
            ts, cached = _SERIES_DETAIL_CACHE[cache_key]
            if now_ts - ts < _CACHE_TTL_SERIES:
                return cached

        cached_raw = _get_persistent_cache(cache_key, _CACHE_TTL_SERIES)
        if cached_raw:
            _SERIES_DETAIL_CACHE[cache_key] = (now_ts, cached_raw)
            return cached_raw

        # Resolve series ID
        s_id: Optional[int] = None

        if clean_id.startswith("cv_vol_") or clean_id.startswith("cv_volume_") or clean_id.startswith("cv_"):
            raw_cv_id = clean_id.replace("cv_vol_", "").replace("cv_volume_", "").replace("cv_", "")
            if raw_cv_id.isdigit():
                cv_res = _metron_request("series/", {"cv_id": raw_cv_id})
                if cv_res and cv_res.get("results"):
                    s_id = cv_res["results"][0].get("id")

        elif clean_id.startswith("metron_series_"):
            raw_id = clean_id.replace("metron_series_", "")
            if raw_id.isdigit():
                s_id = int(raw_id)
        elif clean_id.isdigit():
            s_id = int(clean_id)

        if not s_id:
            return _get_persistent_cache(cache_key, _CACHE_TTL_SERIES, allow_stale=True)

        # Fetch series detail
        s = _metron_request(f"series/{s_id}/")
        if not s:
            return _get_persistent_cache(cache_key, _CACHE_TTL_SERIES, allow_stale=True)

        raw_vol_name = s.get("name") or s.get("series") or "Untitled Series"
        vol_name = re.sub(r'\s*\(\d{4}\)$', '', raw_vol_name).strip()
        start_yr = s.get("year_began")
        issue_count = s.get("issue_count") or 0
        desc = _clean_html(s.get("desc"))

        publisher_name = None
        if isinstance(s.get("publisher"), dict):
            publisher_name = s["publisher"].get("name")
        elif s.get("publisher"):
            publisher_name = str(s.get("publisher"))

        if publisher_name and s_id:
            _set_persistent_cache(f"series_pub_{s_id}", publisher_name)

        # Fetch first issue cover for series artwork
        img_url = None
        issue_sample = _metron_request(f"series/{s_id}/issue_list/", {"limit": 1})
        if issue_sample and issue_sample.get("results"):
            img_url = issue_sample["results"][0].get("image")

        status_str = "Ended" if (s.get("year_end") or s.get("status") in ("completed", "cancelled")) else "Running"
        is_ended = (status_str == "Ended")

        seasons = [{
            "id": s_id,
            "season_number": 1,
            "episode_count": issue_count,
            "name": f"Volumen ({start_yr})" if start_yr else "Volumen"
        }]

        vol_result = {
            "id": f"metron_series_{s_id}",
            "external_id": f"metron_series_{s_id}",
            "metron_id": f"metron_series_{s_id}",
            "cv_id": f"cv_vol_{s.get('cv_id')}" if s.get("cv_id") else None,
            "aliases": [f"metron_series_{s_id}"] + ([f"cv_vol_{s.get('cv_id')}"] if s.get("cv_id") else []),
            "name": vol_name,
            "volume_name": vol_name,
            "start_year": start_yr,
            "publisher": publisher_name,
            "genres": [g.get("name") for g in (s.get("genres") or []) if isinstance(g, dict) and g.get("name")],
            "number_of_seasons": 1,
            "seasons": seasons,
            "overview": desc,
            "first_air_date": str(start_yr) if start_yr else None,
            "image_url": img_url,
            "count_of_issues": issue_count,
            "status": status_str,
            "is_ended": is_ended
        }

        _SERIES_DETAIL_CACHE[cache_key] = (now_ts, vol_result)
        _set_persistent_cache(cache_key, vol_result)
        return vol_result

    @classmethod
    def get_comic_volume_issues(cls, vol_id: str) -> List[dict]:
        if not vol_id:
            return []

        clean_id = str(vol_id).strip()
        cache_key = f"issues_{clean_id.lower()}"
        now_ts = time.time()

        if cache_key in _SERIES_ISSUES_CACHE:
            ts, cached_eps = _SERIES_ISSUES_CACHE[cache_key]
            if now_ts - ts < _CACHE_TTL_ISSUES:
                return cached_eps

        cached_raw = _get_persistent_cache(cache_key, _CACHE_TTL_ISSUES)
        if cached_raw:
            _SERIES_ISSUES_CACHE[cache_key] = (now_ts, cached_raw)
            return cached_raw

        # Resolve series ID
        s_id: Optional[int] = None
        if clean_id.startswith("cv_vol_") or clean_id.startswith("cv_volume_") or clean_id.startswith("cv_"):
            raw_cv_id = clean_id.replace("cv_vol_", "").replace("cv_volume_", "").replace("cv_", "")
            if raw_cv_id.isdigit():
                cv_res = _metron_request("series/", {"cv_id": raw_cv_id})
                if cv_res and cv_res.get("results"):
                    s_id = cv_res["results"][0].get("id")

        elif clean_id.startswith("metron_series_"):
            raw_id = clean_id.replace("metron_series_", "")
            if raw_id.isdigit():
                s_id = int(raw_id)
        elif clean_id.isdigit():
            s_id = int(clean_id)

        if not s_id:
            return []

        # Fetch all issues for this series
        issues_res = _metron_request(f"series/{s_id}/issue_list/", {"limit": 100})
        if not issues_res:
            return []

        raw_issues = list(issues_res.get("results", []))
        total_count = issues_res.get("count", 0)

        # Paginate sequentially if series has more than 100 issues (strictly avoid concurrent workers)
        total_pages = math.ceil(total_count / 100)
        if total_pages > 1:
            max_fetch_pages = min(total_pages + 1, 11)  # Up to 1,000 issues sequentially
            for p in range(2, max_fetch_pages):
                p_res = _metron_request(f"series/{s_id}/issue_list/", {"limit": 100, "page": p})
                if p_res and p_res.get("results"):
                    raw_issues.extend(p_res["results"])
                else:
                    break

        # Hybrid sort:
        # 1. Regular numbered issues (#0, #1, #2, ..., #10, #11, #12...) stay in strict
        #    ascending numeric order (immune to wrong store_date typos in Metron).
        # 2. Special / non-sequential issues (Annuals, Specials, One-Shots, #1/2, #-1,
        #    #1000000, unnumbered extras) are interleaved chronologically by publication date
        #    against the sanitized timeline of the regular issues.
        _SPECIAL_RE = re.compile(
            r'\b(annual|special|one[- ]?shot|preview|secret\s+files|giant[- ]?size|king[- ]?size|holiday|fcbd|free\s+comic\s+book\s+day|prologue|epilogue|rebirth|directors?\s+cut|ashcan)\b',
            re.IGNORECASE,
        )
        _FRAC_RE = re.compile(r'(?:^|[\s#])(?:1/2|½)(?:\s|$|-)', re.IGNORECASE)

        def _extract_date_str(x: dict) -> Optional[str]:
            d = str(x.get("store_date") or x.get("cover_date") or "").strip()[:10]
            if not d or d == "None" or len(d) < 8:
                return None
            return d

        def _extract_strict_num(x: dict) -> Optional[float]:
            raw_num = str(x.get("number") or "").strip()
            if not raw_num:
                return None
            try:
                return float(raw_num)
            except Exception:
                return None

        def _is_special_issue(x: dict, strict_num: Optional[float]) -> bool:
            label = f"{x.get('issue') or ''} {x.get('title') or ''} {x.get('number') or ''}"
            if _SPECIAL_RE.search(label) or _FRAC_RE.search(label):
                return True
            if strict_num is None or strict_num <= 0 or strict_num >= 100000:
                return True
            return False

        regulars = []
        specials = []
        for orig_idx, itm in enumerate(raw_issues):
            s_num = _extract_strict_num(itm)
            d_str = _extract_date_str(itm)
            if _is_special_issue(itm, s_num):
                specials.append((itm, s_num, d_str, orig_idx))
            else:
                regulars.append((itm, s_num, d_str, orig_idx))

        regulars.sort(key=lambda t: (t[1] if t[1] is not None else 999999.0, t[2] or "9999-12-31", t[3]))
        # Detect countdown series (e.g. Zero Hour: Crisis in Time #4, #3, #2, #1, #0) where higher issue numbers
        # have strictly earlier release dates than lower issue numbers.
        dated_regs = [(t[1], t[2]) for t in regulars if t[1] is not None and t[2]]
        if len(dated_regs) >= 3:
            reverse_pairs = 0
            forward_pairs = 0
            for idx_r in range(len(dated_regs) - 1):
                n1, d1 = dated_regs[idx_r]
                n2, d2 = dated_regs[idx_r + 1]
                if n1 < n2 and d1 != d2:
                    if d1 > d2:
                        reverse_pairs += 1
                    else:
                        forward_pairs += 1
            if reverse_pairs >= 2 and forward_pairs == 0:
                regulars.reverse()
        specials.sort(key=lambda t: (t[2] or "9999-12-31", t[1] if t[1] is not None else 999999.0, t[3]))

        if not specials:
            sorted_issues = [t[0] for t in regulars]
        elif not regulars:
            sorted_issues = [t[0] for t in specials]
        else:
            # Sanitize regular dates so a single typo (e.g. #11 in 2017 between #10 and #12 in 2016)
            # doesn't misplace interleaved specials.
            eff_dates: List[Optional[str]] = [t[2] for t in regulars]
            for i in range(len(regulars)):
                curr = eff_dates[i]
                prev_d = eff_dates[i - 1] if i > 0 else None
                next_d = None
                for j in range(i + 1, len(regulars)):
                    if regulars[j][2] is not None:
                        next_d = regulars[j][2]
                        break
                if curr is not None and prev_d is not None and next_d is not None and prev_d <= next_d:
                    if curr < prev_d or curr > next_d:
                        eff_dates[i] = prev_d
                elif curr is None and prev_d is not None:
                    eff_dates[i] = prev_d

            buckets: List[List[dict]] = [[] for _ in range(len(regulars) + 1)]
            undated_specials: List[dict] = []
            for sp_itm, _sp_num, sp_date, _sp_idx in specials:
                if not sp_date:
                    undated_specials.append(sp_itm)
                    continue
                insert_pos = 0
                for i, reg_d in enumerate(eff_dates):
                    if reg_d is not None and reg_d <= sp_date:
                        insert_pos = i + 1
                    elif reg_d is not None and reg_d > sp_date:
                        break
                buckets[insert_pos].append(sp_itm)

            sorted_issues = []
            for i, reg_tuple in enumerate(regulars):
                sorted_issues.extend(buckets[i])
                sorted_issues.append(reg_tuple[0])
            sorted_issues.extend(buckets[len(regulars)])
            sorted_issues.extend(undated_specials)

        episodes = []
        for idx, itm in enumerate(sorted_issues, start=1):
            i_id = str(itm.get("id"))
            num_str = itm.get("number") or str(idx)
            parsed_num = _parse_issue_num(num_str)

            title_str = f"#{num_str}"
            if itm.get("issue"):
                title_str = itm.get("issue")
            elif itm.get("title"):
                title_str = f"#{num_str} - {itm.get('title')}"

            img_url = itm.get("image")
            desc = _clean_html(itm.get("desc"))
            air_date = itm.get("store_date") or itm.get("cover_date")

            cv_id = itm.get("cv_id")
            ext_id = f"cv_issue_{cv_id}" if cv_id else f"metron_issue_{i_id}"

            episodes.append({
                "id": ext_id,
                "external_id": ext_id,
                "title": title_str,
                "name": title_str,
                "issue_number": int(parsed_num) if parsed_num < 999999 else idx,
                "episode_number": int(parsed_num) if parsed_num < 999999 else idx,
                "season_number": 1,
                "still_path": img_url,
                "image_url": img_url,
                "overview": desc,
                "air_date": air_date
            })

        if episodes:
            _SERIES_ISSUES_CACHE[cache_key] = (now_ts, episodes)
            _set_persistent_cache(cache_key, episodes)
        else:
            stale_eps = _get_persistent_cache(cache_key, _CACHE_TTL_ISSUES, allow_stale=True)
            if stale_eps:
                return stale_eps

        return episodes

    @classmethod
    def get_comic_issue_detail(cls, issue_id: str) -> Optional[dict]:
        if not issue_id:
            return None

        clean_id = str(issue_id).strip()
        cache_key = f"issue_detail_{clean_id.lower()}"
        now_ts = time.time()

        if cache_key in _ISSUE_DETAIL_CACHE:
            ts, cached = _ISSUE_DETAIL_CACHE[cache_key]
            if now_ts - ts < _CACHE_TTL_ISSUES:
                return cached

        cached_raw = _get_persistent_cache(cache_key, _CACHE_TTL_ISSUES)
        if cached_raw:
            _ISSUE_DETAIL_CACHE[cache_key] = (now_ts, cached_raw)
            return cached_raw

        # Resolve issue ID
        clean_id = clean_id.replace("cv_issue_metron_issue_", "metron_issue_").replace("cv_vol_metron_series_", "metron_series_")
        i_id: Optional[int] = None
        if "metron_issue_" in clean_id:
            raw_id = clean_id.split("metron_issue_")[-1]
            if raw_id.isdigit():
                i_id = int(raw_id)
        elif clean_id.startswith("cv_issue_") or clean_id.startswith("cv_"):
            raw_cv = clean_id.replace("cv_issue_", "").replace("cv_", "")
            if raw_cv.isdigit():
                cv_res = _metron_request("issue/", {"cv_id": raw_cv})
                if cv_res and cv_res.get("results"):
                    i_id = cv_res["results"][0].get("id")
        elif clean_id.isdigit():
            i_id = int(clean_id)

        if not i_id:
            return _get_persistent_cache(cache_key, _CACHE_TTL_ISSUES, allow_stale=True)

        iss = _metron_request(f"issue/{i_id}/")
        if not iss:
            return _get_persistent_cache(cache_key, _CACHE_TTL_ISSUES, allow_stale=True)

        series_data = iss.get("series") or {}
        s_id = series_data.get("id")
        s_name = series_data.get("name") or "Comic Series"

        num_str = iss.get("number") or "1"
        iss_name = iss.get("issue") or f"{s_name} #{num_str}"
        desc = _clean_html(iss.get("desc"))
        img_url = iss.get("image")
        air_date = iss.get("store_date") or iss.get("cover_date")

        characters_list = [c.get("name") for c in iss.get("characters", []) if isinstance(c, dict) and c.get("name")]
        creators_list = []
        for c in iss.get("credits", []):
            c_name = c.get("creator", {}).get("name") if isinstance(c.get("creator"), dict) else c.get("creator")
            if c_name:
                creators_list.append(str(c_name))

        series_ext_id = f"cv_vol_{series_data.get('cv_id')}" if series_data.get("cv_id") else f"metron_series_{s_id}"
        issue_result = {
            "id": f"cv_issue_{iss.get('cv_id')}" if iss.get("cv_id") else f"metron_issue_{i_id}",
            "external_id": f"cv_issue_{iss.get('cv_id')}" if iss.get("cv_id") else f"metron_issue_{i_id}",
            "title": iss_name,
            "name": iss_name,
            "issue_number": num_str,
            "cover_date": iss.get("cover_date"),
            "store_date": iss.get("store_date"),
            "air_date": air_date,
            "image_url": img_url,
            "still_path": img_url,
            "description": desc,
            "overview": desc,
            "page_count": iss.get("page"),
            "price": iss.get("price"),
            "volume": {
                "id": series_ext_id,
                "external_id": series_ext_id,
                "name": s_name,
                "title": s_name
            },
            "parent_series": {
                "id": series_ext_id,
                "external_id": series_ext_id,
                "name": s_name,
                "title": s_name,
                "item_type": "comic",
                "image_url": series_data.get("image") or img_url
            },
            "characters": characters_list,
            "credits": creators_list
        }

        _ISSUE_DETAIL_CACHE[cache_key] = (now_ts, issue_result)
        _set_persistent_cache(cache_key, issue_result)
        return issue_result

    @classmethod
    def _get_series_wiki_popularity(cls, series_name: str, start_str: str, end_str: str) -> float:
        """Estimate real-world comic series popularity via 7-day en.wikipedia pageviews (cached 24h)."""
        clean_name = re.sub(r"\s*\(\d{4}\)\s*$", "", series_name or "").strip()
        if not clean_name:
            return 0.0

        norm_key = re.sub(r"[^a-z0-9]+", "_", clean_name.lower()).strip("_")
        if not norm_key:
            return 0.0

        cache_key = f"comic_wiki_pop_v2_{norm_key}"
        cached = _get_persistent_cache(cache_key, 86400)  # 24h TTL
        if cached is not None:
            try:
                return float(cached)
            except (TypeError, ValueError):
                pass

        def _norm(s: str) -> str:
            return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()

        # Build candidate queries: exact series first, then parent franchise / prefix-stripped fallbacks (discounted)
        candidates: List[Tuple[str, float]] = [(clean_name, 1.0)]
        seen_q = {_norm(clean_name)}

        def _add_fallback(part: str, weight: float) -> None:
            p = part.strip()
            np = _norm(p)
            if len(p) >= 3 and np and np not in seen_q:
                seen_q.add(np)
                candidates.append((p, weight))

        if ":" in clean_name:
            _add_fallback(clean_name.split(":")[0], 0.35)
        if re.search(r"\b20\d{2}\s+Annual\b", clean_name, re.I):
            _add_fallback(re.sub(r"\s*20\d{2}\s+Annual.*$", "", clean_name, flags=re.I), 0.35)
        if " / " in clean_name:
            for part in clean_name.split(" / "):
                _add_fallback(part.split(":")[0], 0.35)
        if re.search(r"\bvs\.?\b", clean_name, re.I):
            for part in re.split(r"\bvs\.?\b", clean_name, flags=re.I):
                _add_fallback(part.split(":")[0], 0.35)

        # Strip common comic adjective/imprint prefixes so spin-offs (e.g. "Absolute Flash", "Ultimate Wolverine")
        # still resolve to their parent franchise/character Wikipedia page
        stripped_prefix = re.sub(
            r"^(?:the|absolute|ultimate|all-new|amazing|uncanny|immortal|incredible|invincible|spectacular|sensational|astonishing|extraordinary|mighty|new|dark|dc'?s|marvel'?s)\s+",
            "",
            clean_name.split(":")[0].strip(),
            flags=re.I,
        ).strip()
        if stripped_prefix and _norm(stripped_prefix) != _norm(clean_name):
            _add_fallback(stripped_prefix, 0.25)

        def _fetch_json_with_retry(url: str, timeout: float = 4.0) -> Tuple[Optional[dict], bool]:
            """Fetch JSON from Wikipedia/Wikimedia with automatic backoff on 429/503."""
            for attempt in range(3):
                try:
                    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
                    with urllib.request.urlopen(req, timeout=timeout) as res:
                        if res.status == 200:
                            return json.loads(res.read().decode()), False
                        if res.status in (429, 503):
                            time.sleep(0.8 * (attempt + 1))
                            continue
                        return None, True
                except urllib.error.HTTPError as he:
                    if he.code in (429, 503):
                        time.sleep(0.8 * (attempt + 1))
                        continue
                    if he.code == 404:
                        return None, False
                    return None, True
                except Exception:
                    if attempt < 2:
                        time.sleep(0.5 * (attempt + 1))
                        continue
                    return None, True
            return None, True

        best_score = 0.0
        had_network_error = False
        for query_name, weight in candidates:
            q = urllib.parse.quote(f'"{query_name}" comics')
            search_url = f"https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch={q}&srlimit=3&format=json"
            art = None
            data, net_err = _fetch_json_with_retry(search_url, timeout=4.0)
            if net_err:
                had_network_error = True
            if data:
                hits = data.get("query", {}).get("search", [])
                n_query = _norm(query_name)
                for h in hits:
                    ht = h.get("title", "")
                    ht_clean = re.sub(r"\s*\([^)]*\)\s*$", "", ht).strip()
                    n_ht = _norm(ht_clean)
                    if n_ht == n_query or (n_query in n_ht and any(k in ht.lower() for k in ("comic", "marvel", "dc", "character"))):
                        snip = (h.get("snippet") or "").lower()
                        if "(" in ht and not any(k in ht.lower() for k in ("comic", "graphic novel", "character", "magazine", "strip")):
                            continue
                        if n_ht == n_query and not any(k in snip for k in ("comic", "dc", "marvel", "image", "issue", "superhero", "magazine", "series", "character", "publisher", "archie", "manga", "graphic novel")):
                            continue
                        art = ht.replace(" ", "_")
                        break

            if art:
                views = 0
                pv_url = (
                    f"https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/"
                    f"en.wikipedia/all-access/all-agents/{urllib.parse.quote(art, safe='')}/daily/{start_str}/{end_str}"
                )
                pd, pv_err = _fetch_json_with_retry(pv_url, timeout=4.0)
                if pv_err:
                    had_network_error = True
                if pd:
                    views = sum(x.get("views", 0) for x in pd.get("items", []))

                score = round(views * weight, 2)
                if score > best_score:
                    best_score = score
                # Direct exact match found — no need to check parent franchise fallbacks
                if weight == 1.0 and views > 0:
                    break

        if best_score > 0 or not had_network_error:
            _set_persistent_cache(cache_key, best_score)
        return best_score

    @classmethod
    def get_new_comics(cls) -> List[SearchResultItem]:
        cache_key = "metron_new_comics_v7"
        now_ts = time.time()
        if cache_key in _NEW_COMICS_CACHE:
            ts, data = _NEW_COMICS_CACHE[cache_key]
            if now_ts - ts < _CACHE_TTL_EXPLORE:
                return data

        today = datetime.date.today()
        today_str = today.isoformat()

        # 1. Discover the latest publication day (today, or the most recent store_date <= today)
        latest_date: Optional[str] = None
        for lookback_days in (14, 45):
            cutoff = (today - datetime.timedelta(days=lookback_days)).isoformat()
            probe = _metron_request("issue/", {
                "store_date_range_after": cutoff,
                "store_date_range_before": today_str,
            })
            if probe and probe.get("results"):
                valid_dates = [
                    iss.get("store_date")
                    for iss in probe.get("results", [])
                    if iss.get("store_date") and iss.get("store_date") <= today_str
                ]
                if valid_dates:
                    latest_date = max(valid_dates)
                    break

        if not latest_date:
            return []

        # 2. Fetch ALL issues published on that latest publication day (all pages)
        all_issues: List[dict] = []
        for page_num in range(1, 6):
            res = _metron_request("issue/", {
                "store_date": latest_date,
                "page": page_num
            })
            if not res or not res.get("results"):
                break
            all_issues.extend(res.get("results", []))
            if not res.get("next"):
                break

        entries: List[Tuple[SearchResultItem, str, str]] = []
        seen_ids = set()

        for iss in all_issues:
            iss_id = iss.get("id")
            img_url = iss.get("image")
            if not iss_id or not img_url or iss_id in seen_ids:
                continue
            seen_ids.add(iss_id)

            store_date = iss.get("store_date") or iss.get("cover_date") or latest_date
            if store_date > today_str:
                continue

            s_info = iss.get("series") or {}
            s_name = s_info.get("name") or iss.get("issue", "").split("#")[0].strip()
            s_year = s_info.get("year_began")
            clean_title = f"{s_name} ({s_year})" if (s_year and f"({s_year})" not in s_name) else s_name
            if not clean_title:
                clean_title = re.sub(r"\s*#\d+\s*$", "", iss.get("issue") or "")

            desc = f"Published: {store_date}."
            if not is_safe_media_item(clean_title, desc):
                continue

            cv_id = iss.get("cv_id")
            ext_id = f"cv_issue_{cv_id}" if cv_id else f"metron_issue_{iss_id}"

            # Show issue number as badge (e.g. #15, #6), never the generic word "issue"
            iss_num = iss.get("number")
            badge_val = f"#{iss_num}" if iss_num else "Número"
            s_id = s_info.get("id")

            item = SearchResultItem(
                external_id=ext_id,
                title=clean_title,
                image_url=img_url,
                description=desc,
                item_type="comic",
                badge=badge_val,
                metron_id=str(s_id) if s_id else None,
                release_date=store_date
            )
            entries.append((item, store_date, s_name or clean_title))

        # 3. Rank all issues from that publication day by 7-day Wikimedia pageviews popularity
        today_utc = datetime.datetime.now(datetime.timezone.utc)
        end_dt = today_utc - datetime.timedelta(days=2)
        start_dt = end_dt - datetime.timedelta(days=7)
        start_str = start_dt.strftime("%Y%m%d")
        end_str = end_dt.strftime("%Y%m%d")

        unique_names = list(dict.fromkeys(e[2] for e in entries))
        pop_map: Dict[str, float] = {}
        if unique_names:
            with ThreadPoolExecutor(max_workers=2) as ex:
                scores = list(ex.map(lambda n: cls._get_series_wiki_popularity(n, start_str, end_str), unique_names))
            pop_map = dict(zip(unique_names, scores))

        # Check if any names were not cached (meaning Wikipedia hit rate-limit/error) so we can retry them in background
        missing_names = []
        for n in unique_names:
            c_nm = re.sub(r"\s*\(\d{4}\)\s*$", "", n or "").strip().lower()
            n_key = re.sub(r"[^a-z0-9]+", "_", c_nm).strip("_")
            if n_key and _get_persistent_cache(f"comic_wiki_pop_v2_{n_key}", 86400) is None:
                missing_names.append(n)
        if missing_names:
            def _bg_retry_wiki(names_to_retry: List[str], s_str: str, e_str: str, c_key: str):
                try:
                    time.sleep(4.0)
                    for nm in names_to_retry:
                        cls._get_series_wiki_popularity(nm, s_str, e_str)
                        time.sleep(0.35)
                    # Clear cached list so next request uses the newly populated Wikipedia scores
                    _NEW_COMICS_CACHE.pop(c_key, None)
                except Exception:
                    pass
            import threading as _thr_wiki
            _thr_wiki.Thread(target=_bg_retry_wiki, args=(missing_names, start_str, end_str, cache_key), daemon=True).start()

        # Heuristic importance tiebreaker for issues whose Wikipedia pageviews returned 0
        # so the tail of Novedades is still ordered by real comic relevance instead of pure A-Z
        _MAJOR_FRANCHISES = (
            "batman", "spider-man", "spiderman", "superman", "x-men", "avengers",
            "wonder woman", "wolverine", "deadpool", "justice league", "venom",
            "flash", "green lantern", "daredevil", "hulk", "thor", "iron man",
            "captain america", "nightwing", "catwoman", "harley quinn", "joker",
            "star wars", "transformers", "teenage mutant ninja turtles", "tmnt",
            "spawn", "invincible", "fantastic four", "punisher", "ghost rider",
            "sonic", "power rangers", "g.i. joe", "hellboy", "sandman", "conan",
            "godzilla", "alien", "predator", "robocop", "buffy", "archie",
        )

        scored_entries: List[Tuple[SearchResultItem, str, float]] = []
        for item, store_date, raw_series_name in entries:
            pop = float(pop_map.get(raw_series_name, 0.0))
            if pop <= 0.0:
                tl = (raw_series_name or item.title or "").lower()
                heuristic = 0.0
                if any(k in tl for k in _MAJOR_FRANCHISES):
                    heuristic += 50.0
                if str(item.badge or "").strip() == "#1":
                    heuristic += 20.0
                else:
                    # Ongoing/established series with higher issue numbers rank slightly above #2-#3 obscure miniseries
                    m_num = re.search(r"#(\d+)", str(item.badge or ""))
                    if m_num:
                        heuristic += min(float(int(m_num.group(1))) * 0.25, 18.0)
                if str(item.external_id or "").startswith("cv_issue_"):
                    heuristic += 10.0
                # Use cached publisher tier if already known
                pub_cached = _get_persistent_cache(f"series_pub_{item.metron_id}", _CACHE_TTL_SERIES) if item.metron_id else None
                if pub_cached:
                    pl = str(pub_cached).lower()
                    if "dc" in pl or "marvel" in pl:
                        heuristic += 15.0
                    elif any(p in pl for p in ("image", "dark horse", "idw", "boom", "dynamite", "skybound", "oni", "valiant")):
                        heuristic += 8.0
                pop = heuristic
            item.popularity = pop
            scored_entries.append((item, store_date, pop))

        # Sort descending by popularity, with title ascending as deterministic tiebreaker
        scored_entries.sort(key=lambda x: (-x[2], (x[0].title or "").lower()))

        # Resolve publisher using persistent cache (plus max 3 on-demand fetches) — return ALL issues from that day
        results: List[SearchResultItem] = []
        fetched_count = 0
        for item, store_date, _pop in scored_entries:
            s_id = item.metron_id
            pub_val = None
            if s_id:
                pub_val = _get_persistent_cache(f"series_pub_{s_id}", _CACHE_TTL_SERIES)
                if not pub_val and fetched_count < 3:
                    try:
                        s_data = _metron_request(f"series/{s_id}/")
                        fetched_count += 1
                        if s_data and s_data.get("publisher"):
                            p_info = s_data["publisher"]
                            pub_val = p_info.get("name") if isinstance(p_info, dict) else str(p_info)
                            if pub_val:
                                _set_persistent_cache(f"series_pub_{s_id}", pub_val)
                    except Exception:
                        pass
            item.creator = pub_val
            item.metron_id = None
            results.append(item)

        if results:
            _NEW_COMICS_CACHE[cache_key] = (now_ts, results)

        return results

    @classmethod
    def get_upcoming_comics(cls) -> List[SearchResultItem]:
        today = datetime.date.today()
        tomorrow_str = (today + datetime.timedelta(days=1)).isoformat()
        end_str = (today + datetime.timedelta(days=30)).isoformat()

        cache_key = f"metron_upcoming_comics_v1_{tomorrow_str}_{end_str}"
        now_ts = time.time()
        if cache_key in _NEW_COMICS_CACHE:
            ts, data = _NEW_COMICS_CACHE[cache_key]
            if now_ts - ts < _CACHE_TTL_EXPLORE:
                return data

        all_issues: List[dict] = []
        for page_num in range(1, 12):
            res = _metron_request("issue/", {
                "store_date_range_after": tomorrow_str,
                "store_date_range_before": end_str,
                "page": page_num,
            })
            if not res or not res.get("results"):
                break
            all_issues.extend(res.get("results", []))
            if not res.get("next"):
                break

        _MAJOR_FRANCHISES = (
            "batman", "spider-man", "spiderman", "superman", "x-men", "avengers",
            "wonder woman", "wolverine", "deadpool", "justice league", "venom",
            "flash", "green lantern", "daredevil", "hulk", "thor", "iron man",
            "captain america", "nightwing", "catwoman", "harley quinn", "joker",
            "star wars", "transformers", "teenage mutant ninja turtles", "tmnt",
            "spawn", "invincible", "fantastic four", "punisher", "ghost rider",
            "sonic", "power rangers", "g.i. joe", "hellboy", "sandman", "conan",
            "godzilla", "alien", "predator", "robocop", "buffy", "archie",
        )

        results: List[SearchResultItem] = []
        seen_ids = set()

        for iss in all_issues:
            iss_id = iss.get("id")
            img_url = iss.get("image")
            if not iss_id or not img_url or iss_id in seen_ids:
                continue
            store_date = str(iss.get("store_date") or iss.get("cover_date") or "")[:10]
            if not store_date or store_date < tomorrow_str or store_date > end_str:
                continue
            seen_ids.add(iss_id)

            s_info = iss.get("series") or {}
            s_name = s_info.get("name") or iss.get("issue", "").split("#")[0].strip()
            s_year = s_info.get("year_began")
            clean_title = f"{s_name} ({s_year})" if (s_year and f"({s_year})" not in s_name) else s_name
            if not clean_title:
                clean_title = re.sub(r"\s*#\d+\s*$", "", iss.get("issue") or "")

            desc = f"Published: {store_date}."
            if not is_safe_media_item(clean_title, desc):
                continue

            cv_id = iss.get("cv_id")
            ext_id = f"cv_issue_{cv_id}" if cv_id else f"metron_issue_{iss_id}"
            iss_num = iss.get("number")
            badge_val = f"#{iss_num}" if iss_num else "Número"
            s_id = s_info.get("id")

            # Use cached Wikimedia popularity if already known, otherwise fast franchise/issue heuristic
            c_nm = re.sub(r"\s*\(\d{4}\)\s*$", "", s_name or clean_title).strip().lower()
            n_key = re.sub(r"[^a-z0-9]+", "_", c_nm).strip("_")
            pop = 0.0
            if n_key:
                cached_pop = _get_persistent_cache(f"comic_wiki_pop_v2_{n_key}", 86400 * 7)
                if cached_pop is not None:
                    try:
                        pop = float(cached_pop)
                    except (ValueError, TypeError):
                        pop = 0.0
            if pop <= 0.0:
                tl = (s_name or clean_title).lower()
                heuristic = 0.0
                if any(k in tl for k in _MAJOR_FRANCHISES):
                    heuristic += 50.0
                if str(badge_val).strip() == "#1":
                    heuristic += 20.0
                else:
                    m_num = re.search(r"#(\d+)", str(badge_val))
                    if m_num:
                        heuristic += min(float(int(m_num.group(1))) * 0.25, 18.0)
                if ext_id.startswith("cv_issue_"):
                    heuristic += 10.0
                pop = heuristic

            pub_val = _get_persistent_cache(f"series_pub_{s_id}", _CACHE_TTL_SERIES) if s_id else None
            results.append(SearchResultItem(
                external_id=ext_id,
                title=clean_title,
                image_url=img_url,
                description=desc,
                item_type="comic",
                creator=pub_val,
                badge=badge_val,
                release_date=store_date,
                popularity=pop,
                status="Upcoming",
            ))

        # Sort ascending by store_date (soonest first), then descending by popularity/importance
        results.sort(key=lambda x: (str(x.release_date or "9999-99-99"), -float(x.popularity or 0), (x.title or "").lower()))

        if results:
            _NEW_COMICS_CACHE[cache_key] = (now_ts, results)

        return results

    @classmethod
    def _get_series_wiki_trend(cls, series_name: str, start_14_str: str, end_str: str) -> float:
        """Compute 7-day Wikimedia readership trend velocity (recent 7d views boosted by week-over-week growth)."""
        clean_name = re.sub(r"\s*\(\d{4}\)\s*$", "", series_name or "").strip()
        if not clean_name:
            return 0.0

        norm_key = re.sub(r"[^a-z0-9]+", "_", clean_name.lower()).strip("_")
        if not norm_key:
            return 0.0

        cache_key = f"comic_wiki_trend_v1_{norm_key}"
        cached = _get_persistent_cache(cache_key, 86400)  # 24h TTL
        if cached is not None:
            try:
                return float(cached)
            except (TypeError, ValueError):
                pass

        def _norm(s: str) -> str:
            return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()

        candidates: List[Tuple[str, float]] = [(clean_name, 1.0)]
        seen_q = {_norm(clean_name)}

        def _add_fallback(part: str, weight: float) -> None:
            p = part.strip()
            np = _norm(p)
            if len(p) >= 3 and np and np not in seen_q:
                seen_q.add(np)
                candidates.append((p, weight))

        if ":" in clean_name:
            _add_fallback(clean_name.split(":")[0], 0.35)
        if re.search(r"\b20\d{2}\s+Annual\b", clean_name, re.I):
            _add_fallback(re.sub(r"\s*20\d{2}\s+Annual.*$", "", clean_name, flags=re.I), 0.35)
        if " / " in clean_name:
            for part in clean_name.split(" / "):
                _add_fallback(part.split(":")[0], 0.35)
        if re.search(r"\bvs\.?\b", clean_name, re.I):
            for part in re.split(r"\bvs\.?\b", clean_name, flags=re.I):
                _add_fallback(part.split(":")[0], 0.35)

        best_trend = 0.0
        for query_name, weight in candidates:
            q = urllib.parse.quote(f'"{query_name}" comics')
            search_url = f"https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch={q}&srlimit=3&format=json"
            art = None
            try:
                req = urllib.request.Request(search_url, headers={"User-Agent": USER_AGENT})
                with urllib.request.urlopen(req, timeout=3.5) as res:
                    if res.status == 200:
                        data = json.loads(res.read().decode())
                        hits = data.get("query", {}).get("search", [])
                        n_query = _norm(query_name)
                        for h in hits:
                            ht = h.get("title", "")
                            ht_clean = re.sub(r"\s*\([^)]*\)\s*$", "", ht).strip()
                            n_ht = _norm(ht_clean)
                            if n_ht == n_query or (n_query in n_ht and any(k in ht.lower() for k in ("comic", "marvel", "dc"))):
                                snip = (h.get("snippet") or "").lower()
                                if "(" in ht and not any(k in ht.lower() for k in ("comic", "graphic novel", "character", "magazine", "strip")):
                                    continue
                                if n_ht == n_query and not any(k in snip for k in ("comic", "dc", "marvel", "image", "issue", "superhero", "magazine", "series", "character", "publisher", "archie")):
                                    continue
                                art = ht.replace(" ", "_")
                                break
            except Exception:
                pass

            if art:
                daily_views: List[int] = []
                try:
                    pv_url = (
                        f"https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/"
                        f"en.wikipedia/all-access/all-agents/{urllib.parse.quote(art, safe='')}/daily/{start_14_str}/{end_str}"
                    )
                    req_p = urllib.request.Request(pv_url, headers={"User-Agent": USER_AGENT})
                    with urllib.request.urlopen(req_p, timeout=3.5) as res_p:
                        if res_p.status == 200:
                            pd = json.loads(res_p.read().decode())
                            daily_views = [int(x.get("views", 0)) for x in pd.get("items", [])]
                except Exception:
                    pass

                if daily_views:
                    mid = max(1, len(daily_views) // 2)
                    prev_7 = sum(daily_views[:mid])
                    recent_7 = sum(daily_views[mid:])
                    # Velocity multiplier rewards comics spiking this week vs the prior week
                    growth = (recent_7 - prev_7) / max(prev_7, 100)
                    velocity = 1.0 + max(-0.4, min(2.5, growth))
                    score = round(recent_7 * velocity * weight, 2)
                    if score > best_trend:
                        best_trend = score
                    if weight == 1.0 and recent_7 > 0:
                        break

        _set_persistent_cache(cache_key, best_trend)
        return best_trend

    @classmethod
    def get_trending_comics(cls) -> List[SearchResultItem]:
        cache_key = "metron_trending_comics_dynamic_v4"
        now_ts = time.time()
        if cache_key in _TRENDING_COMICS_CACHE:
            ts, data = _TRENDING_COMICS_CACHE[cache_key]
            if now_ts - ts < _CACHE_TTL_EXPLORE:
                return data

        # 100% dynamic: pull active comic series from the last 30 days on Metron (no hardcoded titles)
        today = datetime.date.today()
        today_str = today.isoformat()
        cutoff_30 = (today - datetime.timedelta(days=30)).isoformat()

        all_issues: List[dict] = []
        for page_num in range(1, 4):
            res = _metron_request("issue/", {
                "store_date_range_after": cutoff_30,
                "store_date_range_before": today_str,
                "page": page_num
            })
            if not res or not res.get("results"):
                break
            all_issues.extend(res.get("results", []))
            if not res.get("next"):
                break

        # Deduplicate into unique series (using the newest issue cover for each series)
        series_map: Dict[str, Dict[str, Any]] = {}
        for iss in all_issues:
            img_url = iss.get("image")
            store_date = iss.get("store_date") or iss.get("cover_date")
            if not img_url or not store_date or store_date > today_str:
                continue

            s_info = iss.get("series") or {}
            s_id = s_info.get("id")
            s_name = (s_info.get("name") or iss.get("issue", "").split("#")[0]).strip()
            s_year = s_info.get("year_began")
            if not s_id or not s_name:
                continue

            clean_title = f"{s_name} ({s_year})" if (s_year and f"({s_year})" not in s_name) else s_name
            desc = f"Active comic series ({s_year}). Latest release: {store_date}." if s_year else f"Latest release: {store_date}."
            if not is_safe_media_item(clean_title, desc):
                continue

            key = str(s_id)
            if key not in series_map or store_date > series_map[key]["store_date"]:
                series_map[key] = {
                    "s_id": key,
                    "raw_name": s_name,
                    "title": clean_title,
                    "image_url": img_url,
                    "description": desc,
                    "year": str(s_year) if s_year else store_date[:4],
                    "store_date": store_date,
                }

        # Score active series by 14-day Wikimedia readership momentum (recent 7d vs prior 7d)
        today_utc = datetime.datetime.now(datetime.timezone.utc)
        end_dt = today_utc - datetime.timedelta(days=2)
        start_14_dt = end_dt - datetime.timedelta(days=13)
        start_14_str = start_14_dt.strftime("%Y%m%d")
        end_str = end_dt.strftime("%Y%m%d")

        entries = list(series_map.values())
        unique_names = list(dict.fromkeys(e["raw_name"] for e in entries))
        trend_map: Dict[str, float] = {}
        if unique_names:
            with ThreadPoolExecutor(max_workers=10) as ex:
                scores = list(ex.map(lambda n: cls._get_series_wiki_trend(n, start_14_str, end_str), unique_names))
            trend_map = dict(zip(unique_names, scores))

        scored = []
        for e in entries:
            t_score = float(trend_map.get(e["raw_name"], 0.0))
            scored.append((e, t_score))

        # Sort by trend velocity score descending, with most recent release date as tiebreaker
        scored.sort(key=lambda x: (x[1], x[0]["store_date"]), reverse=True)

        results: List[SearchResultItem] = []
        fetched_pubs = 0
        for e, t_score in scored[:24]:
            s_id = e["s_id"]
            pub_val = _get_persistent_cache(f"series_pub_{s_id}", _CACHE_TTL_SERIES)
            if not pub_val and fetched_pubs < 3:
                try:
                    s_data = _metron_request(f"series/{s_id}/")
                    fetched_pubs += 1
                    if s_data and s_data.get("publisher"):
                        p_info = s_data["publisher"]
                        pub_val = p_info.get("name") if isinstance(p_info, dict) else str(p_info)
                        if pub_val:
                            _set_persistent_cache(f"series_pub_{s_id}", pub_val)
                except Exception:
                    pass

            results.append(SearchResultItem(
                external_id=f"metron_series_{s_id}",
                title=e["title"],
                image_url=e["image_url"],
                description=e["description"],
                item_type="comic",
                badge=None,
                creator=pub_val,
                release_date=e["year"],
                popularity=t_score
            ))

        if results:
            _TRENDING_COMICS_CACHE[cache_key] = (now_ts, results)

        return results
