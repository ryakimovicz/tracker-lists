from typing import Any, Dict, List, Optional
from datetime import datetime
from pydantic import BaseModel, Field
from app.models.list_item import ItemTypeEnum


class ListAdditionItemInput(BaseModel):
    client_id: Optional[str] = None  # Temporary client ID used to link flow_patches items on create/update
    id: Optional[int] = None  # Existing DB ID when updating
    after_item_id: Optional[int] = None
    item_type: ItemTypeEnum = ItemTypeEnum.CUSTOM
    external_id: Optional[str] = None
    title: str = Field(..., min_length=1, max_length=250)
    image_url: Optional[str] = None
    custom_notes: Optional[str] = None
    section: Optional[str] = None
    order_index: int = 0
    importance_rank: Optional[int] = Field(None, ge=1, le=5)
    metadata_label: Optional[str] = None


class ListAdditionItemCreate(BaseModel):
    after_item_id: Optional[int] = None
    item_type: ItemTypeEnum = ItemTypeEnum.CUSTOM
    external_id: Optional[str] = None
    title: str = Field(..., min_length=1, max_length=250)
    image_url: Optional[str] = None
    custom_notes: Optional[str] = None
    section: Optional[str] = None
    order_index: int = 0
    importance_rank: Optional[int] = Field(None, ge=1, le=5)
    metadata_label: Optional[str] = None


class ListAdditionItemResponse(BaseModel):
    id: int
    addition_id: int
    after_item_id: Optional[int] = None
    item_type: ItemTypeEnum
    external_id: Optional[str] = None
    title: str
    image_url: Optional[str] = None
    custom_notes: Optional[str] = None
    section: Optional[str] = None
    order_index: int = 0
    importance_rank: Optional[int] = None
    metadata_label: Optional[str] = None
    is_completed: bool = False
    is_skipped: bool = False
    already_consumed: bool = False

    class Config:
        from_attributes = True


class ListAdditionCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=60)
    description: Optional[str] = Field(None, max_length=240)
    visibility: str = Field("public", pattern="^(public|unlisted|private)$")
    is_shared: Optional[bool] = None
    flow_patches: List[Dict[str, Any]] = Field(default_factory=list)
    items: List[ListAdditionItemInput] = Field(default_factory=list)


class ListAdditionUpdate(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=60)
    description: Optional[str] = Field(None, max_length=240)
    visibility: Optional[str] = Field(None, pattern="^(public|unlisted|private)$")
    flow_patches: Optional[List[Dict[str, Any]]] = None
    items: Optional[List[ListAdditionItemInput]] = None


class ListAdditionResponse(BaseModel):
    id: int
    list_id: int
    user_id: int
    username: str
    user_photo_url: Optional[str] = None
    title: str
    description: Optional[str] = None
    visibility: str = "private"
    is_shared: bool = False
    flow_patches: List[Dict[str, Any]] = Field(default_factory=list)
    created_at: datetime
    updated_at: Optional[datetime] = None
    vote_count: int = 0
    average_rating: float = 0.0
    user_rating: Optional[int] = None
    is_voted_by_me: bool = False
    adopters_count: int = 0
    external_active_adopters_count: int = 0
    comments_count: int = 0
    is_adopted: bool = False
    is_active_for_me: bool = False
    is_paused_by_plan: bool = False
    items: List[ListAdditionItemResponse] = Field(default_factory=list)

    class Config:
        from_attributes = True


class AdditionRateRequest(BaseModel):
    rating: int = Field(..., ge=1, le=5)


class AdditionAdoptRequest(BaseModel):
    replace_addition_id: Optional[int] = None


class AdditionItemProgressUpdate(BaseModel):
    is_completed: Optional[bool] = None
    is_skipped: Optional[bool] = None


class AdditionCommentCreate(BaseModel):
    content: Optional[str] = Field(None, max_length=2000)
    parent_id: Optional[int] = None
    media_url: Optional[str] = None
    media_type: Optional[str] = None
    audio_url: Optional[str] = None
    is_spoiler: bool = False


class AdditionCommentResponse(BaseModel):
    id: int
    user_id: int
    username: str
    user_photo_url: Optional[str] = None
    addition_id: int
    parent_id: Optional[int] = None
    content: Optional[str] = None
    media_url: Optional[str] = None
    media_type: Optional[str] = None
    audio_url: Optional[str] = None
    is_spoiler: bool = False
    is_deleted: bool = False
    votes_count: int = 0
    is_voted_by_me: bool = False
    created_at: datetime
    replies: List["AdditionCommentResponse"] = Field(default_factory=list)

    class Config:
        from_attributes = True


AdditionCommentResponse.model_rebuild()


class AdditionReportCreate(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)
