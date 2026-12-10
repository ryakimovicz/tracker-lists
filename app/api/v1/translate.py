from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session
from pydantic import BaseModel
from typing import Optional
from app.core.database import get_db
from app.api.deps import get_current_user_optional
from app.services.translation import get_or_create_translation, translate_query_to_english_if_needed

router = APIRouter()

class TranslationRequest(BaseModel):
    text: str
    target_language: str = "es"

class TranslationResponse(BaseModel):
    translated_text: str

@router.post("/", response_model=TranslationResponse)
def translate_text_endpoint(
    request: TranslationRequest,
    db: Session = Depends(get_db),
    current_user = Depends(get_current_user_optional)
):
    if not request.text or not request.text.strip():
        return TranslationResponse(translated_text="")
    if len(request.text) > 5000:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Text too long to translate")
        
    try:
        translated = get_or_create_translation(db, request.text, request.target_language)
        return TranslationResponse(translated_text=translated)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


class QueryTranslationResponse(BaseModel):
    translated: Optional[str] = None
    detected_lang: str = "en"


@router.get("/query", response_model=QueryTranslationResponse)
def translate_search_query_endpoint(
    q: str = Query(..., min_length=1, max_length=200),
    db: Session = Depends(get_db),
    current_user = Depends(get_current_user_optional)
):
    translated, detected_lang = translate_query_to_english_if_needed(db, q)
    return QueryTranslationResponse(translated=translated, detected_lang=detected_lang)
