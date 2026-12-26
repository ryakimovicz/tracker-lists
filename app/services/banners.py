import json
import urllib.request
import urllib.parse
import concurrent.futures
from typing import List, Dict, Any
from app.core.config import settings
from app.services.igdb import IGDBService
from app.services.trakt import TraktService
from app.services.anilist import AnilistService

import re
import time
import threading

class BannerSearchResult:
    def __init__(self, title: str, image_url: str, category: str, origin: str = "", score: int = 0, kind: str = ""):
        self.title = title
        self.image_url = image_url
        self.category = category # 'game', 'anime', 'movie', 'series'
        self.origin = origin
        self.score = score
        self.kind = kind # 'wallpaper', 'banner', 'screenshot', 'artwork', etc.

    def to_dict(self) -> Dict[str, Any]:
        return {
            "title": self.title,
            "image_url": self.image_url,
            "category": self.category,
            "origin": self.origin
        }

class BannerService:
    _cache: Dict[str, Any] = {}
    _cache_lock = threading.Lock()
    _CACHE_TTL = 3600  # 1 hour
    _popular_cache: Dict[str, Any] = {}
    @staticmethod
    def _normalize_text(text: str) -> str:
        if not text:
            return ""
        return re.sub(r'[^a-z0-9]', '', text.lower())

    @staticmethod
    def _clean_query_terms(query: str) -> str:
        cleaned = re.sub(r'^(el|la|los|las|the|un|una)\s+', '', query.strip(), flags=re.IGNORECASE).strip()
        return cleaned if len(cleaned) >= 2 else query.strip()

    @classmethod
    def _generate_query_variants(cls, query: str) -> List[str]:
        q_raw = query.strip()
        variants = [q_raw]
        cleaned = cls._clean_query_terms(q_raw)
        if cleaned != q_raw:
            variants.append(cleaned)

        # Hyphens / Spaces
        if "-" in q_raw:
            variants.append(q_raw.replace("-", " "))
        if " " in q_raw:
            variants.append(q_raw.replace(" ", "-"))

        # Singular / Plural logic
        q_lower = q_raw.lower()
        if q_lower.endswith('s') and len(q_lower) > 3:
            variants.append(q_raw[:-1])
        elif not q_lower.endswith('s') and len(q_lower) >= 3:
            variants.append(q_raw + 's')

        # Gaming franchise common expansions
        if q_lower == "half":
            variants.extend(["half-life", "half life"])
        elif "half" in q_lower and "life" in q_lower:
            variants.extend(["half-life", "half life"])
        elif q_lower == "hollow":
            variants.extend(["hollow knight", "silksong"])

        # Deduplicate preserving order
        return list(dict.fromkeys([v for v in variants if len(v.strip()) >= 2]))

    @classmethod
    def _search_igdb(cls, query: str) -> List[BannerSearchResult]:
        if not query or not settings.TWITCH_CLIENT_ID:
            return []
        
        results = []
        seen_images = set()
        variants = cls._generate_query_variants(query)[:2]

        for term in variants:
            try:
                games = IGDBService.search_game_artworks_and_screenshots(term, limit=15)
                for g in games:
                    gname = g.get("name") or "Video Game"
                    
                    # Artworks in 1080p (up to 3 per game)
                    for art in g.get("artworks", [])[:3]:
                        img_id = art.get("image_id")
                        if img_id:
                            url = f"https://images.igdb.com/igdb/image/upload/t_1080p/{img_id}.jpg"
                            if url not in seen_images:
                                seen_images.add(url)
                                results.append(BannerSearchResult(
                                    title=gname,
                                    image_url=url,
                                    category="game",
                                    origin=gname,
                                    kind="artwork"
                                ))
                    
                    # Screenshots in 1080p (up to 3 per game)
                    for sc in g.get("screenshots", [])[:3]:
                        img_id = sc.get("image_id")
                        if img_id:
                            url = f"https://images.igdb.com/igdb/image/upload/t_1080p/{img_id}.jpg"
                            if url not in seen_images:
                                seen_images.add(url)
                                results.append(BannerSearchResult(
                                    title=gname,
                                    image_url=url,
                                    category="game",
                                    origin=gname,
                                    kind="screenshot"
                                ))
            except Exception as e:
                print(f"IGDB Banner Search Error: {e}")
            
        return results

    @classmethod
    def _search_anilist(cls, query: str) -> List[BannerSearchResult]:
        if not query:
            return []
        
        results = []
        seen_images = set()
        variants = cls._generate_query_variants(query)[:2]

        graphql_banner = """
        query ($search: String) {
          Page(page: 1, perPage: 15) {
            media(search: $search, sort: POPULARITY_DESC, isAdult: false) {
              type
              isAdult
              genres
              title { english romaji }
              bannerImage
            }
          }
        }
        """

        for term in variants:
            try:
                data = AnilistService._graphql_request(graphql_banner, {"search": term}, timeout=5)
                if data and isinstance(data, dict):
                    for m in data.get("data", {}).get("Page", {}).get("media", []):
                        if m.get("isAdult") or "Hentai" in m.get("genres", []) or "Ecchi" in m.get("genres", []):
                            continue
                        b_url = m.get("bannerImage")
                        m_type = (m.get("type") or "ANIME").lower()
                        cat = "manga" if m_type == "manga" else "anime"
                        t = m.get("title", {}).get("english") or m.get("title", {}).get("romaji") or ("Manga" if cat == "manga" else "Anime")
                        if b_url and b_url not in seen_images:
                            seen_images.add(b_url)
                            results.append(BannerSearchResult(
                                title=t,
                                image_url=b_url,
                                category=cat,
                                origin=t
                            ))
            except Exception as e:
                print(f"AniList Banner Search Error: {e}")
            
        return results

    @classmethod
    def _search_fanart_movies(cls, query: str) -> List[BannerSearchResult]:
        if not query:
            return []
            
        results = []
        seen_images = set()
        variants = cls._generate_query_variants(query)[:2]
        
        for term in variants:
            banners = TraktService.search_movie_banners(term)
            for b in banners:
                img_url = b.get("image_url")
                if img_url and img_url not in seen_images:
                    seen_images.add(img_url)
                    results.append(BannerSearchResult(
                        title=b.get("title", ""),
                        image_url=img_url,
                        category="movie",
                        origin=b.get("origin", ""),
                        kind=b.get("kind", "wallpaper")
                    ))

        return results

    @classmethod
    def _search_tvmaze(cls, query: str, raw_query: str = "") -> List[BannerSearchResult]:
        if not query and not raw_query:
            return []
            
        results = []
        seen_images = set()
        search_terms = cls._generate_query_variants(raw_query or query)[:2]

        shows_to_process = []
        seen_show_ids = set()

        for term in search_terms:
            encoded = urllib.parse.quote(term)
            url = f"https://api.tvmaze.com/search/shows?q={encoded}"
            try:
                req = urllib.request.Request(url, headers={"User-Agent": settings.USER_AGENT})
                with urllib.request.urlopen(req, timeout=2.0) as resp:
                    if resp.status == 200:
                        shows = json.loads(resp.read().decode())
                        for s in shows[:4]:
                            show = s.get("show", {}) or {}
                            show_id = show.get("id")
                            if show_id and show_id not in seen_show_ids:
                                seen_show_ids.add(show_id)
                                sname = show.get("name") or "Series"
                                genres = show.get("genres") or []
                                lang = show.get("language") or ""
                                show_type = show.get("type") or ""
                                show_cat = "anime" if ("Anime" in genres or (lang == "Japanese" and show_type == "Animation")) else "series"
                                externals = show.get("externals", {}) or {}
                                thetvdb_id = externals.get("thetvdb")
                                imdb_id = externals.get("imdb")
                                shows_to_process.append((show_id, sname, thetvdb_id, imdb_id, show_cat))
            except Exception:
                pass

        def process_show_images(show_tuple):
            show_id, sname, thetvdb_id, imdb_id, show_cat = show_tuple
            show_res = []

            # 1. Fanart.tv Series Backgrounds
            if thetvdb_id or imdb_id:
                lookup_id = thetvdb_id or imdb_id
                try:
                    from app.services.fanart import FanartService
                    fan_data = FanartService.get_tv_images(str(lookup_id), timeout=1.8)
                    if fan_data and isinstance(fan_data, dict):
                        for bg in (fan_data.get("showbackground") or [])[:3]:
                            bg_url = bg.get("url")
                            if bg_url:
                                show_res.append(BannerSearchResult(
                                    title=sname,
                                    image_url=bg_url,
                                    category=show_cat,
                                    origin=sname,
                                    kind="wallpaper"
                                ))
                        for tb in (fan_data.get("tvthumb") or [])[:2]:
                            tb_url = tb.get("url")
                            if tb_url:
                                show_res.append(BannerSearchResult(
                                    title=sname,
                                    image_url=tb_url,
                                    category=show_cat,
                                    origin=sname,
                                    kind="banner"
                                ))
                except Exception:
                    pass

            # 2. TVMaze Images
            if show_id:
                img_url = f"https://api.tvmaze.com/shows/{show_id}/images"
                req_img = urllib.request.Request(img_url, headers={"User-Agent": settings.USER_AGENT})
                try:
                    with urllib.request.urlopen(req_img, timeout=1.8) as r_img:
                        if r_img.status == 200:
                            images_data = json.loads(r_img.read().decode())
                            for im in images_data:
                                im_type = im.get("type")
                                if im_type in ("background", "banner"):
                                    resolutions = im.get("resolutions", {})
                                    orig = resolutions.get("original", {}).get("url")
                                    if orig:
                                        show_res.append(BannerSearchResult(
                                            title=sname,
                                            image_url=orig,
                                            category=show_cat,
                                            origin=sname,
                                            kind="banner" if im_type == "banner" else "wallpaper"
                                        ))
                except Exception:
                    pass

            return show_res

        with concurrent.futures.ThreadPoolExecutor(max_workers=5) as tv_executor:
            future_to_show = {tv_executor.submit(process_show_images, sh): sh for sh in shows_to_process[:5]}
            for future in concurrent.futures.as_completed(future_to_show):
                try:
                    for r in future.result():
                        if r.image_url not in seen_images:
                            seen_images.add(r.image_url)
                            results.append(r)
                except Exception:
                    pass
                
        return results

    @classmethod
    def _search_metron(cls, query: str) -> List[BannerSearchResult]:
        if not query:
            return []
        from app.services.metron import MetronService, _metron_request, _get_persistent_cache, _set_persistent_cache

        results = []
        seen_images = set()
        series_term, year_began, issue_num = MetronService.parse_comic_query(query)
        target_num = issue_num if issue_num is not None else "1"
        variants = cls._generate_query_variants(series_term)[:2]

        for term in variants:
            try:
                yr_key = f"_{year_began}" if year_began is not None else ""
                cache_key = f"metron_issue_banners_{term.lower()}{yr_key}_{target_num}"
                data = _get_persistent_cache(cache_key, ttl=86400 * 7)
                if not data:
                    params = {"series_name": term, "number": target_num, "limit": 10 if issue_num is not None else 8}
                    if year_began is not None:
                        params["series_year_began"] = year_began
                    data = _metron_request("issue/", params)
                    if data:
                        _set_persistent_cache(cache_key, data)
                if data and data.get("results"):
                    for iss in data["results"]:
                        img_url = iss.get("image")
                        s_info = iss.get("series") or {}
                        s_name = s_info.get("name") or iss.get("issue") or "Comic"
                        s_yr = s_info.get("year_began")
                        if s_yr and f"({s_yr})" not in s_name:
                            s_name = f"{s_name} ({s_yr})"
                        iss_num = iss.get("number")
                        display_title = f"{s_name} #{iss_num}" if iss_num is not None and f"#{iss_num}" not in s_name else s_name
                        if img_url and img_url not in seen_images:
                            seen_images.add(img_url)
                            results.append(BannerSearchResult(
                                title=display_title,
                                image_url=img_url,
                                category="comic",
                                origin=s_name,
                                kind="comic"
                            ))
            except Exception as e:
                print(f"Metron Banner Search Error: {e}")

            if len(results) >= 8:
                break

        # If a bare trailing number/year returned nothing, fall back to searching the full string for #1
        if not results and (issue_num is not None or year_began is not None):
            try:
                fallback_key = f"metron_issue_banners_{query.strip().lower()}_1"
                data = _get_persistent_cache(fallback_key, ttl=86400 * 7)
                if not data:
                    data = _metron_request("issue/", {"series_name": query.strip(), "number": "1", "limit": 8})
                    if data:
                        _set_persistent_cache(fallback_key, data)
                if data and data.get("results"):
                    for iss in data["results"]:
                        img_url = iss.get("image")
                        s_info = iss.get("series") or {}
                        s_name = s_info.get("name") or iss.get("issue") or "Comic"
                        s_yr = s_info.get("year_began")
                        if s_yr and f"({s_yr})" not in s_name:
                            s_name = f"{s_name} ({s_yr})"
                        iss_num = iss.get("number")
                        display_title = f"{s_name} #{iss_num}" if iss_num is not None and f"#{iss_num}" not in s_name else s_name
                        if img_url and img_url not in seen_images:
                            seen_images.add(img_url)
                            results.append(BannerSearchResult(
                                title=display_title,
                                image_url=img_url,
                                category="comic",
                                origin=s_name,
                                kind="comic"
                            ))
            except Exception as e:
                print(f"Metron Banner Fallback Error: {e}")

        return results

    @classmethod
    def _search_books(cls, query: str) -> List[BannerSearchResult]:
        if not query:
            return []
        
        results = []
        seen_images = set()
        try:
            from app.services.books import BookSearchService
            books_data = BookSearchService.search_books(query)
            for b in books_data[:8]:
                if b.image_url and b.image_url not in seen_images:
                    seen_images.add(b.image_url)
                    results.append(BannerSearchResult(
                        title=b.title,
                        image_url=b.image_url,
                        category="book",
                        origin=b.title,
                        kind="book"
                    ))
        except Exception as e:
            print(f"Book Banner Search Error: {e}")

        return results

    @classmethod
    def _search_music(cls, query: str, target_type: str = "banner") -> List[BannerSearchResult]:
        # Music banner search disabled to eliminate all Last.fm/Deezer network calls
        return []

        results = []
        seen_images = set()

        try:
            # 1. Query Last.fm for artist info and MBID
            clean_q = urllib.parse.quote(query.strip())
            lfm_url = f"https://ws.audioscrobbler.com/2.0/?method=artist.getinfo&artist={clean_q}&api_key={settings.LASTFM_API_KEY}&format=json"
            req_lfm = urllib.request.Request(lfm_url, headers={"User-Agent": settings.USER_AGENT})
            with urllib.request.urlopen(req_lfm, timeout=3.5) as lfm_resp:
                if lfm_resp.status == 200:
                    lfm_data = json.loads(lfm_resp.read().decode('utf-8', errors='replace'))
                    art_obj = lfm_data.get("artist", {})
                    mbid = art_obj.get("mbid")
                    art_name = art_obj.get("name") or query

                    if mbid:
                        # 2. Query Fanart.tv for widescreen music banners and artist wallpapers
                        try:
                            from app.services.fanart import FanartService
                            fan_data = FanartService.get_music_images(mbid, timeout=3.0)
                            if fan_data and isinstance(fan_data, dict):
                                # Horizontal banners (for banner modal)
                                    if target_type == "banner":
                                        for b in fan_data.get("musicbanner", [])[:3]:
                                            b_url = b.get("url")
                                            if b_url and b_url not in seen_images:
                                                seen_images.add(b_url)
                                                results.append(BannerSearchResult(
                                                    title=art_name,
                                                    image_url=b_url,
                                                    category="music",
                                                    origin=f"Artista • {art_name}",
                                                    kind="banner"
                                                ))
                                        # Also include wallpapers as banner options
                                        for bg in fan_data.get("artistbackground", [])[:3]:
                                            bg_url = bg.get("url")
                                            if bg_url and bg_url not in seen_images:
                                                seen_images.add(bg_url)
                                                results.append(BannerSearchResult(
                                                    title=art_name,
                                                    image_url=bg_url,
                                                    category="music",
                                                    origin=f"Artista • {art_name}",
                                                    kind="wallpaper"
                                                ))
                                    else:
                                        # Full widescreen 1920x1080 wallpapers (for background modal)
                                        for bg in fan_data.get("artistbackground", [])[:4]:
                                            bg_url = bg.get("url")
                                            if bg_url and bg_url not in seen_images:
                                                seen_images.add(bg_url)
                                                results.append(BannerSearchResult(
                                                    title=art_name,
                                                    image_url=bg_url,
                                                    category="music",
                                                    origin=f"Artista • {art_name}",
                                                    kind="wallpaper"
                                                ))
                        except Exception:
                            pass
        except Exception as e:
            pass

        return results

    @classmethod
    def _calculate_relevance(cls, item: BannerSearchResult, clean_query: str, raw_query: str, target_type: str = "banner") -> int:
        score = 0
        name_norm = cls._normalize_text(item.title)
        origin_norm = cls._normalize_text(item.origin)
        
        query_norm_clean = cls._normalize_text(clean_query)
        query_norm_raw = cls._normalize_text(raw_query)

        # Level 1: Absolute exact match on origin or title (e.g. searched 'half' and origin is 'Half')
        if origin_norm == query_norm_raw or origin_norm == query_norm_clean:
            score += 10000 + max(0, 50 - len(origin_norm))
        elif name_norm == query_norm_raw or name_norm == query_norm_clean:
            score += 9500 + max(0, 50 - len(name_norm))

        # Level 2: Starts with exact word/prefix (e.g. searched 'half' and origin is 'Half-Life')
        elif origin_norm.startswith(query_norm_raw) or origin_norm.startswith(query_norm_clean):
            score += 7500 + max(0, 50 - len(origin_norm))
        elif name_norm.startswith(query_norm_raw) or name_norm.startswith(query_norm_clean):
            score += 7000 + max(0, 50 - len(name_norm))

        # Level 3: Singular / Plural match
        else:
            variants = [cls._normalize_text(v) for v in cls._generate_query_variants(raw_query)]
            matched_var = False
            for v in variants:
                if v == origin_norm:
                    score += 6500
                    matched_var = True
                    break
                if origin_norm.startswith(v):
                    score += 6000
                    matched_var = True
                    break

            # Level 4: Contains query phrase anywhere inside
            if not matched_var:
                if query_norm_raw in origin_norm or query_norm_clean in origin_norm:
                    score += 4500 + max(0, 30 - len(origin_norm))
                elif query_norm_raw in name_norm or query_norm_clean in name_norm:
                    score += 4000 + max(0, 30 - len(name_norm))

        # Level 5: Token overlaps
        tokens = [cls._normalize_text(w) for w in f"{clean_query} {raw_query}".split() if len(w) >= 2]
        matches = 0
        for t in tokens:
            if t in name_norm or t in origin_norm:
                matches += 1

        if matches > 0:
            score += (matches * 300)

        # Contextual boost: Banner vs Background priority
        kind = getattr(item, 'kind', '')
        if target_type == "background":
            if kind in ("wallpaper", "screenshot"):
                score += 800
            elif kind == "artwork":
                score += 400
        else:
            # Banner mode
            if kind in ("banner", "header"):
                score += 800
            elif kind in ("artwork", "wallpaper"):
                score += 400
            
        return score

    _POPULAR_DB_CACHE_KEY = "artwork_banners_trending_v1"
    _popular_refresh_lock = threading.Lock()
    _popular_refresh_in_progress = False

    @classmethod
    def _load_popular_from_db(cls) -> Dict[str, Any]:
        from app.core.database import SessionLocal
        from app.models.explore_cache import ExploreGlobalCache
        db = SessionLocal()
        try:
            row = db.query(ExploreGlobalCache).filter(
                ExploreGlobalCache.cache_key == cls._POPULAR_DB_CACHE_KEY
            ).first()
            if row and row.payload_json:
                parsed = json.loads(row.payload_json)
                if isinstance(parsed, dict) and isinstance(parsed.get("items"), list) and parsed["items"]:
                    return {
                        "data": parsed["items"],
                        "source_updated_at": float(parsed.get("source_updated_at") or 0),
                        "time": float(row.updated_at or 0),
                    }
        except Exception as e:
            print(f"Error loading trending banners cache from DB: {e}")
        finally:
            db.close()
        return {}

    @classmethod
    def _save_popular_to_db(cls, items: List[Dict[str, Any]], source_updated_at: float) -> None:
        if not items:
            return
        from app.core.database import SessionLocal
        from app.models.explore_cache import ExploreGlobalCache
        db = SessionLocal()
        try:
            now_ts = time.time()
            payload_str = json.dumps(
                {"source_updated_at": source_updated_at, "items": items},
                ensure_ascii=False,
            )
            row = db.query(ExploreGlobalCache).filter(
                ExploreGlobalCache.cache_key == cls._POPULAR_DB_CACHE_KEY
            ).first()
            if row:
                row.payload_json = payload_str
                row.updated_at = now_ts
            else:
                row = ExploreGlobalCache(
                    cache_key=cls._POPULAR_DB_CACHE_KEY,
                    payload_json=payload_str,
                    updated_at=now_ts,
                )
                db.add(row)
            db.commit()
        except Exception as e:
            db.rollback()
            print(f"Error saving trending banners cache to DB: {e}")
        finally:
            db.close()

    @classmethod
    def _build_trending_banners(cls, trending_items: List[Any], source_updated_at: float) -> List[Dict[str, Any]]:
        category_order = ("movie", "series", "anime", "book", "comic", "manga", "game")
        trending_by_cat: Dict[str, List[Any]] = {cat: [] for cat in category_order}
        for item in trending_items:
            cat = (getattr(item, "item_type", "") or "").lower()
            if cat in trending_by_cat:
                trending_by_cat[cat].append(item)

        buckets: Dict[str, List[Dict[str, Any]]] = {cat: [] for cat in category_order}
        seen_urls = set()

        def _append_unique(cat: str, title: str, img_url: str, origin: str = "") -> None:
            if not img_url or img_url in seen_urls:
                return
            seen_urls.add(img_url)
            buckets[cat].append({
                "title": title,
                "image_url": img_url,
                "category": cat,
                "origin": origin or title,
            })

        # Books and comics directly use trending covers from Explore (0 external API calls)
        for cat in ("book", "comic"):
            for item in trending_by_cat[cat][:6]:
                img = getattr(item, "image_url", None)
                title = (getattr(item, "title", "") or "").strip()
                if img and title:
                    _append_unique(cat, title, img, title)

        # Widescreen banner/artwork lookup for top trending titles of movie, series, anime, manga, game
        lookup_tasks = []
        for cat in ("movie", "series", "anime", "manga", "game"):
            for item in trending_by_cat[cat][:4]:
                title = (getattr(item, "title", "") or "").strip()
                if title:
                    lookup_tasks.append((title, cat))

        if lookup_tasks:
            with concurrent.futures.ThreadPoolExecutor(max_workers=10) as executor:
                future_map = {}
                for title, cat in lookup_tasks:
                    if cat == "game":
                        f = executor.submit(cls._search_igdb, title)
                    elif cat in ("anime", "manga"):
                        f = executor.submit(cls._search_anilist, title)
                    elif cat == "movie":
                        f = executor.submit(cls._search_fanart_movies, title)
                    else:
                        f = executor.submit(cls._search_tvmaze, title, title)
                    future_map[f] = (title, cat)

                for future in concurrent.futures.as_completed(future_map):
                    title, cat = future_map[future]
                    try:
                        res = future.result() or []
                        matched = [r for r in res if r.category == cat] or res
                        added = 0
                        for r in matched:
                            if r.image_url and r.image_url not in seen_urls:
                                _append_unique(cat, r.title or title, r.image_url, r.origin or title)
                                added += 1
                                if added >= 2:
                                    break
                    except Exception:
                        pass

        # Fallback for manga (and any visual category that returned empty) using trending covers
        for cat in ("manga", "anime", "movie", "series", "game"):
            if len(buckets[cat]) < 3:
                for item in trending_by_cat[cat][:6]:
                    img = getattr(item, "image_url", None)
                    title = (getattr(item, "title", "") or "").strip()
                    if img and title:
                        _append_unique(cat, title, img, title)
                    if len(buckets[cat]) >= 6:
                        break

        # Interleave round-robin across all 7 categories
        interleaved: List[Dict[str, Any]] = []
        max_len = max((len(v) for v in buckets.values()), default=0)
        for idx in range(max_len):
            for cat in category_order:
                bucket = buckets[cat]
                if idx < len(bucket):
                    interleaved.append(bucket[idx])

        final_res = interleaved[:60]
        if final_res:
            now_ts = time.time()
            with cls._cache_lock:
                cls._popular_cache = {
                    "data": final_res,
                    "source_updated_at": source_updated_at,
                    "time": now_ts,
                }
            cls._save_popular_to_db(final_res, source_updated_at)
        return final_res

    @classmethod
    def _trigger_background_popular_refresh(cls, trending_items: List[Any], source_updated_at: float) -> None:
        with cls._popular_refresh_lock:
            if cls._popular_refresh_in_progress:
                return
            cls._popular_refresh_in_progress = True

        def _worker():
            try:
                cls._build_trending_banners(trending_items, source_updated_at)
            except Exception as e:
                print(f"Background trending banners refresh error: {e}")
            finally:
                with cls._popular_refresh_lock:
                    cls._popular_refresh_in_progress = False

        threading.Thread(target=_worker, daemon=True).start()

    @classmethod
    def get_popular_suggestions(cls) -> List[Dict[str, Any]]:
        from app.api.v1.search import get_cached_explore_trending_snapshot

        source_updated_at, trending_items = get_cached_explore_trending_snapshot()

        with cls._cache_lock:
            cached = cls._popular_cache.get("data")
            cached_source_ts = float(cls._popular_cache.get("source_updated_at") or 0)
            if cached:
                if cached_source_ts < source_updated_at:
                    cls._trigger_background_popular_refresh(trending_items, source_updated_at)
                return cached

        db_entry = cls._load_popular_from_db()
        if db_entry and db_entry.get("data"):
            with cls._cache_lock:
                cls._popular_cache = db_entry
            if float(db_entry.get("source_updated_at") or 0) < source_updated_at:
                cls._trigger_background_popular_refresh(trending_items, source_updated_at)
            return db_entry["data"]

        # First-ever run when no snapshot exists in RAM or DB
        return cls._build_trending_banners(trending_items, source_updated_at)

    @classmethod
    def search_all(cls, query: str, target_type: str = "banner") -> List[Dict[str, Any]]:
        if not query or len(query.strip()) < 2:
            return cls.get_popular_suggestions()

        raw_query = query.strip().lower()
        clean_query = cls._clean_query_terms(query).lower()
        search_term = clean_query if len(clean_query) >= 2 else raw_query

        cache_key = f"{target_type}:{raw_query}"
        now = time.time()
        with cls._cache_lock:
            if cache_key in cls._cache:
                entry = cls._cache[cache_key]
                if (now - entry["time"]) < cls._CACHE_TTL:
                    return entry["data"]

        all_results = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as executor:
            f_igdb = executor.submit(cls._search_igdb, search_term)
            f_ani = executor.submit(cls._search_anilist, search_term)
            f_movies = executor.submit(cls._search_fanart_movies, search_term)
            f_tv = executor.submit(cls._search_tvmaze, clean_query, raw_query)
            f_books = executor.submit(cls._search_books, search_term)
            f_comic = executor.submit(cls._search_metron, search_term)

            for future in (f_igdb, f_ani, f_movies, f_tv, f_books, f_comic):
                try:
                    res = future.result()
                    all_results.extend(res)
                except Exception:
                    pass

        # Compute relevance scores
        for item in all_results:
            item.score = cls._calculate_relevance(item, clean_query, raw_query, target_type=target_type)

        # Sort by relevance score descending
        all_results.sort(key=lambda x: x.score, reverse=True)

        seen_urls = set()
        deduped = []
        for r in all_results:
            if r.image_url and r.image_url not in seen_urls:
                seen_urls.add(r.image_url)
                deduped.append(r.to_dict())

        final_data = deduped[:60]
        with cls._cache_lock:
            cls._cache[cache_key] = {"data": final_data, "time": now}
            # Limit cache size to 500 items
            if len(cls._cache) > 500:
                oldest_key = min(cls._cache.keys(), key=lambda k: cls._cache[k]["time"])
                cls._cache.pop(oldest_key, None)

        return final_data
