import json
import logging
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import SessionLocal
from app.models.media_metadata import MediaMetadataCache

logger = logging.getLogger(__name__)

_in_flight_lock = threading.Lock()
_in_flight: Set[Tuple[str, str]] = set()
_MAX_ENRICH_PER_TRIGGER = 100


def _clean_str_list(values: Optional[List[Any]], limit: int = 8) -> List[str]:
    if not values:
        return []
    seen: Set[str] = set()
    out: List[str] = []
    for v in values:
        if not v:
            continue
        s = str(v).strip()
        if not s:
            continue
        key = s.lower()
        if key in seen:
            continue
        seen.add(key)
        out.append(s)
        if len(out) >= limit:
            break
    return out


def _extract_year(raw: Any) -> Optional[int]:
    if raw is None:
        return None
    if isinstance(raw, int):
        return raw if 1880 <= raw <= 2100 else None
    m = re.search(r"\b(19\d{2}|20\d{2})\b", str(raw))
    if m:
        return int(m.group(1))
    return None


def upsert_media_metadata(
    db: Session,
    item_type: str,
    external_id: str,
    *,
    runtime_minutes: Optional[int] = None,
    genres: Optional[List[str]] = None,
    creators: Optional[List[str]] = None,
    studios: Optional[List[str]] = None,
    platforms: Optional[List[str]] = None,
    volumes: Optional[int] = None,
    chapters: Optional[int] = None,
    page_count: Optional[int] = None,
    release_year: Optional[int] = None,
    failed: bool = False,
) -> MediaMetadataCache:
    t = item_type.lower().strip()
    ext = str(external_id).strip()
    row = (
        db.query(MediaMetadataCache)
        .filter(MediaMetadataCache.item_type == t, MediaMetadataCache.external_id == ext)
        .first()
    )
    now = datetime.now(timezone.utc)
    if not row:
        row = MediaMetadataCache(item_type=t, external_id=ext, enriched_at=now, failed_attempts=0)
        db.add(row)

    if failed:
        row.failed_attempts = (row.failed_attempts or 0) + 1
        row.enriched_at = now
        return row

    if runtime_minutes is not None and runtime_minutes > 0:
        row.runtime_minutes = int(runtime_minutes)
    if genres:
        row.genres = json.dumps(_clean_str_list(genres, limit=8), ensure_ascii=False)
    if creators:
        row.creators = json.dumps(_clean_str_list(creators, limit=6), ensure_ascii=False)
    if studios:
        row.studios = json.dumps(_clean_str_list(studios, limit=6), ensure_ascii=False)
    if platforms:
        row.platforms = json.dumps(_clean_str_list(platforms, limit=8), ensure_ascii=False)
    if volumes is not None and volumes > 0:
        row.volumes = int(volumes)
    if chapters is not None and chapters > 0:
        row.chapters = int(chapters)
    if page_count is not None and page_count > 0:
        row.page_count = int(page_count)
    if release_year is not None and 1880 <= int(release_year) <= 2100:
        row.release_year = int(release_year)

    row.failed_attempts = 0
    row.enriched_at = now
    return row


def parse_metadata_row(row: Optional[MediaMetadataCache]) -> Dict[str, Any]:
    if not row:
        return {
            "runtime_minutes": None,
            "genres": [],
            "creators": [],
            "studios": [],
            "platforms": [],
            "volumes": None,
            "chapters": None,
            "page_count": None,
            "release_year": None,
        }

    def _load(raw: Optional[str]) -> List[str]:
        if not raw:
            return []
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, list) else []
        except Exception:
            return []

    return {
        "runtime_minutes": row.runtime_minutes,
        "genres": _load(row.genres),
        "creators": _load(row.creators),
        "studios": _load(row.studios),
        "platforms": _load(row.platforms),
        "volumes": row.volumes,
        "chapters": row.chapters,
        "page_count": row.page_count,
        "release_year": row.release_year,
    }


def _enrich_anilist_batch(db: Session, item_type: str, ext_ids: List[str]) -> None:
    from app.services.anilist import AnilistService

    id_map: Dict[int, str] = {}
    tvm_anime_ids: List[str] = []
    for ext in ext_ids[:25]:
        if item_type == "anime" and (ext.startswith("tvm_") or ext.startswith("tvm-") or ext.startswith("tvmaze_")):
            tvm_anime_ids.append(ext)
            continue
        raw = ext.replace("anime_", "").replace("manga_", "").replace("anilist_", "").strip()
        if raw.isdigit():
            id_map[int(raw)] = ext
        else:
            upsert_media_metadata(db, item_type, ext, failed=True)

    if tvm_anime_ids:
        _enrich_series(db, tvm_anime_ids, item_type="anime")

    if not id_map:
        return

    media_type_gql = "ANIME" if item_type == "anime" else "MANGA"
    if item_type == "anime":
        query = """
        query ($ids: [Int]) {
          Page(perPage: 25) {
            media(id_in: $ids, type: ANIME) {
              id
              duration
              genres
              startDate { year }
              studios(isMain: true) { nodes { name } }
            }
          }
        }
        """
    else:
        query = """
        query ($ids: [Int]) {
          Page(perPage: 25) {
            media(id_in: $ids, type: MANGA) {
              id
              genres
              volumes
              chapters
              startDate { year }
              staff(perPage: 3) { nodes { name { full } } }
            }
          }
        }
        """

    res = AnilistService._graphql_request(query, {"ids": list(id_map.keys())}, timeout=8)
    media_list = (res or {}).get("data", {}).get("Page", {}).get("media") or []
    found_ids: Set[int] = set()

    for m in media_list:
        mid = m.get("id")
        if mid not in id_map:
            continue
        found_ids.add(mid)
        ext = id_map[mid]
        genres = m.get("genres") or []
        year = _extract_year((m.get("startDate") or {}).get("year"))
        if item_type == "anime":
            studios = [n.get("name") for n in ((m.get("studios") or {}).get("nodes") or []) if n.get("name")]
            upsert_media_metadata(
                db,
                "anime",
                ext,
                runtime_minutes=m.get("duration") or 24,
                genres=genres,
                studios=studios,
                release_year=year,
            )
        else:
            creators = [
                (n.get("name") or {}).get("full")
                for n in ((m.get("staff") or {}).get("nodes") or [])
                if (n.get("name") or {}).get("full")
            ]
            upsert_media_metadata(
                db,
                "manga",
                ext,
                genres=genres,
                creators=creators,
                volumes=m.get("volumes"),
                chapters=m.get("chapters"),
                release_year=year,
            )

    for mid, ext in id_map.items():
        if mid not in found_ids:
            upsert_media_metadata(db, item_type, ext, failed=True)


def _enrich_igdb_batch(db: Session, ext_ids: List[str]) -> None:
    from app.services.igdb import IGDBService

    id_map: Dict[int, str] = {}
    for ext in ext_ids[:25]:
        raw = ext.replace("igdb_", "").replace("game_", "").strip()
        if raw.isdigit():
            id_map[int(raw)] = ext
        else:
            upsert_media_metadata(db, "game", ext, failed=True)

    if not id_map:
        return

    token = IGDBService._get_access_token()
    client_id = getattr(settings, "TWITCH_CLIENT_ID", None)
    if not token or not client_id:
        return

    ids_csv = ",".join(str(i) for i in id_map.keys())
    body = (
        "fields id, first_release_date, genres.name, platforms.name, "
        "involved_companies.company.name, involved_companies.developer; "
        f"where id = ({ids_csv}); limit 25;"
    )
    req = urllib.request.Request(
        "https://api.igdb.com/v4/games",
        data=body.encode("utf-8"),
        method="POST",
        headers={
            "Client-ID": client_id,
            "Authorization": f"Bearer {token}",
            "User-Agent": settings.USER_AGENT,
            "Accept": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            if resp.status != 200:
                return
            items = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        logger.debug(f"IGDB batch metadata enrichment failed: {exc}")
        return

    found_ids: Set[int] = set()
    for g in items or []:
        gid = g.get("id")
        if gid not in id_map:
            continue
        found_ids.add(gid)
        ext = id_map[gid]
        genres = [x.get("name") for x in (g.get("genres") or []) if isinstance(x, dict) and x.get("name")]
        platforms = [x.get("name") for x in (g.get("platforms") or []) if isinstance(x, dict) and x.get("name")]
        devs = []
        all_cos = []
        for ic in g.get("involved_companies") or []:
            if not isinstance(ic, dict):
                continue
            cname = (ic.get("company") or {}).get("name")
            if cname:
                all_cos.append(cname)
                if ic.get("developer"):
                    devs.append(cname)
        studios = devs if devs else all_cos
        year = None
        if g.get("first_release_date"):
            try:
                year = datetime.fromtimestamp(int(g["first_release_date"]), tz=timezone.utc).year
            except Exception:
                year = None

        upsert_media_metadata(
            db,
            "game",
            ext,
            genres=genres,
            studios=studios,
            platforms=platforms,
            release_year=year,
        )

    for gid, ext in id_map.items():
        if gid not in found_ids:
            upsert_media_metadata(db, "game", ext, failed=True)


def _enrich_movies(db: Session, ext_ids: List[str]) -> None:
    from app.services.trakt import TraktService

    client_id = TraktService.get_client_id()
    if not client_id:
        return

    headers = {
        "Content-Type": "application/json",
        "trakt-api-version": "2",
        "trakt-api-key": client_id,
        "User-Agent": settings.USER_AGENT,
    }

    for ext in ext_ids[:20]:
        slug = ext.replace("trakt_", "").replace("omdb_", "").strip()
        if not slug:
            upsert_media_metadata(db, "movie", ext, failed=True)
            continue
        try:
            url = f"https://api.trakt.tv/movies/{urllib.parse.quote(slug)}?extended=full"
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=6) as resp:
                if resp.status != 200:
                    upsert_media_metadata(db, "movie", ext, failed=True)
                    continue
                data = json.loads(resp.read().decode("utf-8"))

            runtime = data.get("runtime")
            raw_genres = data.get("genres") or []
            genres = [g.replace("-", " ").title() for g in raw_genres if isinstance(g, str)]
            year = _extract_year(data.get("year") or data.get("released"))

            creators: List[str] = []
            try:
                p_url = f"https://api.trakt.tv/movies/{urllib.parse.quote(slug)}/people"
                p_req = urllib.request.Request(p_url, headers=headers)
                with urllib.request.urlopen(p_req, timeout=5) as p_resp:
                    if p_resp.status == 200:
                        p_data = json.loads(p_resp.read().decode("utf-8"))
                        directing = (p_data.get("crew") or {}).get("directing") or []
                        for entry in directing:
                            if entry.get("job") == "Director" or "Director" in (entry.get("jobs") or []):
                                name = (entry.get("person") or {}).get("name")
                                if name:
                                    creators.append(name)
            except Exception:
                pass

            upsert_media_metadata(
                db,
                "movie",
                ext,
                runtime_minutes=runtime,
                genres=genres,
                creators=creators,
                release_year=year,
            )
            time.sleep(0.12)
        except Exception as exc:
            logger.debug(f"Trakt movie metadata enrich error ({ext}): {exc}")
            upsert_media_metadata(db, "movie", ext, failed=True)


def _enrich_series(db: Session, ext_ids: List[str], item_type: str = "series") -> None:
    default_rt = 24 if item_type == "anime" else 42
    for ext in ext_ids[:15]:
        raw = ext.replace("tvm_", "").replace("tvm-", "").replace("tvmaze_", "").strip()
        if not raw.isdigit():
            upsert_media_metadata(db, item_type, ext, failed=True)
            continue
        try:
            url = f"https://api.tvmaze.com/shows/{raw}"
            req = urllib.request.Request(url, headers={"User-Agent": settings.USER_AGENT})
            with urllib.request.urlopen(req, timeout=6) as resp:
                if resp.status != 200:
                    upsert_media_metadata(db, item_type, ext, failed=True)
                    continue
                data = json.loads(resp.read().decode("utf-8"))

            runtime = data.get("averageRuntime") or data.get("runtime") or default_rt
            genres = data.get("genres") or []
            studios = []
            net = data.get("network") or data.get("webChannel")
            if isinstance(net, dict) and net.get("name"):
                studios.append(net["name"])
            year = _extract_year(data.get("premiered"))

            upsert_media_metadata(
                db,
                item_type,
                ext,
                runtime_minutes=runtime,
                genres=genres,
                studios=studios,
                release_year=year,
            )
            time.sleep(0.12)
        except Exception as exc:
            logger.debug(f"TVMaze {item_type} metadata enrich error ({ext}): {exc}")
            upsert_media_metadata(db, item_type, ext, failed=True)


def _inventaire_ext_to_uri(ext: str) -> Optional[str]:
    if not ext.startswith("inventaire-"):
        return None
    rest = ext[len("inventaire-"):]
    if "_" in rest:
        prefix, val = rest.split("_", 1)
        if prefix and val:
            return f"{prefix}:{val}"
    if ":" in rest:
        return rest
    return None


def _enrich_inventaire_books(db: Session, ext_ids: List[str]) -> None:
    from app.services.books import BookSearchService

    uri_to_ext: Dict[str, str] = {}
    for ext in ext_ids[:20]:
        uri = _inventaire_ext_to_uri(ext)
        if uri:
            uri_to_ext[uri] = ext
        else:
            upsert_media_metadata(db, "book", ext, failed=True)

    if not uri_to_ext:
        return

    try:
        uris_param = urllib.parse.quote("|".join(uri_to_ext.keys()), safe=":|")
        res = BookSearchService._inv_request(
            f"https://inventaire.io/api/entities/by-uris?uris={uris_param}", timeout=8
        )
        entities = (res or {}).get("entities") or {}
        if not entities:
            return

        # Collect work URIs referenced by edition entities (wdt:P629)
        work_uris: Set[str] = set()
        for uri in uri_to_ext:
            ent = entities.get(uri) or {}
            claims = ent.get("claims") or {}
            for w_uri in claims.get("wdt:P629") or []:
                if isinstance(w_uri, str) and w_uri not in entities:
                    work_uris.add(w_uri)

        if work_uris:
            w_list = list(work_uris)[:25]
            w_param = urllib.parse.quote("|".join(w_list), safe=":|")
            w_res = BookSearchService._inv_request(
                f"https://inventaire.io/api/entities/by-uris?uris={w_param}", timeout=8
            )
            entities.update((w_res or {}).get("entities") or {})

        # Collect author (P50), publisher (P123), genre (P136) URIs to resolve their labels in 1 batch
        rel_uris: Set[str] = set()
        for uri in uri_to_ext:
            ent = entities.get(uri) or {}
            claims = ent.get("claims") or {}
            work_ents = [entities.get(w) or {} for w in (claims.get("wdt:P629") or []) if isinstance(w, str)]
            for src in [ent, *work_ents]:
                sc = src.get("claims") or {}
                for prop in ("wdt:P50", "wdt:P123", "wdt:P136"):
                    for target_uri in sc.get(prop) or []:
                        if isinstance(target_uri, str) and target_uri not in entities:
                            rel_uris.add(target_uri)

        if rel_uris:
            r_list = list(rel_uris)
            for idx in range(0, len(r_list), 25):
                chunk = r_list[idx:idx + 25]
                r_param = urllib.parse.quote("|".join(chunk), safe=":|")
                r_res = BookSearchService._inv_request(
                    f"https://inventaire.io/api/entities/by-uris?uris={r_param}", timeout=8
                )
                entities.update((r_res or {}).get("entities") or {})

        def _label_for(target_uri: str) -> Optional[str]:
            e = entities.get(target_uri)
            if not isinstance(e, dict):
                return None
            lbl = BookSearchService._extract_inventaire_label(e)
            return lbl if lbl else None

        for uri, ext in uri_to_ext.items():
            ent = entities.get(uri)
            if not isinstance(ent, dict):
                upsert_media_metadata(db, "book", ext, failed=True)
                continue
            claims = ent.get("claims") or {}
            work_ents = [entities.get(w) or {} for w in (claims.get("wdt:P629") or []) if isinstance(w, str)]

            creators: List[str] = []
            studios: List[str] = []
            genres: List[str] = []
            page_count: Optional[int] = None
            year: Optional[int] = None

            for src in [ent, *work_ents]:
                sc = src.get("claims") or {}
                for a_uri in sc.get("wdt:P50") or []:
                    lbl = _label_for(a_uri) if isinstance(a_uri, str) else None
                    if lbl:
                        creators.append(lbl)
                for p_uri in sc.get("wdt:P123") or []:
                    lbl = _label_for(p_uri) if isinstance(p_uri, str) else None
                    if lbl:
                        studios.append(lbl)
                for g_uri in sc.get("wdt:P136") or []:
                    lbl = _label_for(g_uri) if isinstance(g_uri, str) else None
                    if lbl:
                        genres.append(lbl)
                if page_count is None:
                    p_vals = sc.get("wdt:P1104") or []
                    if p_vals and isinstance(p_vals[0], (int, float)) and p_vals[0] > 0:
                        page_count = int(p_vals[0])
                if year is None:
                    d_vals = sc.get("wdt:P577") or []
                    if d_vals:
                        year = _extract_year(d_vals[0])

            upsert_media_metadata(
                db,
                "book",
                ext,
                genres=genres,
                creators=creators,
                studios=studios,
                page_count=page_count,
                release_year=year,
            )
    except Exception as exc:
        logger.debug(f"Inventaire batch book metadata enrich error: {exc}")


def _enrich_books(db: Session, ext_ids: List[str]) -> None:
    inv_ids = [e for e in ext_ids if e.startswith("inventaire-")]
    other_ids = [e for e in ext_ids if not e.startswith("inventaire-")]

    if inv_ids:
        _enrich_inventaire_books(db, inv_ids)

    for ext in other_ids[:10]:
        try:
            if ext.startswith("gb_") or (not ext.startswith("ol_") and not ext.startswith("/")):
                vol_id = ext.replace("gb_", "").strip()
                url = f"https://www.googleapis.com/books/v1/volumes/{urllib.parse.quote(vol_id)}"
                req = urllib.request.Request(url, headers={"User-Agent": settings.USER_AGENT})
                with urllib.request.urlopen(req, timeout=6) as resp:
                    if resp.status != 200:
                        upsert_media_metadata(db, "book", ext, failed=True)
                        continue
                    data = json.loads(resp.read().decode("utf-8"))
                info = data.get("volumeInfo") or {}
                raw_cats = info.get("categories") or []
                genres: List[str] = []
                for c in raw_cats:
                    if isinstance(c, str):
                        parts = [p.strip() for p in c.split("/") if p.strip()]
                        if parts:
                            genres.append(parts[0])
                upsert_media_metadata(
                    db,
                    "book",
                    ext,
                    genres=genres,
                    creators=info.get("authors") or [],
                    studios=[info["publisher"]] if info.get("publisher") else [],
                    page_count=info.get("pageCount"),
                    release_year=_extract_year(info.get("publishedDate")),
                )
            else:
                work_id = ext.replace("ol_", "").strip()
                if not work_id.startswith("/"):
                    work_id = f"/works/{work_id}"
                url = f"https://openlibrary.org{work_id}.json"
                req = urllib.request.Request(url, headers={"User-Agent": settings.USER_AGENT})
                with urllib.request.urlopen(req, timeout=6) as resp:
                    if resp.status != 200:
                        upsert_media_metadata(db, "book", ext, failed=True)
                        continue
                    data = json.loads(resp.read().decode("utf-8"))
                subjects = (data.get("subjects") or [])[:5]
                upsert_media_metadata(
                    db,
                    "book",
                    ext,
                    genres=subjects,
                    release_year=_extract_year(data.get("first_publish_date")),
                )
            time.sleep(0.15)
        except Exception as exc:
            logger.debug(f"Book metadata enrich error ({ext}): {exc}")
            upsert_media_metadata(db, "book", ext, failed=True)


def _enrich_comics(db: Session, ext_ids: List[str]) -> None:
    from app.services.metron import MetronService

    for ext in ext_ids[:5]:
        clean = ext.replace("cv_vol_metron_series_", "metron_series_").replace("cv_issue_metron_issue_", "metron_issue_")
        if clean.startswith("cv_issue_") or clean.startswith("metron_issue_"):
            upsert_media_metadata(db, "comic", ext, failed=True)
            continue
        try:
            detail = MetronService.get_comic_volume_detail(clean)
            if not detail:
                upsert_media_metadata(db, "comic", ext, failed=True)
                continue
            pub = detail.get("publisher")
            pub_name = pub.get("name") if isinstance(pub, dict) else (pub if isinstance(pub, str) else None)
            genres = [
                g.get("name") if isinstance(g, dict) else str(g)
                for g in (detail.get("genres") or [])
                if g
            ]
            upsert_media_metadata(
                db,
                "comic",
                ext,
                genres=genres,
                studios=[pub_name] if pub_name else [],
                release_year=_extract_year(detail.get("start_year") or detail.get("first_air_date")),
            )
            time.sleep(0.2)
        except Exception as exc:
            logger.debug(f"Comic metadata enrich error ({ext}): {exc}")
            upsert_media_metadata(db, "comic", ext, failed=True)


def _run_enrichment_worker(items: List[Tuple[str, str]]) -> None:
    db = SessionLocal()
    try:
        by_type: Dict[str, List[str]] = {}
        for item_type, ext_id in items:
            by_type.setdefault(item_type, []).append(ext_id)

        if "anime" in by_type:
            _enrich_anilist_batch(db, "anime", by_type["anime"])
            db.commit()
        if "manga" in by_type:
            _enrich_anilist_batch(db, "manga", by_type["manga"])
            db.commit()
        if "game" in by_type:
            _enrich_igdb_batch(db, by_type["game"])
            db.commit()
        if "movie" in by_type:
            _enrich_movies(db, by_type["movie"])
            db.commit()
        if "series" in by_type:
            _enrich_series(db, by_type["series"])
            db.commit()
        if "book" in by_type:
            _enrich_books(db, by_type["book"])
            db.commit()
        if "comic" in by_type:
            _enrich_comics(db, by_type["comic"])
            db.commit()
    except Exception as exc:
        logger.warning(f"Stats metadata background enrichment failed: {exc}")
        db.rollback()
    finally:
        db.close()
        with _in_flight_lock:
            for pair in items:
                _in_flight.discard(pair)


def schedule_background_enrichment(missing_items: List[Tuple[str, str]]) -> int:
    """
    Queues uncached (item_type, external_id) pairs for non-blocking background enrichment,
    balanced round-robin across categories so no single category starves the others.
    Returns the number of items newly scheduled.
    """
    buckets: Dict[str, List[Tuple[str, str]]] = {}
    for item_type, ext_id in missing_items:
        t = item_type.lower().strip()
        ext = str(ext_id).strip()
        if not t or not ext or t in ("custom", "episode", "music"):
            continue
        buckets.setdefault(t, []).append((t, ext))

    interleaved: List[Tuple[str, str]] = []
    if buckets:
        keys = list(buckets.keys())
        idx = 0
        while len(interleaved) < _MAX_ENRICH_PER_TRIGGER * 2:
            added_any = False
            for k in keys:
                if idx < len(buckets[k]):
                    interleaved.append(buckets[k][idx])
                    added_any = True
            if not added_any:
                break
            idx += 1

    to_run: List[Tuple[str, str]] = []
    with _in_flight_lock:
        for pair in interleaved:
            if len(to_run) >= _MAX_ENRICH_PER_TRIGGER:
                break
            if pair not in _in_flight:
                _in_flight.add(pair)
                to_run.append(pair)

    if not to_run:
        return 0

    thread = threading.Thread(
        target=_run_enrichment_worker,
        args=(to_run,),
        name="stats-metadata-enricher",
        daemon=True,
    )
    thread.start()
    return len(to_run)


def ensure_metadata_cached_async(db: Session, item_type: Optional[str], external_id: Optional[str]) -> None:
    """
    Lightweight, non-blocking check called when a user adds/completes a media item:
    if (item_type, external_id) is not yet in media_metadata_cache, queues it for
    background enrichment so year-end Recaps and Stats stay instant without API spikes.
    """
    if not item_type or not external_id:
        return
    t = str(item_type).lower().strip()
    ext = str(external_id).strip()
    if t not in ("movie", "series", "anime", "book", "comic", "manga", "game") or not ext:
        return
    try:
        exists = (
            db.query(MediaMetadataCache.id)
            .filter(
                MediaMetadataCache.item_type == t,
                MediaMetadataCache.external_id == ext,
            )
            .first()
        )
        if not exists:
            schedule_background_enrichment([(t, ext)])
    except Exception:
        pass


_ep_rt_lock = threading.Lock()
_ep_rt_in_flight: Set[int] = set()
_ep_rt_checked_at: Dict[int, float] = {}
_EP_RT_COOLDOWN_SEC = 3600.0
_MAX_EP_RT_LISTS_PER_TRIGGER = 25


def _run_episode_runtime_backfill_worker(targets: List[Tuple[int, str]]) -> None:
    from app.models.list_item import ListItem
    from app.services.tvmaze import TVMazeService

    db = SessionLocal()
    try:
        for list_id, show_ext_id in targets:
            try:
                all_eps = TVMazeService.get_all_episodes(show_ext_id)
                if not all_eps:
                    continue
                rt_by_ext: Dict[str, int] = {}
                for ep in all_eps:
                    ep_id = ep.get("id")
                    rt = ep.get("runtime")
                    if ep_id and isinstance(rt, (int, float)) and rt > 0:
                        rt_by_ext[f"tvm-ep-{ep_id}"] = int(rt)
                if not rt_by_ext:
                    continue
                rows = (
                    db.query(ListItem)
                    .filter(
                        ListItem.list_id == list_id,
                        ListItem.runtime_minutes.is_(None),
                        ListItem.external_id.isnot(None),
                    )
                    .all()
                )
                updated = False
                for li in rows:
                    rt_val = rt_by_ext.get(str(li.external_id))
                    if rt_val:
                        li.runtime_minutes = rt_val
                        updated = True
                if updated:
                    db.commit()
            except Exception as exc:
                logger.debug(f"Episode runtime backfill error (list={list_id}, show={show_ext_id}): {exc}")
                db.rollback()
            finally:
                with _ep_rt_lock:
                    _ep_rt_checked_at[list_id] = time.time()
    finally:
        db.close()
        with _ep_rt_lock:
            for list_id, _ in targets:
                _ep_rt_in_flight.discard(list_id)


def schedule_episode_runtime_backfill(targets: List[Tuple[int, str]]) -> int:
    """
    Queues (tracking_list_id, show_external_id) pairs whose watched episodes lack
    exact ListItem.runtime_minutes for non-blocking background backfill from TVMaze.
    """
    now = time.time()
    to_run: List[Tuple[int, str]] = []
    seen_ids: Set[int] = set()
    with _ep_rt_lock:
        for list_id, show_ext_id in targets:
            if len(to_run) >= _MAX_EP_RT_LISTS_PER_TRIGGER:
                break
            if not list_id or not show_ext_id or list_id in seen_ids:
                continue
            if list_id in _ep_rt_in_flight:
                continue
            last_chk = _ep_rt_checked_at.get(list_id, 0.0)
            if now - last_chk < _EP_RT_COOLDOWN_SEC:
                continue
            seen_ids.add(list_id)
            _ep_rt_in_flight.add(list_id)
            to_run.append((list_id, str(show_ext_id)))

    if not to_run:
        return 0

    thread = threading.Thread(
        target=_run_episode_runtime_backfill_worker,
        args=(to_run,),
        name="episode-runtime-backfiller",
        daemon=True,
    )
    thread.start()
    return len(to_run)

