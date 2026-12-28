import re
from pydantic import BaseModel, Field, EmailStr, field_validator
from typing import Optional

class PasswordChangeRequest(BaseModel):
    current_password: Optional[str] = None
    new_password: str = Field(..., min_length=8, max_length=100)

class UsernameUpdateRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=30)

    @field_validator("username")
    @classmethod
    def validate_username(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 3 or len(cleaned) > 30:
            raise ValueError("Username must be between 3 and 30 characters")
        if not re.match(r"^[a-zA-Z0-9_]+$", cleaned):
            raise ValueError("Username can only contain letters, numbers and underscores")
        return cleaned

class EmailChangeRequest(BaseModel):
    new_email: EmailStr
    current_password: Optional[str] = None

class ForgotPasswordRequest(BaseModel):
    email: EmailStr

class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str = Field(..., min_length=8, max_length=100)

class GoogleLoginRequest(BaseModel):
    id_token: str
    username: Optional[str] = None

class GoogleAuthResponse(BaseModel):
    access_token: Optional[str] = None
    token_type: Optional[str] = "bearer"
    needs_username: bool = False
    suggested_username: Optional[str] = None
    email: Optional[str] = None

class ResendVerificationRequest(BaseModel):
    email: EmailStr

class VerifyEmailResponse(BaseModel):
    message: str
    access_token: Optional[str] = None
    token_type: Optional[str] = "bearer"


