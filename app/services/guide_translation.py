import json
import logging
import urllib.parse
import urllib.request
from typing import Dict, List, Optional, Tuple

from fastapi import Request
from sqlalchemy.orm.attributes import flag_modified

from app.core.database import SessionLocal
from app.models.list import ReadingList
from app.services.translation import get_or_create_translation

logger = logging.getLogger(__name__)

_INTERNAL_SECTION_DESC_KEYS = {
    "banner_url",
    "banner_position",
    "accent_color",
    "background_url",
    "background_position",
    "flow",
    "draft_flow",
    "draft_title",
    "draft_description",
    "draft_visibility",
    "published_snapshot",
    "media_type_counts",
}


def get_request_lang(request: Optional[Request]) -> str:
    """Return normalized UI language ('es' or 'en') from Accept-Language header."""
    if request is None:
        return "es"
    raw = (request.headers.get("accept-language") or "").strip().lower()
    if raw.startswith("en"):
        return "en"
    return "es"


def detect_guide_language(sample_text: str) -> str:
    """Detect whether a guide's source text is Spanish ('es') or English ('en')."""
    clean = (sample_text or "").strip()[:500]
    if not clean:
        return "es"

    try:
        url = (
            "https://clients5.google.com/translate_a/t"
            f"?client=dict-chrome-ex&sl=auto&tl=en&q={urllib.parse.quote(clean)}"
        )
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"},
        )
        with urllib.request.urlopen(req, timeout=3.0) as res:
            if res.status == 200:
                data = json.loads(res.read().decode("utf-8"))
                if isinstance(data, list) and len(data) > 0:
                    first = data[0]
                    if isinstance(first, list) and len(first) >= 2 and isinstance(first[1], str):
                        det = first[1].lower().strip()
                        if det.startswith("es"):
                            return "es"
                        if det.startswith("en"):
                            return "en"
                        return det[:2]
    except Exception:
        pass

    lower = f" {clean.lower()} "
    if any(ch in lower for ch in "áéíóúñ¿¡"):
        return "es"
    es_markers = (" de ", " la ", " el ", " los ", " las ", " para ", " con ", " que ", " guía ")
    if any(m in lower for m in es_markers):
        return "es"
    return "en"


def collect_guide_translatable_texts(reading_list: ReadingList) -> List[str]:
    """Collect unique non-empty translatable strings from a guide."""
    seen = set()
    texts: List[str] = []

    def _add(val: Optional[str]) -> None:
        if not isinstance(val, str):
            return
        s = val.strip()
        if s and s not in seen:
            seen.add(s)
            texts.append(s)

    _add(reading_list.title)
    _add(reading_list.description)

    sec_desc = reading_list.section_descriptions if isinstance(reading_list.section_descriptions, dict) else {}
    for flow_key in ("flow", "draft_flow"):
        flow = sec_desc.get(flow_key)
        if isinstance(flow, list):
            for el in flow:
                if not isinstance(el, dict):
                    continue
                _add(el.get("title"))
                _add(el.get("description"))
                subblocks = el.get("subblocks")
                if isinstance(subblocks, list):
                    for sub in subblocks:
                        if not isinstance(sub, dict):
                            continue
                        _add(sub.get("title"))
                        _add(sub.get("description"))

    for k, v in sec_desc.items():
        if k in _INTERNAL_SECTION_DESC_KEYS:
            continue
        if isinstance(v, str):
            _add(v)

    for it in reading_list.items or []:
        _add(getattr(it, "custom_notes", None))

    return texts


def translate_guide_incremental(list_id: int) -> None:
    """
    Detect a guide's source language and incrementally translate only new/changed
    strings into the other supported language(s), persisting them on ReadingList.
    Safe to invoke via FastAPI BackgroundTasks.
    """
    db = SessionLocal()
    try:
        reading_list = db.query(ReadingList).filter(ReadingList.id == list_id).first()
        if not reading_list or not (reading_list.title or "").strip():
            return

        all_texts = collect_guide_translatable_texts(reading_list)
        if not all_texts:
            return

        sample = f"{reading_list.title or ''} {reading_list.description or ''}".strip()
        if not sample:
            sample = " ".join(all_texts[:4])

        translations = dict(reading_list.translations) if isinstance(reading_list.translations, dict) else {}

        # Re-detect source language if not set or if title is new
        source_lang = reading_list.source_language
        title_clean = (reading_list.title or "").strip()
        title_known = any(
            isinstance(entry, dict)
            and isinstance(entry.get("strings"), dict)
            and title_clean in entry["strings"]
            for entry in translations.values()
        )
        if not source_lang or (title_clean and not title_known):
            source_lang = detect_guide_language(sample)

        if source_lang == "es":
            target_langs = ["en"]
        elif source_lang == "en":
            target_langs = ["es"]
        else:
            target_langs = ["es", "en"]

        changed = reading_list.source_language != source_lang
        for t_lang in target_langs:
            prev_entry = translations.get(t_lang) if isinstance(translations.get(t_lang), dict) else {}
            prev_strings = prev_entry.get("strings") if isinstance(prev_entry.get("strings"), dict) else {}

            missing = [txt for txt in all_texts if txt not in prev_strings]
            next_strings: Dict[str, str] = {txt: prev_strings[txt] for txt in all_texts if txt in prev_strings}

            if missing:
                changed = True
                for txt in missing:
                    try:
                        next_strings[txt] = get_or_create_translation(db, txt, t_lang)
                    except Exception:
                        next_strings[txt] = txt

            tr_title = next_strings.get(title_clean, reading_list.title) if title_clean else ""
            desc_clean = (reading_list.description or "").strip()
            tr_desc = next_strings.get(desc_clean, reading_list.description) if desc_clean else reading_list.description

            new_entry = {
                "title": tr_title,
                "description": tr_desc,
                "strings": next_strings,
            }
            if prev_entry != new_entry:
                translations[t_lang] = new_entry
                changed = True

        if changed:
            reading_list.source_language = source_lang
            reading_list.translations = translations
            flag_modified(reading_list, "translations")
            db.commit()
    except Exception as e:
        logger.warning(f"Failed to auto-translate guide {list_id}: {e}")
        try:
            db.rollback()
        except Exception:
            pass
    finally:
        db.close()


def get_translated_guide_fields(
    rl: Optional[ReadingList],
    target_lang: Optional[str],
) -> Tuple[str, Optional[str], Dict[str, str]]:
    """Return (title, description, strings_map) localized to target_lang if available."""
    if not rl:
        return "", None, {}
    raw_title = rl.title or ""
    raw_desc = rl.description
    if not target_lang:
        return raw_title, raw_desc, {}
    if rl.source_language and rl.source_language == target_lang:
        return raw_title, raw_desc, {}
    tr_all = rl.translations if isinstance(rl.translations, dict) else {}
    entry = tr_all.get(target_lang)
    if isinstance(entry, dict):
        tr_title = entry.get("title") or raw_title
        tr_desc = entry.get("description") if entry.get("description") is not None else raw_desc
        tr_strings = entry.get("strings") if isinstance(entry.get("strings"), dict) else {}
        return tr_title, tr_desc, tr_strings
    return raw_title, raw_desc, {}


def translate_guide_string(
    rl: Optional[ReadingList],
    text: Optional[str],
    target_lang: Optional[str],
) -> Optional[str]:
    """Translate a single guide string (section/block/subblock title) from saved translations."""
    if not text or not isinstance(text, str):
        return text
    _, _, tr_strings = get_translated_guide_fields(rl, target_lang)
    if not tr_strings:
        return text
    return tr_strings.get(text.strip(), text)


def backfill_untranslated_guides() -> None:
    """
    Background startup job: incrementally translate existing non-tracker guides
    that do not yet have persisted translations, without blocking server startup.
    """
    import time
    from app.models.library import UserLibraryItem

    db = SessionLocal()
    try:
        tracker_ids = {
            row[0]
            for row in db.query(UserLibraryItem.tracking_list_id).filter(
                UserLibraryItem.tracking_list_id.isnot(None)
            ).all()
        }
        candidates = db.query(ReadingList.id, ReadingList.title, ReadingList.translations).all()
        pending_ids = [
            rid
            for rid, title, tr in candidates
            if rid not in tracker_ids
            and isinstance(title, str)
            and title.strip()
            and not title.startswith("Tracker: ")
            and (not tr or not isinstance(tr, dict) or len(tr) == 0)
        ]
    except Exception as e:
        logger.warning(f"Guide translation backfill scan failed: {e}")
        return
    finally:
        db.close()

    for lid in pending_ids:
        try:
            translate_guide_incremental(lid)
        except Exception as e:
            logger.warning(f"Guide translation backfill failed for {lid}: {e}")
        time.sleep(0.15)
