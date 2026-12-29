import csv
import gzip
import io
import json
import re
import zipfile
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field, asdict
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple


VALID_ITEM_TYPES = {"movie", "series", "anime", "book", "comic", "manga", "game"}


@dataclass
class NormalizedImportItem:
    title: str
    item_type: str  # movie | series | anime | book | comic | manga | game
    status: str     # validated Pathd UserLibraryStatusEnum value
    year: Optional[int] = None
    creator: Optional[str] = None
    imdb_id: Optional[str] = None
    tvdb_id: Optional[str] = None
    mal_id: Optional[int] = None
    anilist_id: Optional[int] = None
    isbn: Optional[str] = None
    rating: Optional[float] = None  # 0.5 - 5.0
    review_text: Optional[str] = None
    completed_at: Optional[str] = None
    consumption_dates: List[str] = field(default_factory=list)
    rewatch_count: int = 0
    pages_read: Optional[int] = None
    total_pages: Optional[int] = None
    is_hundred_percent: bool = False
    watched_episodes: List[Dict[str, Any]] = field(default_factory=list)
    episodes_watched_count: Optional[int] = None
    watched_issues: List[str] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


def _clean_str(val: Any) -> str:
    if val is None:
        return ""
    return str(val).strip()


def _parse_int(val: Any) -> Optional[int]:
    s = _clean_str(val)
    if not s:
        return None
    m = re.search(r"-?\d+", s.replace(",", ""))
    if not m:
        return None
    try:
        return int(m.group(0))
    except Exception:
        return None


def _parse_year(val: Any) -> Optional[int]:
    s = _clean_str(val)
    if not s:
        return None
    m = re.search(r"\b(19\d\d|20\d\d)\b", s)
    return int(m.group(1)) if m else None


def _normalize_rating(val: Any, max_scale: float = 5.0) -> Optional[float]:
    s = _clean_str(val)
    if not s:
        return None
    s = s.replace(",", ".")
    try:
        num = float(s)
    except Exception:
        return None
    if num <= 0:
        return None
    if max_scale == 100.0 or num > 10.0:
        num = num / 20.0
    elif max_scale == 10.0 or num > 5.0:
        num = num / 2.0
    # Clamp and round to nearest 0.5
    num = max(0.5, min(5.0, round(num * 2.0) / 2.0))
    return num


def _normalize_date(val: Any) -> Optional[str]:
    s = _clean_str(val)
    if not s or s.startswith("0000"):
        return None
    # Strip trailing Z or timezone for simple ISO parsing
    for fmt in (
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d",
        "%Y/%m/%d",
        "%d/%m/%Y",
        "%m/%d/%Y",
    ):
        try:
            clean = s[:19] if "T" in s or " " in s else s[:10]
            dt = datetime.strptime(clean, fmt)
            return dt.strftime("%Y-%m-%dT%H:%M:%SZ")
        except Exception:
            continue
    m = re.search(r"(\d{4})-(\d{2})-(\d{2})", s)
    if m:
        return f"{m.group(1)}-{m.group(2)}-{m.group(3)}T12:00:00Z"
    return None


def normalize_status_for_type(raw_status: str, item_type: str) -> str:
    """Map any third-party status string into Pathd's exact UserLibraryStatusEnum value."""
    s = _clean_str(raw_status).lower()
    t = item_type.lower()

    is_dropped = any(k in s for k in ("drop", "abandon", "dnf", "did-not-finish", "did not finish", "stopped"))
    is_planned = any(k in s for k in ("plan", "want", "to-read", "to read", "watchlist", "backlog", "wishlist", "unwatched", "not started", "por ver", "por leer", "por jugar"))
    is_active = any(k in s for k in ("watch", "read", "play", "current", "progress", "ongoing", "on-hold", "on hold", "paused", "viendo", "leyendo", "jugando", "en curso"))
    is_done = any(k in s for k in ("complet", "finish", "watched", "seen", "read", "played", "beaten", "mastered", "100%", "terminad", "visto", "leido", "leído"))
    is_endless = any(k in s for k in ("endless", "infinit", "continuous", "multiplayer"))

    if is_dropped:
        return "dropped"

    if t == "game":
        if is_endless:
            return "endless"
        if is_planned:
            return "plan_to_play"
        if is_done and not ("playing" in s or "progress" in s or "currently" in s):
            return "completed"
        if is_active:
            return "playing"
        return "completed"

    if t in ("book", "comic", "manga"):
        if is_planned:
            return "plan_to_read"
        if "currently" in s or "reading" in s or "progress" in s or "on-hold" in s or "leyendo" in s:
            return "reading"
        if is_done or s == "read":
            return "read"
        if is_active:
            return "reading"
        return "read"

    # movie, series, anime
    if is_planned:
        return "plan_to_watch"
    if "watching" in s or "currently" in s or "progress" in s or "on-hold" in s or "viendo" in s or "following" in s:
        return "watching"
    if is_done:
        return "completed"
    if is_active:
        return "watching"
    return "completed" if t == "movie" else "watching"


def _decode_bytes(raw: bytes) -> str:
    for enc in ("utf-8-sig", "utf-8", "latin-1"):
        try:
            return raw.decode(enc)
        except Exception:
            continue
    return raw.decode("utf-8", errors="replace")


def _read_csv_rows(text: str) -> Tuple[List[str], List[Dict[str, str]]]:
    sample = text[:4096]
    delimiter = ","
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t")
        delimiter = dialect.delimiter
    except Exception:
        if sample.count(";") > sample.count(","):
            delimiter = ";"
    reader = csv.DictReader(io.StringIO(text), delimiter=delimiter)
    headers = [h.strip() for h in (reader.fieldnames or []) if h]
    rows: List[Dict[str, str]] = []
    for row in reader:
        cleaned = {(k.strip() if k else ""): (v.strip() if isinstance(v, str) else "") for k, v in row.items() if k}
        if any(cleaned.values()):
            rows.append(cleaned)
    return headers, rows


def _extract_zip_files(raw_bytes: bytes) -> Dict[str, bytes]:
    files: Dict[str, bytes] = {}
    with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
        for info in zf.infolist():
            if info.is_dir() or info.file_size > 15 * 1024 * 1024:
                continue
            name = info.filename.replace("\\", "/").lower()
            if name.startswith("__macosx/") or "/." in name:
                continue
            files[name] = zf.read(info)
    return files


# ---------------------------------------------------------------------------
# Platform-specific adapters
# ---------------------------------------------------------------------------

def _parse_letterboxd_files(files: Dict[str, bytes]) -> List[NormalizedImportItem]:
    by_key: Dict[str, NormalizedImportItem] = {}

    def get_or_create(title: str, year: Optional[int], default_status: str) -> NormalizedImportItem:
        key = f"{title.lower()}_{year or ''}"
        if key not in by_key:
            by_key[key] = NormalizedImportItem(
                title=title,
                item_type="movie",
                status=default_status,
                year=year,
            )
        return by_key[key]

    # Helper to classify a Letterboxd CSV even when renamed (e.g. 'sample-letterboxd.csv')
    def _classify_lb_file(fname: str, headers: List[str]) -> str:
        if fname.endswith("watchlist.csv"):
            return "watchlist"
        if fname.endswith("diary.csv"):
            return "diary"
        if fname.endswith("reviews.csv"):
            return "reviews"
        if fname.endswith("ratings.csv"):
            return "ratings"
        if fname.endswith("watched.csv"):
            return "watched"
        hl = {h.lower() for h in headers}
        if "watched date" in hl:
            return "diary"
        if "review" in hl:
            return "reviews"
        if "rating" in hl:
            return "ratings"
        if "watchlist" in fname:
            return "watchlist"
        return "watched"

    parsed_files: List[Tuple[str, List[Dict[str, str]]]] = []
    for fname, data in files.items():
        if not fname.endswith(".csv"):
            continue
        headers, rows = _read_csv_rows(_decode_bytes(data))
        if not rows:
            continue
        parsed_files.append((_classify_lb_file(fname, headers), rows))

    # 1. watchlist
    for role, rows in parsed_files:
        if role != "watchlist":
            continue
        for r in rows:
            t = r.get("Name") or r.get("Title")
            if not t:
                continue
            get_or_create(t, _parse_year(r.get("Year")), "plan_to_watch")

    # 2. watched
    for role, rows in parsed_files:
        if role != "watched":
            continue
        for r in rows:
            t = r.get("Name") or r.get("Title")
            if not t:
                continue
            it = get_or_create(t, _parse_year(r.get("Year")), "completed")
            it.status = "completed"
            dt = _normalize_date(r.get("Date"))
            if dt and not it.completed_at:
                it.completed_at = dt

    # 3. diary (contains exact watch dates & rewatches!)
    for role, rows in parsed_files:
        if role != "diary":
            continue
        for r in rows:
            t = r.get("Name") or r.get("Title")
            if not t:
                continue
            it = get_or_create(t, _parse_year(r.get("Year")), "completed")
            it.status = "completed"
            dt = _normalize_date(r.get("Watched Date") or r.get("Date"))
            if dt:
                it.consumption_dates.append(dt)
                if not it.completed_at or dt > it.completed_at:
                    it.completed_at = dt
            if (r.get("Rewatch") or "").strip().lower() in ("yes", "true", "1"):
                it.rewatch_count = max(it.rewatch_count, 1)
            rat = _normalize_rating(r.get("Rating"), 5.0)
            if rat:
                it.rating = rat

    # 4. ratings
    for role, rows in parsed_files:
        if role != "ratings":
            continue
        for r in rows:
            t = r.get("Name") or r.get("Title")
            if not t:
                continue
            it = get_or_create(t, _parse_year(r.get("Year")), "completed")
            it.status = "completed"
            rat = _normalize_rating(r.get("Rating"), 5.0)
            if rat:
                it.rating = rat
            dt = _normalize_date(r.get("Date"))
            if dt and not it.completed_at:
                it.completed_at = dt

    # 5. reviews
    for role, rows in parsed_files:
        if role != "reviews":
            continue
        for r in rows:
            t = r.get("Name") or r.get("Title")
            if not t:
                continue
            it = get_or_create(t, _parse_year(r.get("Year")), "completed")
            it.status = "completed"
            rev = _clean_str(r.get("Review"))
            if rev:
                it.review_text = rev[:4000]
            rat = _normalize_rating(r.get("Rating"), 5.0)
            if rat:
                it.rating = rat

    return list(by_key.values())


def _parse_imdb_csv(text: str) -> List[NormalizedImportItem]:
    _, rows = _read_csv_rows(text)
    items: List[NormalizedImportItem] = []
    for r in rows:
        title = r.get("Title") or r.get("Original Title")
        if not title:
            continue
        tt_type = (r.get("Title Type") or r.get("Title type") or "").lower()
        if "episode" in tt_type:
            continue
        if "video game" in tt_type or "videogame" in tt_type:
            item_type = "game"
        elif any(k in tt_type for k in ("tvmovie", "tv movie", "tvspecial", "tv special", "short")):
            item_type = "movie"
        elif any(k in tt_type for k in ("series", "mini")):
            item_type = "series"
        else:
            item_type = "movie"
        imdb_id = r.get("Const") or r.get("IMDb ID") or None
        if imdb_id and not imdb_id.startswith("tt"):
            imdb_id = None
        rating = _normalize_rating(r.get("Your Rating"), 10.0)
        date_rated = _normalize_date(r.get("Date Rated") or r.get("Created"))
        status = "completed" if rating is not None else "plan_to_watch"
        items.append(NormalizedImportItem(
            title=title,
            item_type=item_type,
            status=status,
            year=_parse_year(r.get("Year") or r.get("Release Date")),
            imdb_id=imdb_id,
            rating=rating,
            completed_at=date_rated if status == "completed" else None,
            consumption_dates=[date_rated] if (status == "completed" and date_rated) else [],
        ))
    return items


def _parse_tvtime_files(files: Dict[str, bytes]) -> List[NormalizedImportItem]:
    shows: Dict[str, NormalizedImportItem] = {}
    movies: Dict[str, NormalizedImportItem] = {}

    def get_show(title: str, tvdb_id: Optional[str] = None, imdb_id: Optional[str] = None) -> NormalizedImportItem:
        key = tvdb_id or imdb_id or title.lower()
        if key not in shows:
            shows[key] = NormalizedImportItem(
                title=title,
                item_type="series",
                status="watching",
                tvdb_id=tvdb_id,
                imdb_id=imdb_id,
            )
        elif not shows[key].title and title:
            shows[key].title = title
        return shows[key]

    def get_movie(title: str, year: Optional[int] = None, imdb_id: Optional[str] = None) -> NormalizedImportItem:
        key = imdb_id or f"{title.lower()}_{year or ''}"
        if key not in movies:
            movies[key] = NormalizedImportItem(
                title=title,
                item_type="movie",
                status="completed",
                year=year,
                imdb_id=imdb_id,
            )
        return movies[key]

    for fname, data in files.items():
        if not fname.endswith(".csv"):
            continue
        _, rows = _read_csv_rows(_decode_bytes(data))
        if not rows:
            continue
        cols = {k.lower() for k in rows[0].keys()}

        # TV Time GDPR unified tracking-prod-records-v2.csv or tracking-prod-records.csv
        if "series_name" in cols or "episode_season_number" in cols or "show_name" in cols or "movie_name" in cols:
            for r in rows:
                rl = {k.lower(): v for k, v in r.items()}
                # Movie row
                m_title = rl.get("movie_name") or rl.get("movie_title")
                if m_title or (rl.get("type", "").lower() == "movie" and rl.get("name")):
                    t = m_title or rl.get("name")
                    imdb = rl.get("imdb_id") or None
                    yr = _parse_year(rl.get("release_date") or rl.get("year"))
                    m_it = get_movie(t, yr, imdb)
                    is_wl = "watchlist" in fname or rl.get("status", "").lower() in ("watchlist", "plan_to_watch", "want_to_watch")
                    if is_wl:
                        if m_it.status != "completed":
                            m_it.status = "plan_to_watch"
                    else:
                        m_it.status = "completed"
                        dt = _normalize_date(rl.get("watched_at") or rl.get("created_at") or rl.get("updated_at"))
                        if dt:
                            # TV Time exports often have multiple rows/files for the same movie
                            # (tracking, ratings, emotions, etc.); keep a single watch date so we don't inflate x2/x3.
                            if not m_it.completed_at or dt < m_it.completed_at:
                                m_it.completed_at = dt
                            m_it.consumption_dates = [m_it.completed_at]
                    rat = _normalize_rating(rl.get("rating") or rl.get("score"), 5.0)
                    if rat:
                        m_it.rating = rat
                    continue

                # Series / episode row
                s_title = rl.get("series_name") or rl.get("show_name") or rl.get("tv_show_name") or rl.get("name")
                if not s_title:
                    continue
                tvdb = rl.get("series_id") or rl.get("tvdb_id") or rl.get("show_id") or None
                if tvdb and not str(tvdb).isdigit():
                    tvdb = None
                imdb = rl.get("imdb_id") or None
                s_it = get_show(s_title, tvdb, imdb)

                if "anime" in (rl.get("genre") or rl.get("genres") or rl.get("type") or "").lower():
                    s_it.item_type = "anime"

                raw_st = (rl.get("status") or rl.get("show_status") or "").lower()
                if "stopped" in raw_st or "dropped" in raw_st or "archived" in raw_st:
                    s_it.status = "dropped"
                elif "not_started" in raw_st or "plan" in raw_st or "for_later" in raw_st or "watchlist" in fname:
                    if not s_it.watched_episodes:
                        s_it.status = "plan_to_watch"
                elif "finished" in raw_st or "completed" in raw_st:
                    s_it.status = "completed"

                s_num = _parse_int(rl.get("episode_season_number") or rl.get("season_number") or rl.get("season"))
                e_num = _parse_int(rl.get("episode_number") or rl.get("number") or rl.get("episode"))
                is_watched_ep = rl.get("is_watched", "true").lower() not in ("false", "0", "no")
                if s_num is not None and e_num is not None and s_num > 0 and e_num > 0 and is_watched_ep:
                    dt = _normalize_date(rl.get("updated_at") or rl.get("watched_at") or rl.get("created_at"))
                    s_it.watched_episodes.append({"season": s_num, "episode": e_num, "watched_at": dt})
                    if s_it.status == "plan_to_watch":
                        s_it.status = "watching"
                rat = _normalize_rating(rl.get("rating") or rl.get("score"), 5.0)
                if rat:
                    s_it.rating = rat

    return list(shows.values()) + list(movies.values())


def _parse_trakt_json_files(files: Dict[str, bytes]) -> List[NormalizedImportItem]:
    items_map: Dict[str, NormalizedImportItem] = {}

    def _entry_ids(obj: dict) -> Tuple[Optional[str], Optional[str]]:
        ids = obj.get("ids") if isinstance(obj.get("ids"), dict) else {}
        imdb = ids.get("imdb")
        tvdb = str(ids.get("tvdb")) if ids.get("tvdb") else None
        return imdb, tvdb

    for fname, data in files.items():
        if not fname.endswith(".json"):
            continue
        try:
            payload = json.loads(_decode_bytes(data))
        except Exception:
            continue
        if not isinstance(payload, list):
            continue

        is_watchlist = "watchlist" in fname
        is_ratings = "rating" in fname

        for entry in payload:
            if not isinstance(entry, dict):
                continue
            if "movie" in entry and isinstance(entry["movie"], dict):
                m = entry["movie"]
                title = _clean_str(m.get("title"))
                if not title:
                    continue
                imdb, _ = _entry_ids(m)
                yr = _parse_year(m.get("year"))
                key = f"movie_{imdb or title.lower()}_{yr or ''}"
                it = items_map.get(key)
                if not it:
                    it = NormalizedImportItem(
                        title=title,
                        item_type="movie",
                        status="plan_to_watch" if is_watchlist else "completed",
                        year=yr,
                        imdb_id=imdb,
                    )
                    items_map[key] = it
                if not is_watchlist and not is_ratings:
                    it.status = "completed"
                    plays = _parse_int(entry.get("plays")) or 1
                    dt = _normalize_date(entry.get("last_watched_at") or entry.get("watched_at"))
                    if dt:
                        it.consumption_dates.append(dt)
                        if not it.completed_at or dt > it.completed_at:
                            it.completed_at = dt
                    if plays > 1:
                        it.rewatch_count = max(it.rewatch_count, plays - 1)
                if is_ratings or entry.get("rating"):
                    rat = _normalize_rating(entry.get("rating"), 10.0)
                    if rat:
                        it.rating = rat

            elif "show" in entry and isinstance(entry["show"], dict):
                s = entry["show"]
                title = _clean_str(s.get("title"))
                if not title:
                    continue
                imdb, tvdb = _entry_ids(s)
                yr = _parse_year(s.get("year"))
                key = f"series_{tvdb or imdb or title.lower()}"
                it = items_map.get(key)
                if not it:
                    it = NormalizedImportItem(
                        title=title,
                        item_type="series",
                        status="plan_to_watch" if is_watchlist else "watching",
                        year=yr,
                        imdb_id=imdb,
                        tvdb_id=tvdb,
                    )
                    items_map[key] = it
                # Seasons/episodes array in watched-shows.json
                if isinstance(entry.get("seasons"), list):
                    for season_obj in entry["seasons"]:
                        s_num = _parse_int(season_obj.get("number"))
                        if s_num is None or s_num <= 0:
                            continue
                        for ep_obj in season_obj.get("episodes") or []:
                            e_num = _parse_int(ep_obj.get("number"))
                            if e_num is not None and e_num > 0:
                                dt = _normalize_date(ep_obj.get("last_watched_at"))
                                it.watched_episodes.append({"season": s_num, "episode": e_num, "watched_at": dt})
                    if it.watched_episodes:
                        it.status = "watching"
                if is_ratings or entry.get("rating"):
                    rat = _normalize_rating(entry.get("rating"), 10.0)
                    if rat:
                        it.rating = rat

    return list(items_map.values())


def _parse_mal_xml(raw_bytes: bytes) -> List[NormalizedImportItem]:
    if raw_bytes[:2] == b"\x1f\x8b":
        raw_bytes = gzip.decompress(raw_bytes)
    text = _decode_bytes(raw_bytes)
    root = ET.fromstring(text)
    items: List[NormalizedImportItem] = []

    for node in root.findall("anime"):
        title = _clean_str(node.findtext("series_title"))
        if not title:
            continue
        mal_id = _parse_int(node.findtext("series_animedb_id"))
        series_type = _clean_str(node.findtext("series_type")).lower()
        item_type = "movie" if series_type == "movie" else "anime"
        raw_st = _clean_str(node.findtext("my_status"))
        status = normalize_status_for_type(raw_st, item_type)
        eps_watched = _parse_int(node.findtext("my_watched_episodes"))
        score = _normalize_rating(node.findtext("my_score"), 10.0)
        finish_dt = _normalize_date(node.findtext("my_finish_date"))
        rewatches = _parse_int(node.findtext("my_times_watched")) or 0
        items.append(NormalizedImportItem(
            title=title,
            item_type=item_type,
            status=status,
            mal_id=mal_id,
            rating=score,
            completed_at=finish_dt,
            consumption_dates=[finish_dt] if (finish_dt and status == "completed") else [],
            rewatch_count=rewatches,
            episodes_watched_count=eps_watched if item_type == "anime" else None,
        ))

    for node in root.findall("manga"):
        title = _clean_str(node.findtext("manga_title"))
        if not title:
            continue
        mal_id = _parse_int(node.findtext("manga_mangadb_id"))
        raw_st = _clean_str(node.findtext("my_status"))
        status = normalize_status_for_type(raw_st, "manga")
        chaps = _parse_int(node.findtext("my_read_chapters"))
        total_chaps = _parse_int(node.findtext("manga_chapters"))
        score = _normalize_rating(node.findtext("my_score"), 10.0)
        finish_dt = _normalize_date(node.findtext("my_finish_date"))
        rereads = _parse_int(node.findtext("my_times_read")) or 0
        items.append(NormalizedImportItem(
            title=title,
            item_type="manga",
            status=status,
            mal_id=mal_id,
            rating=score,
            completed_at=finish_dt,
            consumption_dates=[finish_dt] if (finish_dt and status == "read") else [],
            rewatch_count=rereads,
            pages_read=chaps,
            total_pages=total_chaps if (total_chaps and total_chaps > 0) else None,
        ))

    return items


def _parse_anilist_json(text: str) -> List[NormalizedImportItem]:
    payload = json.loads(text)
    entries: List[dict] = []

    if isinstance(payload, dict):
        # Standard MediaListCollection GraphQL export
        lists_block = (
            payload.get("data", {}).get("MediaListCollection", {}).get("lists")
            or payload.get("lists")
            or []
        )
        for lst in lists_block:
            if isinstance(lst, dict) and isinstance(lst.get("entries"), list):
                entries.extend(lst["entries"])
    elif isinstance(payload, list):
        entries = payload

    items: List[NormalizedImportItem] = []
    for e in entries:
        if not isinstance(e, dict):
            continue
        media = e.get("media") if isinstance(e.get("media"), dict) else e
        title_obj = media.get("title")
        if isinstance(title_obj, dict):
            title = _clean_str(title_obj.get("english") or title_obj.get("romaji") or title_obj.get("native"))
        else:
            title = _clean_str(title_obj or media.get("name"))
        if not title:
            continue

        m_type_raw = _clean_str(media.get("type") or e.get("type")).upper()
        m_format_raw = _clean_str(media.get("format")).upper()
        if m_type_raw == "MANGA":
            item_type = "manga"
        elif m_format_raw == "MOVIE":
            item_type = "movie"
        else:
            item_type = "anime"
        status = normalize_status_for_type(_clean_str(e.get("status")), item_type)
        score = _normalize_rating(e.get("score"), 100.0 if (e.get("score") or 0) > 10 else 10.0)
        prog = _parse_int(e.get("progress"))
        repeat = _parse_int(e.get("repeat")) or 0
        comp_obj = e.get("completedAt")
        comp_dt = None
        if isinstance(comp_obj, dict) and comp_obj.get("year"):
            comp_dt = f"{comp_obj['year']:04d}-{(comp_obj.get('month') or 1):02d}-{(comp_obj.get('day') or 1):02d}T12:00:00Z"

        items.append(NormalizedImportItem(
            title=title,
            item_type=item_type,
            status=status,
            year=_parse_year(media.get("seasonYear") or (media.get("startDate") or {}).get("year")),
            anilist_id=_parse_int(media.get("id")),
            mal_id=_parse_int(media.get("idMal")),
            rating=score,
            completed_at=comp_dt,
            consumption_dates=[comp_dt] if comp_dt else [],
            rewatch_count=repeat,
            episodes_watched_count=prog if item_type == "anime" else None,
            pages_read=prog if item_type == "manga" else None,
            total_pages=_parse_int(media.get("chapters")) if item_type == "manga" else None,
        ))
    return items


def _parse_goodreads_or_storygraph_csv(text: str) -> List[NormalizedImportItem]:
    _, rows = _read_csv_rows(text)
    items: List[NormalizedImportItem] = []

    def _clean_valid_isbn(raw_val: str) -> Optional[str]:
        cleaned = re.sub(r"[^0-9Xx]", "", raw_val or "").upper()
        # Reject Amazon ASINs (e.g. B08FHBV4ZX -> 084X) and malformed strings
        if len(cleaned) == 13 and cleaned.isdigit():
            return cleaned
        if len(cleaned) == 10 and cleaned[:9].isdigit() and (cleaned[9].isdigit() or cleaned[9] == "X"):
            return cleaned
        return None

    for r in rows:
        # Normalize both Title Case ('Exclusive Shelf') and snake_case ('exclusive_shelf') headers
        rn = {k.lower().replace("_", " ").strip(): v for k, v in r.items()}
        title = rn.get("title")
        if not title:
            continue
        author = rn.get("author") or rn.get("authors") or None
        isbn = _clean_valid_isbn(rn.get("isbn13") or "") or _clean_valid_isbn(rn.get("isbn") or "") or _clean_valid_isbn(rn.get("isbn/uid") or "")
        raw_status = rn.get("exclusive shelf") or rn.get("read status") or "read"

        # Detect manga or comics shelved inside Goodreads / StoryGraph exports
        shelves_hint = " ".join([
            rn.get("bookshelves") or "",
            rn.get("bookshelves with positions") or "",
            rn.get("tags") or "",
            rn.get("genres") or "",
            rn.get("category") or "",
            rn.get("categories") or "",
            rn.get("format") or "",
            raw_status,
        ]).lower()
        if re.search(r"\b(manga|manhwa|manhua)\b", shelves_hint):
            item_type = "manga"
        elif re.search(r"\b(comics?|graphic[\s\-]?novels?|bande[\s\-]?dessinee)\b", shelves_hint):
            item_type = "comic"
        else:
            item_type = "book"

        status = normalize_status_for_type(raw_status, item_type)
        rating = _normalize_rating(rn.get("my rating") or rn.get("star rating"), 5.0)
        date_read = _normalize_date(rn.get("date read") or rn.get("last date read"))
        read_count = _parse_int(rn.get("read count")) or 0
        pages = _parse_int(rn.get("number of pages"))
        review = _clean_str(rn.get("my review") or rn.get("review")) or None
        year = _parse_year(rn.get("original publication year") or rn.get("year published"))

        # StoryGraph 'Dates Read' can list multiple ranges: "2021/05/01-2021/05/09, 2023/02/01-2023/02/10"
        consumption_dates: List[str] = []
        raw_dates_read = rn.get("dates read") or ""
        if raw_dates_read and status == "read":
            for chunk in raw_dates_read.split(","):
                part = chunk.strip()
                if not part:
                    continue
                # If a range "start-end", take the finish date (end)
                end_part = part.split("-")[-1].strip() if "-" in part and len(part.split("-")) >= 2 and "/" in part else part
                dt = _normalize_date(end_part)
                if dt:
                    consumption_dates.append(dt)
        if not consumption_dates and date_read and status == "read":
            consumption_dates = [date_read]
        if consumption_dates and not date_read:
            date_read = max(consumption_dates)

        items.append(NormalizedImportItem(
            title=title,
            item_type=item_type,
            status=status,
            year=year,
            creator=author,
            isbn=isbn,
            rating=rating,
            review_text=review[:4000] if review else None,
            completed_at=date_read if status == "read" else None,
            consumption_dates=consumption_dates,
            rewatch_count=max(0, read_count - 1) if (read_count > 1 and len(consumption_dates) <= 1) else 0,
            pages_read=pages if status == "read" else None,
            total_pages=pages,
        ))
    return items


def _parse_comics_csv(text: str) -> List[NormalizedImportItem]:
    """Parse League of Comic Geeks & CLZ Comics CSVs, grouping issues under their parent comic volume."""
    _, rows = _read_csv_rows(text)
    volumes: Dict[str, NormalizedImportItem] = {}

    for r in rows:
        rl = {k.lower(): v for k, v in r.items()}
        series_name = rl.get("series") or rl.get("series name") or rl.get("title") or rl.get("comic")
        if not series_name:
            continue
        # Strip trailing "#12" from title if it was stored as "Batman #12"
        issue_num = rl.get("issue") or rl.get("issue number") or rl.get("issue #") or ""
        if not issue_num:
            m_iss = re.search(r"#(\d+(?:\.\d+)?)", series_name)
            if m_iss:
                issue_num = m_iss.group(1)
                series_name = re.sub(r"\s*#\d+(?:\.\d+)?.*$", "", series_name).strip()

        publisher = rl.get("publisher") or None
        year = _parse_year(rl.get("cover year") or rl.get("release date") or rl.get("year"))
        key = f"{series_name.lower()}_{(publisher or '').lower()}"

        raw_read = (rl.get("read") or rl.get("status") or "").lower()
        is_read = raw_read in ("yes", "true", "1", "read", "completed") or (not raw_read)
        status = normalize_status_for_type(raw_read or "read", "comic")

        if key not in volumes:
            volumes[key] = NormalizedImportItem(
                title=series_name,
                item_type="comic",
                status=status,
                year=year,
                creator=publisher,
                rating=_normalize_rating(rl.get("my rating") or rl.get("rating"), 5.0),
            )
        vol = volumes[key]
        if year and (not vol.year or year < vol.year):
            vol.year = year
        if is_read and issue_num:
            vol.watched_issues.append(str(issue_num).lstrip("#").strip())
            if vol.status == "plan_to_read":
                vol.status = "reading"

    return list(volumes.values())


def _parse_games_csv(text: str) -> List[NormalizedImportItem]:
    """Parse Backloggd, HowLongToBeat, Steam CSV, or Playnite CSV."""
    _, rows = _read_csv_rows(text)
    items: List[NormalizedImportItem] = []

    for r in rows:
        rl = {k.lower(): v for k, v in r.items()}
        title = rl.get("title") or rl.get("name") or rl.get("game") or rl.get("game name")
        if not title:
            continue
        raw_status = rl.get("status") or rl.get("completion status") or rl.get("category") or ""
        if not raw_status:
            if rl.get("played", "").lower() in ("true", "1", "yes"):
                raw_status = "completed"
            elif rl.get("playing", "").lower() in ("true", "1", "yes"):
                raw_status = "playing"
            elif rl.get("backlog", "").lower() in ("true", "1", "yes") or rl.get("wishlist", "").lower() in ("true", "1", "yes"):
                raw_status = "plan_to_play"
            else:
                raw_status = "completed"

        status = normalize_status_for_type(raw_status, "game")
        is_100 = "100" in raw_status.lower() or rl.get("mastered", "").lower() in ("true", "1", "yes") or rl.get("100%", "").lower() in ("true", "1", "yes")
        rating = _normalize_rating(rl.get("rating") or rl.get("score") or rl.get("my rating"), 5.0)
        year = _parse_year(rl.get("release date") or rl.get("release_date") or rl.get("year"))

        # Playtime: Pathd stores game playtime in minutes inside pages_read
        minutes: Optional[int] = None
        if rl.get("playtime_minutes") or rl.get("minutes"):
            minutes = _parse_int(rl.get("playtime_minutes") or rl.get("minutes"))
        elif rl.get("playtime") or rl.get("hours") or rl.get("time played") or rl.get("hours played"):
            raw_h = (rl.get("playtime") or rl.get("hours") or rl.get("time played") or rl.get("hours played") or "").replace(",", ".")
            try:
                h_val = float(re.sub(r"[^0-9.]", "", raw_h))
                if h_val > 0:
                    minutes = int(round(h_val * 60))
            except Exception:
                pass

        comp_dt = _normalize_date(rl.get("completed_at") or rl.get("date completed") or rl.get("last played"))
        items.append(NormalizedImportItem(
            title=title,
            item_type="game",
            status=status,
            year=year,
            creator=rl.get("platform") or rl.get("platforms") or None,
            rating=rating,
            completed_at=comp_dt if status == "completed" else None,
            consumption_dates=[comp_dt] if (comp_dt and status == "completed") else [],
            pages_read=minutes,
            is_hundred_percent=is_100,
        ))
    return items


def _parse_generic_csv(
    text: str,
    default_type: str = "movie",
    column_mapping: Optional[Dict[str, str]] = None,
) -> List[NormalizedImportItem]:
    headers, rows = _read_csv_rows(text)
    mapping = column_mapping or {}

    def pick(row: Dict[str, str], field_name: str, aliases: Tuple[str, ...]) -> str:
        mapped_col = mapping.get(field_name)
        if mapped_col and mapped_col in row:
            return row[mapped_col]
        rl = {k.lower(): v for k, v in row.items()}
        for a in aliases:
            if a in rl and rl[a]:
                return rl[a]
        return ""

    items: List[NormalizedImportItem] = []
    for r in rows:
        title = pick(r, "title", ("title", "name", "titulo", "título", "obra", "series", "movie", "book", "game"))
        if not title:
            continue
        raw_type = pick(r, "item_type", ("type", "item_type", "media_type", "category", "tipo", "categoría")).lower()
        item_type = default_type if default_type in VALID_ITEM_TYPES else "movie"
        if any(k in raw_type for k in ("series", "tv", "show")):
            item_type = "series"
        elif "anime" in raw_type:
            item_type = "anime"
        elif any(k in raw_type for k in ("movie", "film", "pelic", "pelíc")):
            item_type = "movie"
        elif any(k in raw_type for k in ("book", "libro")):
            item_type = "book"
        elif any(k in raw_type for k in ("comic", "cómic")):
            item_type = "comic"
        elif "manga" in raw_type:
            item_type = "manga"
        elif any(k in raw_type for k in ("game", "juego")):
            item_type = "game"

        raw_status = pick(r, "status", ("status", "estado", "shelf", "list"))
        status = normalize_status_for_type(raw_status or "completed", item_type)
        year = _parse_year(pick(r, "year", ("year", "release_date", "release year", "año", "date")))
        raw_rating = pick(r, "rating", ("rating", "score", "your rating", "calificacion", "calificación", "stars"))
        rating = _normalize_rating(raw_rating, 10.0 if (raw_rating and float(re.sub(r"[^0-9.]", "", raw_rating.replace(",", ".")) or 0) > 5) else 5.0) if raw_rating else None
        imdb = pick(r, "imdb_id", ("imdb_id", "imdb", "const")) or None
        if imdb and not imdb.startswith("tt"):
            imdb = None
        isbn = re.sub(r"[^0-9Xx]", "", pick(r, "isbn", ("isbn13", "isbn"))) or None
        dt = _normalize_date(pick(r, "completed_at", ("completed_at", "watched_at", "date read", "date rated", "fecha")))

        items.append(NormalizedImportItem(
            title=title,
            item_type=item_type,
            status=status,
            year=year,
            creator=pick(r, "creator", ("author", "authors", "publisher", "platform", "director")) or None,
            imdb_id=imdb,
            isbn=isbn,
            rating=rating,
            completed_at=dt,
            consumption_dates=[dt] if dt else [],
        ))
    return items


# ---------------------------------------------------------------------------
# Auto-detection & unified entry point
# ---------------------------------------------------------------------------

def _parse_pathd_json(text: str) -> List[NormalizedImportItem]:
    payload = json.loads(text)
    if not isinstance(payload, dict):
        return []
    raw_items = payload.get("library")
    if not isinstance(raw_items, list):
        return []

    results: List[NormalizedImportItem] = []
    for entry in raw_items:
        if not isinstance(entry, dict):
            continue
        title = _clean_str(entry.get("title"))
        item_type = _clean_str(entry.get("item_type")).lower()
        if not title or item_type not in VALID_ITEM_TYPES:
            continue

        status_raw = _clean_str(entry.get("status")) or "plan_to_watch"
        rating_val: Optional[float] = None
        if entry.get("rating") is not None:
            try:
                r = float(entry["rating"])
                if 0.5 <= r <= 5.0:
                    rating_val = round(r * 2) / 2
            except (TypeError, ValueError):
                rating_val = None

        completed_at = _clean_str(entry.get("completion_date")) or None
        consumption_count = 0
        try:
            consumption_count = max(0, int(entry.get("consumption_count") or 0))
        except (TypeError, ValueError):
            consumption_count = 0

        progress_val: Optional[int] = None
        if entry.get("progress_value") is not None:
            try:
                progress_val = int(entry["progress_value"])
            except (TypeError, ValueError):
                progress_val = None

        results.append(NormalizedImportItem(
            title=title,
            item_type=item_type,
            status=status_raw,
            rating=rating_val,
            completed_at=completed_at,
            rewatch_count=max(0, consumption_count - 1) if consumption_count > 1 else 0,
            pages_read=progress_val if item_type in ("book", "comic", "manga") else None,
            episodes_watched_count=progress_val if item_type in ("series", "anime") else None,
        ))
    return results


def detect_and_parse_import(
    filename: str,
    raw_bytes: bytes,
    source_hint: Optional[str] = None,
    default_type: str = "movie",
    column_mapping: Optional[Dict[str, str]] = None,
) -> Dict[str, Any]:
    """
    Auto-detects the export source (or uses source_hint) and returns:
    {
      "detected_source": str,
      "items": List[NormalizedImportItem],
      "csv_headers": List[str],
    }
    """
    fname_lower = (filename or "").lower()
    hint = (source_hint or "").lower().strip()
    csv_headers: List[str] = []

    # 1. ZIP archives (TV Time GDPR, Letterboxd export, Trakt export)
    if fname_lower.endswith(".zip") or raw_bytes[:4] == b"PK\x03\x04":
        files = _extract_zip_files(raw_bytes)
        file_names = list(files.keys())

        if hint == "letterboxd" or any(f.endswith(("watched.csv", "diary.csv", "letterboxd.csv")) for f in file_names):
            return {"detected_source": "letterboxd", "items": _parse_letterboxd_files(files), "csv_headers": []}
        if hint == "trakt" or any(f.endswith(".json") and any(k in f for k in ("watched", "watchlist", "rating", "history")) for f in file_names):
            return {"detected_source": "trakt", "items": _parse_trakt_json_files(files), "csv_headers": []}
        if hint == "tvtime" or any("tracking" in f or "seen_" in f or "followed_show" in f or "tvtime" in f for f in file_names):
            return {"detected_source": "tvtime", "items": _parse_tvtime_files(files), "csv_headers": []}
        # Fallback: try TV Time CSVs inside zip, then Trakt JSONs
        tv_items = _parse_tvtime_files(files)
        if tv_items:
            return {"detected_source": "tvtime", "items": tv_items, "csv_headers": []}
        tr_items = _parse_trakt_json_files(files)
        if tr_items:
            return {"detected_source": "trakt", "items": tr_items, "csv_headers": []}
        raise ValueError("No supported CSV/JSON files found inside ZIP archive.")

    # 2. MyAnimeList XML / XML.GZ
    if fname_lower.endswith((".xml", ".xml.gz", ".gz")) or raw_bytes[:2] == b"\x1f\x8b" or raw_bytes.lstrip().startswith(b"<?xml") or raw_bytes.lstrip().startswith(b"<myanimelist"):
        return {"detected_source": "mal", "items": _parse_mal_xml(raw_bytes), "csv_headers": []}

    text = _decode_bytes(raw_bytes)

    # 3. JSON (Pathd backup, AniList, or Trakt)
    if fname_lower.endswith(".json") or text.lstrip().startswith(("{", "[")):
        if hint == "pathd" or (
            ('"source": "pathd"' in text or '"exported_at"' in text)
            and '"library"' in text
        ):
            return {"detected_source": "pathd", "items": _parse_pathd_json(text), "csv_headers": []}
        if hint == "anilist" or '"MediaListCollection"' in text or '"idMal"' in text or '"romaji"' in text:
            return {"detected_source": "anilist", "items": _parse_anilist_json(text), "csv_headers": []}
        return {"detected_source": "trakt", "items": _parse_trakt_json_files({fname_lower or "export.json": raw_bytes}), "csv_headers": []}

    # 4. CSV detection by headers
    headers, _ = _read_csv_rows(text)
    csv_headers = headers
    h_lower = {h.lower() for h in headers}

    if hint == "generic_csv" or column_mapping:
        return {"detected_source": "generic_csv", "items": _parse_generic_csv(text, default_type=default_type, column_mapping=column_mapping), "csv_headers": csv_headers}
    if hint == "imdb" or ("const" in h_lower and "title type" in h_lower):
        return {"detected_source": "imdb", "items": _parse_imdb_csv(text), "csv_headers": csv_headers}
    if hint == "letterboxd" or ("letterboxd uri" in h_lower) or ({"date", "name", "year"}.issubset(h_lower) and ("rating" in h_lower or "watched date" in h_lower)):
        return {"detected_source": "letterboxd", "items": _parse_letterboxd_files({fname_lower or "diary.csv": raw_bytes}), "csv_headers": csv_headers}
    if hint == "tvtime" or "series_name" in h_lower or "episode_season_number" in h_lower or "show_name" in h_lower:
        return {"detected_source": "tvtime", "items": _parse_tvtime_files({fname_lower or "tracking.csv": raw_bytes}), "csv_headers": csv_headers}
    if hint == "goodreads" or "exclusive shelf" in h_lower or "exclusive_shelf" in h_lower or "goodreads_book_id" in h_lower or ("book id" in h_lower and "author" in h_lower):
        return {"detected_source": "goodreads", "items": _parse_goodreads_or_storygraph_csv(text), "csv_headers": csv_headers}
    if hint == "storygraph" or ("read status" in h_lower and "star rating" in h_lower):
        return {"detected_source": "storygraph", "items": _parse_goodreads_or_storygraph_csv(text), "csv_headers": csv_headers}
    if hint in ("locg", "clz") or ("issue" in h_lower and "publisher" in h_lower) or ("series" in h_lower and "cover year" in h_lower):
        src = "clz" if ("cover year" in h_lower or hint == "clz") else "locg"
        return {"detected_source": src, "items": _parse_comics_csv(text), "csv_headers": csv_headers}
    if hint == "backloggd" or ("backlog" in h_lower and "playing" in h_lower) or ("playtime" in h_lower) or ("hours played" in h_lower):
        return {"detected_source": "backloggd", "items": _parse_games_csv(text), "csv_headers": csv_headers}

    # Generic CSV fallback
    return {
        "detected_source": "generic_csv",
        "items": _parse_generic_csv(text, default_type=default_type),
        "csv_headers": csv_headers,
    }
