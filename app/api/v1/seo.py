from xml.sax.saxutils import escape
from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.list import ReadingList, VisibilityEnum
from app.models.user import User

router = APIRouter()

SITE_ORIGIN = "https://pathd.net"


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
