from fastapi import APIRouter
from app.api.v1.auth import router as auth_router
from app.api.v1.lists import router as lists_router
from app.api.v1.search import router as search_router
from app.api.v1.users import router as users_router
from app.api.v1.library import router as library_router
from app.api.v1.social import router as social_router
from app.api.v1.reviews import router as reviews_router
from app.api.v1.additions import router as additions_router
from app.api.v1.admin import router as admin_router
from app.api.v1.translate import router as translate_router
from app.api.v1.payments import router as payments_router
from app.api.v1.notifications import router as notifications_router
from app.api.v1.seo import router as seo_router
from app.api.v1.imports import router as imports_router

api_router = APIRouter()

api_router.include_router(auth_router, prefix="/auth", tags=["authentication"])
api_router.include_router(lists_router, prefix="/lists", tags=["lists"])
api_router.include_router(search_router, prefix="/search", tags=["search"])
api_router.include_router(users_router, prefix="/users", tags=["users"])
api_router.include_router(library_router, prefix="/library", tags=["library"])
api_router.include_router(social_router, prefix="/social", tags=["social"])
api_router.include_router(notifications_router, prefix="/notifications", tags=["notifications"])
api_router.include_router(reviews_router, prefix="/reviews", tags=["reviews"])
api_router.include_router(additions_router, prefix="/additions", tags=["additions"])
api_router.include_router(admin_router, prefix="/admin", tags=["admin"])
api_router.include_router(translate_router, prefix="/translate", tags=["translate"])
api_router.include_router(payments_router, prefix="/payments", tags=["payments"])
api_router.include_router(seo_router, tags=["seo"])
api_router.include_router(imports_router, prefix="/import", tags=["import"])

