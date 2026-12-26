import json
import urllib.request
import urllib.parse
import re
import time
import threading
import concurrent.futures
from typing import List, Dict, Any
from app.core.config import settings
from app.services.igdb import IGDBService
from app.services.trakt import TraktService
from app.services.books import BookSearchService
from app.services.anilist import AnilistService

class CharacterSearchResult:
    def __init__(self, name: str, image_url: str, category: str, origin: str = "", score: int = 0):
        self.name = name
        self.image_url = image_url
        self.category = category # 'anime', 'comic', 'game', 'series', 'movie', 'book', 'manga'
        self.origin = origin
        self.score = score

    def to_dict(self) -> Dict[str, Any]:
        return {
            "name": self.name,
            "image_url": self.image_url,
            "category": self.category,
            "origin": self.origin
        }

class CharacterService:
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
        variants = []
        
        # 1. Primary individual tokens & aliases
        tokens = re.findall(r'\b[\w\'-]+\b', query)
        for t in tokens:
            if len(t) >= 2:
                variants.append(t)
                if t.lower() == "gman":
                    variants.append("g-man")
                if t.lower() == "g-man":
                    variants.append("gman")
                if t.lower() == "spiderman":
                    variants.append("spider-man")

        # 2. Full query and hyphen/space variants
        variants.append(query.strip())
        if "-" in query:
            variants.append(query.replace("-", " "))
            variants.append(query.replace("-", ""))
        if " " in query:
            variants.append(query.replace(" ", "-"))

        # 3. Singular / Plural logic
        q_lower = query.lower()
        if q_lower.endswith('s') and len(q_lower) > 3:
            variants.append(query[:-1])
        elif not q_lower.endswith('s') and len(q_lower) >= 3:
            variants.append(query + 's')

        # 4. Aliases and franchise expansions
        if "gman" in q_lower:
            variants.append(re.sub(r'\bgman\b', 'g-man', query, flags=re.IGNORECASE))
        if "g-man" in q_lower:
            variants.append(re.sub(r'\bg-man\b', 'gman', query, flags=re.IGNORECASE))
        if "spiderman" in q_lower:
            variants.append(re.sub(r'\bspiderman\b', 'spider-man', query, flags=re.IGNORECASE))
        if "pacman" in q_lower:
            variants.append(re.sub(r'\bpacman\b', 'pac-man', query, flags=re.IGNORECASE))

        # Gaming franchise helpers
        if q_lower == "half":
            variants.extend(["half-life", "half life", "gordon freeman"])
        elif "half" in q_lower and "life" in q_lower:
            variants.extend(["half-life", "half life", "half-life 2", "gordon freeman"])
        elif q_lower == "hollow":
            variants.extend(["hollow knight", "silksong", "hollow knight silksong"])
        elif "hollow" in q_lower and "knight" in q_lower:
            variants.extend(["hollow knight", "silksong", "hollow knight silksong"])

        return list(dict.fromkeys([v for v in variants if len(v.strip()) >= 2]))


    @classmethod
    def _search_anilist(cls, query: str) -> List[CharacterSearchResult]:
        if not query:
            return []
        
        variants = cls._generate_query_variants(query)
        results = []
        seen_names = set()

        # 1. Search characters directly
        graphql_char_query = """
        query ($search: String) {
          Page(page: 1, perPage: 10) {
            characters(search: $search, sort: FAVOURITES_DESC) {
              id
              name {
                full
                native
                alternative
              }
              image {
                large
                medium
              }
              media(page: 1, perPage: 1) {
                nodes {
                  title {
                    english
                    romaji
                  }
                  type
                }
              }
            }
          }
        }
        """

        # 2. Search anime/manga titles to extract their main cast and official cover
        graphql_media_query = """
        query ($search: String) {
          Page(page: 1, perPage: 3) {
            media(search: $search, sort: POPULARITY_DESC, isAdult: false) {
              id
              isAdult
              genres
              title {
                english
                romaji
              }
              coverImage {
                large
              }
              characters(perPage: 8, sort: FAVOURITES_DESC) {
                nodes {
                  name {
                    full
                    native
                  }
                  image {
                    large
                  }
                }
              }
            }
          }
        }
        """

        for term in variants[:3]:
            # Direct character query
            try:
                data = AnilistService._graphql_request(graphql_char_query, {"search": term}, timeout=5)
                if data and isinstance(data, dict):
                    characters = data.get("data", {}).get("Page", {}).get("characters", [])
                    for ch in characters:
                        name_obj = ch.get("name", {})
                        full_name = name_obj.get("full") or name_obj.get("native") or "Unknown Character"
                        if full_name in seen_names:
                            continue
                        seen_names.add(full_name)

                        img_obj = ch.get("image", {})
                        img_url = img_obj.get("large") or img_obj.get("medium")
                        
                        origin = ""
                        media_nodes = ch.get("media", {}).get("nodes", [])
                        if media_nodes:
                            first_media = media_nodes[0]
                            title_obj = first_media.get("title", {})
                            origin = title_obj.get("english") or title_obj.get("romaji") or ""

                        if img_url and not img_url.endswith("default.jpg"):
                            results.append(CharacterSearchResult(
                                name=full_name,
                                image_url=img_url,
                                category="anime",
                                origin=origin
                            ))
            except Exception as e:
                print(f"AniList Character Search Error: {e}")

            # Media cast query (when searching anime titles like "Death Note", "Attack on Titan", "Bleach")
            try:
                data = AnilistService._graphql_request(graphql_media_query, {"search": term}, timeout=5)
                if data and isinstance(data, dict):
                    media_list = data.get("data", {}).get("Page", {}).get("media", [])
                    for m in media_list:
                        m_title = m.get("title", {}).get("english") or m.get("title", {}).get("romaji") or "Anime"
                        cover_url = m.get("coverImage", {}).get("large")
                        if cover_url and m_title not in seen_names:
                            seen_names.add(m_title)
                            results.append(CharacterSearchResult(
                                name=m_title,
                                image_url=cover_url,
                                category="anime",
                                origin=m_title
                            ))

                        cast_chars = m.get("characters", {}).get("nodes", [])
                        for c in cast_chars:
                            c_name = c.get("name", {}).get("full") or c.get("name", {}).get("native")
                            c_img = c.get("image", {}).get("large")
                            if c_name and c_img and c_name not in seen_names:
                                seen_names.add(c_name)
                                results.append(CharacterSearchResult(
                                    name=c_name,
                                    image_url=c_img,
                                    category="anime",
                                    origin=m_title
                                ))
            except Exception as e:
                print(f"AniList Media Cast Search Error: {e}")
                
            if len(results) >= 12:
                break

        return results


    @classmethod
    def _search_metron(cls, query: str, offset: int = 0, limit: int = 4) -> List[CharacterSearchResult]:
        if not query:
            return []
        from app.services.metron import MetronService, _metron_request, _get_persistent_cache, _set_persistent_cache
        
        q_clean = query.strip()
        series_term, year_began, issue_num = MetronService.parse_comic_query(q_clean)
        q_lower = series_term.lower()
        results: List[CharacterSearchResult] = []
        seen_names = set()
        seen_images = set()
        candidates: List[dict] = []

        # 0. Include comic issue covers (specific issue # / year if provided, otherwise #1 covers) on first page
        if offset == 0:
            target_num = issue_num if issue_num is not None else "1"
            cover_limit = 8 if issue_num is not None else 6
            yr_key = f"_{year_began}" if year_began is not None else ""
            try:
                iss_cache_key = f"metron_issue_avatars_{series_term.lower()}{yr_key}_{target_num}"
                iss_data = _get_persistent_cache(iss_cache_key, ttl=86400 * 7)
                if not iss_data:
                    iss_params = {"series_name": series_term, "number": target_num, "limit": cover_limit}
                    if year_began is not None:
                        iss_params["series_year_began"] = year_began
                    iss_data = _metron_request("issue/", iss_params)
                    if iss_data:
                        _set_persistent_cache(iss_cache_key, iss_data)
                if iss_data and iss_data.get("results"):
                    for iss in iss_data["results"][:cover_limit]:
                        img_url = iss.get("image")
                        s_info = iss.get("series") or {}
                        s_name = s_info.get("name") or iss.get("issue") or "Comic"
                        s_yr = s_info.get("year_began")
                        if s_yr and f"({s_yr})" not in s_name:
                            s_name = f"{s_name} ({s_yr})"
                        iss_num = iss.get("number")
                        display_name = f"{s_name} #{iss_num}" if iss_num is not None and f"#{iss_num}" not in s_name else s_name
                        if img_url and img_url not in seen_images:
                            seen_images.add(img_url)
                            results.append(CharacterSearchResult(
                                name=display_name,
                                image_url=img_url,
                                category="comic",
                                origin=s_name,
                                score=900 if issue_num is not None or year_began is not None else 500
                            ))
            except Exception as e:
                print(f"Metron Issue Cover Search Error: {e}")

        # 1. Search primary query term and common comic alias if applicable
        terms = [series_term]
        alter_egos = {
            "flash": ["wally west"],
            "batman": ["bruce wayne"],
            "superman": ["clark kent"],
            "spider-man": ["peter parker", "miles morales"],
            "spiderman": ["peter parker", "miles morales"],
            "wolverine": ["logan"],
            "iron man": ["tony stark"],
            "ironman": ["tony stark"],
            "captain america": ["steve rogers"],
            "green lantern": ["hal jordan"],
            "robin": ["dick grayson"],
            "nightwing": ["dick grayson"],
            "daredevil": ["matt murdock"],
            "hulk": ["bruce banner"]
        }
        if q_lower in alter_egos:
            terms.extend(alter_egos[q_lower])

        for term in terms[:2]:
            try:
                cache_key = f"metron_char_list_{term.lower()}"
                data = _get_persistent_cache(cache_key, ttl=86400 * 7)
                if not data:
                    data = _metron_request("character/", {"name": term})
                    if data:
                        _set_persistent_cache(cache_key, data)

                if data and data.get("results"):
                    candidates.extend(data["results"])
            except Exception as e:
                print(f"Metron Character Search List Error: {e}")

        if not candidates:
            return results

        def score_candidate(ch: dict) -> int:
            name = (ch.get("name") or "").strip()
            name_lower = name.lower()
            score = 0
            if name_lower == q_lower:
                score += 1000
            elif name_lower.startswith(f"{q_lower} (") or name_lower.startswith(f"{q_lower} /"):
                score += 900
            elif name_lower.startswith(f"{q_lower} "):
                score += 800
            elif name_lower.startswith(q_lower):
                score += 700
            elif re.search(r'\b' + re.escape(q_lower) + r'\b', name_lower):
                if f"({q_lower}" in name_lower or f"({q_lower})" in name_lower:
                    score += 200
                else:
                    score += 500
            elif q_lower in name_lower:
                score += 100

            # Bonus for foundational/classic characters (lower IDs in Metron)
            cid = ch.get("id") or 999999
            if cid < 200:
                score += 80
            elif cid < 1000:
                score += 40
            elif cid < 10000:
                score += 20

            # Bonus for iconic definitive alter egos
            if "barry allen" in name_lower or "bruce wayne" in name_lower or "peter parker" in name_lower or "clark kent" in name_lower or "logan" in name_lower:
                score += 150
            if "wally west" in name_lower or "jay garrick" in name_lower or "miles morales" in name_lower:
                score += 100
            return score

        # Sort all candidates by relevance score descending
        unique_candidates = {c.get("id"): c for c in candidates if c.get("id")}
        sorted_candidates = sorted(unique_candidates.values(), key=score_candidate, reverse=True)

        if offset >= len(sorted_candidates):
            return []

        target_slice = sorted_candidates[offset : offset + (limit * 3)]
        for ch in target_slice:
            cid = ch.get("id")
            cname = ch.get("name")
            if not cid or not cname or cname.lower() in seen_names:
                continue
            seen_names.add(cname.lower())

            try:
                detail_cache_key = f"metron_char_{cid}"
                detail = _get_persistent_cache(detail_cache_key, ttl=86400 * 30)
                if not detail:
                    detail = _metron_request(f"character/{cid}/")
                    if detail:
                        _set_persistent_cache(detail_cache_key, detail)

                img_url = detail.get("image") if detail else None
                if img_url:
                    cand_score = score_candidate(ch)
                    results.append(CharacterSearchResult(
                        name=cname,
                        image_url=img_url,
                        category="comic",
                        origin="Comic",
                        score=cand_score
                    ))
            except Exception as e:
                print(f"Metron Character Detail Error: {e}")

            if len(results) >= limit:
                break

        return results

    @classmethod
    def _search_igdb(cls, query: str) -> List[CharacterSearchResult]:
        if not query or not settings.TWITCH_CLIENT_ID:
            return []
        
        results = []
        seen_ids = set()
        variants = cls._generate_query_variants(query)

        # 1. Direct character search
        for term in variants[:5]:
            try:
                data = IGDBService.search_characters(term, limit=12)
                for ch in data:
                    ch_id = ch.get("id")
                    if ch_id in seen_ids:
                        continue
                    seen_ids.add(ch_id)

                    name = ch.get("name") or "Unknown Character"
                    mug_shot = ch.get("mug_shot")
                    img_url = None
                    if mug_shot and mug_shot.get("image_id"):
                        img_url = f"https://images.igdb.com/igdb/image/upload/t_cover_big/{mug_shot['image_id']}.jpg"
                    
                    games = ch.get("games") or []
                    origin = games[0].get("name") if games and isinstance(games[0], dict) else "Video Game"
                    
                    if img_url:
                        results.append(CharacterSearchResult(
                            name=name,
                            image_url=img_url,
                            category="game",
                            origin=origin
                        ))
            except Exception as e:
                print(f"IGDB Character Search Error: {e}")

        # 2. Search game titles: extract covers, artworks, and game characters
        game_terms = [v for v in variants if len(v) >= 3][:3]
        all_game_ids = []
        for term in game_terms:
            safe_game_query = term.replace('"', '\\"')
            body_game = f'search "{safe_game_query}"; fields id, name, cover.image_id, artworks.image_id; limit 6;'
            try:
                games_data = IGDBService.apicalypse_request("games", body_game, timeout=5.0, use_cache=True, cache_ttl=1800) or []
                for g in games_data:
                    g_id = g.get('id')
                    if g_id:
                        all_game_ids.append(str(g_id))
                    
                    gname = g.get('name') or "Video Game"
                    cover = g.get('cover')
                    if cover and cover.get('image_id'):
                        c_url = f"https://images.igdb.com/igdb/image/upload/t_cover_big/{cover['image_id']}.jpg"
                        if c_url not in seen_ids:
                            seen_ids.add(c_url)
                            results.append(CharacterSearchResult(
                                name=gname,
                                image_url=c_url,
                                category="game",
                                origin=gname
                            ))
                    
                    artworks = g.get('artworks') or []
                    for art in artworks[:3]:
                        if art.get('image_id'):
                            a_url = f"https://images.igdb.com/igdb/image/upload/t_720p/{art['image_id']}.jpg"
                            if a_url not in seen_ids:
                                seen_ids.add(a_url)
                                results.append(CharacterSearchResult(
                                    name=f"{gname} (Art)",
                                    image_url=a_url,
                                    category="game",
                                    origin=gname
                                ))
            except Exception:
                pass

        if all_game_ids:
            try:
                g_chars = IGDBService.get_characters_for_games(all_game_ids, limit=20)
                for ch in g_chars:
                    ch_id = ch.get("id")
                    if ch_id in seen_ids:
                        continue
                    seen_ids.add(ch_id)
                    
                    name = ch.get("name") or "Unknown Character"
                    mug_shot = ch.get("mug_shot")
                    img_url = f"https://images.igdb.com/igdb/image/upload/t_cover_big/{mug_shot['image_id']}.jpg" if mug_shot and mug_shot.get("image_id") else None
                    games = ch.get("games") or []
                    origin = games[0].get("name") if games and isinstance(games[0], dict) else "Video Game"
                    
                    if img_url:
                        results.append(CharacterSearchResult(
                            name=name,
                            image_url=img_url,
                            category="game",
                            origin=origin
                        ))
            except Exception as e:
                print(f"IGDB Game Cast Search Error: {e}")

        return results

    @classmethod
    def _search_tvmaze(cls, query: str, raw_query: str = "") -> List[CharacterSearchResult]:
        if not query and not raw_query:
            return []
        
        results = []
        seen_char_keys = set()
        search_terms = list(dict.fromkeys([q for q in [raw_query, query] if q and len(q.strip()) >= 2]))
        
        for term in search_terms:
            encoded_query = urllib.parse.quote(term)
            shows_url = f"https://api.tvmaze.com/search/shows?q={encoded_query}"
            shows_to_fetch_cast = []
            try:
                req_shows = urllib.request.Request(shows_url, headers={"User-Agent": settings.USER_AGENT})
                with urllib.request.urlopen(req_shows, timeout=3.5) as response:
                    if response.status == 200:
                        shows_data = json.loads(response.read().decode())
                        for s_item in shows_data[:3]:
                            show = s_item.get("show", {}) or {}
                            show_id = show.get("id")
                            show_name = show.get("name") or "Series"
                            genres = show.get("genres") or []
                            lang = show.get("language") or ""
                            show_type = show.get("type") or ""
                            show_cat = "anime" if ("Anime" in genres or (lang == "Japanese" and show_type == "Animation")) else "series"
                            
                            # Add show main poster
                            s_img = show.get("image") or {}
                            s_poster = s_img.get("original") or s_img.get("medium")
                            if s_poster and show_name not in seen_char_keys:
                                seen_char_keys.add(show_name)
                                results.append(CharacterSearchResult(
                                    name=show_name,
                                    image_url=s_poster,
                                    category=show_cat,
                                    origin=show_name
                                ))
                            
                            if show_id:
                                shows_to_fetch_cast.append((show_id, show_name, show_cat))
            except Exception as e:
                print(f"TVMaze Show Search Error: {e}")

            # Fetch casts in parallel to avoid sequential network bottleneck
            if shows_to_fetch_cast:
                def fetch_cast(show_id: int, s_name: str, s_cat: str):
                    cast_url = f"https://api.tvmaze.com/shows/{show_id}/cast"
                    req_cast = urllib.request.Request(cast_url, headers={"User-Agent": settings.USER_AGENT})
                    cast_members = []
                    try:
                        with urllib.request.urlopen(req_cast, timeout=2.5) as c_resp:
                            if c_resp.status == 200:
                                cast_data = json.loads(c_resp.read().decode())
                                for member in cast_data[:8]:
                                    char_obj = member.get("character", {}) or {}
                                    char_name = char_obj.get("name")
                                    person_obj = member.get("person", {}) or {}
                                    actor_name = person_obj.get("name")
                                    
                                    img_obj = char_obj.get("image") or person_obj.get("image") or {}
                                    img_url = img_obj.get("medium") or img_obj.get("original")
                                    
                                    display_name = char_name or actor_name or "Character"
                                    if char_name and actor_name and char_name != actor_name:
                                        display_name = f"{char_name} ({actor_name})"
                                        
                                    if img_url:
                                        cast_members.append(CharacterSearchResult(
                                            name=display_name,
                                            image_url=img_url,
                                            category=s_cat,
                                            origin=s_name
                                        ))
                    except Exception:
                        pass
                    return cast_members

                with concurrent.futures.ThreadPoolExecutor(max_workers=min(4, len(shows_to_fetch_cast))) as executor:
                    future_casts = [executor.submit(fetch_cast, s_id, s_name, s_cat) for s_id, s_name, s_cat in shows_to_fetch_cast]
                    for f in concurrent.futures.as_completed(future_casts):
                        try:
                            cast_results = f.result()
                            for cr in cast_results:
                                if cr.name not in seen_char_keys:
                                    seen_char_keys.add(cr.name)
                                    results.append(cr)
                        except Exception:
                            pass

            # 2. Search people/actors
            people_url = f"https://api.tvmaze.com/search/people?q={encoded_query}"
            try:
                req_people = urllib.request.Request(people_url, headers={"User-Agent": settings.USER_AGENT})
                with urllib.request.urlopen(req_people, timeout=3.0) as p_resp:
                    if p_resp.status == 200:
                        people_data = json.loads(p_resp.read().decode())
                        for p_item in people_data[:4]:
                            person = p_item.get("person", {}) or {}
                            name = person.get("name") or "Actor"
                            img_obj = person.get("image") or {}
                            img_url = img_obj.get("medium") or img_obj.get("original")
                            country = (person.get("country") or {}).get("name") or "TV Series"
                            
                            if img_url and name not in seen_char_keys:
                                seen_char_keys.add(name)
                                results.append(CharacterSearchResult(
                                    name=name,
                                    image_url=img_url,
                                    category="series",
                                    origin=country
                                ))
            except Exception as e:
                print(f"TVMaze People Search Error: {e}")

        return results

    @classmethod
    def _search_movies(cls, query: str) -> List[CharacterSearchResult]:
        if not query:
            return []
        results = []
        try:
            movies = TraktService.search_movies(query)
            for m in movies[:6]:
                if m.image_url and "unsplash" not in m.image_url and "default" not in m.image_url.lower():
                    results.append(CharacterSearchResult(
                        name=m.title,
                        image_url=m.image_url,
                        category="movie",
                        origin=m.title
                    ))
        except Exception as e:
            print(f"Trakt Movies Search Error: {e}")
        return results

    @classmethod
    def _search_books(cls, query: str) -> List[CharacterSearchResult]:
        if not query:
            return []
        results = []
        try:
            books_data = BookSearchService.search_books(query)
            for b in books_data[:5]:
                if b.image_url:
                    results.append(CharacterSearchResult(
                        name=b.title,
                        image_url=b.image_url,
                        category="book",
                        origin=b.title
                    ))
        except Exception as e:
            print(f"Book Search Error: {e}")
        return results

    @classmethod
    def _search_music(cls, query: str) -> List[CharacterSearchResult]:
        # Music character/avatar search disabled to eliminate all Deezer/Last.fm network calls
        return []

        # 1. Deezer Artists (1:1 square pictures of musicians)
        try:
            url = f"https://api.deezer.com/search/artist?q={clean_q}&limit=8"
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=3.5) as response:
                if response.status == 200:
                    data = json.loads(response.read().decode('utf-8', errors='replace'))
                    for a in data.get("data", []):
                        pic = a.get("picture_xl") or a.get("picture_big") or a.get("picture_medium")
                        if pic and "2a96cbd8" not in pic and "d41d8cd9" not in pic:
                            name = a.get("name", "")
                            results.append(CharacterSearchResult(
                                name=name,
                                image_url=pic,
                                category="music",
                                origin="Artista"
                            ))
        except Exception as e:
            pass

        # 2. Deezer Albums (1:1 square album/single/EP cover art)
        try:
            url = f"https://api.deezer.com/search/album?q={clean_q}&limit=8"
            req = urllib.request.Request(url, headers=headers)
            with urllib.request.urlopen(req, timeout=3.5) as response:
                if response.status == 200:
                    data = json.loads(response.read().decode('utf-8', errors='replace'))
                    for alb in data.get("data", []):
                        pic = alb.get("cover_xl") or alb.get("cover_big") or alb.get("cover_medium")
                        if pic and "2a96cbd8" not in pic and "d41d8cd9" not in pic:
                            title = alb.get("title", "")
                            artist_name = (alb.get("artist") or {}).get("name", "")
                            origin_str = f"Álbum • {artist_name}" if artist_name else "Álbum"
                            results.append(CharacterSearchResult(
                                name=title,
                                image_url=pic,
                                category="music",
                                origin=origin_str
                            ))
        except Exception as e:
            pass

        return results

    @classmethod
    def _calculate_relevance(cls, item: CharacterSearchResult, clean_query: str, raw_query: str) -> int:
        score = 0
        name_norm = cls._normalize_text(item.name)
        origin_norm = cls._normalize_text(item.origin)
        
        query_norm_clean = cls._normalize_text(clean_query)
        query_norm_raw = cls._normalize_text(raw_query)

        # Level 1: Exact normalized match on character name or work name
        if name_norm == query_norm_raw or name_norm == query_norm_clean:
            return 10000 + max(0, 50 - len(name_norm))
        if origin_norm == query_norm_raw or origin_norm == query_norm_clean:
            return 9500 + max(0, 50 - len(origin_norm))

        # Level 2: Starts with exact search term
        if name_norm.startswith(query_norm_raw) or name_norm.startswith(query_norm_clean):
            return 7500 + max(0, 50 - len(name_norm))
        if origin_norm.startswith(query_norm_raw) or origin_norm.startswith(query_norm_clean):
            return 7000 + max(0, 50 - len(origin_norm))

        # Level 3: Singular / Plural match
        variants = [cls._normalize_text(v) for v in cls._generate_query_variants(raw_query)]
        for v in variants:
            if v == name_norm or v == origin_norm:
                return 6500
            if name_norm.startswith(v) or origin_norm.startswith(v):
                return 6000

        # Level 4: Contains query phrase anywhere
        if query_norm_raw in name_norm or query_norm_clean in name_norm:
            return 4500 + max(0, 30 - len(name_norm))
        if query_norm_raw in origin_norm or query_norm_clean in origin_norm:
            return 4000 + max(0, 30 - len(origin_norm))

        # Level 5: Token matches
        clean_q_spaces = f"{clean_query} {raw_query}".replace("-", " ")
        tokens = list(dict.fromkeys([cls._normalize_text(w) for w in re.findall(r'\b[\w\'-]+\b', clean_q_spaces) if len(w) >= 2]))
        
        name_matches = 0
        origin_matches = 0
        for t in tokens:
            if t in name_norm:
                name_matches += 1
            if t in origin_norm:
                origin_matches += 1

        if name_matches > 0 and origin_matches > 0:
            score += 3500 + (name_matches * 300) + (origin_matches * 200)
        elif name_matches > 0:
            score += 2000 + (name_matches * 200)
        elif origin_matches > 0:
            score += 1800 + (origin_matches * 200)
            
        return int(score)

    @classmethod
    def get_popular_suggestions(cls) -> List[Dict[str, Any]]:
        from app.api.v1.search import get_cached_explore_trending_snapshot

        source_updated_at, trending_items = get_cached_explore_trending_snapshot()

        with cls._cache_lock:
            cached = cls._popular_cache.get("popular")
            if cached and cached.get("source_updated_at") == source_updated_at and cached.get("data"):
                return cached["data"]

        category_order = ("movie", "series", "anime", "book", "comic", "manga", "game")
        by_category: Dict[str, List[Dict[str, Any]]] = {cat: [] for cat in category_order}
        seen_images = set()

        for item in trending_items:
            cat = (getattr(item, "item_type", "") or "").lower()
            if cat not in by_category:
                continue
            img_url = getattr(item, "image_url", None)
            title = (getattr(item, "title", "") or "").strip()
            if not img_url or not title or img_url in seen_images:
                continue
            if len(by_category[cat]) >= 8:
                continue
            seen_images.add(img_url)
            by_category[cat].append({
                "name": title,
                "image_url": img_url,
                "category": cat,
                "origin": title,
            })

        # Interleave round-robin across all 7 categories so "All" is balanced
        # and every category filter has trending items immediately available.
        interleaved: List[Dict[str, Any]] = []
        max_len = max((len(v) for v in by_category.values()), default=0)
        for idx in range(max_len):
            for cat in category_order:
                bucket = by_category[cat]
                if idx < len(bucket):
                    interleaved.append(bucket[idx])

        final_res = interleaved[:56]
        if final_res:
            with cls._cache_lock:
                cls._popular_cache["popular"] = {
                    "data": final_res,
                    "source_updated_at": source_updated_at,
                    "timestamp": time.time(),
                }
        return final_res

    @classmethod
    def search_all(cls, query: str) -> List[Dict[str, Any]]:
        if not query or len(query.strip()) < 2:
            return cls.get_popular_suggestions()

        raw_query = query.strip().lower()
        now = time.time()
        with cls._cache_lock:
            cached = cls._cache.get(raw_query)
            if cached and (now - cached["timestamp"]) < cls._CACHE_TTL:
                return cached["data"]

        clean_query = cls._clean_query_terms(query).lower()
        search_term = clean_query if len(clean_query) >= 2 else raw_query

        all_results = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as executor:
            f_anilist = executor.submit(cls._search_anilist, search_term)
            f_igdb = executor.submit(cls._search_igdb, search_term)
            f_tvmaze = executor.submit(cls._search_tvmaze, search_term, raw_query)
            f_movies = executor.submit(cls._search_movies, search_term)
            f_books = executor.submit(cls._search_books, search_term)
            f_metron = executor.submit(cls._search_metron, search_term)

            for future in (f_anilist, f_igdb, f_tvmaze, f_movies, f_books, f_metron):
                try:
                    res = future.result()
                    all_results.extend(res)
                except Exception:
                    pass

        # Compute relevance scores
        for item in all_results:
            item.score = cls._calculate_relevance(item, clean_query, raw_query) + getattr(item, 'score', 0)

        # Sort by relevance score descending
        all_results.sort(key=lambda x: x.score, reverse=True)

        # Deduplicate by image_url and return as dicts
        seen_images = set()
        deduped = []
        for r in all_results:
            if r.image_url and r.image_url not in seen_images:
                seen_images.add(r.image_url)
                deduped.append(r.to_dict())

        final_res = deduped[:60]
        with cls._cache_lock:
            cls._cache[raw_query] = {"data": final_res, "timestamp": now}
        return final_res

