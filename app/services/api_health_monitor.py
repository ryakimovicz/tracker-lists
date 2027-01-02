import json
import logging
import threading
import time
from datetime import datetime, timezone
from typing import Any, Dict, List

import requests

from app.core.config import settings
from app.core.database import SessionLocal
from app.models.social import Notification
from app.models.user import User
from app.services.email import EmailService

logger = logging.getLogger(__name__)

_LOCK = threading.Lock()
_MONITOR_STARTED = False
_CONSECUTIVE_FAILURES: Dict[str, int] = {}
_ACTIVE_OUTAGES: Dict[str, Dict[str, Any]] = {}
_FAILURE_THRESHOLD = 2

_PROBES_META: Dict[str, Dict[str, Any]] = {
    "Trakt": {"user_facing": True, "category": "movie", "label_es": "Películas", "label_en": "Movies"},
    "TVMaze": {"user_facing": True, "category": "series", "label_es": "Series y Anime", "label_en": "TV & Anime"},
    "AniList": {"user_facing": True, "category": "manga", "label_es": "Mangas", "label_en": "Manga"},
    "Open Library": {"user_facing": True, "category": "book", "label_es": "Libros", "label_en": "Books"},
    "Metron": {"user_facing": True, "category": "comic", "label_es": "Cómics", "label_en": "Comics"},
    "IGDB": {"user_facing": True, "category": "game", "label_es": "Juegos", "label_en": "Games"},
    "Klipy": {"user_facing": True, "category": "gifs", "label_es": "GIFs y Stickers", "label_en": "GIFs & Stickers"},
    "Google Translate": {"user_facing": False, "category": "translate", "label_es": "Traducciones", "label_en": "Translations"},
    "Dodo Payments": {"user_facing": False, "category": "payments", "label_es": "Pagos", "label_en": "Payments"},
    "Resend": {"user_facing": False, "category": "email", "label_es": "Correos", "label_en": "Email"},
}


_GT_PROBE_INTERVAL_SECONDS = 7200  # 2 hours to avoid HTTP 429 on Google Translate
_LAST_GT_PROBE_TS: float = 0.0
_LAST_GT_RESULT: Dict[str, Any] | None = None


def _http_probe(
    name: str,
    url: str,
    method: str = "GET",
    headers: Dict[str, str] | None = None,
    json_body: Dict[str, Any] | None = None,
    accept_statuses: tuple[int, ...] = (200,),
) -> Dict[str, Any]:
    start = time.time()
    try:
        resp = requests.request(method, url, headers=headers, json=json_body, timeout=6)
        ok = resp.status_code in accept_statuses
        return {
            "name": name,
            "ok": ok,
            "detail": f"HTTP {resp.status_code}",
            "latency_ms": int((time.time() - start) * 1000),
        }
    except Exception as e:
        return {
            "name": name,
            "ok": False,
            "detail": str(e)[:120],
            "latency_ms": int((time.time() - start) * 1000),
        }


def _run_sync_probes() -> List[Dict[str, Any]]:
    results: List[Dict[str, Any]] = []
    trakt_key = getattr(settings, "TRAKT_CLIENT_ID", None) or ""
    metron_token = getattr(settings, "METRON_API_TOKEN", None) or ""
    twitch_id = getattr(settings, "TWITCH_CLIENT_ID", None) or ""
    twitch_secret = getattr(settings, "TWITCH_CLIENT_SECRET", None) or ""
    dodo_key = getattr(settings, "DODO_PAYMENTS_API_KEY", None) or ""
    dodo_env = (getattr(settings, "DODO_PAYMENTS_ENVIRONMENT", "test_mode") or "test_mode").lower()
    dodo_base = "https://live.dodopayments.com" if dodo_env == "live_mode" else "https://test.dodopayments.com"
    resend_key = getattr(settings, "RESEND_API_KEY", None) or ""

    if trakt_key:
        results.append(_http_probe(
            "Trakt",
            "https://api.trakt.tv/movies/trending?limit=1",
            headers={"Content-Type": "application/json", "trakt-api-version": "2", "trakt-api-key": trakt_key},
        ))

    results.append(_http_probe("TVMaze", "https://api.tvmaze.com/shows/1"))
    results.append(_http_probe(
        "AniList",
        "https://graphql.anilist.co",
        method="POST",
        headers={"Content-Type": "application/json", "Accept": "application/json"},
        json_body={"query": "{ Page(perPage: 1) { media { id } } }"},
    ))
    results.append(_http_probe(
        "Open Library",
        "https://openlibrary.org/search.json?q=dune&limit=1",
        headers={"User-Agent": "Pathd/1.0 (https://pathd.net)"},
    ))

    if metron_token:
        results.append(_http_probe(
            "Metron",
            "https://metron.cloud/api/publisher/?page_size=1",
            headers={"User-Agent": "Pathd/1.0 (https://pathd.net)", "Authorization": f"Bearer {metron_token}"},
        ))

    if twitch_id and twitch_secret:
        results.append(_http_probe(
            "IGDB",
            f"https://id.twitch.tv/oauth2/token?client_id={twitch_id}&client_secret={twitch_secret}&grant_type=client_credentials",
            method="POST",
        ))

    results.append(_http_probe(
        "Klipy",
        "https://api.klipy.com/api/v1",
        accept_statuses=(200, 204, 401, 403, 404),
    ))
    global _LAST_GT_PROBE_TS, _LAST_GT_RESULT
    now_ts = time.time()
    if _LAST_GT_RESULT is None or (now_ts - _LAST_GT_PROBE_TS) >= _GT_PROBE_INTERVAL_SECONDS:
        gt_res = _http_probe(
            "Google Translate",
            "https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=es&dt=t&q=hello",
            headers={
                "User-Agent": "Mozilla/5.0 (compatible; PathdHealthMonitor/1.0; +https://pathd.net)"
            },
        )
        _LAST_GT_PROBE_TS = now_ts
        _LAST_GT_RESULT = gt_res
        results.append(gt_res)
    else:
        results.append(_LAST_GT_RESULT)

    if dodo_key:
        results.append(_http_probe(
            "Dodo Payments",
            f"{dodo_base}/products?page_size=1",
            headers={"Authorization": f"Bearer {dodo_key}"},
        ))

    if resend_key:
        results.append(_http_probe(
            "Resend",
            "https://api.resend.com/domains",
            headers={"Authorization": f"Bearer {resend_key}"},
        ))

    return results


def _notify_admins(name: str, is_down: bool, detail: str) -> None:
    db = SessionLocal()
    try:
        admins = db.query(User).filter(User.is_admin.is_(True)).all()
        if not admins:
            return
        meta = _PROBES_META.get(name, {})
        label_es = meta.get("label_es", name)
        if is_down:
            reason = f"API externa caída: {name} ({label_es}) — {detail}"
            subject = f"[Pathd] Alerta: {name} caída ({label_es})"
            html = f"<p>El monitor periódico detectó que <strong>{name}</strong> ({label_es}) falló 2 veces seguidas.</p><p>Detalle: <code>{detail}</code></p>"
        else:
            reason = f"API externa recuperada: {name} ({label_es}) volvió a responder OK."
            subject = f"[Pathd] Recuperada: {name} ({label_es})"
            html = f"<p><strong>{name}</strong> ({label_es}) volvió a estar operativa.</p>"

        now_dt = datetime.now(timezone.utc)
        for admin in admins:
            db.add(Notification(
                recipient_id=admin.id,
                actor_id=admin.id,
                notification_type="admin_warning",
                entity_type="system",
                entity_id=name,
                extra_data_json=json.dumps({"reason": reason}),
                created_at=now_dt,
            ))
            if admin.email:
                try:
                    EmailService.send_email(admin.email, subject, html)
                except Exception as e:
                    logger.warning(f"Failed to send admin API health email to {admin.email}: {e}")
        db.commit()
    except Exception as e:
        db.rollback()
        logger.warning(f"Failed to notify admins about {name}: {e}")
    finally:
        db.close()


def _apply_probe_results(results: List[Dict[str, Any]], notify: bool = True) -> None:
    transitions: List[tuple[str, bool, str]] = []
    now_iso = datetime.now(timezone.utc).isoformat()
    with _LOCK:
        for res in results:
            name = res["name"]
            ok = bool(res["ok"])
            detail = str(res.get("detail") or "")
            if ok:
                _CONSECUTIVE_FAILURES[name] = 0
                if name in _ACTIVE_OUTAGES:
                    del _ACTIVE_OUTAGES[name]
                    transitions.append((name, False, detail))
            else:
                count = _CONSECUTIVE_FAILURES.get(name, 0) + 1
                _CONSECUTIVE_FAILURES[name] = count
                if count >= _FAILURE_THRESHOLD and name not in _ACTIVE_OUTAGES:
                    meta = _PROBES_META.get(name, {})
                    _ACTIVE_OUTAGES[name] = {
                        "name": name,
                        "category": meta.get("category", "other"),
                        "label_es": meta.get("label_es", name),
                        "label_en": meta.get("label_en", name),
                        "user_facing": bool(meta.get("user_facing", False)),
                        "detail": detail,
                        "since": now_iso,
                    }
                    transitions.append((name, True, detail))

    if notify:
        for name, is_down, detail in transitions:
            _notify_admins(name, is_down, detail)


def get_public_degraded_services() -> List[Dict[str, Any]]:
    with _LOCK:
        return [
            {
                "category": v["category"],
                "label_es": v["label_es"],
                "label_en": v["label_en"],
                "since": v["since"],
            }
            for v in _ACTIVE_OUTAGES.values()
            if v.get("user_facing")
        ]


def start_api_health_monitor(
    interval_seconds: int = 1800,
    initial_delay_seconds: int = 120,
) -> None:
    global _MONITOR_STARTED
    with _LOCK:
        if _MONITOR_STARTED:
            return
        _MONITOR_STARTED = True

    def _loop():
        if initial_delay_seconds > 0:
            time.sleep(initial_delay_seconds)
        while True:
            try:
                results = _run_sync_probes()
                _apply_probe_results(results, notify=True)
            except Exception as e:
                logger.warning(f"API health monitor loop error: {e}")
            time.sleep(interval_seconds)

    threading.Thread(target=_loop, daemon=True, name="api-health-monitor").start()
