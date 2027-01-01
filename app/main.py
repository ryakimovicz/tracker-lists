from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from slowapi.errors import RateLimitExceeded
from slowapi import _rate_limit_exceeded_handler
from slowapi.middleware import SlowAPIMiddleware

from app.core.config import settings
from app.core.database import engine, Base
from app.core.limiter import limiter, get_client_ip
import app.models  # noqa: F401 - ensure all SQLAlchemy models are registered before create_all
from app.api.v1 import api_router

from sqlalchemy import inspect, text
import logging

logger = logging.getLogger(__name__)

# Sentry Production Error Monitoring
if settings.SENTRY_DSN:
    try:
        import sentry_sdk
        sentry_sdk.init(
            dsn=settings.SENTRY_DSN,
            environment=settings.ENVIRONMENT,
            traces_sample_rate=0.1,
            profiles_sample_rate=0.1,
        )
        logger.info("Sentry monitoring initialized successfully.")
    except Exception as e:
        logger.warning(f"Could not initialize Sentry: {e}")

def migrate_enums():
    if engine.dialect.name == "postgresql":
        enum_migrations = [
            ("userlibrarystatusenum", [
                "plan_to_watch", "watching", "completed", "dropped", "plan_to_read", "reading", "read", "plan_to_play", "playing", "endless",
                "PLAN_TO_WATCH", "WATCHING", "COMPLETED", "DROPPED", "PLAN_TO_READ", "READING", "READ", "PLAN_TO_PLAY", "PLAYING", "ENDLESS"
            ]),
            ("itemtypeenum", [
                "anime", "manga", "book", "comic", "movie", "series", "game", "custom",
                "ANIME", "MANGA", "BOOK", "COMIC", "MOVIE", "SERIES", "GAME", "CUSTOM"
            ]),
            ("visibilityenum", [
                "public", "private", "unlisted", "draft",
                "PUBLIC", "PRIVATE", "UNLISTED", "DRAFT"
            ]),
        ]
        try:
            raw_conn = engine.raw_connection()
            try:
                # Set driver connection isolation level to autocommit (required by PostgreSQL for ALTER TYPE)
                raw_conn.set_isolation_level(0)
            except Exception:
                pass
            with raw_conn.cursor() as cur:
                for enum_type, enum_vals in enum_migrations:
                    for val in enum_vals:
                        try:
                            cur.execute(f"ALTER TYPE {enum_type} ADD VALUE IF NOT EXISTS '{val}';")
                            logger.info(f"Auto-migration: Added enum value '{val}' to {enum_type}")
                        except Exception as e:
                            logger.warning(f"Auto-migration: Note on adding value '{val}' to {enum_type}: {e}")
            raw_conn.close()
        except Exception as e:
            logger.error(f"Error during raw PostgreSQL enum migration: {e}")

def run_database_migrations():
    """
    Executes formal Alembic migrations on startup:
    - If database is fresh: runs upgrade head to build schema.
    - If database is existing pre-Alembic: stamps head to avoid table creation collisions.
    - If database is tracked: runs pending migrations to head.
    - Gracefully falls back to create_all if alembic config is not reachable.
    """
    migrate_enums()
    try:
        import os
        from alembic.config import Config
        from alembic import command

        base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        ini_path = os.path.join(base_dir, "alembic.ini")
        if os.path.exists(ini_path):
            alembic_cfg = Config(ini_path)
            inspector = inspect(engine)
            tables = inspector.get_table_names()

            if "alembic_version" not in tables:
                if "users" in tables:
                    logger.info("Alembic: Existing schema detected without alembic_version. Stamping head...")
                    command.stamp(alembic_cfg, "head")
                else:
                    logger.info("Alembic: Fresh database detected. Upgrading to head...")
                    command.upgrade(alembic_cfg, "head")
            else:
                logger.info("Alembic: Applying pending migrations to head...")
                command.upgrade(alembic_cfg, "head")
        Base.metadata.create_all(bind=engine)
    except Exception as e:
        logger.warning(f"Alembic auto-migration encountered an issue: {e}. Ensuring tables via Base.metadata.create_all.")
        Base.metadata.create_all(bind=engine)

# Execute formal migrations on startup
run_database_migrations()


def cleanup_duplicate_comic_issue_titles():
    """Normalize legacy comic issue titles saved as 'Series #N - Series (YYYY) #N' -> 'Series #N'."""
    import re as _re
    from sqlalchemy.orm.attributes import flag_modified
    from app.core.database import SessionLocal
    from app.models.list_item import ListItem
    from app.models.list import ReadingList

    def _clean_comic_title(t: str) -> str:
        if not t or " - " not in t or "#" not in t:
            return t
        m = _re.match(r"^(.+?\s*#(\d+(?:\.\d+)?))\s*-\s*(.+)$", t)
        if not m:
            return t
        left, num_str, right = m.group(1).strip(), m.group(2), m.group(3).strip()
        base_series = _re.sub(r"\s*#\d+(?:\.\d+)?\s*$", "", left).strip().lower()
        right_norm = _re.sub(r"\s*\(\d{4}\)\s*", " ", right.lower()).strip()
        if base_series and right_norm.startswith(base_series) and f"#{num_str}" in right:
            return left
        return t

    def _clean_json_tree(obj):
        changed = False
        if isinstance(obj, dict):
            if obj.get("item_type") == "comic" and isinstance(obj.get("title"), str):
                cleaned = _clean_comic_title(obj["title"])
                if cleaned != obj["title"]:
                    obj["title"] = cleaned
                    changed = True
            for v in obj.values():
                if _clean_json_tree(v):
                    changed = True
        elif isinstance(obj, list):
            for el in obj:
                if _clean_json_tree(el):
                    changed = True
        return changed

    db = SessionLocal()
    try:
        rows = db.query(ListItem).filter(ListItem.title.like("% - %#%")).all()
        updated_items = 0
        for r in rows:
            cleaned = _clean_comic_title(r.title or "")
            if cleaned != (r.title or ""):
                r.title = cleaned
                updated_items += 1

        updated_lists = 0
        lists = db.query(ReadingList).filter(ReadingList.section_descriptions.isnot(None)).all()
        for lst in lists:
            sd = lst.section_descriptions
            if isinstance(sd, dict) and _clean_json_tree(sd):
                flag_modified(lst, "section_descriptions")
                updated_lists += 1

        if updated_items or updated_lists:
            db.commit()
            logger.info(
                f"Normalized {updated_items} duplicate comic issue title(s) in list_items "
                f"and {updated_lists} reading list layout(s)."
            )
    except Exception as e:
        db.rollback()
        logger.warning(f"cleanup_duplicate_comic_issue_titles skipped: {e}")
    finally:
        db.close()


cleanup_duplicate_comic_issue_titles()


def auto_migrate_schema():
    try:
        inspector = inspect(engine)
        if "users" in inspector.get_table_names():
            existing_cols = {col["name"] for col in inspector.get_columns("users")}
            columns_to_add = [
                ("custom_photo_url", "VARCHAR(500)"),
                ("custom_banner_url", "VARCHAR(500)"),
                ("custom_background_url", "VARCHAR(500)"),
                ("banner_position", "VARCHAR(50)"),
                ("background_position", "VARCHAR(50)"),
                ("photo_position", "VARCHAR(50)"),
                ("notifications_seen_at", "TIMESTAMP"),
                ("notify_releases", "BOOLEAN DEFAULT TRUE"),
                ("blur_unread_comics", "BOOLEAN DEFAULT FALSE"),
                ("is_vip", "BOOLEAN DEFAULT FALSE"),
                ("claimed_easter_egg_premium", "BOOLEAN DEFAULT FALSE"),
                ("pro_expires_at", "TIMESTAMP"),
                ("is_suspended", "BOOLEAN DEFAULT FALSE"),
                ("suspended_until", "TIMESTAMP"),
                ("suspension_reason", "VARCHAR(500)"),
                ("admin_warning", "VARCHAR(500)"),
                ("admin_warning_at", "TIMESTAMP"),
                ("admin_warning_seen_at", "TIMESTAMP"),
                ("is_verified", "BOOLEAN DEFAULT TRUE"),
                ("verification_token", "VARCHAR(250)"),
                ("dodo_subscription_id", "VARCHAR(100)"),
                ("dodo_customer_id", "VARCHAR(100)"),
                ("is_pro_cancelled", "BOOLEAN DEFAULT FALSE"),
                ("plan_tier", "VARCHAR(30) DEFAULT 'free'"),
                ("billing_cycle", "VARCHAR(20)"),
                ("is_private", "BOOLEAN DEFAULT FALSE"),
                ("blur_unwatched_episodes", "BOOLEAN DEFAULT FALSE"),
                ("auth_provider", "VARCHAR(20) DEFAULT 'local'"),
                ("token_version", "INTEGER DEFAULT 0"),
                ("has_password", "BOOLEAN DEFAULT TRUE"),
                ("pending_email", "VARCHAR(100)"),
                ("pending_email_token", "VARCHAR(250)"),
                ("category_order", "VARCHAR(200)"),
                ("profile_color", "VARCHAR(20)"),
                ("preferred_language", "VARCHAR(10) DEFAULT 'es'"),
                ("banner_category", "VARCHAR(50)"),
                ("background_category", "VARCHAR(50)"),
            ]
            for col_name, col_type in columns_to_add:
                if col_name not in existing_cols:
                    try:
                        with engine.begin() as conn:
                            conn.execute(text(f"ALTER TABLE users ADD COLUMN {col_name} {col_type};"))
                        logger.info(f"Auto-migration: Added column '{col_name}' to users table.")
                    except Exception as e:
                        logger.warning(f"Auto-migration: Failed to add column '{col_name}': {e}")
        
        if "users" in inspector.get_table_names() and "has_password" not in existing_cols:
            try:
                with engine.begin() as conn:
                    conn.execute(text("UPDATE users SET has_password = FALSE WHERE auth_provider = 'google';"))
                logger.info("Auto-migration: Backfilled has_password=FALSE for Google users.")
            except Exception as e:
                logger.warning(f"Auto-migration: Failed to backfill has_password: {e}")

        if "user_sessions" not in inspector.get_table_names():
            try:
                from app.models.session import UserSession
                UserSession.__table__.create(bind=engine, checkfirst=True)
                logger.info("Auto-migration: Created user_sessions table.")
            except Exception as e:
                logger.warning(f"Auto-migration: Failed to create user_sessions table: {e}")

        if "users" in inspector.get_table_names() and "push_preferences" not in existing_cols:
            try:
                with engine.begin() as conn:
                    conn.execute(text("ALTER TABLE users ADD COLUMN push_preferences JSON;"))
                logger.info("Auto-migration: Added column 'push_preferences' to users table.")
            except Exception as e:
                logger.warning(f"Auto-migration: Failed to add push_preferences column: {e}")

        for tbl_name, model_name in (("push_subscriptions", "PushSubscription"), ("push_vapid_config", "PushVapidConfig")):
            if tbl_name not in inspector.get_table_names():
                try:
                    import app.models.push as _push_models
                    getattr(_push_models, model_name).__table__.create(bind=engine, checkfirst=True)
                    logger.info(f"Auto-migration: Created {tbl_name} table.")
                except Exception as e:
                    logger.warning(f"Auto-migration: Failed to create {tbl_name} table: {e}")

        try:
            import app.services.push_notifications  # noqa: F401 - registers SQLAlchemy push hooks
            from app.services.release_notifications import start_background_release_push_scheduler
            from app.services.api_health_monitor import start_api_health_monitor
            start_background_release_push_scheduler()
            start_api_health_monitor()
        except Exception as e:
            logger.warning(f"Could not register push notification hooks: {e}")

        if "users" in inspector.get_table_names():
            try:
                with engine.begin() as conn:
                    conn.execute(text(
                        "UPDATE users SET custom_photo_url = '/icon-512.png', photo_position = NULL "
                        "WHERE LOWER(username) = 'pathd' AND (custom_photo_url IS NULL OR custom_photo_url != '/icon-512.png');"
                    ))
                    conn.execute(text(
                        "UPDATE users SET custom_banner_url = '/pathd-profile-banner.svg', banner_position = NULL "
                        "WHERE LOWER(username) = 'pathd' AND (custom_banner_url IS NULL OR custom_banner_url != '/pathd-profile-banner.svg');"
                    ))
                    conn.execute(text(
                        "UPDATE users SET custom_background_url = '/pathd-profile-bg.svg', background_position = NULL "
                        "WHERE LOWER(username) = 'pathd' AND (custom_background_url IS NULL OR custom_background_url != '/pathd-profile-bg.svg');"
                    ))
            except Exception as e:
                logger.warning(f"Auto-migration: Failed to set Pathd avatar: {e}")

        if "user_library_items" in inspector.get_table_names():
            existing_lib_cols = {col["name"] for col in inspector.get_columns("user_library_items")}
            lib_cols_to_add = [
                ("custom_badge", "VARCHAR(50)"),
                ("last_seen_episode", "VARCHAR(250)"),
                ("pages_read", "INTEGER DEFAULT 0"),
                ("total_pages", "INTEGER"),
                ("tracking_list_id", "INTEGER"),
                ("is_hundred_percent", "BOOLEAN DEFAULT FALSE"),
                ("release_date", "VARCHAR(50)"),
                ("imdb_id", "VARCHAR(100)"),
                ("favorited_at", "TIMESTAMP"),
                ("favorite_order", "INTEGER DEFAULT 0"),
                ("created_at", "TIMESTAMP"),
            ]
            for col_name, col_type in lib_cols_to_add:
                if col_name not in existing_lib_cols:
                    try:
                        with engine.begin() as conn:
                            conn.execute(text(f"ALTER TABLE user_library_items ADD COLUMN {col_name} {col_type};"))
                        logger.info(f"Auto-migration: Added column '{col_name}' to user_library_items table.")
                    except Exception as e:
                        logger.warning(f"Auto-migration: Failed to add column '{col_name}' to user_library_items: {e}")

        if "reading_lists" in inspector.get_table_names():
            existing_list_cols = {col["name"] for col in inspector.get_columns("reading_lists")}
            list_cols_to_add = [
                ("importance_labels", "JSON"),
                ("section_importances", "JSON"),
                ("section_descriptions", "JSON"),
                ("source_language", "VARCHAR(10)"),
                ("translations", "JSON"),
            ]
            for col_name, col_type in list_cols_to_add:
                if col_name not in existing_list_cols:
                    try:
                        with engine.begin() as conn:
                            conn.execute(text(f"ALTER TABLE reading_lists ADD COLUMN {col_name} {col_type};"))
                        logger.info(f"Auto-migration: Added column '{col_name}' to reading_lists table.")
                    except Exception as e:
                        logger.warning(f"Auto-migration: Failed to add column '{col_name}' to reading_lists: {e}")

        if "list_items" in inspector.get_table_names():
            existing_item_cols = {col["name"] for col in inspector.get_columns("list_items")}
            item_cols_to_add = [
                ("section", "VARCHAR(100)"),
                ("importance_rank", "INTEGER"),
                ("metadata_label", "VARCHAR(250)"),
                ("runtime_minutes", "INTEGER"),
            ]
            for col_name, col_type in item_cols_to_add:
                if col_name not in existing_item_cols:
                    try:
                        with engine.begin() as conn:
                            conn.execute(text(f"ALTER TABLE list_items ADD COLUMN {col_name} {col_type};"))
                        logger.info(f"Auto-migration: Added column '{col_name}' to list_items table.")
                    except Exception as e:
                        logger.warning(f"Auto-migration: Failed to add column '{col_name}' to list_items: {e}")

        if "consumption_history" in inspector.get_table_names():
            existing_cons_cols = {col["name"] for col in inspector.get_columns("consumption_history")}
            if "is_hundred_percent" not in existing_cons_cols:
                try:
                    with engine.begin() as conn:
                        conn.execute(text("ALTER TABLE consumption_history ADD COLUMN is_hundred_percent BOOLEAN DEFAULT FALSE;"))
                    logger.info("Auto-migration: Added column 'is_hundred_percent' to consumption_history table.")
                except Exception as e:
                    logger.warning(f"Auto-migration: Failed to add column 'is_hundred_percent' to consumption_history: {e}")

        if "user_activity_logs" in inspector.get_table_names():
            existing_act_cols = {col["name"] for col in inspector.get_columns("user_activity_logs")}
            act_cols_to_add = [
                ("entity_id", "VARCHAR(100)"),
                ("metadata_json", "VARCHAR(2000)"),
                ("is_hidden", "BOOLEAN DEFAULT FALSE"),
                ("updated_at", "TIMESTAMP"),
            ]
            for col_name, col_type in act_cols_to_add:
                if col_name not in existing_act_cols:
                    try:
                        with engine.begin() as conn:
                            conn.execute(text(f"ALTER TABLE user_activity_logs ADD COLUMN {col_name} {col_type};"))
                        logger.info(f"Auto-migration: Added column '{col_name}' to user_activity_logs table.")
                    except Exception as e:
                        logger.warning(f"Auto-migration: Failed to add column '{col_name}' to user_activity_logs: {e}")
            if engine.dialect.name == "postgresql":
                try:
                    with engine.begin() as conn:
                        conn.execute(text("ALTER TABLE user_activity_logs ALTER COLUMN details TYPE VARCHAR(500);"))
                    logger.info("Auto-migration: Altered user_activity_logs.details to VARCHAR(500).")
                except Exception as e:
                    logger.warning(f"Auto-migration: Failed to alter details column length: {e}")

        if "item_progress" in inspector.get_table_names():
            existing_prog_cols = {col["name"] for col in inspector.get_columns("item_progress")}
            prog_cols_to_add = [
                ("addition_item_id", "INTEGER"),
                ("item_type", "VARCHAR(50)"),
                ("external_id", "VARCHAR(100)"),
                ("completed_at", "TIMESTAMP"),
                ("is_skipped", "BOOLEAN DEFAULT FALSE"),
            ]
            for col_name, col_type in prog_cols_to_add:
                if col_name not in existing_prog_cols:
                    try:
                        with engine.begin() as conn:
                            conn.execute(text(f"ALTER TABLE item_progress ADD COLUMN {col_name} {col_type};"))
                        logger.info(f"Auto-migration: Added column '{col_name}' to item_progress table.")
                    except Exception as e:
                        logger.warning(f"Auto-migration: Failed to add column '{col_name}' to item_progress: {e}")

        if "media_metadata_cache" not in inspector.get_table_names():
            try:
                from app.models.media_metadata import MediaMetadataCache
                MediaMetadataCache.__table__.create(bind=engine, checkfirst=True)
                logger.info("Auto-migration: Created media_metadata_cache table.")
            except Exception as e:
                logger.warning(f"Auto-migration: Failed to create media_metadata_cache: {e}")

        if "comments" in inspector.get_table_names():
            existing_comm_cols = {col["name"] for col in inspector.get_columns("comments")}
            comm_cols_to_add = [
                ("is_deleted", "BOOLEAN DEFAULT FALSE"),
                ("is_spoiler", "BOOLEAN DEFAULT FALSE"),
                ("media_url", "VARCHAR(500)"),
                ("media_type", "VARCHAR(50)"),
                ("audio_url", "VARCHAR(500)"),
            ]
            for col_name, col_type in comm_cols_to_add:
                if col_name not in existing_comm_cols:
                    try:
                        with engine.begin() as conn:
                            conn.execute(text(f"ALTER TABLE comments ADD COLUMN {col_name} {col_type};"))
                        logger.info(f"Auto-migration: Added column '{col_name}' to comments table.")
                    except Exception as e:
                        logger.warning(f"Auto-migration: Failed to add column '{col_name}' to comments: {e}")

        if "activity_comments" in inspector.get_table_names():
            existing_act_comm_cols = {col["name"] for col in inspector.get_columns("activity_comments")}
            act_comm_cols_to_add = [
                ("is_deleted", "BOOLEAN DEFAULT FALSE"),
                ("is_spoiler", "BOOLEAN DEFAULT FALSE"),
            ]
            for col_name, col_type in act_comm_cols_to_add:
                if col_name not in existing_act_comm_cols:
                    try:
                        with engine.begin() as conn:
                            conn.execute(text(f"ALTER TABLE activity_comments ADD COLUMN {col_name} {col_type};"))
                        logger.info(f"Auto-migration: Added column '{col_name}' to activity_comments table.")
                    except Exception as e:
                        logger.warning(f"Auto-migration: Failed to add column '{col_name}' to activity_comments: {e}")

        if "list_additions" in inspector.get_table_names():
            existing_add_cols = {col["name"] for col in inspector.get_columns("list_additions")}
            add_cols_to_add = [
                ("visibility", "VARCHAR(20) DEFAULT 'private'"),
                ("flow_patches", "JSON"),
                ("updated_at", "TIMESTAMP"),
            ]
            for col_name, col_type in add_cols_to_add:
                if col_name not in existing_add_cols:
                    try:
                        with engine.begin() as conn:
                            conn.execute(text(f"ALTER TABLE list_additions ADD COLUMN {col_name} {col_type};"))
                        logger.info(f"Auto-migration: Added column '{col_name}' to list_additions table.")
                    except Exception as e:
                        logger.warning(f"Auto-migration: Failed to add column '{col_name}' to list_additions: {e}")

        if "list_addition_items" in inspector.get_table_names():
            existing_add_item_cols = {col["name"] for col in inspector.get_columns("list_addition_items")}
            if "metadata_label" not in existing_add_item_cols:
                try:
                    with engine.begin() as conn:
                        conn.execute(text("ALTER TABLE list_addition_items ADD COLUMN metadata_label VARCHAR(250);"))
                    logger.info("Auto-migration: Added column 'metadata_label' to list_addition_items table.")
                except Exception as e:
                    logger.warning(f"Auto-migration: Failed to add column 'metadata_label' to list_addition_items: {e}")

        if "addition_votes" in inspector.get_table_names():
            existing_add_vote_cols = {col["name"] for col in inspector.get_columns("addition_votes")}
            if "rating" not in existing_add_vote_cols:
                try:
                    with engine.begin() as conn:
                        conn.execute(text("ALTER TABLE addition_votes ADD COLUMN rating INTEGER DEFAULT 5;"))
                    logger.info("Auto-migration: Added column 'rating' to addition_votes table.")
                except Exception as e:
                    logger.warning(f"Auto-migration: Failed to add column 'rating' to addition_votes: {e}")

        if "addition_comments" in inspector.get_table_names():
            existing_add_comm_cols = {col["name"] for col in inspector.get_columns("addition_comments")}
            add_comm_cols_to_add = [
                ("parent_id", "INTEGER"),
                ("is_deleted", "BOOLEAN DEFAULT FALSE"),
                ("is_spoiler", "BOOLEAN DEFAULT FALSE"),
                ("media_url", "VARCHAR(500)"),
                ("media_type", "VARCHAR(50)"),
                ("audio_url", "VARCHAR(500)"),
            ]
            for col_name, col_type in add_comm_cols_to_add:
                if col_name not in existing_add_comm_cols:
                    try:
                        with engine.begin() as conn:
                            conn.execute(text(f"ALTER TABLE addition_comments ADD COLUMN {col_name} {col_type};"))
                        logger.info(f"Auto-migration: Added column '{col_name}' to addition_comments table.")
                    except Exception as e:
                        logger.warning(f"Auto-migration: Failed to add column '{col_name}' to addition_comments: {e}")

        if "media_reviews" in inspector.get_table_names():
            existing_rev_cols = {col["name"] for col in inspector.get_columns("media_reviews")}
            rev_cols_to_add = [
                ("parent_id", "INTEGER"),
                ("is_edited", "TIMESTAMP"),
                ("media_url", "VARCHAR(500)"),
                ("media_type", "VARCHAR(50)"),
                ("is_deleted", "BOOLEAN DEFAULT FALSE"),
                ("is_spoiler", "BOOLEAN DEFAULT FALSE"),
            ]
            for col_name, col_type in rev_cols_to_add:
                if col_name not in existing_rev_cols:
                    try:
                        with engine.begin() as conn:
                            conn.execute(text(f"ALTER TABLE media_reviews ADD COLUMN {col_name} {col_type};"))
                        logger.info(f"Auto-migration: Added column '{col_name}' to media_reviews table.")
                    except Exception as e:
                        logger.warning(f"Auto-migration: Failed to add column '{col_name}' to media_reviews: {e}")
            if engine.dialect.name != "sqlite":
                try:
                    with engine.begin() as conn:
                        col_type_row = conn.execute(text(
                            "SELECT data_type FROM information_schema.columns "
                            "WHERE table_name = 'media_reviews' AND column_name = 'rating';"
                        )).fetchone()
                        if col_type_row and str(col_type_row[0]).lower() in ("integer", "smallint", "bigint"):
                            conn.execute(text(
                                "ALTER TABLE media_reviews ALTER COLUMN rating TYPE DOUBLE PRECISION USING rating::double precision;"
                            ))
                            logger.info("Auto-migration: Converted media_reviews.rating from integer to double precision.")
                except Exception as e:
                    logger.warning(f"Auto-migration: Failed to convert media_reviews.rating to double precision: {e}")

                # Idempotent backfill: restore any .5 ratings that were previously rounded to an integer in media_reviews
                # using the exact rating preserved in user_activity_logs.
                try:
                    import json as _json_mig
                    import math as _math_mig
                    with engine.begin() as conn:
                        act_rows = conn.execute(text(
                            "SELECT user_id, CAST(item_type AS TEXT), external_id, activity_type, details, metadata_json "
                            "FROM user_activity_logs "
                            "WHERE activity_type IN ('item_rated', 'item_reviewed') "
                            "AND external_id IS NOT NULL "
                            "ORDER BY created_at ASC, id ASC;"
                        )).fetchall()
                        latest_ratings = {}
                        for u_id, i_type, ext_id, act_type, details, meta_json in act_rows:
                            val = None
                            if act_type == "item_rated" and details:
                                try:
                                    val = float(str(details).strip())
                                except (ValueError, TypeError):
                                    val = None
                            if val is None and meta_json:
                                try:
                                    m_obj = _json_mig.loads(meta_json) if isinstance(meta_json, str) else meta_json
                                    if isinstance(m_obj, dict) and m_obj.get("rating") is not None:
                                        val = float(m_obj["rating"])
                                except Exception:
                                    val = None
                            if val is not None and 0.5 <= val <= 5.0:
                                latest_ratings[(u_id, str(i_type or "").lower(), str(ext_id))] = val
                        restored_count = 0
                        for (u_id, i_type, ext_id), exact_val in latest_ratings.items():
                            if (exact_val % 1) != 0.5:
                                continue
                            low_int = float(_math_mig.floor(exact_val))
                            high_int = float(_math_mig.ceil(exact_val))
                            res = conn.execute(text(
                                "UPDATE media_reviews SET rating = :exact_val "
                                "WHERE user_id = :u_id AND LOWER(CAST(item_type AS TEXT)) = :i_type AND external_id = :ext_id "
                                "AND parent_id IS NULL AND COALESCE(is_deleted, FALSE) = FALSE "
                                "AND rating IS NOT NULL AND (rating = :low_int OR rating = :high_int);"
                            ), {
                                "exact_val": exact_val,
                                "u_id": u_id,
                                "i_type": i_type,
                                "ext_id": ext_id,
                                "low_int": low_int,
                                "high_int": high_int,
                            })
                            restored_count += res.rowcount or 0
                        if restored_count:
                            logger.info(f"Auto-migration: Restored {restored_count} half-star ratings in media_reviews.")
                except Exception as e:
                    logger.warning(f"Auto-migration: Failed to backfill half-star ratings in media_reviews: {e}")

            # Idempotent cleanup: merge stray season-* / extras-* UserLibraryItem rows into their parent series/anime card
            if "user_library_items" in inspector.get_table_names():
                try:
                    import re as _re_lib_mig
                    with engine.begin() as conn:
                        stray_rows = conn.execute(text(
                            "SELECT id, user_id, item_type, external_id, title, last_seen_episode, updated_at "
                            "FROM user_library_items "
                            "WHERE external_id LIKE 'season-%' OR external_id LIKE 'extras-%' "
                            "ORDER BY updated_at ASC, id ASC;"
                        )).fetchall()
                        merged_count = 0
                        for row_id, u_id, i_type, ext_id, title, last_ep, updated_at in stray_rows:
                            ext_str = str(ext_id or "").strip()
                            parent_ext_id = None
                            parent_title = title
                            m_season = _re_lib_mig.match(r"^season-(.+)-(\d+)$", ext_str)
                            m_extras = _re_lib_mig.match(r"^extras-(.+)$", ext_str)
                            if m_season:
                                parent_ext_id = m_season.group(1)
                                parent_title = _re_lib_mig.sub(r"\s*-\s*(Temporada|Season)\s+\d+$", "", title or "", flags=_re_lib_mig.IGNORECASE).strip() or title
                            elif m_extras:
                                parent_ext_id = m_extras.group(1)
                                parent_title = _re_lib_mig.sub(r"\s*-\s*Extras$", "", title or "", flags=_re_lib_mig.IGNORECASE).strip() or title
                            if not parent_ext_id:
                                continue

                            existing_parent = conn.execute(text(
                                "SELECT id FROM user_library_items "
                                "WHERE user_id = :u_id AND LOWER(CAST(item_type AS TEXT)) IN ('series', 'anime') "
                                "AND (external_id = :p_ext OR title = :p_title) "
                                "AND id != :row_id "
                                "LIMIT 1;"
                            ), {"u_id": u_id, "p_ext": parent_ext_id, "p_title": parent_title, "row_id": row_id}).fetchone()

                            if existing_parent:
                                conn.execute(text(
                                    "UPDATE user_library_items "
                                    "SET last_seen_episode = :last_ep, updated_at = :upd "
                                    "WHERE id = :pid;"
                                ), {"last_ep": last_ep or title, "upd": updated_at, "pid": existing_parent[0]})
                                conn.execute(text("DELETE FROM user_library_items WHERE id = :row_id;"), {"row_id": row_id})
                            else:
                                conn.execute(text(
                                    "UPDATE user_library_items "
                                    "SET external_id = :p_ext, title = :p_title, last_seen_episode = :last_ep "
                                    "WHERE id = :row_id;"
                                ), {"p_ext": parent_ext_id, "p_title": parent_title, "last_ep": last_ep or title, "row_id": row_id})
                            merged_count += 1
                        if merged_count:
                            logger.info(f"Auto-migration: Merged {merged_count} season/extras library items into parent series cards.")

                        # Idempotent fix: downgrade from_guide series/anime/comic cards created prematurely as completed/read
                        # SQLAlchemy Enum stores member NAMES (UPPERCASE) by default in both SQLite and PostgreSQL.
                        _watching_val = "WATCHING"
                        _reading_val = "READING"
                        res_series = conn.execute(text(
                            "UPDATE user_library_items "
                            "SET status = :st, completed_at = NULL "
                            "WHERE custom_badge = 'from_guide' AND tracking_list_id IS NULL "
                            "AND LOWER(CAST(item_type AS TEXT)) IN ('series', 'anime') "
                            "AND LOWER(CAST(status AS TEXT)) = 'completed';"
                        ), {"st": _watching_val})
                        res_comic = conn.execute(text(
                            "UPDATE user_library_items "
                            "SET status = :st, completed_at = NULL "
                            "WHERE custom_badge = 'from_guide' AND tracking_list_id IS NULL "
                            "AND LOWER(CAST(item_type AS TEXT)) = 'comic' "
                            "AND LOWER(CAST(status AS TEXT)) = 'read';"
                        ), {"st": _reading_val})
                        # Repair any rows that were previously written in lowercase
                        conn.execute(text("UPDATE user_library_items SET status = 'WATCHING' WHERE LOWER(CAST(status AS TEXT)) = 'watching' AND CAST(status AS TEXT) != 'WATCHING';"))
                        conn.execute(text("UPDATE user_library_items SET status = 'READING' WHERE LOWER(CAST(status AS TEXT)) = 'reading' AND CAST(status AS TEXT) != 'READING';"))
                        fixed_guide_status = (res_series.rowcount or 0) + (res_comic.rowcount or 0)
                        if fixed_guide_status:
                            logger.info(f"Auto-migration: Updated {fixed_guide_status} from_guide series/anime/comic items to watching/reading.")
                except Exception as e:
                    logger.warning(f"Auto-migration: Failed to merge season/extras library items: {e}")

            if engine.dialect.name == "sqlite":
                try:
                    with engine.begin() as conn:
                        table_sql_res = conn.execute(text("SELECT sql FROM sqlite_master WHERE type='table' AND name='media_reviews';")).fetchone()
                        if table_sql_res and "uq_user_item_review" in table_sql_res[0]:
                            conn.execute(text("PRAGMA foreign_keys=off;"))
                            conn.execute(text("""
                                CREATE TABLE media_reviews_new (
                                    id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
                                    user_id INTEGER NOT NULL,
                                    item_type VARCHAR(50) NOT NULL,
                                    external_id VARCHAR(100) NOT NULL,
                                    rating INTEGER,
                                    content TEXT,
                                    media_url VARCHAR(500),
                                    media_type VARCHAR(50),
                                    is_edited TIMESTAMP,
                                    is_deleted BOOLEAN DEFAULT 0,
                                    created_at DATETIME NOT NULL,
                                    parent_id INTEGER REFERENCES media_reviews_new(id) ON DELETE CASCADE,
                                    FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
                                );
                            """))
                            conn.execute(text("""
                                INSERT INTO media_reviews_new (id, user_id, item_type, external_id, rating, content, media_url, media_type, is_edited, is_deleted, created_at, parent_id)
                                SELECT id, user_id, item_type, external_id, rating, content, media_url, media_type, is_edited, COALESCE(is_deleted, 0), created_at, parent_id FROM media_reviews;
                            """))
                            conn.execute(text("DROP TABLE media_reviews;"))
                            conn.execute(text("ALTER TABLE media_reviews_new RENAME TO media_reviews;"))
                            conn.execute(text("CREATE INDEX IF NOT EXISTS ix_media_reviews_id ON media_reviews (id);"))
                            conn.execute(text("PRAGMA foreign_keys=on;"))
                            logger.info("Auto-migration: Rebuilt media_reviews table to drop uq_user_item_review constraint.")
                except Exception as e:
                    logger.warning(f"Auto-migration: Note on dropping constraint: {e}")
    except Exception as e:
        logger.error(f"Error during schema inspection migration: {e}")

auto_migrate_schema()

try:
    import threading
    from app.services.guide_translation import backfill_untranslated_guides
    threading.Thread(target=backfill_untranslated_guides, daemon=True).start()
except Exception as _e_tr_bf:
    logger.warning(f"Could not start guide translation backfill thread: {_e_tr_bf}")

def migrate_legacy_omdb_items():
    """
    Idempotent migration: Checks if any library, activity, list items, reviews,
    or consumption records still have legacy 'omdb_' external_ids and automatically
    upgrades them to canonical Trakt IDs ('trakt_{id}') and resolves fresh WebP posters.
    """
    try:
        from app.core.database import SessionLocal
        from app.models.library import UserLibraryItem
        from app.models.activity import UserActivityLog
        from app.models.list_item import ListItem
        from app.models.consumption import ConsumptionHistory
        from app.models.social import BlockedMediaItem
        from app.models.review import MediaReview
        from app.models.list import ReadingList
        from app.services.trakt import TraktService

        if not TraktService.get_client_id():
            logger.warning("TRAKT_CLIENT_ID not found in environment. Skipping legacy omdb migration until configured.")
            return

        db = SessionLocal()
        try:
            # 1. Collect all distinct omdb_ and tt external IDs across all relevant tables
            unique_legacy_ids = set()
            for (eid,) in db.query(UserLibraryItem.external_id).filter(
                (UserLibraryItem.external_id.like("omdb_%")) | ((UserLibraryItem.item_type == "movie") & (UserLibraryItem.external_id.like("tt%")))
            ).all():
                if eid: unique_legacy_ids.add(eid)
            for (eid,) in db.query(MediaReview.external_id).filter(
                (MediaReview.external_id.like("omdb_%")) | ((MediaReview.item_type == "movie") & (MediaReview.external_id.like("tt%")))
            ).all():
                if eid: unique_legacy_ids.add(eid)
            for (eid,) in db.query(UserActivityLog.external_id).filter(
                (UserActivityLog.external_id.like("omdb_%")) | ((UserActivityLog.item_type == "movie") & (UserActivityLog.external_id.like("tt%")))
            ).all():
                if eid: unique_legacy_ids.add(eid)
            for (eid,) in db.query(ListItem.external_id).filter(
                (ListItem.external_id.like("omdb_%")) | (ListItem.external_id.like("tt%"))
            ).all():
                if eid: unique_legacy_ids.add(eid)
            for (eid,) in db.query(ConsumptionHistory.external_id).filter(
                (ConsumptionHistory.external_id.like("omdb_%")) | ((ConsumptionHistory.item_type == "movie") & (ConsumptionHistory.external_id.like("tt%")))
            ).all():
                if eid: unique_legacy_ids.add(eid)
            for (eid,) in db.query(BlockedMediaItem.external_id).filter(
                (BlockedMediaItem.external_id.like("omdb_%")) | (BlockedMediaItem.external_id.like("tt%"))
            ).all():
                if eid: unique_legacy_ids.add(eid)

            if not unique_legacy_ids:
                return

            logger.info(f"Auto-migration: Upgrading {len(unique_legacy_ids)} unique legacy omdb_ items across DB to Trakt...")

            for old_ext in unique_legacy_ids:
                clean_imdb = old_ext.replace("omdb_", "").strip()
                trakt_detail = TraktService.get_movie_detail(old_ext)
                new_ext = getattr(trakt_detail, "external_id", None) if trakt_detail else None
                new_poster = getattr(trakt_detail, "image_url", None) if trakt_detail else None
                imdb_id = getattr(trakt_detail, "imdb_id", clean_imdb) if trakt_detail else clean_imdb

                if not new_ext:
                    continue

                aliases = {old_ext, clean_imdb, f"omdb_{clean_imdb}"}
                if imdb_id:
                    aliases.add(imdb_id)
                    aliases.add(f"omdb_{imdb_id}")
                aliases.discard(new_ext)
                alias_list = list(aliases)

                # 1. UserLibraryItem: update or remove duplicate if already added under new_ext
                lib_items = db.query(UserLibraryItem).filter(UserLibraryItem.external_id.in_(alias_list)).all()
                for lib_it in lib_items:
                    existing_new = db.query(UserLibraryItem).filter(
                        UserLibraryItem.user_id == lib_it.user_id,
                        UserLibraryItem.item_type == lib_it.item_type,
                        UserLibraryItem.external_id == new_ext
                    ).first()
                    if existing_new:
                        if not existing_new.completed_at and lib_it.completed_at:
                            existing_new.completed_at = lib_it.completed_at
                        if lib_it.is_favorite:
                            existing_new.is_favorite = True
                        db.delete(lib_it)
                    else:
                        lib_it.external_id = new_ext
                        lib_it.imdb_id = imdb_id
                        if new_poster:
                            lib_it.image_url = new_poster

                # 2. UserActivityLog
                act_q = db.query(UserActivityLog).filter(UserActivityLog.external_id.in_(alias_list))
                if new_poster:
                    act_q.update({UserActivityLog.external_id: new_ext, UserActivityLog.image_url: new_poster}, synchronize_session=False)
                else:
                    act_q.update({UserActivityLog.external_id: new_ext}, synchronize_session=False)

                # 3. ListItem
                list_q = db.query(ListItem).filter(ListItem.external_id.in_(alias_list))
                if new_poster:
                    list_q.update({ListItem.external_id: new_ext, ListItem.image_url: new_poster}, synchronize_session=False)
                else:
                    list_q.update({ListItem.external_id: new_ext}, synchronize_session=False)

                # 4. ConsumptionHistory
                db.query(ConsumptionHistory).filter(ConsumptionHistory.external_id.in_(alias_list)).update(
                    {ConsumptionHistory.external_id: new_ext}, synchronize_session=False
                )

                # 5. BlockedMediaItem
                db.query(BlockedMediaItem).filter(BlockedMediaItem.external_id.in_(alias_list)).update(
                    {BlockedMediaItem.external_id: new_ext}, synchronize_session=False
                )

                # 6. MediaReview: safely migrate reviews handling any duplicate root review
                old_revs = db.query(MediaReview).filter(MediaReview.external_id.in_(alias_list)).all()
                for rev in old_revs:
                    existing_new_rev = db.query(MediaReview).filter(
                        MediaReview.user_id == rev.user_id,
                        MediaReview.external_id == new_ext,
                        MediaReview.parent_id == rev.parent_id
                    ).first()
                    if existing_new_rev:
                        if not existing_new_rev.rating and rev.rating:
                            existing_new_rev.rating = rev.rating
                        if not existing_new_rev.content and rev.content:
                            existing_new_rev.content = rev.content
                        db.delete(rev)
                    else:
                        rev.external_id = new_ext

                # 7. ReadingList section_descriptions JSON
                for al in alias_list:
                    reading_lists = db.query(ReadingList).filter(ReadingList.section_descriptions.like(f"%{al}%")).all()
                    for rlist in reading_lists:
                        if rlist.section_descriptions:
                            rlist.section_descriptions = rlist.section_descriptions.replace(al, new_ext)

            db.commit()
            logger.info("Auto-migration: Successfully upgraded all legacy omdb_ items to Trakt.")
        except Exception as e:
            db.rollback()
            logger.warning(f"Auto-migration note on omdb_ upgrade: {e}")
        finally:
            db.close()
    except Exception as e:
        logger.warning(f"Could not run legacy omdb migration: {e}")

migrate_legacy_omdb_items()

app = FastAPI(
    title=settings.PROJECT_NAME,
    openapi_url=f"{settings.API_V1_STR}/openapi.json"
)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
app.add_middleware(SlowAPIMiddleware)

from fastapi.responses import JSONResponse
from fastapi import Request

_BLOCKED_BOT_UA_TOKENS = (
    "scrapy",
    "curl/",
    "wget/",
    "python-requests",
    "python-urllib",
    "httpx/",
    "aiohttp",
    "go-http-client",
    "java/",
    "libwww-perl",
    "headlesschrome",
    "puppeteer",
    "playwright",
    "selenium",
)


import time
from collections import defaultdict, deque

_WRITE_SPAM_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
_WRITE_SPAM_EXCLUDED_PATHS = {
    "/api/v1/search/series/batch-episodes",
    "/api/v1/lists/batch-items",
    "/api/v1/translate/",
    "/api/v1/payments/webhook",
}
_WRITE_SPAM_WINDOW_SECONDS = 60.0
_WRITE_SPAM_MAX_REQUESTS = 90
_write_spam_hits: dict[str, deque[float]] = defaultdict(deque)
_write_spam_last_prune = 0.0


@app.middleware("http")
async def limit_write_spam(request: Request, call_next):
    global _write_spam_last_prune
    path = request.url.path
    if (
        request.method in _WRITE_SPAM_METHODS
        and path.startswith("/api/v1/")
        and path not in _WRITE_SPAM_EXCLUDED_PATHS
    ):
        now = time.monotonic()
        client_ip = get_client_ip(request)
        bucket = _write_spam_hits[client_ip]
        cutoff = now - _WRITE_SPAM_WINDOW_SECONDS
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= _WRITE_SPAM_MAX_REQUESTS:
            return JSONResponse(
                status_code=429,
                content={"detail": "Too many write requests. Please slow down."},
                headers={"Retry-After": "60"},
            )
        bucket.append(now)
        if now - _write_spam_last_prune > 300.0:
            _write_spam_last_prune = now
            stale_ips = [ip for ip, dq in _write_spam_hits.items() if not dq or dq[-1] < cutoff]
            for ip in stale_ips:
                del _write_spam_hits[ip]
    return await call_next(request)


@app.middleware("http")
async def block_automated_scrapers(request: Request, call_next):
    path = request.url.path
    if (
        request.method != "OPTIONS"
        and (path.startswith("/api/v1/search/") or path.startswith("/api/v1/translate/"))
        and path != "/api/v1/search/service-status"
    ):
        ua = (request.headers.get("user-agent") or "").strip().lower()
        if not ua or any(token in ua for token in _BLOCKED_BOT_UA_TOKENS):
            return JSONResponse(
                status_code=403,
                content={"detail": "Automated access to this endpoint is not allowed"},
            )
    return await call_next(request)

@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.exception(f"Unhandled exception on {request.method} {request.url.path}: {exc}")
    origin = request.headers.get("origin", "")
    allowed_origins = [str(o).strip("/") for o in settings.BACKEND_CORS_ORIGINS] if settings.BACKEND_CORS_ORIGINS else []
    
    headers = {}
    if origin and (origin in allowed_origins or "*" in allowed_origins):
        headers["Access-Control-Allow-Origin"] = origin
        headers["Access-Control-Allow-Credentials"] = "true"
        headers["Access-Control-Allow-Methods"] = "*"
        headers["Access-Control-Allow-Headers"] = "*"

    return JSONResponse(
        status_code=500,
        content={"detail": "Internal Server Error"},
        headers=headers
    )

# CORS Middleware setup
if settings.BACKEND_CORS_ORIGINS:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[str(origin).strip("/") for origin in settings.BACKEND_CORS_ORIGINS],
        allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["*"],
    )

app.include_router(api_router, prefix=settings.API_V1_STR)

@app.api_route("/", methods=["GET", "HEAD", "POST", "OPTIONS"])
def root():
    return {
        "message": "Welcome to the Tracker Lists API",
        "docs_url": "/docs",
        "project": settings.PROJECT_NAME
    }

@app.api_route("/health", methods=["GET", "HEAD", "POST", "OPTIONS"])
@app.api_route(f"{settings.API_V1_STR}/health", methods=["GET", "HEAD", "POST", "OPTIONS"])
def health_check():
    return {
        "status": "healthy",
        "service": "Pathd API",
        "project": settings.PROJECT_NAME
    }

@app.get("/ping")
def ping_test():
    return {"ping": "pong"}

# Trigger uvicorn hot-reload configuration update (v7)
# Trigger uvicorn reload

