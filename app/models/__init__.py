# Import all models here so SQLAlchemy/Alembic knows about them
from app.core.database import Base
from app.models.user import User
from app.models.list import ReadingList, VisibilityEnum
from app.models.list_item import ListItem, ItemTypeEnum
from app.models.saved_list import SavedList
from app.models.item_progress import ItemProgress
from app.models.library import UserLibraryItem, UserLibraryStatusEnum, UserItemNote
from app.models.social import (
    ListVote, ListReport, Comment, CommentVote, CommentReport, Follow, MediaItemReport, BlockedMediaItem,
    Notification, ActivityLike, ActivityComment, ActivityCommentVote, ActivityCommentReport, FollowRequest
)
from app.models.review import MediaReview, MediaReviewVote, MediaReviewReport
from app.models.addition import (
    ListAddition, ListAdditionItem, UserAdoptedAddition, AdditionVote, AdditionComment,
    AdditionCommentVote, AdditionReport, AdditionCommentReport
)
from app.models.activity import UserActivityLog
from app.models.consumption import ConsumptionHistory
from app.models.translation import TranslationCache
from app.models.explore_cache import ExploreGlobalCache
from app.models.admin_log import AdminAuditLog, WebhookEventLog
from app.models.media_metadata import MediaMetadataCache
from app.models.import_job import ImportJob
from app.models.session import UserSession
from app.models.push import PushSubscription, PushVapidConfig
from app.models.easter_egg import UserEasterEgg

__all__ = [
    "Base",
    "User",
    "UserSession",
    "PushSubscription",
    "PushVapidConfig",
    "ReadingList",
    "VisibilityEnum",
    "ListItem",
    "ItemTypeEnum",
    "SavedList",
    "ItemProgress",
    "UserLibraryItem",
    "UserLibraryStatusEnum",
    "ListVote",
    "ListReport",
    "Comment",
    "CommentVote",
    "CommentReport",
    "Follow",
    "MediaItemReport",
    "BlockedMediaItem",
    "Notification",
    "ActivityLike",
    "ActivityComment",
    "ActivityCommentVote",
    "ActivityCommentReport",
    "FollowRequest",
    "MediaReview",
    "MediaReviewVote",
    "MediaReviewReport",
    "ListAddition",
    "ListAdditionItem",
    "UserAdoptedAddition",
    "AdditionVote",
    "AdditionComment",
    "AdditionCommentVote",
    "UserActivityLog",
    "ConsumptionHistory",
    "TranslationCache",
    "ExploreGlobalCache",
    "MediaMetadataCache",
    "ImportJob",
    "UserEasterEgg"
]
