from datetime import datetime

from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    username: str = Field(max_length=50)
    password: str = Field(max_length=200)


class PasswordChange(BaseModel):
    old_password: str = Field(max_length=200)
    new_password: str = Field(min_length=8, max_length=200)


class SessionOut(BaseModel):
    id: str
    created_at: datetime
    expires_at: datetime
    user_agent: str | None = None
    current: bool


class UserOut(BaseModel):
    id: int
    username: str
    is_admin: bool = False
    telegram_chat_id: str | None = None
    default_account_id: int | None = None

    model_config = {"from_attributes": True}


# --- admin: kelola user ---
class AdminUserOut(BaseModel):
    id: int
    username: str
    is_admin: bool
    telegram_linked: bool
    tx_count: int


class UserCreate(BaseModel):
    username: str = Field(min_length=1, max_length=50)
    password: str = Field(min_length=8)
    is_admin: bool = False


class AdminUserUpdate(BaseModel):
    password: str | None = Field(default=None, min_length=8)
    is_admin: bool | None = None
    unlink_telegram: bool = False


# --- self-service tautan Telegram ---
class LinkCodeOut(BaseModel):
    code: str
    expires_at: str
