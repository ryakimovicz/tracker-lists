import os
from typing import List, Union
from pydantic import AnyHttpUrl, BeforeValidator
from pydantic_settings import BaseSettings, SettingsConfigDict
from typing_extensions import Annotated

def assemble_cors_origins(v: Union[str, List[str]]) -> Union[List[str], str]:
    if isinstance(v, str) and not v.startswith("["):
        return [i.strip() for i in v.split(",")]
    elif isinstance(v, (list, str)):
        return v
    raise ValueError(v)

DEFAULT_USER_AGENT = "Pathd (https://pathd.net; contact@pathd.net)"

class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env", env_ignore_empty=True, extra="ignore"
    )
    
    PROJECT_NAME: str = "Pathd"
    API_V1_STR: str = "/api/v1"
    USER_AGENT: str = DEFAULT_USER_AGENT
    
    # Database
    DATABASE_URL: str = "sqlite:///./tracker_lists.db"
    
    # Security
    SECRET_KEY: str = "change_this_to_a_very_secure_secret_key_secret_key_secret_key"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60  # 60 minutes (auto-refreshed via HttpOnly cookie)
    
    # CORS Origins
    BACKEND_CORS_ORIGINS: Annotated[
        List[str], BeforeValidator(assemble_cors_origins)
    ] = []
    
    # External APIs
    METRON_API_TOKEN: str = ""
    TWITCH_CLIENT_ID: str = ""
    TWITCH_CLIENT_SECRET: str = ""
    
    # New Added APIs
    TVMAZE_API_KEY: str = ""
    TRAKT_CLIENT_ID: str = ""
    FANART_API_KEY: str = ""
    LASTFM_API_KEY: str = ""
    LASTFM_SHARED_SECRET: str = ""
    GOOGLE_CLIENT_ID: str = ""
    TURNSTILE_SECRET_KEY: str = ""
    VAPID_PUBLIC_KEY: str = ""
    VAPID_PRIVATE_KEY: str = ""
    VAPID_SUBJECT: str = "mailto:contact@pathd.net"
    
    # Email Settings (Resend / SMTP)
    RESEND_API_KEY: str = ""
    EMAILS_FROM_EMAIL: str = "Pathd <noreply@pathd.net>"
    EMAILS_FROM_NAME: str = "Pathd"
    FRONTEND_URL: str = "http://localhost:5173"
    SMTP_TLS: bool = True
    SMTP_PORT: int = 587
    SMTP_HOST: str = ""
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""

    # Dodo Payments Settings
    DODO_PAYMENTS_API_KEY: str = ""
    DODO_PAYMENTS_PRODUCT_ID: str = ""
    DODO_PAYMENTS_WEBHOOK_KEY: str = ""
    DODO_PAYMENTS_ENVIRONMENT: str = "test_mode"

    # Monitoring (Sentry) & Environment
    SENTRY_DSN: str = ""
    ENVIRONMENT: str = "development"

settings = Settings()


