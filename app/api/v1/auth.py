import secrets
import json
import urllib.request
import urllib.parse
from datetime import datetime, timezone, timedelta
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status, Response, Request, Cookie, BackgroundTasks, Query
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session
import smtplib
from email.mime.text import MIMEText

from app.core.config import settings
from app.core.database import get_db
from app.core.limiter import limiter
from app.core.security import (
    create_access_token,
    verify_password,
    get_password_hash,
    create_verification_token,
    verify_verification_token,
    verify_email_change_token,
    hash_token,
)
from app.api.deps import get_current_user
from app.services.email import EmailService
from app.models.user import User
from app.models.session import UserSession
from app.schemas.user import UserCreate, UserResponse, Token
from app.schemas.auth import (
    ForgotPasswordRequest,
    ResetPasswordRequest,
    GoogleLoginRequest,
    GoogleAuthResponse,
    ResendVerificationRequest,
    VerifyEmailResponse
)

router = APIRouter()

REFRESH_COOKIE_MAX_AGE = 14 * 24 * 60 * 60  # 14 days
MAX_SESSIONS_PER_USER = 15


def _as_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _create_user_session(db: Session, user: User, request: Optional[Request] = None) -> str:
    now = datetime.now(timezone.utc)
    raw_token = secrets.token_urlsafe(64)
    token_hash = hash_token(raw_token)
    ua = None
    ip_addr = None
    if request is not None:
        ua = (request.headers.get("user-agent") or "")[:300] or None
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            ip_addr = forwarded.split(",")[0].strip()[:64]
        elif request.client and request.client.host:
            ip_addr = str(request.client.host)[:64]

    # Prune expired sessions for this user
    db.query(UserSession).filter(
        UserSession.user_id == user.id,
        UserSession.expires_at <= now
    ).delete(synchronize_session=False)

    # Cap active sessions per user
    active_sessions = (
        db.query(UserSession)
        .filter(UserSession.user_id == user.id)
        .order_by(UserSession.last_used_at.desc(), UserSession.id.desc())
        .all()
    )
    if len(active_sessions) >= MAX_SESSIONS_PER_USER:
        for old_sess in active_sessions[MAX_SESSIONS_PER_USER - 1:]:
            db.delete(old_sess)

    session = UserSession(
        user_id=user.id,
        token_hash=token_hash,
        user_agent=ua,
        ip_address=ip_addr,
        created_at=now,
        last_used_at=now,
        expires_at=now + timedelta(seconds=REFRESH_COOKIE_MAX_AGE),
    )
    db.add(session)
    return raw_token


def _revoke_all_user_sessions(db: Session, user: User) -> None:
    db.query(UserSession).filter(UserSession.user_id == user.id).delete(synchronize_session=False)
    user.refresh_token = None
    user.token_version = int(getattr(user, "token_version", 0) or 0) + 1


def _verify_turnstile_token(token: Optional[str], remote_ip: Optional[str] = None) -> bool:
    secret = getattr(settings, "TURNSTILE_SECRET_KEY", "") or ""
    if not secret:
        return True
    if not token:
        return False
    try:
        payload = urllib.parse.urlencode({
            "secret": secret,
            "response": token,
            **({"remoteip": remote_ip} if remote_ip else {}),
        }).encode("utf-8")
        req = urllib.request.Request(
            "https://challenges.cloudflare.com/turnstile/v0/siteverify",
            data=payload,
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return bool(data.get("success"))
    except Exception:
        return False


def send_reset_email(to_email: str, username: str, token: str, lang: str = "es"):
    frontend_url = getattr(settings, "FRONTEND_URL", "http://localhost:5173").rstrip("/")
    reset_link = f"{frontend_url}/reset-password?token={token}"
    if settings.ENVIRONMENT in ("development", "test"):
        print("\n" + "="*50)
        print("SIMULATED RESET PASSWORD EMAIL SEND")
        print(f"To: {to_email}")
        print(f"Token: {token}")
        print(f"Reset URL: {reset_link}")
        print("="*50 + "\n")

    # Send through Resend if configured
    if getattr(settings, "RESEND_API_KEY", None):
        EmailService.send_password_reset_email(to_email, username, token, lang=lang)
        return



    if not settings.SMTP_HOST or not settings.SMTP_USER or not settings.SMTP_PASSWORD:
        print(f"[SMTP Warning] SMTP credentials not set. Skipping real email dispatch to {to_email}")
        return
        
    try:
        msg_content = f"Hello {username},\n\nYou requested a password reset. Click the link below to reset your password:\n{reset_link}\n\nThis link is valid for 1 hour."
        
        msg = MIMEText(msg_content)
        msg['Subject'] = "Reset your Password - Pathd"
        msg['From'] = settings.EMAILS_FROM_EMAIL
        msg['To'] = to_email
        
        with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT) as server:
            if settings.SMTP_TLS:
                server.starttls()
            server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
            server.sendmail(settings.EMAILS_FROM_EMAIL, [to_email], msg.as_string())
            
        print(f"[SMTP Success] Password reset email sent to {to_email}")
    except Exception as e:
        print(f"[SMTP Error] Failed to send password reset email: {str(e)}")

# Helper to set cookie
def set_refresh_cookie(response: Response, refresh_token: str):
    is_prod = settings.ENVIRONMENT in ("production", "staging")
    response.set_cookie(
        key="refresh_token",
        value=refresh_token,
        httponly=True,
        secure=is_prod,
        samesite="lax",
        max_age=14 * 24 * 60 * 60  # 14 days
    )

from sqlalchemy import func

@router.post("/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
@limiter.limit("5/minute")
def register(
    request: Request,
    user_in: UserCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db)
):
    forwarded = request.headers.get("x-forwarded-for")
    remote_ip = forwarded.split(",")[0].strip() if forwarded else (request.client.host if request.client else None)
    if not _verify_turnstile_token(user_in.turnstile_token, remote_ip):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="BOT_CHECK_FAILED"
        )

    clean_email = user_in.email.strip().lower()
    clean_username = user_in.username.strip()
    now_utc = datetime.now(timezone.utc)
    stale_cutoff = now_utc - timedelta(hours=48)

    # Check if username or email already exists (case-insensitive)
    conflicts = db.query(User).filter(
        (func.lower(User.email) == clean_email) |
        (func.lower(User.username) == clean_username.lower())
    ).all()

    for user_db in conflicts:
        created_utc = _as_utc(user_db.created_at)
        if not user_db.is_verified and created_utc and created_utc < stale_cutoff:
            # Reclaim stale unverified account so emails/usernames aren't permanently blocked
            from app.models.activity import UserActivityLog
            db.query(UserSession).filter(UserSession.user_id == user_db.id).delete(synchronize_session=False)
            db.query(UserActivityLog).filter(UserActivityLog.user_id == user_db.id).delete(synchronize_session=False)
            db.delete(user_db)
            db.flush()
            continue

        if user_db.email.lower() == clean_email:
            if getattr(user_db, "auth_provider", "local") == "google":
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="GOOGLE_ACCOUNT_EXISTS"
                )
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Email already registered"
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Username already registered"
        )
    
    hashed_password = get_password_hash(user_in.password)
    verification_tok = create_verification_token(clean_email)

    lang = (request.headers.get("accept-language") or "es")[:2].lower()
    if lang not in ("es", "en"):
        lang = "es"

    new_user = User(
        username=clean_username,
        email=clean_email,
        hashed_password=hashed_password,
        is_verified=False,
        has_password=True,
        token_version=0,
        verification_token=verification_tok,
        preferred_language=lang
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    # Record activity log for account creation
    from app.services.activity_service import ActivityService
    ActivityService.record_activity(
        db=db,
        user_id=new_user.id,
        activity_type="account_created",
        details="account_created"
    )

    lang = (request.headers.get("accept-language") or "es")[:2].lower()

    # Send verification email asynchronously
    background_tasks.add_task(
        EmailService.send_verification_email,
        new_user.email,
        new_user.username,
        verification_tok,
        lang
    )

    return new_user

@router.get("/verify-email", response_model=VerifyEmailResponse)
@limiter.limit("15/minute")
def verify_email(
    request: Request,
    response: Response,
    token: str = Query(..., description="The email verification token"),
    db: Session = Depends(get_db)
):
    email = verify_verification_token(token)
    if not email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired verification link."
        )

    user = db.query(User).filter(
        func.lower(User.email) == email.lower(),
        User.verification_token == token
    ).first()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired verification link."
        )

    user.is_verified = True
    user.verification_token = None

    # Auto-login after verification with multi-device session
    rf_token = _create_user_session(db, user, request)
    db.commit()

    set_refresh_cookie(response, rf_token)
    access_token_expires = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    access_token = create_access_token(
        subject=user.id,
        expires_delta=access_token_expires,
        token_version=int(getattr(user, "token_version", 0) or 0)
    )

    return {
        "message": "Email verified successfully! Welcome to Pathd.",
        "access_token": access_token,
        "token_type": "bearer"
    }

@router.get("/verify-email-change")
@limiter.limit("15/minute")
def verify_email_change(
    request: Request,
    token: str = Query(..., description="The email change verification token"),
    db: Session = Depends(get_db)
):
    parsed = verify_email_change_token(token)
    if not parsed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired email change link."
        )

    user_id, new_email = parsed
    token_hash = hash_token(token)
    user = db.query(User).filter(User.id == user_id).first()
    if (
        not user
        or (user.pending_email or "").strip().lower() != new_email
        or user.pending_email_token != token_hash
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired email change link."
        )

    existing = db.query(User).filter(
        func.lower(User.email) == new_email,
        User.id != user.id
    ).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email already registered"
        )

    user.email = new_email
    user.pending_email = None
    user.pending_email_token = None
    db.commit()

    return {"message": "Email updated successfully.", "email": new_email}

@router.post("/resend-verification")
@limiter.limit("5/minute")
def resend_verification(
    request: Request,
    payload: ResendVerificationRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db)
):
    user = db.query(User).filter(func.lower(User.email) == payload.email.strip().lower()).first()
    if user and not user.is_verified:
        tok = create_verification_token(user.email)
        user.verification_token = tok
        db.commit()
        lang = (request.headers.get("accept-language") or "es")[:2].lower()
        background_tasks.add_task(EmailService.send_verification_email, user.email, user.username, tok, lang)

    return {"message": "If the email is unverified, a new confirmation link has been sent."}


@router.post("/login", response_model=Token)
@limiter.limit("10/minute")
def login(
    request: Request,
    response: Response,
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db)
):
    # Authenticate by username or email (case-insensitive)
    clean_identifier = form_data.username.strip().lower()
    user = db.query(User).filter(
        (func.lower(User.username) == clean_identifier) | (func.lower(User.email) == clean_identifier)
    ).first()
    
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username/email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not getattr(user, "has_password", True):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="ACCOUNT_USES_GOOGLE"
        )

    if not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username/email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="EMAIL_NOT_VERIFIED",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Create multi-device refresh session
    rf_token = _create_user_session(db, user, request)
    db.commit()
    
    # Set HttpOnly Cookie
    set_refresh_cookie(response, rf_token)
    
    access_token_expires = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    access_token = create_access_token(
        subject=user.id,
        expires_delta=access_token_expires,
        token_version=int(getattr(user, "token_version", 0) or 0)
    )
    return {"access_token": access_token, "token_type": "bearer"}

@router.post("/refresh", response_model=Token)
def refresh_session(
    request: Request,
    response: Response,
    refresh_token: Optional[str] = Cookie(None),
    db: Session = Depends(get_db)
):
    if not refresh_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token is missing"
        )

    now = datetime.now(timezone.utc)
    tok_hash = hash_token(refresh_token)
    session = db.query(UserSession).filter(UserSession.token_hash == tok_hash).first()

    user = None
    new_rf_token = secrets.token_urlsafe(64)

    if session:
        exp_utc = _as_utc(session.expires_at)
        if not exp_utc or exp_utc <= now:
            db.delete(session)
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired refresh token"
            )
        user = db.query(User).filter(User.id == session.user_id).first()
        if not user:
            db.delete(session)
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired refresh token"
            )
        # Rotate refresh token for this device session
        session.token_hash = hash_token(new_rf_token)
        session.last_used_at = now
        session.expires_at = now + timedelta(seconds=REFRESH_COOKIE_MAX_AGE)
        db.commit()
    else:
        # One-time legacy fallback: migrate single user.refresh_token to UserSession
        user = db.query(User).filter(User.refresh_token == refresh_token).first()
        if not user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired refresh token"
            )
        user.refresh_token = None
        new_rf_token = _create_user_session(db, user, request)
        db.commit()
    
    set_refresh_cookie(response, new_rf_token)
    
    access_token_expires = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    access_token = create_access_token(
        subject=user.id,
        expires_delta=access_token_expires,
        token_version=int(getattr(user, "token_version", 0) or 0)
    )
    return {"access_token": access_token, "token_type": "bearer"}

@router.post("/logout")
def logout(
    response: Response,
    refresh_token: Optional[str] = Cookie(None),
    db: Session = Depends(get_db)
):
    if refresh_token:
        tok_hash = hash_token(refresh_token)
        session = db.query(UserSession).filter(UserSession.token_hash == tok_hash).first()
        if session:
            db.delete(session)
            db.commit()
        else:
            user = db.query(User).filter(User.refresh_token == refresh_token).first()
            if user:
                user.refresh_token = None
                db.commit()
            
    response.delete_cookie("refresh_token")
    return {"message": "Logged out successfully"}

@router.post("/logout-all")
def logout_all(
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    _revoke_all_user_sessions(db, current_user)
    db.commit()
    response.delete_cookie("refresh_token")
    return {"message": "Logged out from all devices"}

# --- Google OAuth2 Scaffold ---
@router.post("/google", response_model=GoogleAuthResponse)
@limiter.limit("15/minute")
def google_auth(
    request: Request,
    response: Response,
    payload: GoogleLoginRequest,
    db: Session = Depends(get_db)
):
    email = None
    suggested_username = None
    
    # Mock tokens are strictly restricted to local development and automated testing
    if payload.id_token.startswith("mock-google-"):
        if settings.ENVIRONMENT not in ("development", "test"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Mock Google authentication is disabled in production."
            )
        parts = payload.id_token.split("-")
        # format: mock-google-<email>-<username>
        if len(parts) >= 4:
            email = parts[2]
            suggested_username = parts[3]
        else:
            email = "googleuser@example.com"
            suggested_username = "googleuser"
    else:
        # Standard Google validation using google-auth library
        try:
            from google.oauth2 import id_token
            from google.auth.transport import requests
            import re
            
            # Specify the CLIENT_ID of the app if configured, otherwise verify against Google certs
            audience = settings.GOOGLE_CLIENT_ID if settings.GOOGLE_CLIENT_ID else None
            id_info = id_token.verify_oauth2_token(payload.id_token, requests.Request(), audience=audience, clock_skew_in_seconds=10)
            
            if id_info.get("email_verified") is not True:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Google email is not verified"
                )
            email = id_info.get("email")
            # Generate clean suggested username from email name part or name field
            raw_name = id_info.get("name") or email.split("@")[0]
            clean_name = re.sub(r'[^a-zA-Z0-9_]', '', raw_name.replace(" ", "_")).lower()
            suggested_username = clean_name[:30] if clean_name else f"user_{secrets.token_hex(4)}"
        except ImportError:
            raise HTTPException(
                status_code=status.HTTP_501_NOT_IMPLEMENTED,
                detail="Google OAuth helper dependencies are not installed on server"
            )
        except Exception as e:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid Google ID token: {str(e)}"
            )
            
    if not email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Could not retrieve email from Google token"
        )
        
    email = email.strip().lower()
    # Check if user already exists (case-insensitive)
    user = db.query(User).filter(func.lower(User.email) == email).first()
    
    if not user:
        # If no custom username provided yet, ask frontend to prompt the user
        if not payload.username or not payload.username.strip():
            # Check availability of suggested username, generate alternative if taken
            base_suggested = suggested_username
            counter = 1
            while db.query(User).filter(func.lower(User.username) == suggested_username.lower()).first():
                suggested_username = f"{base_suggested}{counter}"
                counter += 1
                
            return {
                "needs_username": True,
                "suggested_username": suggested_username,
                "email": email,
                "access_token": None,
                "token_type": None
            }
        
        # User provided their chosen username: validate format and uniqueness
        chosen_username = payload.username.strip()
        import re
        if len(chosen_username) < 3 or len(chosen_username) > 30:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Username must be between 3 and 30 characters"
            )
        if not re.match(r'^[a-zA-Z0-9_]+$', chosen_username):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Username can only contain letters, numbers and underscores"
            )
            
        existing_username = db.query(User).filter(func.lower(User.username) == chosen_username.lower()).first()
        if existing_username:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Username already registered"
            )

            
        # Create new user definitely
        random_pwd = secrets.token_urlsafe(24)
        user = User(
            username=chosen_username,
            email=email,
            hashed_password=get_password_hash(random_pwd),
            is_verified=True,
            has_password=False,
            token_version=0,
            auth_provider="google"
        )
        db.add(user)
        db.commit()
        db.refresh(user)

        from app.services.activity_service import ActivityService
        ActivityService.record_activity(
            db=db,
            user_id=user.id,
            activity_type="account_created",
            details="account_created"
        )
    else:
        if not user.is_verified:
            user.is_verified = True
            db.commit()
        
    # Create multi-device refresh session
    rf_token = _create_user_session(db, user, request)
    db.commit()

    
    set_refresh_cookie(response, rf_token)
    
    access_token_expires = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    access_token = create_access_token(
        subject=user.id,
        expires_delta=access_token_expires,
        token_version=int(getattr(user, "token_version", 0) or 0)
    )
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "needs_username": False,
        "suggested_username": user.username,
        "email": user.email
    }


# --- Password Reset Flow ---
@router.post("/forgot-password")
@limiter.limit("5/minute")
def forgot_password(
    request: Request,
    payload: ForgotPasswordRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db)
):
    user = db.query(User).filter(func.lower(User.email) == payload.email.strip().lower()).first()
    # Always return a success response to avoid email enumeration attacks
    if not user:
        return {"message": "If the email is registered, a password reset link has been generated."}
        
    token = secrets.token_urlsafe(32)
    user.reset_token = hash_token(token)
    user.reset_token_expires = datetime.now(timezone.utc) + timedelta(hours=1)
    db.commit()
    
    lang = (request.headers.get("accept-language") or "es")[:2].lower()

    # Asynchronously dispatch reset email via BackgroundTasks
    background_tasks.add_task(send_reset_email, user.email, user.username, token, lang)
    
    return {"message": "If the email is registered, a password reset link has been generated."}


@router.post("/reset-password")
@limiter.limit("10/minute")
def reset_password(
    request: Request,
    payload: ResetPasswordRequest,
    db: Session = Depends(get_db)
):
    token_hash = hash_token(payload.token)
    user = db.query(User).filter(
        User.reset_token == token_hash,
        User.reset_token_expires > datetime.now(timezone.utc)
    ).first()
    
    if not user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired reset token"
        )
        
    user.hashed_password = get_password_hash(payload.new_password)
    user.has_password = True
    user.reset_token = None
    user.reset_token_expires = None
    _revoke_all_user_sessions(db, user)  # Invalidate all access & refresh sessions
    db.commit()
    
    return {"message": "Password reset successfully"}
