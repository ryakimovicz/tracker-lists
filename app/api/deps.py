from typing import Generator, Optional
from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
import jwt
from jwt.exceptions import InvalidTokenError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.models.user import User
from app.schemas.user import TokenData

oauth2_scheme = OAuth2PasswordBearer(
    tokenUrl=f"{settings.API_V1_STR}/auth/login",
    auto_error=False
)

def get_current_user(
    db: Session = Depends(get_db),
    token: Optional[str] = Depends(oauth2_scheme)
) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if not token:
        raise credentials_exception
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        user_id_str: str = payload.get("sub")
        if user_id_str is None:
            raise credentials_exception
        user_id = int(user_id_str)
        token_tv = int(payload.get("tv", 0))
    except (InvalidTokenError, ValueError):
        raise credentials_exception
        
    user = db.query(User).filter(User.id == user_id).first()
    if user is None:
        raise credentials_exception
    if token_tv != int(getattr(user, "token_version", 0) or 0):
        raise credentials_exception

    # Check suspension
    if user.is_suspended:
        from datetime import datetime, timezone
        now = datetime.now(timezone.utc)
        if user.suspended_until:
            susp_end = user.suspended_until
            if susp_end.tzinfo is None:
                susp_end = susp_end.replace(tzinfo=timezone.utc)
            if susp_end <= now:
                user.is_suspended = False
                user.suspended_until = None
                user.suspension_reason = None
                db.commit()
            else:
                formatted_date = susp_end.strftime('%Y-%m-%d %H:%M UTC')
                reason = user.suspension_reason or "Infracción de las Normas Comunitarias"
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Cuenta suspendida temporalmente hasta el {formatted_date}. Motivo: {reason}",
                    headers={"X-User-Suspended": "true"}
                )
        else:
            reason = user.suspension_reason or "Infracción de las Normas Comunitarias"
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Tu cuenta ha sido suspendida permanentemente. Motivo: {reason}",
                headers={"X-User-Suspended": "true"}
            )

    return user

def get_current_user_allow_suspended(
    db: Session = Depends(get_db),
    token: Optional[str] = Depends(oauth2_scheme)
) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if not token:
        raise credentials_exception
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        user_id_str: str = payload.get("sub")
        if user_id_str is None:
            raise credentials_exception
        user_id = int(user_id_str)
        token_tv = int(payload.get("tv", 0))
    except (InvalidTokenError, ValueError):
        raise credentials_exception
        
    user = db.query(User).filter(User.id == user_id).first()
    if user is None:
        raise credentials_exception
    if token_tv != int(getattr(user, "token_version", 0) or 0):
        raise credentials_exception

    # Auto-lift temporary suspension if expired
    if user.is_suspended and user.suspended_until:
        from datetime import datetime, timezone
        now = datetime.now(timezone.utc)
        susp_end = user.suspended_until
        if susp_end.tzinfo is None:
            susp_end = susp_end.replace(tzinfo=timezone.utc)
        if susp_end <= now:
            user.is_suspended = False
            user.suspended_until = None
            user.suspension_reason = None
            db.commit()

    return user

def get_current_user_optional(

    db: Session = Depends(get_db),
    token: Optional[str] = Depends(oauth2_scheme)
) -> Optional[User]:
    if not token:
        return None
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        user_id_str = payload.get("sub")
        if user_id_str is None:
            return None
        user_id = int(user_id_str)
        token_tv = int(payload.get("tv", 0))
        user = db.query(User).filter(User.id == user_id).first()
        if user and token_tv != int(getattr(user, "token_version", 0) or 0):
            return None
        return user
    except (InvalidTokenError, ValueError):
        return None

def get_current_admin(
    current_user: User = Depends(get_current_user)
) -> User:
    if not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="The user does not have enough privileges"
        )
    return current_user
