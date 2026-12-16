import json
from typing import Optional
from urllib.parse import quote, urlparse
from xml.sax.saxutils import escape
import requests as http_requests
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.list import ReadingList, VisibilityEnum
from app.models.list_item import ListItem
from app.models.addition import ListAddition
from app.models.library import UserLibraryItem, UserLibraryStatusEnum
from app.models.activity import UserActivityLog
from app.models.media_metadata import MediaMetadataCache
from app.models.user import User

router = APIRouter()

SITE_ORIGIN = "https://pathd.net"
DEFAULT_OG_IMAGE = f"{SITE_ORIGIN}/logo-horizontal-tagline-dark.png"
DEFAULT_TITLE = "Pathd • Media Tracker & Guides"
DEFAULT_DESC = (
    "Track, discover and organize movies, TV shows, anime, books, comics, manga, and video games. "
    "Create and explore community chronological guides."
)

ITEM_TYPE_LABELS = {
    "movie": ("Movie", "Movie"),
    "series": ("TV Series", "TVSeries"),
    "anime": ("Anime", "TVSeries"),
    "book": ("Book", "Book"),
    "comic": ("Comic", "ComicSeries"),
    "manga": ("Manga", "Book"),
    "game": ("Video Game", "VideoGame"),
}

ALLOWED_IMAGE_PROXY_HOSTS = (
    "anilist.co",
    "tvmaze.com",
    "tmdb.org",
    "igdb.com",
    "fanart.tv",
    "openlibrary.org",
    "metron.cloud",
    "wikimedia.org",
    "googleusercontent.com",
    "trakt.tv",
    "kitsu.io",
    "kitsu.app",
    "myanimelist.net",
    "gamespot.com",
    "unsplash.com",
    "imgur.com",
    "archive.org",
    "pathd.net",
)


def _is_allowed_proxy_host(hostname: Optional[str]) -> bool:
    if not hostname:
        return False
    host = hostname.lower().strip(".")
    for allowed in ALLOWED_IMAGE_PROXY_HOSTS:
        if host == allowed or host.endswith(f".{allowed}"):
            return True
    return False


@router.get("/seo/image-proxy")
def proxy_share_card_image(url: str = Query(..., min_length=10, max_length=1500)):
    """
    Allowlisted image proxy with CORS headers so client-side share card Canvas
    rendering can draw external avatars, posters, and banners without tainting.
    """
    parsed = urlparse(url)
    if parsed.scheme not in ("https", "http") or not _is_allowed_proxy_host(parsed.hostname):
        raise HTTPException(status_code=400, detail="Unsupported image host")

    try:
        upstream = http_requests.get(
            url,
            timeout=6,
            headers={"User-Agent": "Pathd-ShareCard/1.0 (+https://pathd.net)"},
            stream=True,
        )
    except Exception:
        raise HTTPException(status_code=502, detail="Could not fetch image")

    if upstream.status_code != 200:
        raise HTTPException(status_code=502, detail="Upstream image error")

    content_type = (upstream.headers.get("Content-Type") or "").split(";")[0].strip().lower()
    if not content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="URL did not return an image")

    max_bytes = 5 * 1024 * 1024
    chunks = []
    total = 0
    for chunk in upstream.iter_content(chunk_size=65536):
        if not chunk:
            continue
        total += len(chunk)
        if total > max_bytes:
            raise HTTPException(status_code=413, detail="Image too large")
        chunks.append(chunk)

    return Response(
        content=b"".join(chunks),
        media_type=content_type,
        headers={
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "public, max-age=86400",
        },
    )


def _safe_og_image(url: Optional[str]) -> str:
    if not url or not isinstance(url, str):
        return DEFAULT_OG_IMAGE
    cleaned = url.strip()
    if cleaned.startswith("https://") or cleaned.startswith("http://"):
        return cleaned
    if cleaned.startswith("/") and not cleaned.startswith("//"):
        return f"{SITE_ORIGIN}{cleaned}"
    return DEFAULT_OG_IMAGE


def _truncate(text: Optional[str], max_len: int = 160) -> str:
    if not text:
        return ""
    clean = " ".join(str(text).split()).strip()
    if len(clean) <= max_len:
        return clean
    return clean[: max_len - 1].rstrip() + "…"


def _default_meta(canonical_url: str, robots: str = "index, follow") -> dict:
    return {
        "found": False,
        "title": DEFAULT_TITLE,
        "description": DEFAULT_DESC,
        "image": DEFAULT_OG_IMAGE,
        "url": canonical_url,
        "og_type": "website",
        "twitter_card": "summary_large_image",
        "robots": robots,
        "json_ld": None,
    }


@router.get("/seo/meta")
def get_seo_meta(
    response: Response,
    kind: str = Query(..., pattern="^(guide|user|item|post)$"),
    id: str = Query(..., min_length=1, max_length=200),
    item_type: Optional[str] = Query(None, max_length=40),
    extension: Optional[int] = Query(None),
    db: Session = Depends(get_db),
):
    """
    Lightweight public metadata endpoint consumed by Cloudflare Pages Functions
    to inject Open Graph, Twitter Card, canonical, and JSON-LD tags into index.html
    for link previews (WhatsApp, Discord, X, Reddit) and search engine crawlers.
    """
    response.headers["Cache-Control"] = "public, max-age=300, stale-while-revalidate=600"

    if kind == "guide":
        try:
            guide_id = int(id)
        except ValueError:
            return _default_meta(f"{SITE_ORIGIN}/guides", robots="noindex, nofollow")

        canonical = f"{SITE_ORIGIN}/guide/{guide_id}"
        guide = db.query(ReadingList).filter(ReadingList.id == guide_id).first()
        if (
            not guide
            or guide.visibility not in (VisibilityEnum.PUBLIC, VisibilityEnum.UNLISTED)
            or (guide.title or "").startswith("Tracker:")
        ):
            return _default_meta(canonical, robots="noindex, nofollow")

        robots = "index, follow" if guide.visibility == VisibilityEnum.PUBLIC else "noindex, follow"
        creator_name = guide.creator.username if guide.creator else "Pathd"
        items_count = int(
            db.query(func.count(ListItem.id)).filter(ListItem.list_id == guide.id).scalar() or 0
        )

        sec_desc = guide.section_descriptions if isinstance(guide.section_descriptions, dict) else {}
        banner_url = sec_desc.get("banner_url")
        if not banner_url:
            first_img_row = (
                db.query(ListItem.image_url)
                .filter(ListItem.list_id == guide.id, ListItem.image_url.isnot(None))
                .order_by(ListItem.order_index.asc(), ListItem.id.asc())
                .first()
            )
            banner_url = first_img_row[0] if first_img_row else None

        og_image = _safe_og_image(banner_url)
        guide_title = (guide.title or "Guide").strip()
        guide_desc = _truncate(guide.description) if guide.description else (
            f"Chronological guide by @{creator_name} with {items_count} "
            f"{'item' if items_count == 1 else 'items'} on Pathd."
        )

        # Optional extension context (?extension=123)
        ext_obj = None
        if extension is not None:
            ext_candidate = (
                db.query(ListAddition)
                .filter(
                    ListAddition.id == extension,
                    ListAddition.list_id == guide.id,
                    ListAddition.visibility.in_(("public", "unlisted")),
                )
                .first()
            )
            if ext_candidate:
                ext_obj = ext_candidate
                ext_author = ext_obj.user.username if ext_obj.user else "Pathd"
                title_str = f"{ext_obj.title} — {guide_title} • Pathd"
                desc_str = _truncate(ext_obj.description) if ext_obj.description else (
                    f"Community extension by @{ext_author} for {guide_title} on Pathd."
                )
                canonical = f"{SITE_ORIGIN}/guide/{guide_id}?tab=extensions&extension={ext_obj.id}"
                if ext_obj.visibility == "unlisted":
                    robots = "noindex, follow"
            else:
                title_str = f"{guide_title} • Pathd Guide"
                desc_str = guide_desc
        else:
            title_str = f"{guide_title} • Pathd Guide"
            desc_str = guide_desc

        json_ld = {
            "@context": "https://schema.org",
            "@type": "ItemList",
            "name": ext_obj.title if ext_obj else guide_title,
            "description": desc_str,
            "url": canonical,
            "image": og_image,
            "numberOfItems": items_count,
            "author": {
                "@type": "Person",
                "name": ext_obj.user.username if (ext_obj and ext_obj.user) else creator_name,
            },
        }
        return {
            "found": True,
            "title": title_str,
            "description": desc_str,
            "image": og_image,
            "url": canonical,
            "og_type": "article",
            "twitter_card": "summary_large_image",
            "robots": robots,
            "json_ld": json_ld,
        }

    if kind == "user":
        raw = id.strip()
        user = None
        if raw.isdigit():
            user = db.query(User).filter(User.id == int(raw)).first()
        if not user:
            user = db.query(User).filter(func.lower(User.username) == raw.lower()).first()

        canonical = f"{SITE_ORIGIN}/user/{quote(user.username if user else raw)}"
        if not user or user.is_suspended or user.is_private:
            return _default_meta(canonical, robots="noindex, nofollow")

        completed_count = int(
            db.query(func.count(UserLibraryItem.id))
            .filter(
                UserLibraryItem.user_id == user.id,
                UserLibraryItem.status == UserLibraryStatusEnum.COMPLETED,
            )
            .scalar()
            or 0
        )
        guides_count = int(
            db.query(func.count(ReadingList.id))
            .filter(
                ReadingList.creator_id == user.id,
                ReadingList.visibility == VisibilityEnum.PUBLIC,
                ~ReadingList.title.like("Tracker:%"),
            )
            .scalar()
            or 0
        )

        og_image = _safe_og_image(user.banner_url or user.photo_url)
        title_str = f"@{user.username} • Pathd"
        parts = []
        if completed_count > 0:
            parts.append(f"{completed_count} completed {'work' if completed_count == 1 else 'works'}")
        if guides_count > 0:
            parts.append(f"{guides_count} public {'guide' if guides_count == 1 else 'guides'}")
        summary = " · ".join(parts)
        desc_str = (
            f"Explore @{user.username}'s profile on Pathd ({summary})."
            if summary
            else f"Explore @{user.username}'s media shelf, reviews, and chronological guides on Pathd."
        )

        json_ld = {
            "@context": "https://schema.org",
            "@type": "ProfilePage",
            "url": canonical,
            "mainEntity": {
                "@type": "Person",
                "name": user.username,
                "url": canonical,
                "image": og_image,
            },
        }
        return {
            "found": True,
            "title": title_str,
            "description": desc_str,
            "image": og_image,
            "url": canonical,
            "og_type": "profile",
            "twitter_card": "summary_large_image" if user.banner_url else "summary",
            "robots": "index, follow",
            "json_ld": json_ld,
        }

    if kind == "item":
        t_clean = (item_type or "movie").lower().strip()
        ext_clean = id.strip()
        canonical = f"{SITE_ORIGIN}/item/{quote(t_clean)}/{quote(ext_clean)}"
        label, schema_type = ITEM_TYPE_LABELS.get(t_clean, ("Media", "CreativeWork"))

        item_title = None
        item_image = None
        item_desc = None

        lib_row = (
            db.query(UserLibraryItem.title, UserLibraryItem.image_url)
            .filter(UserLibraryItem.external_id == ext_clean)
            .order_by(UserLibraryItem.id.desc())
            .first()
        )
        if lib_row:
            item_title, item_image = lib_row[0], lib_row[1]

        if not item_title:
            li_row = (
                db.query(ListItem.title, ListItem.image_url)
                .filter(ListItem.external_id == ext_clean)
                .order_by(ListItem.id.desc())
                .first()
            )
            if li_row:
                item_title, item_image = li_row[0], li_row[1]

        meta_row = (
            db.query(MediaMetadataCache)
            .filter(
                MediaMetadataCache.item_type == t_clean,
                MediaMetadataCache.external_id == ext_clean,
            )
            .first()
        )

        if not item_title:
            try:
                from app.api.v1.search import lookup_media_item
                looked = lookup_media_item(item_type=t_clean, external_id=ext_clean, response=None, db=db, current_user=None)
                if isinstance(looked, dict):
                    item_title = looked.get("title")
                    item_image = looked.get("image_url") or item_image
                    item_desc = looked.get("description") or looked.get("summary")
            except Exception:
                pass

        if not item_title:
            return _default_meta(canonical, robots="noindex, follow")

        year_suffix = f" ({meta_row.release_year})" if (meta_row and meta_row.release_year) else ""
        title_str = f"{item_title}{year_suffix} • {label} on Pathd"

        if not item_desc:
            genres_list = []
            if meta_row and meta_row.genres:
                try:
                    parsed = json.loads(meta_row.genres)
                    if isinstance(parsed, list):
                        genres_list = [str(g) for g in parsed[:3]]
                except Exception:
                    pass
            if genres_list:
                item_desc = f"Track {item_title}{year_suffix} ({', '.join(genres_list)}), read community reviews, and find chronological guides on Pathd."
            else:
                item_desc = f"Track {item_title}{year_suffix}, read community reviews, and discover chronological guides on Pathd."
        else:
            item_desc = _truncate(item_desc)

        og_image = _safe_og_image(item_image)
        json_ld = {
            "@context": "https://schema.org",
            "@type": schema_type,
            "name": item_title,
            "description": item_desc,
            "url": canonical,
            "image": og_image,
        }
        return {
            "found": True,
            "title": title_str,
            "description": item_desc,
            "image": og_image,
            "url": canonical,
            "og_type": "article",
            "twitter_card": "summary_large_image",
            "robots": "index, follow",
            "json_ld": json_ld,
        }

    # kind == "post"
    try:
        post_id = int(id)
    except ValueError:
        return _default_meta(f"{SITE_ORIGIN}/social", robots="noindex, nofollow")

    canonical = f"{SITE_ORIGIN}/post/{post_id}"
    act = (
        db.query(UserActivityLog)
        .filter(UserActivityLog.id == post_id, UserActivityLog.is_hidden.is_(False))
        .first()
    )
    if not act or not act.user or act.user.is_private or act.user.is_suspended:
        return _default_meta(canonical, robots="noindex, nofollow")

    username = act.user.username
    subject = (act.item_title or "").strip()
    title_str = f"@{username} on {subject} • Pathd" if subject else f"Post by @{username} • Pathd"
    desc_str = _truncate(act.details) if act.details else (
        f"See @{username}'s activity on {subject} on Pathd." if subject else f"See @{username}'s activity on Pathd."
    )
    og_image = _safe_og_image(act.image_url or act.user.photo_url)

    json_ld = {
        "@context": "https://schema.org",
        "@type": "SocialMediaPosting",
        "headline": title_str,
        "description": desc_str,
        "url": canonical,
        "image": og_image,
        "author": {
            "@type": "Person",
            "name": username,
            "url": f"{SITE_ORIGIN}/user/{quote(username)}",
        },
    }
    return {
        "found": True,
        "title": title_str,
        "description": desc_str,
        "image": og_image,
        "url": canonical,
        "og_type": "article",
        "twitter_card": "summary_large_image",
        "robots": "index, follow",
        "json_ld": json_ld,
    }


@router.get("/sitemap.xml")
def get_dynamic_sitemap(db: Session = Depends(get_db)):
    """
    Dynamic XML sitemap exposing public cross-media guides and public user profiles
    for search engines (SEO) and AI search crawlers (GEO/AEO).
    """
    urls = [
        (f"{SITE_ORIGIN}/", "daily", "1.0", None),
        (f"{SITE_ORIGIN}/search", "daily", "0.9", None),
        (f"{SITE_ORIGIN}/guides", "daily", "0.9", None),
        (f"{SITE_ORIGIN}/recommended", "daily", "0.85", None),
        (f"{SITE_ORIGIN}/terms", "monthly", "0.4", None),
        (f"{SITE_ORIGIN}/privacy", "monthly", "0.4", None),
    ]

    public_guides = (
        db.query(ReadingList.id, ReadingList.created_at)
        .filter(
            ReadingList.visibility == VisibilityEnum.PUBLIC,
            ~ReadingList.title.like("Tracker:%"),
        )
        .order_by(ReadingList.id.desc())
        .limit(5000)
        .all()
    )
    for g_id, cre_at in public_guides:
        lastmod = cre_at.strftime("%Y-%m-%d") if cre_at else None
        urls.append((f"{SITE_ORIGIN}/guide/{g_id}", "weekly", "0.8", lastmod))

    public_users = (
        db.query(User.username)
        .filter(
            User.is_private.is_(False),
            User.is_suspended.is_(False),
            User.is_verified.is_(True),
        )
        .order_by(User.id.desc())
        .limit(2000)
        .all()
    )
    for (uname,) in public_users:
        if uname:
            urls.append((f"{SITE_ORIGIN}/user/{escape(uname)}", "weekly", "0.6", None))

    lines = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ]
    for loc, freq, prio, lastmod in urls:
        lines.append("  <url>")
        lines.append(f"    <loc>{loc}</loc>")
        if lastmod:
            lines.append(f"    <lastmod>{lastmod}</lastmod>")
        lines.append(f"    <changefreq>{freq}</changefreq>")
        lines.append(f"    <priority>{prio}</priority>")
        lines.append("  </url>")
    lines.append("</urlset>")

    return Response(
        content="\n".join(lines),
        media_type="application/xml; charset=utf-8",
        headers={"Cache-Control": "public, max-age=900"},
    )
