from datetime import datetime
from typing import Dict, List, Optional, Union
from pydantic import BaseModel, Field
from app.models.list import VisibilityEnum
from app.models.list_item import ItemTypeEnum

class ListItemBase(BaseModel):
    order_index: int = 0
    item_type: ItemTypeEnum = ItemTypeEnum.CUSTOM
    external_id: Optional[str] = None
    title: str = Field(..., min_length=1, max_length=250)
    image_url: Optional[str] = None
    custom_notes: Optional[str] = None
    section: Optional[str] = None
    importance_rank: Optional[int] = Field(None, ge=1, le=5)
    metadata_label: Optional[str] = Field(None, max_length=250)

class ListItemCreate(ListItemBase):
    pass

class ListItemUpdate(BaseModel):
    title: Optional[str] = None
    custom_notes: Optional[str] = None
    section: Optional[str] = None
    order_index: Optional[int] = None
    importance_rank: Optional[int] = Field(None, ge=1, le=5)
    metadata_label: Optional[str] = Field(None, max_length=250)

class ListItemResponse(ListItemBase):
    id: int
    list_id: int

    class Config:
        from_attributes = True

class ListItemProgressResponse(ListItemResponse):
    is_completed: bool = False
    is_skipped: bool = False
    is_addition: bool = False
    addition_id: Optional[int] = None
    addition_item_id: Optional[int] = None
    inherited_importance_rank: Optional[int] = None
    consumption_count: Optional[int] = 0
    already_consumed: bool = False

# Reading List schemas
class ReadingListBase(BaseModel):
    title: str = Field(..., min_length=1, max_length=150)
    description: Optional[str] = None
    visibility: VisibilityEnum = VisibilityEnum.PUBLIC
    section_importances: Optional[dict] = None
    section_descriptions: Optional[dict] = None

class ReadingListCreate(ReadingListBase):
    pass

class ReadingListUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    visibility: Optional[VisibilityEnum] = None
    section_importances: Optional[dict] = None
    section_descriptions: Optional[dict] = None

class ReadingListResponse(ReadingListBase):
    title: str = Field("", max_length=150)
    id: int
    creator_id: Optional[int] = None
    created_at: datetime
    can_edit: bool = True
    creator_username: Optional[str] = None
    creator_photo_url: Optional[str] = None
    items_count: int = 0
    saves_count: int = 0
    average_rating: Optional[float] = None
    covers: List[str] = []
    media_type_counts: Dict[str, int] = {}
    accent_color: Optional[str] = None
    banner_url: Optional[str] = None
    banner_position: Optional[str] = None
    user_progress_percentage: Optional[float] = None
    user_completed_count: Optional[int] = None
    user_effective_total: Optional[int] = None
    user_is_completed: bool = False
    user_base_total: Optional[int] = None
    user_base_completed: Optional[int] = None
    user_base_skipped: Optional[int] = None
    user_extensions_count: Optional[int] = None
    user_ext_total: Optional[int] = None
    user_ext_completed: Optional[int] = None
    user_ext_skipped: Optional[int] = None
    user_last_used_at: Optional[datetime] = None
    source_language: Optional[str] = None
    translations: Optional[dict] = None

    class Config:
        from_attributes = True

class ReadingListDetailsResponse(ReadingListResponse):
    creator_username: Optional[str] = "Comunidad de Pathd"
    creator_photo_url: Optional[str] = None
    creator_plan_tier: Optional[str] = None
    is_saved_by_me: bool = False
    can_edit: bool = False
    completed_count: int = 0
    skipped_count: int = 0
    total_count: int = 0
    progress_percentage: float = 0.0
    skipped_percentage: float = 0.0
    user_rating: Optional[int] = None
    average_rating: Optional[float] = None
    total_ratings: int = 0
    already_consumed_unmarked_count: int = 0
    external_followers_count: int = 0
    items: List[ListItemProgressResponse] = []


import enum
class TVImportType(str, enum.Enum):
    SERIES = "series"
    SEASON = "season"
    EPISODE = "episode"

class TVImportRequest(BaseModel):
    series_id: str
    import_type: TVImportType
    season_number: Optional[int] = None
    episode_number: Optional[int] = None
    starting_order_index: int = 0

class SectionBulkActionRequest(BaseModel):
    section_name: str
    action: str # "skip", "unskip", "complete", "uncomplete"

class BulkToggleRequest(BaseModel):
    item_ids: List[int]
    completed: bool

class BulkSkipRequest(BaseModel):
    item_ids: List[int]
    skipped: bool

class ToggleSeriesEpisodeRequest(BaseModel):
    episode_id: Union[int, str]
    title: str
    image_url: Optional[str] = None
    overview: Optional[str] = None
    season_number: int
    episode_number: Optional[Union[int, str]] = None
    runtime_minutes: Optional[int] = None

class BulkToggleSeasonRequest(BaseModel):
    season_number: int
    episodes: Optional[List[dict]] = None
    completed: bool
    mark_again: bool = False

class BulkToggleAllSeasonsRequest(BaseModel):
    episodes: Optional[List[dict]] = None
    completed: bool
    mark_again: bool = False

class ExploreGuideItem(BaseModel):
    id: int
    title: str
    description: Optional[str] = None
    created_at: datetime
    creator_id: Optional[int] = None
    creator_username: Optional[str] = "Comunidad de Pathd"
    creator_photo_url: Optional[str] = None
    items_count: int = 0
    saves_count: int = 0
    votes_count: int = 0
    average_rating: Optional[float] = None
    covers: List[str] = []
    media_types: List[str] = []
    media_type_counts: Dict[str, int] = {}
    accent_color: Optional[str] = None
    banner_url: Optional[str] = None
    banner_position: Optional[str] = None
    user_progress_percentage: Optional[float] = None
    user_completed_count: Optional[int] = None
    user_effective_total: Optional[int] = None
    user_is_completed: bool = False
    user_base_total: Optional[int] = None
    user_base_completed: Optional[int] = None
    user_base_skipped: Optional[int] = None
    user_extensions_count: Optional[int] = None
    user_ext_total: Optional[int] = None
    user_ext_completed: Optional[int] = None
    user_ext_skipped: Optional[int] = None

class ExploreGuidesResponse(BaseModel):
    populares: List[ExploreGuideItem] = []
    mejor_valoradas: List[ExploreGuideItem] = []
    mas_guardadas: List[ExploreGuideItem] = []
    nuevas: List[ExploreGuideItem] = []


