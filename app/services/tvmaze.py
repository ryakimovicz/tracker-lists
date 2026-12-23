import urllib.request
import urllib.parse
import urllib.error
import json
import time
import logging
import threading
from collections import deque
from typing import List, Dict, Optional, Any, Tuple
from sqlalchemy import text
from app.services.base import SearchResultItem
from app.core.sfw_filter import is_safe_media_item
from app.core.config import settings
from app.core.database import engine

logger = logging.getLogger(__name__)

USER_AGENT = settings.USER_AGENT

# In-memory cache for show akas (localized titles): show_id -> (timestamp, list of akas)
_TVMAZE_AKAS_CACHE: Dict[int, tuple[float, List[dict]]] = {}
_TVMAZE_AKAS_TTL = 3600 * 24  # 24 hours

LATAM_COUNTRY_CODES = {
    'AR', 'MX', 'CO', 'CL', 'PE', 'VE', 'EC', 'GT', 'CU', 'BO', 
    'DO', 'HN', 'PY', 'SV', 'NI', 'CR', 'PA', 'UY', 'PR'
}

_TVMAZE_SERIES_CACHE: Dict[str, tuple[float, dict]] = {}
_TVMAZE_EPISODES_CACHE: Dict[str, tuple[float, List[dict]]] = {}
_TVMAZE_CACHE_TTL = 3600 * 12  # 12 hours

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
                    CREATE TABLE IF NOT EXISTS tvmaze_cache (
                        key TEXT PRIMARY KEY,
                        data TEXT NOT NULL,
                        updated_at DOUBLE PRECISION NOT NULL
                    )
                """))
                conn.execute(text("CREATE INDEX IF NOT EXISTS idx_tvmaze_cache_updated ON tvmaze_cache(updated_at)"))
            _DB_CACHE_INITIALIZED = True
            return True
        except Exception as e:
            logger.warning(f"Could not initialize tvmaze_cache table: {e}")
            return False


_ensure_db_cache()


def _get_persistent_cache(key: str, ttl: float, allow_stale: bool = False) -> Optional[Any]:
    if not _ensure_db_cache():
        return None
    now = time.time()
    try:
        with engine.connect() as conn:
            row = conn.execute(
                text("SELECT data, updated_at FROM tvmaze_cache WHERE key = :key"),
                {"key": key}
            ).fetchone()
            if row:
                data_json, updated_at = row[0], float(row[1])
                if allow_stale or (now - updated_at < ttl):
                    return json.loads(data_json)
    except Exception as e:
        logger.debug(f"TVMaze cache get error for key '{key}': {e}")
    return None


def _get_persistent_cache_many(keys: List[str], ttl: float) -> Dict[str, Any]:
    """Batch-load multiple fresh tvmaze_cache keys in one SQL query."""
    if not keys or not _ensure_db_cache():
        return {}
    now = time.time()
    out: Dict[str, Any] = {}
    try:
        placeholders = ", ".join(f":k{i}" for i in range(len(keys)))
        params = {f"k{i}": k for i, k in enumerate(keys)}
        with engine.connect() as conn:
            rows = conn.execute(
                text(f"SELECT key, data, updated_at FROM tvmaze_cache WHERE key IN ({placeholders})"),
                params,
            ).fetchall()
            for k, data_json, updated_at in rows:
                if now - float(updated_at) < ttl:
                    try:
                        out[str(k)] = json.loads(data_json)
                    except Exception:
                        pass
    except Exception as e:
        logger.debug(f"TVMaze batch cache get error: {e}")
    return out


def _set_persistent_cache(key: str, data: Any) -> None:
    if not _ensure_db_cache():
        return
    now = time.time()
    try:
        data_json = json.dumps(data)
        with engine.begin() as conn:
            conn.execute(
                text("""
                    INSERT INTO tvmaze_cache (key, data, updated_at)
                    VALUES (:key, :data, :updated_at)
                    ON CONFLICT (key) DO UPDATE
                    SET data = EXCLUDED.data, updated_at = EXCLUDED.updated_at
                """),
                {"key": key, "data": data_json, "updated_at": now}
            )
    except Exception as e:
        logger.debug(f"TVMaze cache set error for key '{key}': {e}")

def extract_network_or_platform(show_obj: Dict[str, Any]) -> Optional[str]:
    """
    Extract network name or streaming/web channel as broadcast platform.
    Prioritizes broadcast network (HBO, AMC, etc.), falling back to web channel (Netflix, Prime Video, YouTube, etc.).
    """
    if not show_obj or not isinstance(show_obj, dict):
        return None
    net_obj = show_obj.get("network") if isinstance(show_obj.get("network"), dict) else None
    web_obj = show_obj.get("webChannel") if isinstance(show_obj.get("webChannel"), dict) else None

    if net_obj and net_obj.get("name"):
        return net_obj["name"]
    if web_obj and web_obj.get("name"):
        return str(web_obj["name"]).strip()
    return None

import concurrent.futures

class TVMazeService:
    # Rate limiting & sliding window pacing state (TVMaze public limit: 20 req / 10s per IP)
    _rate_limit_lock = threading.Lock()
    _request_timestamps = deque()
    _blocked_until: float = 0.0  # Unix timestamp until which TVMaze calls are paused (circuit breaker)

    @classmethod
    def _handle_429(cls, headers: Any, url: str) -> None:
        """Handle 429 Too Many Requests by activating an immediate global circuit breaker."""
        now = time.time()
        wait_s = 15.0
        try:
            if headers:
                retry_after = headers.get("Retry-After")
                if retry_after:
                    wait_s = float(retry_after) + 1.5
        except Exception:
            pass

        with cls._rate_limit_lock:
            cls._blocked_until = now + wait_s

        logger.error(f"TVMaze 429 rate limit reached for '{url}'. Global circuit breaker active for {wait_s:.1f}s. Halting requests.")

    @classmethod
    def _rate_limit_tvmaze(cls) -> bool:
        """Enforce respectful sliding window pacing (max 18 req / 10s) without ever sleeping inside the lock."""
        sleep_outside_lock = 0.0
        with cls._rate_limit_lock:
            now = time.time()

            # 1. Check circuit breaker / active rate limit (set by real 429)
            if cls._blocked_until > now:
                wait_time = cls._blocked_until - now
                if wait_time <= 1.0:
                    sleep_outside_lock = wait_time
                    now = now + wait_time
                else:
                    logger.info(f"TVMaze circuit breaker holding requests (blocked for {wait_time:.1f}s remaining)")
                    return False

            # 2. Sliding window: clean timestamps older than 10.0 seconds
            while cls._request_timestamps and cls._request_timestamps[0] <= now - 10.0:
                cls._request_timestamps.popleft()

            # 3. Controlled cap: max 18 requests per 10 seconds (TVMaze allows 20)
            if len(cls._request_timestamps) >= 18:
                sleep_needed = 10.0 - (now - cls._request_timestamps[0]) + 0.08
                if sleep_needed > 1.5:
                    # Fast-fail instead of creating a 10s-100s thread lock convoy
                    logger.info(f"TVMaze burst window full (next slot in {sleep_needed:.2f}s); failing fast to prevent queue hang")
                    return False
                if sleep_needed > 0:
                    sleep_outside_lock = max(sleep_outside_lock, sleep_needed)
                    now = time.time() + sleep_outside_lock
                    while cls._request_timestamps and cls._request_timestamps[0] <= now - 10.0:
                        cls._request_timestamps.popleft()

            # 4. Enforce minimum spacing of 0.06 seconds between consecutive requests
            if cls._request_timestamps:
                next_allowed = cls._request_timestamps[-1] + 0.06
                if next_allowed > now:
                    extra = next_allowed - now
                    if sleep_outside_lock + extra > 1.5:
                        return False
                    sleep_outside_lock += extra
                    now = next_allowed

            cls._request_timestamps.append(now)

        if sleep_outside_lock > 0:
            time.sleep(sleep_outside_lock)
        return True

    @classmethod
    def _tvmaze_request(cls, url: str, timeout: int = 5) -> Optional[Any]:
        """Central HTTP request runner with rate limiting, Retry-After header tracking, and 429 backoff."""
        if not cls._rate_limit_tvmaze():
            return None

        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:
                if res.status == 200:
                    return json.loads(res.read().decode('utf-8'))
                elif res.status == 429:
                    cls._handle_429(res.headers, url)
                    return None
        except urllib.error.HTTPError as he:
            if he.code == 429:
                cls._handle_429(he.headers, url)
                return None
            logger.warning(f"TVMaze HTTP {he.code} for '{url}': {he}")
            return None
        except Exception as e:
            logger.warning(f"TVMaze request error for '{url}': {e}")
            return None
        return None

    @classmethod
    def get_rate_limit_status(cls, category: str = "series") -> Optional[dict]:
        """Provides status for search router and frontend warning banner if TVMaze is limited."""
        now = time.time()
        if cls._blocked_until > now:
            return {
                "category": category,
                "reason": "burst_limit",
                "reset_at": cls._blocked_until
            }
        return None

    @classmethod
    def get_show_akas(cls, show_id: int, cache_only: bool = False) -> List[dict]:
        now = time.time()
        if show_id in _TVMAZE_AKAS_CACHE:
            ts, cached_akas = _TVMAZE_AKAS_CACHE[show_id]
            if now - ts < _TVMAZE_AKAS_TTL:
                return cached_akas
        if cache_only:
            return []
        
        url = f"https://api.tvmaze.com/shows/{show_id}/akas"
        data = cls._tvmaze_request(url, timeout=3)
        if data and isinstance(data, list):
            _TVMAZE_AKAS_CACHE[show_id] = (now, data)
            return data
        _TVMAZE_AKAS_CACHE[show_id] = (now, [])
        return []

    @staticmethod
    def get_localized_title(show_id: int, original_name: str, lang: str = 'es', country_code: str = 'AR', cache_only: bool = False) -> str:
        """Always preserve the original series/anime title for consistency across search, modals, and shelves."""
        return original_name

    @classmethod
    def search_shows(cls, query: str, is_anime: Optional[bool] = False, lang: str = 'es', country_code: str = 'AR') -> List[SearchResultItem]:
        if not query:
            return []
        
        encoded_query = urllib.parse.quote(query)
        url = f"https://api.tvmaze.com/search/shows?q={encoded_query}"
        
        results = []
        data = cls._tvmaze_request(url, timeout=5)

        if data:
            valid_shows = []
            for item in data:
                show = item.get("show", {})
                raw_show_name = show.get("name") or "Untitled Show"
                show_summary = show.get("summary") or ""
                if not is_safe_media_item(raw_show_name, show_summary):
                    continue

                genres = show.get("genres", [])
                language = show.get("language", "")
                show_is_anime = ("Anime" in genres or language == "Japanese")
                
                if is_anime is True:
                    if not show_is_anime:
                        continue
                elif is_anime is False:
                    if show_is_anime:
                        continue
                valid_shows.append((show, show_is_anime))

            for show, show_is_anime in valid_shows:
                raw_show_name = show.get("name") or "Untitled Show"
                show_summary = show.get("summary") or ""
                image_data = show.get("image")
                image_url = (image_data.get("original") or image_data.get("medium")) if image_data else None
                premiered = show.get("premiered")
                release_date = premiered[:4] if premiered else None
                externals = show.get("externals", {})
                imdb_id = externals.get("imdb")
                weight = show.get("weight")
                pop_score = float(weight) if weight is not None else None
                show_id_int = show.get("id")

                # Always display the original title (TVMaze search still matches AKAs natively)
                localized_name = raw_show_name

                # Extract network or reputable streaming platform as creator
                net_name = extract_network_or_platform(show)

                results.append(
                    SearchResultItem(
                        external_id=f"tvm_{show.get('id')}",
                        title=localized_name,
                        original_title=raw_show_name if raw_show_name != localized_name else None,
                        image_url=image_url,
                        description=show_summary,
                        item_type="anime" if show_is_anime else "series",
                        creator=net_name,
                        release_date=release_date,
                        imdb_id=imdb_id,
                        status=show.get("status"),
                        popularity=pop_score
                    )
                )

        return results

    @classmethod
    def preload_episodes_cache(cls, series_ids: List[str]) -> None:
        """Warm _TVMAZE_EPISODES_CACHE in 1 SQL query for all requested TVMaze IDs."""
        now = time.time()
        missing_real_ids: List[str] = []
        for sid in series_ids:
            real_id = str(sid).replace('tvm_', '').replace('tvm-', '').strip()
            if not real_id:
                continue
            cached = _TVMAZE_EPISODES_CACHE.get(real_id)
            if cached and (now - cached[0] < _TVMAZE_CACHE_TTL):
                continue
            missing_real_ids.append(real_id)
        if not missing_real_ids:
            return
        keys = [f"episodes_{rid}" for rid in missing_real_ids]
        found = _get_persistent_cache_many(keys, _TVMAZE_CACHE_TTL)
        for rid in missing_real_ids:
            eps = found.get(f"episodes_{rid}")
            if isinstance(eps, list) and len(eps) > 0:
                _TVMAZE_EPISODES_CACHE[rid] = (now, eps)

    @classmethod
    def get_all_episodes(cls, series_id: str) -> List[dict]:
        real_id = str(series_id).replace('tvm_', '').replace('tvm-', '').strip()
        now = time.time()
        if real_id in _TVMAZE_EPISODES_CACHE:
            ts, cached_eps = _TVMAZE_EPISODES_CACHE[real_id]
            if now - ts < _TVMAZE_CACHE_TTL:
                return cached_eps

        db_cached = _get_persistent_cache(f"episodes_{real_id}", _TVMAZE_CACHE_TTL)
        if isinstance(db_cached, list) and len(db_cached) > 0:
            _TVMAZE_EPISODES_CACHE[real_id] = (now, db_cached)
            return db_cached

        url = f"https://api.tvmaze.com/shows/{real_id}/episodes?specials=1"
        data = cls._tvmaze_request(url, timeout=6)
        episodes = []
        if data and isinstance(data, list):
            for ep in data:
                img = ep.get("image") or {}
                ep_type = ep.get("type", "regular")
                is_significant = (ep_type == "significant_special")
                is_extra = (ep_type == "insignificant_special")
                raw_season = ep.get("season")
                
                # For extras (insignificant specials), assign season_number = 0
                # For significant specials, keep their natural broadcast season (or 0 if none)
                if is_extra:
                    season_num = 0
                else:
                    season_num = raw_season if raw_season is not None else 1

                episodes.append({
                    "id": ep.get("id"),
                    "name": ep.get("name"),
                    "episode_number": ep.get("number"),
                    "season_number": season_num,
                    "still_path": img.get("original") if isinstance(img, dict) else None,
                    "overview": ep.get("summary", ""),
                    "air_date": ep.get("airdate"),
                    "airtime": ep.get("airtime"),
                    "airstamp": ep.get("airstamp"),
                    "runtime": ep.get("runtime"),
                    "ep_type": ep_type,
                    "is_significant_special": is_significant,
                    "is_extra": is_extra
                })
            _TVMAZE_EPISODES_CACHE[real_id] = (now, episodes)
            if episodes:
                _set_persistent_cache(f"episodes_{real_id}", episodes)
            return episodes

        # Fallback to stale DB cache if TVMaze failed/rate-limited
        stale = _get_persistent_cache(f"episodes_{real_id}", _TVMAZE_CACHE_TTL, allow_stale=True)
        if isinstance(stale, list) and len(stale) > 0:
            _TVMAZE_EPISODES_CACHE[real_id] = (now - _TVMAZE_CACHE_TTL + 120, stale)
            return stale
        return episodes

    @classmethod
    def get_series_detail(cls, series_id: str, lang: str = 'es', country_code: str = 'AR') -> Optional[dict]:
        real_id = str(series_id).replace('tvm_', '').replace('tvm-', '')
        cache_key = f"{real_id}_{lang}_{country_code}"
        now = time.time()
        if cache_key in _TVMAZE_SERIES_CACHE:
            ts, cached_detail = _TVMAZE_SERIES_CACHE[cache_key]
            if now - ts < _TVMAZE_CACHE_TTL:
                return cached_detail

        url = f"https://api.tvmaze.com/shows/{real_id}?embed=seasons"
        data = cls._tvmaze_request(url, timeout=5)
        if data and isinstance(data, dict):
            seasons = []
            # Fetch episodes first to know the real episode count per season (uses cache)
            all_eps = cls.get_all_episodes(series_id)
            eps_per_season = {}
            extras_count = 0
            for ep in all_eps:
                if ep.get("is_extra") or ep.get("season_number") == 0:
                    extras_count += 1
                else:
                    s_num = ep.get("season_number")
                    if s_num is not None and s_num > 0:
                        eps_per_season[s_num] = eps_per_season.get(s_num, 0) + 1

            embedded = data.get("_embedded") if isinstance(data.get("_embedded"), dict) else {}
            seasons_data = embedded.get("seasons") if isinstance(embedded.get("seasons"), list) else None
            if seasons_data is None:
                seasons_data = cls._tvmaze_request(f"https://api.tvmaze.com/shows/{real_id}/seasons", timeout=5)
            if seasons_data and isinstance(seasons_data, list):
                for s in seasons_data:
                    num = s.get("number")
                    if num is not None and num > 0:
                        real_count = eps_per_season.get(num, 0)
                        order_count = s.get("episodeOrder")
                        # Only include seasons that have episodes or a defined episode order
                        if real_count > 0 or order_count is not None:
                            seasons.append({
                                "id": s.get("id"),
                                "season_number": num,
                                "episode_count": real_count if real_count > 0 else (order_count or 1)
                            })
            
            if not seasons and eps_per_season:
                for num, count in sorted(eps_per_season.items()):
                    seasons.append({
                        "id": num,
                        "season_number": num,
                        "episode_count": count
                    })

            # If there are insignificant specials / extras, append the Extras season (season_number: 0) at the end
            if extras_count > 0:
                seasons.append({
                    "id": "extras",
                    "season_number": 0,
                    "is_extras": True,
                    "episode_count": extras_count
                })
            
            raw_name = data.get("name")
            show_int_id = int(real_id) if real_id.isdigit() else 0
            localized_series_name = cls.get_localized_title(show_int_id, raw_name, lang, country_code) if show_int_id else raw_name

            result = {
                "id": series_id,
                "name": localized_series_name,
                "status": data.get("status"),
                "number_of_seasons": len(seasons),
                "seasons": seasons,
                "overview": data.get("summary", ""),
                "first_air_date": data.get("premiered"),
                "image_url": data.get("image", {}).get("original") if data.get("image") else None
            }
            _TVMAZE_SERIES_CACHE[cache_key] = (now, result)
            return result
        return None

    @classmethod
    def get_season_episodes(cls, series_id: str, season_number: int) -> List[dict]:
        all_eps = cls.get_all_episodes(series_id)
        return [ep for ep in all_eps if ep.get("season_number") == season_number]

    @classmethod
    def get_episode_detail(cls, series_id: str, season_number: int, episode_number: int) -> Optional[dict]:
        real_id = series_id.replace('tvm_', '') if str(series_id).startswith('tvm_') else series_id
        url = f"https://api.tvmaze.com/shows/{real_id}/episodebynumber?season={season_number}&number={episode_number}"
        data = cls._tvmaze_request(url, timeout=5)
        if data and isinstance(data, dict):
            img = data.get("image") or {}
            return {
                "id": data.get("id"),
                "name": data.get("name"),
                "episode_number": data.get("number"),
                "season_number": data.get("season"),
                "still_path": img.get("original") if isinstance(img, dict) else None,
                "overview": data.get("summary", ""),
                "air_date": data.get("airdate"),
                "runtime": data.get("runtime"),
            }
        return None


    _schedule_cache = {}

    @classmethod
    def get_new_shows(cls) -> List[SearchResultItem]:
        import json, urllib.request, datetime, time
        import concurrent.futures
        
        cache_key = "tvmaze_new_shows_v3"
        now_ts = time.time()
        if cache_key in TVMazeService._schedule_cache:
            ts, data = TVMazeService._schedule_cache[cache_key]
            if now_ts - ts < 1800: # 30 min cache
                return data

        today = datetime.date.today()
        dates = [(today - datetime.timedelta(days=i)).strftime("%Y-%m-%d") for i in range(5)]
        
        urls = []
        for d in dates:
            urls.append(f"https://api.tvmaze.com/schedule/web?date={d}")
            urls.append(f"https://api.tvmaze.com/schedule?date={d}&country=US")

        def fetch_url(u):
            data = cls._tvmaze_request(u, timeout=4)
            return data if isinstance(data, list) else []

        all_episodes = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
            for items in executor.map(fetch_url, urls):
                all_episodes.extend(items)

        shows_map = {}
        for ep in all_episodes:
            show = ep.get("show") or ep.get("_embedded", {}).get("show")
            if not show or not show.get("id"):
                continue

            # Exclude anime from general series list
            genres = show.get("genres", [])
            lang = show.get("language")
            show_type = show.get("type")
            is_anime = ("Anime" in genres) or (lang == "Japanese" and show_type == "Animation")
            if is_anime:
                continue

            show_id = show.get("id")
            airdate = ep.get("airdate")
            season = ep.get("season")
            number = ep.get("number")
            if not airdate:
                continue

            ep_info = {
                "airdate": airdate,
                "season": season,
                "number": number
            }

            if show_id not in shows_map:
                shows_map[show_id] = {
                    "show": show,
                    "latest_ep": ep_info
                }
            else:
                cur = shows_map[show_id]["latest_ep"]
                if (airdate, season or 0, number or 0) > (cur["airdate"], cur["season"] or 0, cur["number"] or 0):
                    shows_map[show_id]["latest_ep"] = ep_info

        sorted_shows = sorted(
            shows_map.values(),
            key=lambda x: (x["latest_ep"]["airdate"], x["show"].get("weight", 0)),
            reverse=True
        )

        results = []
        for item in sorted_shows:
            show = item["show"]
            lep = item["latest_ep"]
            image_data = show.get("image")
            image_url = image_data.get("original") or image_data.get("medium") if image_data else None
            net_name = extract_network_or_platform(show)

            results.append(SearchResultItem(
                external_id=f"tvm_{show.get('id')}",
                title=show.get("name"),
                image_url=image_url,
                description=show.get("summary", ""),
                item_type="series",
                creator=net_name,
                release_date=lep["airdate"],
                latest_season=lep.get("season"),
                latest_episode=lep.get("number"),
                popularity=show.get("weight", 0)
            ))

        TVMazeService._schedule_cache[cache_key] = (now_ts, results)
        return results

    @classmethod
    def get_new_anime(cls) -> List[SearchResultItem]:
        import json, urllib.request, datetime, time
        import concurrent.futures

        cache_key = "tvmaze_new_anime_v3"
        now_ts = time.time()
        if cache_key in TVMazeService._schedule_cache:
            ts, data = TVMazeService._schedule_cache[cache_key]
            if now_ts - ts < 1800: # 30 min cache
                return data

        today = datetime.date.today()
        # Look back up to 7 days to capture ongoing anime across broadcast week
        dates = [(today - datetime.timedelta(days=i)).strftime("%Y-%m-%d") for i in range(7)]
        
        urls = []
        for d in dates:
            urls.append(f"https://api.tvmaze.com/schedule?date={d}&country=JP")

        def fetch_url(u):
            data = cls._tvmaze_request(u, timeout=4)
            return data if isinstance(data, list) else []

        all_episodes = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
            for items in executor.map(fetch_url, urls):
                all_episodes.extend(items)

        anime_map = {}
        for ep in all_episodes:
            show = ep.get("show") or ep.get("_embedded", {}).get("show")
            if not show or not show.get("id"):
                continue

            genres = show.get("genres", [])
            lang = show.get("language")
            show_type = show.get("type")
            is_anime = ("Anime" in genres) or (lang == "Japanese" and show_type == "Animation")
            if not is_anime:
                continue

            show_id = show.get("id")
            airdate = ep.get("airdate")
            season = ep.get("season")
            number = ep.get("number")
            if not airdate:
                continue

            ep_info = {
                "airdate": airdate,
                "season": season,
                "number": number
            }

            if show_id not in anime_map:
                anime_map[show_id] = {
                    "show": show,
                    "latest_ep": ep_info
                }
            else:
                cur = anime_map[show_id]["latest_ep"]
                if (airdate, season or 0, number or 0) > (cur["airdate"], cur["season"] or 0, cur["number"] or 0):
                    anime_map[show_id]["latest_ep"] = ep_info

        sorted_anime = sorted(
            anime_map.values(),
            key=lambda x: (x["latest_ep"]["airdate"], x["show"].get("weight", 0)),
            reverse=True
        )

        results = []
        for item in sorted_anime:
            show = item["show"]
            lep = item["latest_ep"]
            image_data = show.get("image")
            image_url = image_data.get("original") or image_data.get("medium") if image_data else None
            net_name = extract_network_or_platform(show)

            results.append(SearchResultItem(
                external_id=f"tvm_{show.get('id')}",
                title=show.get("name"),
                image_url=image_url,
                description=show.get("summary", ""),
                item_type="anime",
                creator=net_name,
                release_date=lep["airdate"],
                latest_season=lep.get("season"),
                latest_episode=lep.get("number"),
                popularity=show.get("weight", 0)
            ))

        # Guarantee at least 40 anime by completing with recent broadcasts from AniList
        if len(results) < 40:
            try:
                from app.services.anilist import AnilistService
                anilist_anime = AnilistService.get_new_anime()
                existing_titles = {r.title.lower().strip() for r in results}
                for a in anilist_anime:
                    norm = a.title.lower().strip()
                    if norm not in existing_titles:
                        existing_titles.add(norm)
                        results.append(a)
                    if len(results) >= 40:
                        break
            except Exception as e:
                print(f"Notice completing anime with AniList: {e}")

        # Sort combined results by release date descending, then popularity descending within each day
        results.sort(key=lambda x: (str(x.release_date or ""), float(x.popularity or 0)), reverse=True)

        TVMazeService._schedule_cache[cache_key] = (now_ts, results)
        return results

    @classmethod
    def get_trending_series(cls) -> List[SearchResultItem]:
        cache_key = "tvmaze_trending_series_trakt_v6"
        now_ts = time.time()
        if cache_key in TVMazeService._schedule_cache:
            ts, data = TVMazeService._schedule_cache[cache_key]
            if now_ts - ts < 14400:  # 4 hours
                return data

        import json, urllib.request, re, concurrent.futures
        from datetime import datetime, timedelta
        from app.core.config import settings

        results: List[SearchResultItem] = []
        seen_ids = set()
        seen_titles = set()

        # 0. Primary source: Trakt global trending TV shows resolved to TVMaze IDs
        try:
            trakt_client_id = getattr(settings, "TRAKT_CLIENT_ID", None)
            if trakt_client_id:
                trakt_url = "https://api.trakt.tv/shows/trending?extended=full&limit=28"
                req = urllib.request.Request(
                    trakt_url,
                    headers={
                        "Content-Type": "application/json",
                        "trakt-api-version": "2",
                        "trakt-api-key": trakt_client_id,
                        "User-Agent": USER_AGENT,
                    },
                )
                trakt_shows = []
                with urllib.request.urlopen(req, timeout=8) as resp:
                    if resp.status == 200:
                        raw_list = json.loads(resp.read().decode())
                        if isinstance(raw_list, list):
                            for entry in raw_list:
                                sh = entry.get("show") if isinstance(entry, dict) else None
                                if not sh or not sh.get("title"):
                                    continue
                                genres_lower = {str(g).lower() for g in (sh.get("genres") or [])}
                                country_lower = str(sh.get("country") or "").lower()
                                if "anime" in genres_lower or (country_lower == "jp" and "animation" in genres_lower):
                                    continue
                                trakt_shows.append((sh, int(entry.get("watchers") or 0)))

                def _tvmaze_get_patient(url_t: str, timeout_t: int = 5):
                    """Wait briefly if TVMaze burst limiter is active so trending never truncates to 2 items."""
                    for _ in range(2):
                        now_w = time.time()
                        if cls._blocked_until > now_w:
                            wait_s = min(cls._blocked_until - now_w + 0.3, 12.0)
                            if wait_s > 0:
                                time.sleep(wait_s)
                        res_t = cls._tvmaze_request(url_t, timeout=timeout_t)
                        if res_t is not None:
                            return res_t
                        if cls._blocked_until <= time.time():
                            return None
                    return None

                for sh, watchers in trakt_shows[:26]:
                    if len(results) >= 20:
                        break
                    ids = sh.get("ids") or {}
                    imdb_id = ids.get("imdb")
                    tvdb_id = ids.get("tvdb")
                    tvm_show = None
                    if imdb_id:
                        tvm_show = _tvmaze_get_patient(f"https://api.tvmaze.com/lookup/shows?imdb={imdb_id}", timeout_t=5)
                    if not tvm_show and tvdb_id:
                        tvm_show = _tvmaze_get_patient(f"https://api.tvmaze.com/lookup/shows?tvdb={tvdb_id}", timeout_t=5)
                    item = None
                    if tvm_show and isinstance(tvm_show, dict) and tvm_show.get("id"):
                        img = tvm_show.get("image") or {}
                        img_url = img.get("original") or img.get("medium")
                        if img_url:
                            net_name = extract_network_or_platform(tvm_show)
                            item = SearchResultItem(
                                external_id=f"tvm_{tvm_show.get('id')}",
                                title=tvm_show.get("name") or sh.get("title"),
                                image_url=img_url,
                                description=tvm_show.get("summary") or sh.get("overview") or "",
                                item_type="series",
                                creator=net_name,
                                release_date=tvm_show.get("premiered") or (f"{sh.get('year')}-01-01" if sh.get("year") else None),
                                popularity=float(watchers or tvm_show.get("weight") or 0),
                            )
                    if not item:
                        try:
                            found = TVMazeService.search_shows(sh.get("title"))
                            if found and found[0].image_url:
                                found[0].popularity = float(watchers or found[0].popularity or 0)
                                item = found[0]
                        except Exception:
                            pass
                    if item and item.image_url and item.title:
                        norm = item.title.lower().strip()
                        if item.external_id not in seen_ids and norm not in seen_titles:
                            seen_ids.add(item.external_id)
                            seen_titles.add(norm)
                            results.append(item)
                    time.sleep(0.18)
        except Exception as e:
            print(f"Error fetching trending series via Trakt/TVMaze: {e}")

        # 1. Secondary source: Wikipedia top articles if Trakt yielded fewer than 20
        if len(results) < 20:
            try:
                articles = []
                for days_ago in [1, 2, 3]:
                    dt = datetime.utcnow() - timedelta(days=days_ago)
                    ymd = dt.strftime("%Y/%m/%d")
                    top_url = f"https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/{ymd}"
                    try:
                        req = urllib.request.Request(top_url, headers={"User-Agent": USER_AGENT})
                        with urllib.request.urlopen(req, timeout=7) as resp:
                            if resp.status == 200:
                                data = json.loads(resp.read().decode())
                                items = data.get("items", [{}])[0].get("articles", [])
                                if items:
                                    articles = items
                                    break
                    except Exception:
                        continue

                series_titles = []
                for a in articles:
                    art = a.get("article", "")
                    if (re.search(r'_\((?:\d{4}_)?TV_series\)$', art, re.IGNORECASE) or 
                        re.search(r'_\([^\)]*television_series[^\)]*\)$', art, re.IGNORECASE) or
                        re.search(r'_\([^\)]*miniseries[^\)]*\)$', art, re.IGNORECASE) or
                        re.search(r'_\(season_\d+\)$', art, re.IGNORECASE)):
                        clean = re.sub(r'_\([^\)]+\)', '', art)
                        clean = re.sub(r'_season_\d+', '', clean, flags=re.IGNORECASE)
                        clean = clean.replace('_', ' ').strip()
                        if clean and clean not in series_titles and not art.startswith("List_of_"):
                            series_titles.append(clean)

                if series_titles:
                    def fetch_tvm_show(title_query: str):
                        try:
                            shows = TVMazeService.search_shows(title_query)
                            if shows and shows[0].image_url:
                                return shows[0]
                        except Exception:
                            pass
                        return None

                    # Keep max_workers low (2) to respect TVMaze public rate limit (max 20 req/10s)
                    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
                        matched_shows = list(ex.map(fetch_tvm_show, series_titles[:15]))

                    for show in matched_shows:
                        if show and show.image_url and show.title:
                            norm = show.title.lower().strip()
                            if show.external_id not in seen_ids and norm not in seen_titles:
                                seen_ids.add(show.external_id)
                                seen_titles.add(norm)
                                results.append(show)
                            if len(results) >= 20:
                                break
            except Exception as e:
                print(f"Error fetching trending series via Wikipedia/TVMaze: {e}")

        # 2. Resilient fallback: if Wikipedia yielded fewer than 20, supplement with active running shows from schedule
        if len(results) < 20:
            try:
                today = datetime.utcnow().date()
                schedule_shows: List[dict] = []
                for days_back in [0, 1, 2, 3]:
                    d_str = (today - timedelta(days=days_back)).strftime("%Y-%m-%d")
                    for sched_url in [
                        f"https://api.tvmaze.com/schedule/web?date={d_str}",
                        f"https://api.tvmaze.com/schedule?date={d_str}&country=US"
                    ]:
                        s_data = cls._tvmaze_request(sched_url, timeout=3.5)
                        if s_data and isinstance(s_data, list):
                            for ep in s_data:
                                sh = ep.get("show") or ep.get("_embedded", {}).get("show")
                                if sh and sh.get("id") and sh.get("type") != "Animation":
                                    schedule_shows.append(sh)
                    if len(schedule_shows) >= 30:
                        break

                if schedule_shows:
                    sorted_sched = sorted(schedule_shows, key=lambda x: x.get("weight", 0), reverse=True)
                    for sh in sorted_sched:
                        ext_id = f"tvm_{sh.get('id')}"
                        norm = (sh.get("name") or "").lower().strip()
                        img = sh.get("image") or {}
                        img_url = img.get("original") or img.get("medium")
                        net_name = extract_network_or_platform(sh)
                        if ext_id not in seen_ids and norm not in seen_titles and img_url:
                            seen_ids.add(ext_id)
                            seen_titles.add(norm)
                            results.append(SearchResultItem(
                                external_id=ext_id,
                                title=sh.get("name"),
                                image_url=img_url,
                                description=sh.get("summary", ""),
                                item_type="series",
                                creator=net_name,
                                release_date=sh.get("premiered"),
                                popularity=sh.get("weight", 0)
                            ))
                        if len(results) >= 20:
                            break
            except Exception as e:
                print(f"Error in TVMaze schedule fallback: {e}")

        # 3. Final completion fallback from catalog if still < 20
        if len(results) < 20:
            try:
                url = "https://api.tvmaze.com/shows"
                data = cls._tvmaze_request(url, timeout=5)
                if data and isinstance(data, list):
                    series_list = []
                    for show in data:
                        network = show.get("network") if isinstance(show.get("network"), dict) else {}
                        web_channel = show.get("webChannel") if isinstance(show.get("webChannel"), dict) else {}
                        net_country = (network.get("country") or {}).get("code") if isinstance(network.get("country"), dict) else None
                        web_country = (web_channel.get("country") or {}).get("code") if isinstance(web_channel.get("country"), dict) else None
                        country_code = net_country or web_country
                        genres = show.get("genres") or []
                        is_anime = (country_code == "JP" and show.get("type") == "Animation") or "Anime" in genres
                        if not is_anime:
                            series_list.append(show)

                    sorted_shows = sorted(series_list, key=lambda x: (x.get("weight", 0), (x.get("rating") or {}).get("average") or 0), reverse=True)
                    for show in sorted_shows:
                        image_data = show.get("image")
                        image_url = image_data.get("original") or image_data.get("medium") if image_data else None
                        ext_id = f"tvm_{show.get('id')}"
                        norm = (show.get("name") or "").lower().strip()
                        net_name = extract_network_or_platform(show)
                        if ext_id not in seen_ids and norm not in seen_titles and image_url:
                            seen_ids.add(ext_id)
                            seen_titles.add(norm)
                            results.append(SearchResultItem(
                                external_id=ext_id,
                                title=show.get("name"),
                                image_url=image_url,
                                description=show.get("summary", ""),
                                item_type="series",
                                creator=net_name,
                                release_date=show.get("premiered"),
                                popularity=show.get("weight", 0)
                            ))
                        if len(results) >= 20:
                            break
            except Exception as e:
                print(f"Error in TVMaze fallback trending series: {e}")

        if len(results) >= 12:
            TVMazeService._schedule_cache[cache_key] = (now_ts, results)
        return results

    @classmethod
    def get_trending_anime(cls) -> List[SearchResultItem]:
        cache_key = "tvmaze_trending_anime_trakt_v6"
        now_ts = time.time()
        if cache_key in TVMazeService._schedule_cache:
            ts, data = TVMazeService._schedule_cache[cache_key]
            if now_ts - ts < 14400:  # 4 hours
                return data

        import json, urllib.request
        from datetime import datetime, timedelta
        from app.core.config import settings

        results: List[SearchResultItem] = []
        seen_ids = set()
        seen_titles = set()

        def _tvmaze_get_patient(url_t: str, timeout_t: int = 5):
            """Wait briefly if TVMaze burst limiter is active so trending never truncates."""
            for _ in range(2):
                now_w = time.time()
                if cls._blocked_until > now_w:
                    wait_s = min(cls._blocked_until - now_w + 0.3, 12.0)
                    if wait_s > 0:
                        time.sleep(wait_s)
                res_t = cls._tvmaze_request(url_t, timeout=timeout_t)
                if res_t is not None:
                    return res_t
                if cls._blocked_until <= time.time():
                    return None
            return None

        # 1. Primary source: Trakt global trending anime resolved to TVMaze parent shows (tvm_...)
        # Using TVMaze parent shows guarantees proper multi-season grouping (e.g. One Piece / Fuji TV)
        # instead of AniList's per-season split entries ("Season 2", "3rd Season", flat 1000+ ep lists).
        try:
            trakt_client_id = getattr(settings, "TRAKT_CLIENT_ID", None)
            if trakt_client_id:
                trakt_url = "https://api.trakt.tv/shows/trending?genres=anime&extended=full&limit=32"
                req = urllib.request.Request(
                    trakt_url,
                    headers={
                        "Content-Type": "application/json",
                        "trakt-api-version": "2",
                        "trakt-api-key": trakt_client_id,
                        "User-Agent": USER_AGENT,
                    },
                )
                trakt_shows = []
                with urllib.request.urlopen(req, timeout=8) as resp:
                    if resp.status == 200:
                        raw_list = json.loads(resp.read().decode())
                        if isinstance(raw_list, list):
                            for entry in raw_list:
                                sh = entry.get("show") if isinstance(entry, dict) else None
                                if not sh or not sh.get("title"):
                                    continue
                                trakt_shows.append((sh, int(entry.get("watchers") or 0)))

                for sh, watchers in trakt_shows[:30]:
                    if len(results) >= 20:
                        break
                    ids = sh.get("ids") or {}
                    imdb_id = ids.get("imdb")
                    tvdb_id = ids.get("tvdb")
                    tvm_show = None
                    if imdb_id:
                        tvm_show = _tvmaze_get_patient(f"https://api.tvmaze.com/lookup/shows?imdb={imdb_id}", timeout_t=5)
                    if not tvm_show and tvdb_id:
                        tvm_show = _tvmaze_get_patient(f"https://api.tvmaze.com/lookup/shows?tvdb={tvdb_id}", timeout_t=5)

                    item = None
                    if tvm_show and isinstance(tvm_show, dict) and tvm_show.get("id"):
                        genres = tvm_show.get("genres") or []
                        show_type = tvm_show.get("type")
                        is_anim = (show_type == "Animation") or ("Anime" in genres)
                        if is_anim:
                            img = tvm_show.get("image") or {}
                            img_url = img.get("original") or img.get("medium")
                            if img_url:
                                net_name = extract_network_or_platform(tvm_show)
                                item = SearchResultItem(
                                    external_id=f"tvm_{tvm_show.get('id')}",
                                    title=tvm_show.get("name") or sh.get("title"),
                                    image_url=img_url,
                                    description=tvm_show.get("summary") or sh.get("overview") or "",
                                    item_type="anime",
                                    creator=net_name,
                                    release_date=tvm_show.get("premiered") or (f"{sh.get('year')}-01-01" if sh.get("year") else None),
                                    popularity=float(watchers or tvm_show.get("weight") or 0),
                                )
                    if not item:
                        try:
                            found = TVMazeService.search_shows(sh.get("title"), is_anime=True)
                            if found and found[0].image_url:
                                found[0].item_type = "anime"
                                found[0].popularity = float(watchers or found[0].popularity or 0)
                                item = found[0]
                        except Exception:
                            pass

                    if item and item.image_url and item.title:
                        norm = item.title.lower().strip()
                        if item.external_id not in seen_ids and norm not in seen_titles:
                            seen_ids.add(item.external_id)
                            seen_titles.add(norm)
                            results.append(item)
                    time.sleep(0.18)
        except Exception as e:
            print(f"Error fetching trending anime via Trakt/TVMaze: {e}")

        # 2. Secondary fallback: active JP anime from TVMaze schedule if < 20
        if len(results) < 20:
            try:
                today = datetime.utcnow().date()
                sched_shows: List[dict] = []
                for days_back in [0, 1, 2, 3, 4]:
                    d_str = (today - timedelta(days=days_back)).strftime("%Y-%m-%d")
                    s_data = _tvmaze_get_patient(f"https://api.tvmaze.com/schedule?date={d_str}&country=JP", timeout_t=4)
                    if s_data and isinstance(s_data, list):
                        for ep in s_data:
                            sh = ep.get("show") or ep.get("_embedded", {}).get("show")
                            if not sh or not sh.get("id"):
                                continue
                            genres = sh.get("genres") or []
                            if ("Anime" in genres) or (sh.get("language") == "Japanese" and sh.get("type") == "Animation"):
                                sched_shows.append(sh)
                    if len(sched_shows) >= 30:
                        break

                sched_shows.sort(key=lambda s: (s.get("weight", 0), (s.get("rating") or {}).get("average") or 0), reverse=True)
                for show in sched_shows:
                    sid = f"tvm_{show.get('id')}"
                    norm = (show.get("name") or "").lower().strip()
                    image_data = show.get("image") or {}
                    image_url = image_data.get("original") or image_data.get("medium")
                    if image_url and sid not in seen_ids and norm not in seen_titles:
                        seen_ids.add(sid)
                        seen_titles.add(norm)
                        results.append(SearchResultItem(
                            external_id=sid,
                            title=show.get("name"),
                            image_url=image_url,
                            description=show.get("summary", ""),
                            item_type="anime",
                            creator=extract_network_or_platform(show),
                            release_date=show.get("premiered"),
                            popularity=show.get("weight", 0)
                        ))
                    if len(results) >= 20:
                        break
            except Exception as e:
                print(f"Error in TVMaze JP schedule fallback anime: {e}")

        # 3. Final fallback: TVMaze catalog anime
        if len(results) < 20:
            try:
                url_fb = "https://api.tvmaze.com/shows"
                fb_shows = _tvmaze_get_patient(url_fb, timeout_t=5)
                if fb_shows and isinstance(fb_shows, list):
                    fb_shows.sort(key=lambda s: (s.get("weight", 0), (s.get("rating") or {}).get("average") or 0), reverse=True)
                    for show in fb_shows:
                        network = show.get("network") if isinstance(show.get("network"), dict) else {}
                        web_channel = show.get("webChannel") if isinstance(show.get("webChannel"), dict) else {}
                        net_country = (network.get("country") or {}).get("code") if isinstance(network.get("country"), dict) else None
                        web_country = (web_channel.get("country") or {}).get("code") if isinstance(web_channel.get("country"), dict) else None
                        country_code = net_country or web_country
                        genres = show.get("genres") or []
                        is_anime = (country_code == "JP" and show.get("type") == "Animation") or "Anime" in genres
                        if is_anime:
                            sid = f"tvm_{show.get('id')}"
                            norm = (show.get("name") or "").lower().strip()
                            image_data = show.get("image")
                            image_url = image_data.get("original") or image_data.get("medium") if image_data else None
                            if image_url and sid not in seen_ids and norm not in seen_titles:
                                seen_ids.add(sid)
                                seen_titles.add(norm)
                                results.append(SearchResultItem(
                                    external_id=sid,
                                    title=show.get("name"),
                                    image_url=image_url,
                                    description=show.get("summary", ""),
                                    item_type="anime",
                                    creator=extract_network_or_platform(show),
                                    release_date=show.get("premiered"),
                                    popularity=show.get("weight", 0)
                                ))
                            if len(results) >= 20:
                                break
            except Exception as e:
                print(f"Error in TVMaze fallback anime: {e}")

        if len(results) >= 12:
            TVMazeService._schedule_cache[cache_key] = (now_ts, results)
        return results

    @classmethod
    def _get_upcoming_from_trakt_calendar(cls, is_anime: bool) -> List[SearchResultItem]:
        import json, urllib.request
        from datetime import datetime, timedelta
        from app.core.config import settings

        today = datetime.utcnow().date()
        start_date = (today + timedelta(days=1)).isoformat()
        end_date = (today + timedelta(days=30)).isoformat()

        cache_key = f"tvmaze_upcoming_{'anime' if is_anime else 'series'}_v1_{start_date}_{end_date}"
        now_ts = time.time()
        if cache_key in TVMazeService._schedule_cache:
            ts, data = TVMazeService._schedule_cache[cache_key]
            if now_ts - ts < 14400:
                return data

        trakt_client_id = getattr(settings, "TRAKT_CLIENT_ID", None)
        if not trakt_client_id:
            return []

        genre_qs = "genres=anime&" if is_anime else ""
        cal_url = f"https://api.trakt.tv/calendars/all/shows/premieres/{start_date}/30?{genre_qs}extended=full"
        entries: List[dict] = []
        try:
            req = urllib.request.Request(
                cal_url,
                headers={
                    "Content-Type": "application/json",
                    "trakt-api-version": "2",
                    "trakt-api-key": trakt_client_id,
                    "User-Agent": USER_AGENT,
                },
            )
            with urllib.request.urlopen(req, timeout=10) as resp:
                if resp.status == 200:
                    raw = json.loads(resp.read().decode())
                    if isinstance(raw, list):
                        entries = raw
        except Exception as e:
            print(f"Error fetching Trakt upcoming {'anime' if is_anime else 'series'}: {e}")
            return []

        # Deduplicate by Trakt show ID keeping the earliest premiere in the 30-day window
        dedup_shows: Dict[str, dict] = {}
        for entry in entries:
            sh = entry.get("show") if isinstance(entry, dict) else None
            ep = entry.get("episode") if isinstance(entry, dict) else None
            if not sh or not sh.get("title"):
                continue
            rel_date = str(entry.get("first_aired") or "")[:10]
            if not rel_date or rel_date < start_date or rel_date > end_date:
                continue

            genres_lower = {str(g).lower() for g in (sh.get("genres") or [])}
            country_lower = str(sh.get("country") or "").lower()
            sh_is_anime = ("anime" in genres_lower) or (country_lower == "jp" and "animation" in genres_lower)
            if is_anime and not sh_is_anime:
                continue
            if not is_anime and sh_is_anime:
                continue

            ids = sh.get("ids") or {}
            trakt_key = str(ids.get("trakt") or sh.get("title").lower().strip())
            votes = int(sh.get("votes") or 0)
            rating = float(sh.get("rating") or 0.0)
            pop_val = float(votes) + rating * 2.0

            existing = dedup_shows.get(trakt_key)
            if not existing or rel_date < existing["rel_date"]:
                dedup_shows[trakt_key] = {
                    "show": sh,
                    "ep": ep or {},
                    "rel_date": rel_date,
                    "pop": pop_val,
                }

        # Sort by soonest date first, then highest popularity/importance
        ordered_candidates = sorted(
            dedup_shows.values(),
            key=lambda x: (x["rel_date"], -x["pop"]),
        )

        def _tvmaze_get_patient(url_t: str, timeout_t: int = 5):
            for _ in range(2):
                now_w = time.time()
                if cls._blocked_until > now_w:
                    wait_s = min(cls._blocked_until - now_w + 0.3, 12.0)
                    if wait_s > 0:
                        time.sleep(wait_s)
                res_t = cls._tvmaze_request(url_t, timeout=timeout_t)
                if res_t is not None:
                    return res_t
                if cls._blocked_until <= time.time():
                    return None
            return None

        results: List[SearchResultItem] = []
        seen_ids = set()
        seen_titles = set()

        for cand in ordered_candidates:
            sh = cand["show"]
            ep = cand["ep"]
            rel_date = cand["rel_date"]
            pop_val = cand["pop"]
            ids = sh.get("ids") or {}
            imdb_id = ids.get("imdb")
            tvdb_id = ids.get("tvdb")

            tvm_show = None
            if imdb_id:
                tvm_show = _tvmaze_get_patient(f"https://api.tvmaze.com/lookup/shows?imdb={imdb_id}", timeout_t=5)
            if not tvm_show and tvdb_id:
                tvm_show = _tvmaze_get_patient(f"https://api.tvmaze.com/lookup/shows?tvdb={tvdb_id}", timeout_t=5)

            item = None
            if tvm_show and isinstance(tvm_show, dict) and tvm_show.get("id"):
                img = tvm_show.get("image") or {}
                img_url = img.get("original") or img.get("medium")
                if img_url:
                    net_name = extract_network_or_platform(tvm_show)
                    item = SearchResultItem(
                        external_id=f"tvm_{tvm_show.get('id')}",
                        title=tvm_show.get("name") or sh.get("title"),
                        image_url=img_url,
                        description=tvm_show.get("summary") or sh.get("overview") or "",
                        item_type="anime" if is_anime else "series",
                        creator=net_name,
                        release_date=rel_date,
                        latest_season=ep.get("season"),
                        latest_episode=ep.get("number"),
                        popularity=float(pop_val or tvm_show.get("weight") or 0),
                        status="Upcoming",
                        badge="upcoming",
                    )

            if item and item.image_url and item.title:
                norm = item.title.lower().strip()
                if item.external_id not in seen_ids and norm not in seen_titles:
                    seen_ids.add(item.external_id)
                    seen_titles.add(norm)
                    results.append(item)

            time.sleep(0.12)

        results.sort(key=lambda x: (str(x.release_date or "9999-99-99"), -float(x.popularity or 0)))
        if results:
            TVMazeService._schedule_cache[cache_key] = (now_ts, results)
        return results

    @classmethod
    def get_upcoming_series(cls) -> List[SearchResultItem]:
        return cls._get_upcoming_from_trakt_calendar(is_anime=False)

    @classmethod
    def get_upcoming_anime(cls) -> List[SearchResultItem]:
        return cls._get_upcoming_from_trakt_calendar(is_anime=True)


