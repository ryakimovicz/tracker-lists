import json
import urllib.request
import urllib.parse
import urllib.error
import time
import datetime
import unicodedata
import re
import logging
import threading
from collections import deque
from typing import List, Tuple, Set, Optional, Dict, Any
from app.services.base import SearchResultItem
from app.core.sfw_filter import is_safe_media_item
from app.core.config import settings

logger = logging.getLogger(__name__)

USER_AGENT = settings.USER_AGENT

def normalize_title(text: str) -> str:
    if not text:
        return ""
    nfkd = unicodedata.normalize('NFKD', text)
    clean = "".join([c for c in nfkd if not unicodedata.combining(c)])
    clean = re.sub(r'[^a-zA-Z0-9\s]', '', clean).lower()
    return " ".join(clean.split())

class BookSearchService:
    _search_cache: Dict[str, Tuple[float, List[SearchResultItem]]] = {}
    _details_cache: Dict[str, Tuple[float, Optional[SearchResultItem]]] = {}
    _trending_cache: Dict[str, Tuple[float, List[SearchResultItem]]] = {}
    _new_books_cache: Dict[str, Tuple[float, List[SearchResultItem]]] = {}
    
    # Rate limiting & sliding window pacing state (Open Library limit: 3 req / sec for identified apps)
    _rate_limit_lock = threading.Lock()
    _request_timestamps = deque()
    _blocked_until: float = 0.0  # Unix timestamp until which Open Library calls are halted (circuit breaker)

    # Inventaire rate limiting & sliding window pacing state (respectful community pacing: max 5 req / sec)
    _inv_rate_limit_lock = threading.Lock()
    _inv_request_timestamps = deque()
    _inv_blocked_until: float = 0.0  # Unix timestamp until which Inventaire calls are paused (circuit breaker)

    @classmethod
    def _handle_rate_limit(cls, headers: Any, url: str, status_code: int = 429) -> None:
        """Handle 429 or 403 by activating an immediate global circuit breaker honoring Retry-After."""
        now = time.time()
        wait_s = 60.0 if status_code == 403 else 30.0
        try:
            if headers:
                retry_after = headers.get("Retry-After")
                if retry_after:
                    wait_s = float(retry_after) + 2.0
        except Exception:
            pass

        with cls._rate_limit_lock:
            cls._blocked_until = now + wait_s

        logger.error(
            f"Open Library {status_code} limit reached for '{url}'. "
            f"Global circuit breaker active for {wait_s:.1f}s. Halting requests."
        )

    @classmethod
    def _rate_limit_ol(cls) -> bool:
        """
        Enforce thread-safe sliding window rate pacing for Open Library:
        - Max 3 requests in any 1.0 second rolling window (identified requests limit).
        - Min spacing of 0.33s (330ms) between consecutive requests.
        - Honors global circuit breaker when blocked by 429 or 403.
        """
        with cls._rate_limit_lock:
            now = time.time()

            # 1. Check circuit breaker / active rate limit
            if cls._blocked_until > now:
                wait_time = cls._blocked_until - now
                if wait_time <= 1.0:
                    time.sleep(wait_time)
                    now = time.time()
                else:
                    logger.info(f"Open Library circuit breaker holding requests (blocked for {wait_time:.1f}s remaining)")
                    return False

            # 2. Sliding window: clean timestamps older than 1.0 second
            while cls._request_timestamps and cls._request_timestamps[0] <= now - 1.0:
                cls._request_timestamps.popleft()

            # 3. Controlled cap: max 3 requests in any 1.0-second rolling window
            if len(cls._request_timestamps) >= 3:
                sleep_needed = 1.0 - (now - cls._request_timestamps[0]) + 0.05
                if sleep_needed > 0:
                    if sleep_needed <= 2.0:
                        time.sleep(sleep_needed)
                        now = time.time()
                        while cls._request_timestamps and cls._request_timestamps[0] <= now - 1.0:
                            cls._request_timestamps.popleft()
                    else:
                        return False

            # 4. Enforce minimum spacing of 0.33 seconds between consecutive requests
            if cls._request_timestamps:
                elapsed = now - cls._request_timestamps[-1]
                if elapsed < 0.33:
                    time.sleep(0.33 - elapsed)
                    now = time.time()

            cls._request_timestamps.append(now)
            return True

    @classmethod
    def _ol_request(cls, url: str, timeout: int = 8) -> Optional[Any]:
        """Centralized HTTP request handler with rate pacing, 429/403 circuit breaker, and Retry-After support."""
        if not cls._rate_limit_ol():
            return None

        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:
                if res.status == 200:
                    return json.loads(res.read().decode('utf-8'))
                elif res.status in (429, 403):
                    cls._handle_rate_limit(res.headers, url, res.status)
                    return None
        except urllib.error.HTTPError as he:
            if he.code in (429, 403):
                cls._handle_rate_limit(he.headers, url, he.code)
                return None
            logger.warning(f"Open Library HTTP {he.code} for '{url}': {he}")
            return None
        except Exception as e:
            logger.warning(f"Open Library request error for '{url}': {e}")
            return None
        return None

    @classmethod
    def get_rate_limit_status(cls) -> Optional[dict]:
        """Provides status for search router and frontend warning banner if Open Library is limited."""
        now = time.time()
        if cls._blocked_until > now:
            return {
                "category": "book",
                "reason": "rate_limit",
                "reset_at": cls._blocked_until
            }
        return None

    @classmethod
    def _handle_inv_rate_limit(cls, headers: Any, url: str) -> None:
        """Handle Inventaire 429 by activating an immediate circuit breaker honoring Retry-After."""
        now = time.time()
        wait_s = 30.0
        try:
            if headers:
                retry_after = headers.get("Retry-After")
                if retry_after:
                    wait_s = float(retry_after) + 2.0
        except Exception:
            pass

        with cls._inv_rate_limit_lock:
            cls._inv_blocked_until = now + wait_s

        logger.error(
            f"Inventaire 429 rate limit reached for '{url}'. "
            f"Global circuit breaker active for {wait_s:.1f}s. Halting Inventaire requests."
        )

    @classmethod
    def _rate_limit_inv(cls) -> bool:
        """
        Enforce respectful sliding window rate pacing for Inventaire:
        - Max 5 requests per 1.0 second rolling window.
        - Min spacing of 0.18s (180ms) between consecutive requests.
        - Honors global circuit breaker when blocked by 429.
        """
        with cls._inv_rate_limit_lock:
            now = time.time()

            # 1. Check circuit breaker / active rate limit
            if cls._inv_blocked_until > now:
                wait_time = cls._inv_blocked_until - now
                if wait_time <= 1.0:
                    time.sleep(wait_time)
                    now = time.time()
                else:
                    logger.info(f"Inventaire circuit breaker holding requests (blocked for {wait_time:.1f}s remaining)")
                    return False

            # 2. Sliding window: clean timestamps older than 1.0 second
            while cls._inv_request_timestamps and cls._inv_request_timestamps[0] <= now - 1.0:
                cls._inv_request_timestamps.popleft()

            # 3. Controlled cap: max 5 requests per 1.0 second
            if len(cls._inv_request_timestamps) >= 5:
                sleep_needed = 1.0 - (now - cls._inv_request_timestamps[0]) + 0.05
                if sleep_needed > 0:
                    if sleep_needed <= 2.0:
                        time.sleep(sleep_needed)
                        now = time.time()
                        while cls._inv_request_timestamps and cls._inv_request_timestamps[0] <= now - 1.0:
                            cls._inv_request_timestamps.popleft()
                    else:
                        return False

            # 4. Enforce minimum spacing of 0.18 seconds between consecutive requests
            if cls._inv_request_timestamps:
                elapsed = now - cls._inv_request_timestamps[-1]
                if elapsed < 0.18:
                    time.sleep(0.18 - elapsed)
                    now = time.time()

            cls._inv_request_timestamps.append(now)
            return True

    @classmethod
    def _inv_request(cls, url: str, timeout: int = 6) -> Optional[Any]:
        """Centralized Inventaire HTTP request handler with rate pacing and 429 circuit breaker."""
        if not cls._rate_limit_inv():
            return None

        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:
                if res.status == 200:
                    return json.loads(res.read().decode('utf-8'))
                elif res.status == 429:
                    cls._handle_inv_rate_limit(res.headers, url)
                    return None
        except urllib.error.HTTPError as he:
            if he.code == 429:
                cls._handle_inv_rate_limit(he.headers, url)
                return None
            logger.warning(f"Inventaire HTTP {he.code} for '{url}': {he}")
            return None
        except Exception as e:
            logger.warning(f"Inventaire request error for '{url}': {e}")
            return None
        return None

    @staticmethod
    def _extract_inventaire_image(img: Any) -> Optional[str]:
        if not img:
            return None
        if isinstance(img, dict):
            url = img.get("url")
            if url and isinstance(url, str):
                return url
            file_name = img.get("file")
            if file_name and isinstance(file_name, str):
                return f"https://commons.wikimedia.org/wiki/Special:FilePath/{urllib.parse.quote(file_name)}?width=600"
        elif isinstance(img, str):
            if img.startswith("http://") or img.startswith("https://"):
                return img
            if img.startswith("/"):
                return f"https://inventaire.io{img}"
            return f"https://commons.wikimedia.org/wiki/Special:FilePath/{urllib.parse.quote(img)}?width=600"
        return None

    @staticmethod
    def _extract_inventaire_label(ent: Dict[str, Any]) -> str:
        if not ent:
            return "Untitled Book"
        labels = ent.get("labels")
        if isinstance(labels, dict):
            for lang in ("es", "en"):
                if labels.get(lang):
                    return str(labels[lang])
            for val in labels.values():
                if val:
                    return str(val)
        label = ent.get("label")
        if label and isinstance(label, str):
            return label
        return "Untitled Book"

    @staticmethod
    def _extract_inventaire_description(ent: Dict[str, Any]) -> str:
        if not ent:
            return ""
        descs = ent.get("descriptions")
        if isinstance(descs, dict):
            for lang in ("es", "en"):
                if descs.get(lang):
                    return str(descs[lang])
            for val in descs.values():
                if val:
                    return str(val)
        desc = ent.get("description")
        if desc and isinstance(desc, str):
            return desc
        return ""

    @staticmethod
    def _extract_inventaire_author(desc: Optional[str]) -> Optional[str]:
        """Extract author name from Inventaire description or summary string using heuristic patterns."""
        if not desc or not isinstance(desc, str):
            return None
        patterns = [
            r'\b(?:written\s+by|escrito\s+por)\s+([^\.,;\(\)]+)',
            r'\b(?:novel|novela|book|libro|work|play|obra|story collection)\s+(?:by|de)\s+(?:(?:Colombian|American|French|Spanish|British|English|Mexican|Argentine|German|Russian)?\s*(?:Nobel Prize-winning\s+)?author\s+)?([^\.,;\(\)]+)',
            r'\b(?:by|de)\s+([^\.,;\(\)]+)'
        ]
        for p in patterns:
            m = re.search(p, desc, re.IGNORECASE)
            if m:
                cand = m.group(1).strip()
                cand = re.sub(r'\s+of\s+the\s+.*$', '', cand, flags=re.I).strip()
                if 3 <= len(cand) <= 50 and not any(cand.lower().startswith(x) for x in ['the ', 'a ', 'an ', 'un ', 'una ', 'el ', 'la ']):
                    return cand
        return None

    @classmethod
    def fetch_open_library(cls, query: str) -> List[Tuple[SearchResultItem, List[str], Optional[str]]]:
        if not query:
            return []
        
        query_clean = query.strip().replace("-", "").replace(" ", "")
        is_isbn = query_clean.isdigit() and len(query_clean) in (10, 13)

        if is_isbn:
            url = f"https://openlibrary.org/search.json?isbn={query_clean}&limit=15"
        else:
            encoded_query = urllib.parse.quote(query.strip())
            url = f"https://openlibrary.org/search.json?q={encoded_query}&limit=20"

        data = cls._ol_request(url, timeout=8)
        if not data or not isinstance(data, dict):
            return []

        results: List[Tuple[SearchResultItem, List[str], Optional[str]]] = []
        for doc in data.get("docs", []):
            title = doc.get("title") or "Untitled Book"
            authors = doc.get("author_name", [])
            author_val = str(authors[0]).strip() if authors else None
            author_str = f"Author: {author_val}." if author_val else ""
            first_publish = doc.get("first_publish_year")
            pub_str = f" First published in {first_publish}." if first_publish else ""
            desc = f"{author_str}{pub_str}"

            if not is_safe_media_item(title, desc):
                continue

            isbns: List[str] = []
            for raw_isbn in doc.get("isbn", [])[:5]:
                clean_val = str(raw_isbn).strip().replace("-", "").replace(" ", "").lower()
                if clean_val:
                    isbns.append(clean_val)

            cover_i = doc.get("cover_i")
            cover_edition_key = doc.get("cover_edition_key")
            image_url = None
            if cover_i:
                image_url = f"https://covers.openlibrary.org/b/id/{cover_i}-L.jpg"
            elif cover_edition_key:
                image_url = f"https://covers.openlibrary.org/b/olid/{cover_edition_key}-L.jpg"
            elif isbns:
                image_url = f"https://covers.openlibrary.org/b/isbn/{isbns[0]}-L.jpg"

            raw_key = str(doc.get("key", "")).replace("/works/", "").strip()
            ol_key = raw_key if raw_key.startswith("OL") else None
            ext_id = f"openlibrary-{raw_key}" if raw_key else f"openlibrary-{isbns[0] if isbns else 'unknown'}"

            page_count = doc.get("number_of_pages_median") or doc.get("number_of_pages")

            item = SearchResultItem(
                external_id=ext_id,
                title=title,
                image_url=image_url,
                description=desc,
                item_type="book",
                release_date=str(first_publish) if first_publish else None,
                page_count=int(page_count) if page_count and str(page_count).isdigit() else None,
                creator=author_val
            )
            results.append((item, isbns, ol_key))

        return results

    @classmethod
    def fetch_inventaire(cls, query: str) -> List[Tuple[SearchResultItem, List[str], List[str]]]:
        if not query:
            return []

        query_clean = query.strip().replace("-", "").replace(" ", "")
        is_isbn = query_clean.isdigit() and len(query_clean) in (10, 13)

        results: List[Tuple[SearchResultItem, List[str], List[str]]] = []
        try:
            if is_isbn:
                url = f"https://inventaire.io/api/entities/by-uris?uris=isbn:{query_clean}"
                d = cls._inv_request(url, timeout=6)
                if d and isinstance(d, dict):
                    entities = d.get("entities", {})
                    # Collect author/work URIs to resolve in batch
                    resolve_uris = set()
                    for ent in entities.values():
                        claims = ent.get("claims", {})
                        for p50 in claims.get("wdt:P50", []):
                            resolve_uris.add(p50)
                        for p629 in claims.get("wdt:P629", []):
                            resolve_uris.add(p629)

                    author_map = {}
                    if resolve_uris:
                        u_param = "&".join(f"uris={u}" for u in list(resolve_uris)[:10])
                        batch_res = cls._inv_request(f"https://inventaire.io/api/entities/by-uris?{u_param}", timeout=4)
                        if batch_res and isinstance(batch_res, dict):
                            for b_uri, b_ent in batch_res.get("entities", {}).items():
                                author_name = cls._extract_inventaire_label(b_ent)
                                if author_name and author_name != "Untitled Book":
                                    author_map[b_uri] = author_name

                    for uri, ent in entities.items():
                        label = cls._extract_inventaire_label(ent)
                        desc = cls._extract_inventaire_description(ent)
                        claims = ent.get("claims", {})
                        ol_claims = claims.get("wdt:P648", [])
                        image_url = cls._extract_inventaire_image(ent.get("image"))
                        ext_id = f"inventaire-{uri.replace(':', '_')}"

                        # Determine author
                        author_val = None
                        for p50 in claims.get("wdt:P50", []):
                            if p50 in author_map:
                                author_val = author_map[p50]
                                break
                        if not author_val:
                            author_val = cls._extract_inventaire_author(desc)

                        item = SearchResultItem(
                            external_id=ext_id,
                            title=label,
                            image_url=image_url,
                            description=desc,
                            item_type="book",
                            creator=author_val
                        )
                        results.append((item, [query_clean], ol_claims))
            else:
                encoded = urllib.parse.quote(query.strip())
                url = f"https://inventaire.io/api/search?types=works&limit=10&search={encoded}"
                d = cls._inv_request(url, timeout=6)
                if d and isinstance(d, dict):
                    raw_items = d.get("results", [])
                    # Find works needing author resolution
                    work_uris = [r.get("uri") for r in raw_items if r.get("uri")]
                    author_map = {}
                    if work_uris:
                        u_param = "&".join(f"uris={u}" for u in work_uris[:10])
                        batch_entities = cls._inv_request(f"https://inventaire.io/api/entities/by-uris?{u_param}", timeout=4)
                        if batch_entities and isinstance(batch_entities, dict):
                            ents = batch_entities.get("entities", {})
                            author_uris = set()
                            work_to_author_uri = {}
                            for w_uri, w_ent in ents.items():
                                p50s = w_ent.get("claims", {}).get("wdt:P50", [])
                                if p50s:
                                    work_to_author_uri[w_uri] = p50s[0]
                                    author_uris.add(p50s[0])
                            if author_uris:
                                a_param = "&".join(f"uris={a}" for a in list(author_uris)[:10])
                                a_res = cls._inv_request(f"https://inventaire.io/api/entities/by-uris?{a_param}", timeout=4)
                                if a_res and isinstance(a_res, dict):
                                    a_ents = a_res.get("entities", {})
                                    for a_u, a_e in a_ents.items():
                                        lbl = cls._extract_inventaire_label(a_e)
                                        if lbl and lbl != "Untitled Book":
                                            author_map[a_u] = lbl

                            for w_u, a_u in work_to_author_uri.items():
                                if a_u in author_map:
                                    author_map[w_u] = author_map[a_u]

                    for r in raw_items:
                        label = cls._extract_inventaire_label(r)
                        desc = cls._extract_inventaire_description(r)
                        if not is_safe_media_item(label, desc):
                            continue

                        uri = r.get("uri") or f"inv:{r.get('id', '')}"
                        claims = r.get("claims", {})
                        ol_claims = claims.get("wdt:P648", [])
                        image_url = cls._extract_inventaire_image(r.get("image"))
                        ext_id = f"inventaire-{uri.replace(':', '_')}"

                        # Determine author
                        author_val = author_map.get(uri) or cls._extract_inventaire_author(desc)

                        item = SearchResultItem(
                            external_id=ext_id,
                            title=label,
                            image_url=image_url,
                            description=desc,
                            item_type="book",
                            creator=author_val
                        )
                        results.append((item, [], ol_claims))
        except Exception as e:
            logger.warning(f"Inventaire search error for '{query}': {e}")

        return results

    @classmethod
    def search_books(cls, query: str, order_by: str = None) -> List[SearchResultItem]:
        if not query or not query.strip():
            return []

        cache_key = query.strip().lower()
        now_ts = time.time()
        if cache_key in cls._search_cache:
            ts, cached_res = cls._search_cache[cache_key]
            if now_ts - ts < 600: # 10 min cache
                return cached_res

        # 1. Fetch Open Library and Inventaire in parallel
        import concurrent.futures
        ol_results: List[Tuple[SearchResultItem, List[str], Optional[str]]] = []
        inv_results: List[Tuple[SearchResultItem, List[str], List[str]]] = []

        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as executor:
            fut_ol = executor.submit(cls.fetch_open_library, query)
            fut_inv = executor.submit(cls.fetch_inventaire, query)
            try:
                ol_results = fut_ol.result()
            except Exception as e:
                logger.warning(f"Error fetching Open Library in search: {e}")
            try:
                inv_results = fut_inv.result()
            except Exception as e:
                logger.warning(f"Error fetching Inventaire in search: {e}")

        # 2. Build deduplication sets from Open Library
        seen_ol_keys: Set[str] = set()
        seen_isbns: Set[str] = set()
        seen_norm_titles: Dict[str, SearchResultItem] = {}

        merged_results: List[SearchResultItem] = []
        for item, isbns, ol_key in ol_results:
            merged_results.append(item)
            if ol_key:
                seen_ol_keys.add(ol_key)
            for isbn in isbns:
                seen_isbns.add(isbn)
            norm_t = normalize_title(item.title)
            if norm_t:
                seen_norm_titles[norm_t] = item

        # 3. Complementary / Fallback: Deduplicate and merge Inventaire results
        # A book present in Open Library will NEVER be returned as a duplicate from Inventaire
        try:
            for inv_item, inv_isbns, inv_ol_claims in inv_results:
                is_duplicate = False
                matched_ol_item: Optional[SearchResultItem] = None

                # Check Open Library claim in Wikidata
                for ol_claim in inv_ol_claims:
                    if ol_claim in seen_ol_keys:
                        is_duplicate = True
                        break

                # Check ISBN overlap
                if not is_duplicate:
                    for isbn in inv_isbns:
                        if isbn in seen_isbns:
                            is_duplicate = True
                            break

                # Check normalized title
                if not is_duplicate:
                    norm_inv = normalize_title(inv_item.title)
                    if norm_inv in seen_norm_titles:
                        is_duplicate = True
                        matched_ol_item = seen_norm_titles[norm_inv]

                if is_duplicate:
                    # Enrich Open Library item with cover or description if missing
                    if matched_ol_item:
                        if not matched_ol_item.image_url and inv_item.image_url:
                            matched_ol_item.image_url = inv_item.image_url
                        if (not matched_ol_item.description or len(matched_ol_item.description) < 40) and inv_item.description:
                            matched_ol_item.description = inv_item.description
                        if not matched_ol_item.creator and inv_item.creator:
                            matched_ol_item.creator = inv_item.creator
                    continue

                # Unique work found in Inventaire!
                merged_results.append(inv_item)
                for isbn in inv_isbns:
                    seen_isbns.add(isbn)
                norm_inv = normalize_title(inv_item.title)
                if norm_inv:
                    seen_norm_titles[norm_inv] = inv_item

        except Exception as e:
            logger.warning(f"Error merging Inventaire results: {e}")

        if merged_results:
            cls._search_cache[cache_key] = (now_ts, merged_results)

        return merged_results

    @classmethod
    def get_book_detail(cls, external_id: str) -> Optional[SearchResultItem]:
        if not external_id:
            return None

        clean_ext = external_id.strip()
        cache_key = clean_ext.lower()
        now_ts = time.time()
        if cache_key in cls._details_cache:
            ts, cached_detail = cls._details_cache[cache_key]
            if now_ts - ts < 1800: # 30 min cache
                return cached_detail

        # A) Open Library detail
        if clean_ext.startswith("openlibrary-") or clean_ext.startswith("ol_"):
            work_key = clean_ext.replace("openlibrary-", "").replace("ol_", "").strip()
            # If it's a numeric ISBN instead of work key (OL...W)
            if work_key.isdigit():
                try:
                    url = f"https://openlibrary.org/isbn/{work_key}.json"
                    data = cls._ol_request(url, timeout=6)
                    if data and isinstance(data, dict):
                        title = data.get("title") or "Untitled Book"
                        desc_raw = data.get("description")
                        desc = desc_raw.get("value") if isinstance(desc_raw, dict) else (desc_raw or "")
                        covers = data.get("covers") or []
                        image_url = f"https://covers.openlibrary.org/b/id/{covers[0]}-L.jpg" if covers else f"https://covers.openlibrary.org/b/isbn/{work_key}-L.jpg"
                        pub_date = data.get("publish_date")
                        result = SearchResultItem(
                            external_id=clean_ext,
                            title=title,
                            image_url=image_url,
                            description=desc,
                            item_type="book",
                            release_date=pub_date,
                            page_count=data.get("number_of_pages")
                        )
                        cls._details_cache[cache_key] = (now_ts, result)
                        return result
                except Exception:
                    pass

            try:
                url = f"https://openlibrary.org/works/{work_key}.json"
                data = cls._ol_request(url, timeout=6)
                if data and isinstance(data, dict):
                    title = data.get("title") or "Untitled Book"
                    desc_raw = data.get("description")
                    desc = desc_raw.get("value") if isinstance(desc_raw, dict) else (desc_raw or "")
                    covers = [c for c in (data.get("covers") or []) if isinstance(c, int) and c > 0]
                    image_url = f"https://covers.openlibrary.org/b/id/{covers[0]}-L.jpg" if covers else None

                    # If work record does not have a direct cover, check first editions
                    if not image_url:
                        try:
                            ed_url = f"https://openlibrary.org/works/{work_key}/editions.json?limit=5"
                            ed_data = cls._ol_request(ed_url, timeout=4)
                            if ed_data and isinstance(ed_data, dict):
                                for entry in ed_data.get("entries", []):
                                    entry_covers = [c for c in (entry.get("covers") or []) if isinstance(c, int) and c > 0]
                                    if entry_covers:
                                        image_url = f"https://covers.openlibrary.org/b/id/{entry_covers[0]}-L.jpg"
                                        break
                        except Exception:
                            pass

                    first_pub = data.get("first_publish_date")
                    author_val = None
                    try:
                        work_search_url = f"https://openlibrary.org/search.json?q=key:/works/{work_key}&fields=author_name,first_publish_year,cover_i&limit=1"
                        ws_data = cls._ol_request(work_search_url, timeout=4)
                        if ws_data and isinstance(ws_data, dict):
                            ws_docs = ws_data.get("docs", [])
                            if ws_docs:
                                doc0 = ws_docs[0]
                                if doc0.get("author_name"):
                                    author_val = str(doc0["author_name"][0]).strip()
                                if not first_pub and doc0.get("first_publish_year"):
                                    first_pub = str(doc0["first_publish_year"])
                                if not image_url and isinstance(doc0.get("cover_i"), int) and doc0["cover_i"] > 0:
                                    image_url = f"https://covers.openlibrary.org/b/id/{doc0['cover_i']}-L.jpg"
                    except Exception:
                        pass

                    # If Open Library description or cover is empty, check Inventaire work match
                    if not desc or not image_url:
                        try:
                            inv_url = f"https://inventaire.io/api/search?types=works&limit=3&search={urllib.parse.quote(title)}"
                            inv_data = cls._inv_request(inv_url, timeout=5)
                            if inv_data and isinstance(inv_data, dict):
                                results = inv_data.get("results", [])
                                if results:
                                    norm_target = normalize_title(title)
                                    matched_inv = next(
                                        (r for r in results if normalize_title(r.get("label") or "") == norm_target),
                                        results[0]
                                    )
                                    if not image_url:
                                        image_url = cls._extract_inventaire_image(matched_inv.get("image"))
                                    if not desc:
                                        first_uri = matched_inv.get("uri")
                                        if first_uri:
                                            sum_url = f"https://inventaire.io/api/data/summaries?uri={first_uri}"
                                            sum_json = cls._inv_request(sum_url, timeout=4)
                                            if sum_json and isinstance(sum_json, dict):
                                                summaries = sum_json.get("summaries", [])
                                                if summaries:
                                                    desc = summaries[0].get("text") or ""
                                        if not desc and matched_inv.get("description"):
                                            desc = str(matched_inv.get("description"))
                        except Exception:
                            pass

                    result = SearchResultItem(
                        external_id=clean_ext,
                        title=title,
                        image_url=image_url,
                        description=desc,
                        item_type="book",
                        release_date=str(first_pub) if first_pub else None,
                        creator=author_val
                    )
                    cls._details_cache[cache_key] = (now_ts, result)
                    return result
            except Exception as e:
                logger.warning(f"Error fetching Open Library work {work_key}: {e}")

        # B) Inventaire detail
        elif clean_ext.startswith("inventaire-") or clean_ext.startswith("inv_"):
            uri_raw = clean_ext.replace("inventaire-", "")
            if uri_raw.startswith("inv_"):
                uri = "inv:" + uri_raw[4:]
            elif uri_raw.startswith("wd_"):
                uri = "wd:" + uri_raw[3:]
            elif "_" in uri_raw:
                uri = uri_raw.replace("_", ":", 1).strip()
            else:
                uri = uri_raw.strip()
            try:
                # 1. Fetch entity
                ent_url = f"https://inventaire.io/api/entities/by-uris?uris={uri}"
                ent_data = cls._inv_request(ent_url, timeout=6)
                if ent_data and isinstance(ent_data, dict):
                    ent = ent_data.get("entities", {}).get(uri, {})
                    title = cls._extract_inventaire_label(ent)
                    image_url = cls._extract_inventaire_image(ent.get("image"))

                    # 2. Fetch rich summary
                    desc = cls._extract_inventaire_description(ent)
                    try:
                        sum_url = f"https://inventaire.io/api/data/summaries?uri={uri}"
                        sum_json = cls._inv_request(sum_url, timeout=5)
                        if sum_json and isinstance(sum_json, dict):
                            summaries = sum_json.get("summaries", [])
                            if summaries and summaries[0].get("text"):
                                desc = summaries[0]["text"]
                    except Exception:
                        pass

                    # 3. Determine author and release date
                    author_val = None
                    p50s = ent.get("claims", {}).get("wdt:P50", [])
                    if p50s:
                        a_uri = p50s[0]
                        a_data = cls._inv_request(f"https://inventaire.io/api/entities/by-uris?uris={a_uri}", timeout=4)
                        if a_data and isinstance(a_data, dict):
                            a_ent = a_data.get("entities", {}).get(a_uri, {})
                            author_val = cls._extract_inventaire_label(a_ent)
                    if not author_val:
                        author_val = cls._extract_inventaire_author(desc)

                    pub_dates = ent.get("claims", {}).get("wdt:P577", [])
                    rel_date = str(pub_dates[0])[:10] if pub_dates else None

                    result = SearchResultItem(
                        external_id=clean_ext,
                        title=title,
                        image_url=image_url,
                        description=desc,
                        item_type="book",
                        creator=author_val,
                        release_date=rel_date
                    )
                    cls._details_cache[cache_key] = (now_ts, result)
                    return result
            except Exception as e:
                logger.warning(f"Error fetching Inventaire entity {uri}: {e}")

        # C) Legacy Google Book external_id fallback
        elif clean_ext.startswith("googlebook-"):
            clean_title = clean_ext.replace("googlebook-", "").replace("-", " ")
            search_items = cls.search_books(clean_title)
            if search_items:
                result = search_items[0]
                cls._details_cache[cache_key] = (now_ts, result)
                return result

        return None

    @classmethod
    def get_trending_books(cls) -> List[SearchResultItem]:
        cache_key = "ol_trending_books_now_v3"
        now_ts = time.time()
        if cache_key in cls._trending_cache:
            ts, data = cls._trending_cache[cache_key]
            if now_ts - ts < 14400:  # 4 hours cache
                return data

        results: List[SearchResultItem] = []
        seen_keys: Set[str] = set()
        seen_titles: Set[str] = set()

        def _append_works(works: List[dict], require_author: bool = True) -> None:
            for work in works:
                title = (work.get("title") or "").strip()
                if not title:
                    continue
                norm = normalize_title(title)
                if not norm or norm in seen_titles:
                    continue

                authors_raw = work.get("author_name") or [a.get("name") for a in work.get("authors", []) if isinstance(a, dict) and a.get("name")]
                author_val = str(authors_raw[0]).strip() if authors_raw else None
                if require_author and not author_val:
                    continue

                cover_i = work.get("cover_i") or work.get("cover_id")
                cover_edition_key = work.get("cover_edition_key")
                image_url = None
                if cover_i:
                    image_url = f"https://covers.openlibrary.org/b/id/{cover_i}-L.jpg"
                elif cover_edition_key:
                    image_url = f"https://covers.openlibrary.org/b/olid/{cover_edition_key}-L.jpg"
                if not image_url:
                    continue

                author_str = f"Author: {author_val}." if author_val else ""
                first_pub = work.get("first_publish_year")
                pub_str = f" First published: {first_pub}." if first_pub else ""
                desc = f"{author_str}{pub_str}".strip()

                if not is_safe_media_item(title, desc):
                    continue

                key_raw = str(work.get("key", "")).replace("/works/", "").strip()
                if not key_raw:
                    continue
                ext_id = f"openlibrary-{key_raw}"

                if ext_id not in seen_keys:
                    seen_keys.add(ext_id)
                    seen_titles.add(norm)
                    results.append(SearchResultItem(
                        external_id=ext_id,
                        title=title,
                        image_url=image_url,
                        description=desc,
                        item_type="book",
                        release_date=str(first_pub) if first_pub else None,
                        creator=author_val
                    ))

                if len(results) >= 24:
                    break

        try:
            # 1. Real-time hourly reading spikes on Open Library (dynamic trends, not evergreen self-help staples)
            now_data = cls._ol_request("https://openlibrary.org/trending/now.json?limit=45", timeout=12)
            if now_data and isinstance(now_data, dict):
                _append_works(now_data.get("works", []), require_author=True)

            # 2. Backfill remaining slots with daily trending if needed
            if len(results) < 20:
                daily_data = cls._ol_request("https://openlibrary.org/trending/daily.json?limit=35", timeout=12)
                if daily_data and isinstance(daily_data, dict):
                    _append_works(daily_data.get("works", []), require_author=True)
        except Exception as e:
            logger.warning(f"Open Library trending books error: {e}")

        if results:
            cls._trending_cache[cache_key] = (now_ts, results)

        return results

    @staticmethod
    def _parse_ol_publish_date(raw_dates: Any, fallback_year: int, today: datetime.date) -> Optional[str]:
        """Parse Open Library publish_date strings into YYYY-MM-DD (preferring exact dates <= today)."""
        if not raw_dates:
            return str(fallback_year)
        if isinstance(raw_dates, str):
            raw_dates = [raw_dates]

        month_map = {
            "jan": 1, "january": 1, "enero": 1, "janeiro": 1,
            "feb": 2, "february": 2, "febrero": 2, "fevereiro": 2,
            "mar": 3, "march": 3, "marzo": 3, "março": 3,
            "apr": 4, "april": 4, "abril": 4,
            "may": 5, "mayo": 5, "maio": 5,
            "jun": 6, "june": 6, "junio": 6, "junho": 6,
            "jul": 7, "july": 7, "julio": 7, "julho": 7,
            "aug": 8, "august": 8, "agosto": 8,
            "sep": 9, "sept": 9, "september": 9, "septiembre": 9, "setembro": 9,
            "oct": 10, "october": 10, "octubre": 10, "outubro": 10,
            "nov": 11, "november": 11, "noviembre": 11, "novembro": 11,
            "dec": 12, "december": 12, "diciembre": 12, "dezembro": 12,
        }

        exact_dates: List[datetime.date] = []
        month_dates: List[datetime.date] = []

        for raw in raw_dates:
            s = str(raw or "").strip()
            if not s:
                continue

            # YYYY-MM-DD
            m_iso = re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})$", s)
            if m_iso:
                try:
                    dt = datetime.date(int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3)))
                    if dt.year == fallback_year:
                        exact_dates.append(dt)
                    continue
                except ValueError:
                    pass

            # DD/MM/YYYY or MM/DD/YYYY
            m_slash = re.match(r"^(\d{1,2})/(\d{1,2})/(\d{4})$", s)
            if m_slash:
                a, b, y = int(m_slash.group(1)), int(m_slash.group(2)), int(m_slash.group(3))
                if y == fallback_year:
                    for (mo, da) in ((b, a), (a, b)):
                        try:
                            exact_dates.append(datetime.date(y, mo, da))
                            break
                        except ValueError:
                            continue
                continue

            # "Month DD, YYYY" or "Month DD YYYY"
            m_mdy = re.match(r"^([A-Za-zÀ-ÿ]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$", s)
            if m_mdy:
                mo = month_map.get(m_mdy.group(1).lower())
                da, y = int(m_mdy.group(2)), int(m_mdy.group(3))
                if mo and y == fallback_year:
                    try:
                        exact_dates.append(datetime.date(y, mo, da))
                    except ValueError:
                        pass
                continue

            # "DD Month YYYY"
            m_dmy = re.match(r"^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-zÀ-ÿ]+)\.?,?\s+(\d{4})$", s)
            if m_dmy:
                da, y = int(m_dmy.group(1)), int(m_dmy.group(3))
                mo = month_map.get(m_dmy.group(2).lower())
                if mo and y == fallback_year:
                    try:
                        exact_dates.append(datetime.date(y, mo, da))
                    except ValueError:
                        pass
                continue

            # "Month YYYY"
            m_my = re.match(r"^([A-Za-zÀ-ÿ]+)\.?\s+(?:de\s+)?(\d{4})$", s)
            if m_my:
                mo = month_map.get(m_my.group(1).lower())
                y = int(m_my.group(2))
                if mo and y == fallback_year:
                    try:
                        month_dates.append(datetime.date(y, mo, 1))
                    except ValueError:
                        pass
                continue

        # Exclude unreleased future dates if all known dates are strictly in the future
        past_exact = [d for d in exact_dates if d <= today]
        if past_exact:
            return max(past_exact).isoformat()

        past_month = [d for d in month_dates if d <= today]
        if past_month:
            return max(past_month).strftime("%Y-%m")

        # If we parsed date(s) and ALL of them are in the future, skip this unreleased book
        if exact_dates or month_dates:
            return None

        return str(fallback_year)

    @classmethod
    def get_new_books(cls) -> List[SearchResultItem]:
        cache_key = "ol_new_books_releases_v10"
        now_ts = time.time()
        if cache_key in cls._new_books_cache:
            ts, data = cls._new_books_cache[cache_key]
            if now_ts - ts < 14400:  # 4 hours cache
                return data

        today = datetime.date.today()
        current_year = today.year
        results: List[SearchResultItem] = []
        seen_keys: Set[str] = set()
        seen_titles: Set[str] = set()

        month_names = [
            "",
            ("January", "Jan"), ("February", "Feb"), ("March", "Mar"), ("April", "Apr"),
            ("May", "May"), ("June", "Jun"), ("July", "Jul"), ("August", "Aug"),
            ("September", "Sep"), ("October", "Oct"), ("November", "Nov"), ("December", "Dec"),
        ]

        def is_suitable_book_release(t_raw: str) -> bool:
            t = t_raw.lower()
            blocked_terms = [
                "question bank", "class 10", "class 11", "class 12", "class 9",
                "exam", "ncert", "cbse", "curriculum", "textbook", "sample paper",
                "test bank", "anthropic test", "study guide for", "hackquire",
                "workbook", "educart", "oswaal"
            ]
            return not any(b in t for b in blocked_terms)

        def _collect_from_query(query_str: str, target_year: int, limit_docs: int, target_count: int, sort_by: str = "want_to_read") -> None:
            params = urllib.parse.urlencode({
                "q": query_str,
                "sort": sort_by,
                "fields": "key,title,author_name,first_publish_year,publish_date,cover_i,want_to_read_count,readinglog_count,ratings_count",
                "limit": limit_docs
            })
            url = f"https://openlibrary.org/search.json?{params}"
            data = cls._ol_request(url, timeout=10)
            if not data or not isinstance(data, dict):
                return

            for idx, doc in enumerate(data.get("docs", [])):
                title = (doc.get("title") or "").strip()
                pub_year = doc.get("first_publish_year")
                cover_i = doc.get("cover_i")

                if not title or not cover_i or not pub_year:
                    continue
                try:
                    if int(pub_year) != target_year:
                        continue
                except (ValueError, TypeError):
                    continue

                if not is_suitable_book_release(title):
                    continue

                parsed_date = cls._parse_ol_publish_date(doc.get("publish_date"), target_year, today)
                if not parsed_date:
                    # Strictly in the future (unreleased)
                    continue

                key_raw = str(doc.get("key", "")).replace("/works/", "").strip()
                if not key_raw:
                    continue
                ext_id = f"openlibrary-{key_raw}"

                norm = normalize_title(title)
                if ext_id in seen_keys or (norm and norm in seen_titles):
                    continue

                authors = doc.get("author_name") or []
                author_val = str(authors[0]).strip() if authors else None
                author_str = f"Author: {author_val}." if author_val else ""
                pub_str = f" Published: {parsed_date}."
                desc = f"{author_str}{pub_str}".strip()

                if not is_safe_media_item(title, desc):
                    continue

                seen_keys.add(ext_id)
                if norm:
                    seen_titles.add(norm)

                image_url = f"https://covers.openlibrary.org/b/id/{cover_i}-L.jpg"
                wtr = int(doc.get("want_to_read_count") or 0)
                rlc = int(doc.get("readinglog_count") or 0)
                rtc = int(doc.get("ratings_count") or 0)
                pop_score = float(wtr * 2 + rlc + rtc) if (wtr or rlc or rtc) else float(max(1, limit_docs - idx))

                results.append(SearchResultItem(
                    external_id=ext_id,
                    title=title,
                    image_url=image_url,
                    description=desc,
                    item_type="book",
                    release_date=parsed_date,
                    popularity=pop_score,
                    creator=author_val
                ))

                if len(results) >= target_count:
                    break

        cur_full, cur_abbr = month_names[today.month]
        prev_month = 12 if today.month == 1 else today.month - 1
        prev_year = current_year - 1 if today.month == 1 else current_year
        prev_full, prev_abbr = month_names[prev_month]

        try:
            # 1. Current month releases explicitly (Open Library sort=new sorts by record creation, not publish date)
            q_cur_month = f"first_publish_year:{current_year} AND (publish_date:{cur_full} OR publish_date:{cur_abbr})"
            _collect_from_query(q_cur_month, current_year, limit_docs=60, target_count=35, sort_by="want_to_read")
        except Exception as e:
            logger.warning(f"Open Library current month books error: {e}")

        try:
            # 2. Previous month releases explicitly so recent weeks are always well-populated
            q_prev_month = f"first_publish_year:{prev_year} AND (publish_date:{prev_full} OR publish_date:{prev_abbr})"
            _collect_from_query(q_prev_month, prev_year, limit_docs=60, target_count=60, sort_by="want_to_read")
        except Exception as e:
            logger.warning(f"Open Library previous month books error: {e}")

        try:
            # 3. Merge with most-anticipated releases of the year so notable titles are always included
            _collect_from_query(f"first_publish_year:{current_year}", current_year, limit_docs=100, target_count=100, sort_by="want_to_read")
        except Exception as e:
            logger.warning(f"Open Library new books error: {e}")

        # If current year has fewer than 24 items (e.g. early January), backfill with prior year
        if len(results) < 24:
            try:
                _collect_from_query(f"first_publish_year:{current_year - 1}", current_year - 1, limit_docs=40, target_count=40, sort_by="want_to_read")
            except Exception as e:
                logger.warning(f"Open Library new books backfill error: {e}")

        results.sort(key=lambda x: (str(x.release_date or ""), float(x.popularity or 0)), reverse=True)

        if results:
            cls._new_books_cache[cache_key] = (now_ts, results)

        return results

    @classmethod
    def _parse_ol_date_in_range(
        cls,
        raw_dates: Optional[List[str]],
        fallback_year: int,
        min_date: datetime.date,
        max_date: datetime.date,
    ) -> Optional[str]:
        if not raw_dates:
            return None
        month_map = {
            "jan": 1, "january": 1, "ene": 1, "enero": 1,
            "feb": 2, "february": 2, "febrero": 2,
            "mar": 3, "march": 3, "marzo": 3,
            "apr": 4, "april": 4, "abr": 4, "abril": 4,
            "may": 5, "mayo": 5,
            "jun": 6, "june": 6, "junio": 6,
            "jul": 7, "july": 7, "julio": 7,
            "aug": 8, "august": 8, "ago": 8, "agosto": 8,
            "sep": 9, "sept": 9, "september": 9, "septiembre": 9,
            "oct": 10, "october": 10, "octubre": 10,
            "nov": 11, "november": 11, "noviembre": 11,
            "dec": 12, "december": 12, "dic": 12, "diciembre": 12,
        }
        in_range: List[datetime.date] = []
        for raw in raw_dates:
            if not raw:
                continue
            s = str(raw).strip()
            dt_found = None
            m_iso = re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})$", s)
            if m_iso:
                try:
                    dt_found = datetime.date(int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3)))
                except ValueError:
                    dt_found = None
            if not dt_found:
                m_mdy = re.match(r"^([A-Za-zÀ-ÿ]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$", s)
                if m_mdy:
                    mo = month_map.get(m_mdy.group(1).lower())
                    if mo:
                        try:
                            dt_found = datetime.date(int(m_mdy.group(3)), mo, int(m_mdy.group(2)))
                        except ValueError:
                            dt_found = None
            if not dt_found:
                m_dmy = re.match(r"^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-zÀ-ÿ]+)\.?,?\s+(\d{4})$", s)
                if m_dmy:
                    mo = month_map.get(m_dmy.group(2).lower())
                    if mo:
                        try:
                            dt_found = datetime.date(int(m_dmy.group(3)), mo, int(m_dmy.group(1)))
                        except ValueError:
                            dt_found = None
            if dt_found and min_date <= dt_found <= max_date:
                in_range.append(dt_found)
        if in_range:
            return min(in_range).isoformat()
        return None

    @classmethod
    def get_upcoming_books(cls) -> List[SearchResultItem]:
        today = datetime.date.today()
        tomorrow = today + datetime.timedelta(days=1)
        end_date = today + datetime.timedelta(days=30)

        cache_key = f"ol_upcoming_books_v1_{tomorrow.isoformat()}_{end_date.isoformat()}"
        now_ts = time.time()
        if cache_key in cls._new_books_cache:
            ts, data = cls._new_books_cache[cache_key]
            if now_ts - ts < 14400:
                return data

        month_names = [
            "",
            ("January", "Jan"), ("February", "Feb"), ("March", "Mar"), ("April", "Apr"),
            ("May", "May"), ("June", "Jun"), ("July", "Jul"), ("August", "Aug"),
            ("September", "Sep"), ("October", "Oct"), ("November", "Nov"), ("December", "Dec"),
        ]

        # Collect distinct (year, month) pairs covered by [tomorrow, end_date]
        ym_pairs: List[Tuple[int, int]] = []
        cur = tomorrow
        while cur <= end_date:
            pair = (cur.year, cur.month)
            if pair not in ym_pairs:
                ym_pairs.append(pair)
            cur += datetime.timedelta(days=7)
        if (end_date.year, end_date.month) not in ym_pairs:
            ym_pairs.append((end_date.year, end_date.month))

        blocked_terms = [
            "question bank", "class 10", "class 11", "class 12", "class 9",
            "exam", "ncert", "cbse", "curriculum", "textbook", "sample paper",
            "test bank", "anthropic test", "study guide for", "hackquire",
            "workbook", "educart", "oswaal"
        ]

        results: List[SearchResultItem] = []
        seen_keys: Set[str] = set()
        seen_titles: Set[str] = set()

        for yr, mo in ym_pairs:
            m_full, m_abbr = month_names[mo]
            q_str = f"first_publish_year:{yr} AND (publish_date:{m_full} OR publish_date:{m_abbr})"
            params = urllib.parse.urlencode({
                "q": q_str,
                "sort": "want_to_read",
                "fields": "key,title,author_name,first_publish_year,publish_date,cover_i,want_to_read_count,readinglog_count,ratings_count",
                "limit": 100
            })
            url = f"https://openlibrary.org/search.json?{params}"
            try:
                data = cls._ol_request(url, timeout=10)
            except Exception as e:
                logger.warning(f"Open Library upcoming books error ({yr}-{mo}): {e}")
                continue
            if not data or not isinstance(data, dict):
                continue

            for idx, doc in enumerate(data.get("docs", [])):
                title = (doc.get("title") or "").strip()
                cover_i = doc.get("cover_i")
                if not title or not cover_i:
                    continue
                tl = title.lower()
                if any(b in tl for b in blocked_terms):
                    continue

                parsed_date = cls._parse_ol_date_in_range(doc.get("publish_date"), yr, tomorrow, end_date)
                if not parsed_date:
                    continue

                key_raw = str(doc.get("key", "")).replace("/works/", "").strip()
                if not key_raw:
                    continue
                ext_id = f"openlibrary-{key_raw}"
                norm = normalize_title(title)
                if ext_id in seen_keys or (norm and norm in seen_titles):
                    continue

                authors = doc.get("author_name") or []
                author_val = str(authors[0]).strip() if authors else None
                author_str = f"Author: {author_val}." if author_val else ""
                desc = f"{author_str} Published: {parsed_date}.".strip()
                if not is_safe_media_item(title, desc):
                    continue

                seen_keys.add(ext_id)
                if norm:
                    seen_titles.add(norm)

                image_url = f"https://covers.openlibrary.org/b/id/{cover_i}-L.jpg"
                wtr = int(doc.get("want_to_read_count") or 0)
                rlc = int(doc.get("readinglog_count") or 0)
                rtc = int(doc.get("ratings_count") or 0)
                pop_score = float(wtr * 2 + rlc + rtc) if (wtr or rlc or rtc) else float(max(1, 100 - idx))

                results.append(SearchResultItem(
                    external_id=ext_id,
                    title=title,
                    image_url=image_url,
                    description=desc,
                    item_type="book",
                    release_date=parsed_date,
                    popularity=pop_score,
                    creator=author_val,
                    status="Upcoming",
                    badge="upcoming",
                ))

        results.sort(key=lambda x: (str(x.release_date or "9999-99-99"), -float(x.popularity or 0)))
        if results:
            cls._new_books_cache[cache_key] = (now_ts, results)
        return results

    @classmethod
    def fetch_books(cls, query: str) -> List[Tuple[SearchResultItem, List[str]]]:
        items = cls.search_books(query)
        return [(item, [item.title]) for item in items]

    @classmethod
    def fetch_google_books(cls, query: str, order_by: str = None) -> List[Tuple[SearchResultItem, List[str]]]:
        return cls.fetch_books(query)

# Backward compatibility alias for any remaining legacy imports
GoogleBooksService = BookSearchService
