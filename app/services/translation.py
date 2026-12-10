import hashlib
import re
import time
import unicodedata
from typing import Dict, Optional, Tuple
from sqlalchemy.orm import Session
from deep_translator import GoogleTranslator
from app.models.translation import TranslationCache

_QUERY_TRANSLATION_CACHE: Dict[str, Tuple[float, Optional[str], str]] = {}
_QUERY_TRANSLATION_TTL = 1800  # 30 minutes
_QUERY_TRANSLATION_MAX = 1000


def _norm_compare(text: str) -> str:
    nfd = unicodedata.normalize("NFD", text or "")
    stripped = "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")
    return re.sub(r"\s+", " ", stripped.lower()).strip()


def translate_query_to_english_if_needed(
    db: Optional[Session],
    query: str,
) -> Tuple[Optional[str], str]:
    """
    Auto-detects the language of a search query and translates it to English ONLY
    when the query is not already in English and the translation meaningfully differs.
    Returns (translated_english_or_None, detected_lang).
    """
    clean = (query or "").strip()
    if len(clean) < 3 or len(clean) > 200:
        return None, "en"
    # Skip purely numeric / symbol queries
    if not any(ch.isalpha() for ch in clean):
        return None, "en"

    cache_key = clean.lower()
    now = time.time()
    cached_mem = _QUERY_TRANSLATION_CACHE.get(cache_key)
    if cached_mem and (now - cached_mem[0] < _QUERY_TRANSLATION_TTL):
        return cached_mem[1], cached_mem[2]

    # Prune in-memory cache if it grows too large
    if len(_QUERY_TRANSLATION_CACHE) >= _QUERY_TRANSLATION_MAX:
        _QUERY_TRANSLATION_CACHE.clear()

    # Check persistent TranslationCache first if DB session is provided
    text_hash = get_text_hash(clean)
    if db is not None:
        try:
            db_cached = (
                db.query(TranslationCache)
                .filter(
                    TranslationCache.text_hash == text_hash,
                    TranslationCache.target_language == "en",
                )
                .first()
            )
            if db_cached and db_cached.translated_text:
                tr_val = db_cached.translated_text.strip()
                if _norm_compare(tr_val) == _norm_compare(clean):
                    _QUERY_TRANSLATION_CACHE[cache_key] = (now, None, "en")
                    return None, "en"
                _QUERY_TRANSLATION_CACHE[cache_key] = (now, tr_val, "auto")
                return tr_val, "auto"
        except Exception:
            pass

    translated = ""
    detected_lang = "en"

    # Fast Google Translate endpoint that returns both translation and detected source language
    try:
        import urllib.request
        import urllib.parse
        import json

        url = (
            "https://clients5.google.com/translate_a/t"
            f"?client=dict-chrome-ex&sl=auto&tl=en&q={urllib.parse.quote(clean)}"
        )
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"})
        with urllib.request.urlopen(req, timeout=2.0) as res:
            if res.status == 200:
                data = json.loads(res.read().decode("utf-8"))
                # Typical response: [["The Lord of the Rings", "es"]]
                if isinstance(data, list) and len(data) > 0:
                    first = data[0]
                    if isinstance(first, list) and len(first) >= 1:
                        translated = str(first[0] or "").strip()
                        if len(first) >= 2 and isinstance(first[1], str):
                            detected_lang = first[1].lower().strip()
                    elif isinstance(first, str):
                        translated = first.strip()
    except Exception:
        return None, "en"

    if (
        not translated
        or detected_lang.startswith("en")
        or _norm_compare(translated) == _norm_compare(clean)
    ):
        _QUERY_TRANSLATION_CACHE[cache_key] = (now, None, detected_lang or "en")
        return None, detected_lang or "en"

    _QUERY_TRANSLATION_CACHE[cache_key] = (now, translated, detected_lang)

    if db is not None:
        try:
            existing = (
                db.query(TranslationCache)
                .filter(
                    TranslationCache.text_hash == text_hash,
                    TranslationCache.target_language == "en",
                )
                .first()
            )
            if not existing:
                db.add(
                    TranslationCache(
                        text_hash=text_hash,
                        translated_text=translated,
                        target_language="en",
                    )
                )
                db.commit()
        except Exception:
            db.rollback()

    return translated, detected_lang

def get_text_hash(text: str) -> str:
    """Generate a SHA-256 hash of the input text for caching."""
    return hashlib.sha256(text.encode('utf-8')).hexdigest()

def get_or_create_translation(db: Session, text: str, target_lang: str = 'es') -> str:
    """
    Translates text to the target language. Uses database caching to avoid redundant translation calls.
    """
    if not text or not text.strip():
        return text

    text_hash = get_text_hash(text)
    
    # Check cache first
    cached = db.query(TranslationCache).filter(
        TranslationCache.text_hash == text_hash,
        TranslationCache.target_language == target_lang
    ).first()
    
    if cached and cached.translated_text and cached.translated_text.strip() != text.strip():
        return cached.translated_text
        
    translated = ""

    # Strategy 1: clients5.google.com (Fast, reliable, doesn't hit 429)
    try:
        import urllib.request
        import urllib.parse
        import json
        clean_text = text[:4500]
        url = f"https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl={urllib.parse.quote(target_lang)}&q={urllib.parse.quote(clean_text)}"
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'})
        with urllib.request.urlopen(req, timeout=5) as res:
            if res.status == 200:
                data = json.loads(res.read().decode('utf-8'))
                if isinstance(data, list):
                    if len(data) > 0 and isinstance(data[0], list) and len(data[0]) > 0:
                        translated = data[0][0]
                    elif len(data) > 0 and isinstance(data[0], str):
                        translated = data[0]
    except Exception as e:
        pass

    # Strategy 2: deep-translator
    if not translated or translated.strip() == text.strip():
        try:
            translator = GoogleTranslator(source='auto', target=target_lang)
            translated = translator.translate(text[:4500])
        except Exception:
            pass

    # Strategy 3: translate.googleapis.com (gtx)
    if not translated or translated.strip() == text.strip():
        try:
            import urllib.request
            import urllib.parse
            import json
            url = f"https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl={urllib.parse.quote(target_lang)}&dt=t&q={urllib.parse.quote(text[:4500])}"
            req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'})
            with urllib.request.urlopen(req, timeout=5) as res:
                if res.status == 200:
                    data = json.loads(res.read().decode('utf-8'))
                    if data and isinstance(data, list) and len(data) > 0 and isinstance(data[0], list):
                        translated = "".join([part[0] for part in data[0] if part and isinstance(part, list) and len(part) > 0 and part[0]])
        except Exception:
            pass

    if not translated or translated.strip() == text.strip():
        return text

    # Save valid translation to cache (or update existing)
    try:
        if cached:
            cached.translated_text = translated
        else:
            new_cache = TranslationCache(
                text_hash=text_hash,
                translated_text=translated,
                target_language=target_lang
            )
            db.add(new_cache)
        db.commit()
    except Exception:
        db.rollback()
        
    return translated
