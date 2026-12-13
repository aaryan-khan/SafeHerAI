"""
SafeHerAI AI service (internal only).

Reads the text of a report and returns:
- which kinds of personal details it seems to contain (rules, not a model), and
- a suggested category (a small model trained on synthetic examples), or nothing if unsure.

It is a HELPER for moderators and reporters. It never decides anything, never stores the text,
never logs it, and the SOS / Safe Walk / alert features never call it.
"""

from __future__ import annotations

import hmac
import os
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.category import MODEL_VERSION, example_count, suggest_category, trained_model
from app.personal_info import find_personal_info, kinds_found

MAX_TEXT_CHARS = 1000  # report descriptions are limited to 500; this leaves room


def _token() -> str:
    token = os.environ.get("AI_SERVICE_TOKEN", "")
    if len(token) < 32:
        raise RuntimeError(
            "AI_SERVICE_TOKEN is missing or shorter than 32 characters. "
            "Add one to the root .env (see ai-service/README.md)."
        )
    return token


@asynccontextmanager
async def lifespan(_: FastAPI):
    _token()  # refuse to start without a proper token
    trained_model()  # train once at start-up, so the first request is fast
    yield


app = FastAPI(
    title="SafeHerAI AI service",
    lifespan=lifespan,
    # No public API docs: this service is internal and only the backend calls it.
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)


def require_internal_token(x_internal_token: str = Header(default="")) -> None:
    """Only the SafeHerAI backend knows the token. Compared in constant time."""
    if not hmac.compare_digest(x_internal_token.encode(), _token().encode()):
        raise HTTPException(status_code=401, detail="Missing or wrong internal token")


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class AnalyzeRequest(CamelModel):
    text: str = Field(min_length=1, max_length=MAX_TEXT_CHARS)


class PersonalInfoFinding(CamelModel):
    kind: str
    start: int
    end: int


class CategorySuggestion(CamelModel):
    category: str
    confidence: float


class ModelInfo(CamelModel):
    version: str
    trained_on: str


class AnalyzeResponse(CamelModel):
    personal_info: list[PersonalInfoFinding]
    personal_info_kinds: list[str]
    suggested_category: CategorySuggestion | None
    category_model: ModelInfo


def _model_info() -> ModelInfo:
    return ModelInfo(version=MODEL_VERSION, trained_on=f"{example_count()} synthetic examples written by the developers")


@app.get("/health")
def health() -> dict:
    return {"status": "UP", "categoryModel": _model_info().model_dump(by_alias=True)}


@app.post(
    "/v1/analyze-text",
    response_model=AnalyzeResponse,
    response_model_by_alias=True,
    dependencies=[Depends(require_internal_token)],
)
def analyze_text(request: AnalyzeRequest) -> AnalyzeResponse:
    findings = find_personal_info(request.text)
    suggestion = suggest_category(request.text)
    return AnalyzeResponse(
        personal_info=[PersonalInfoFinding(kind=f.kind, start=f.start, end=f.end) for f in findings],
        personal_info_kinds=kinds_found(findings),
        suggested_category=CategorySuggestion(category=suggestion.category, confidence=suggestion.confidence)
        if suggestion
        else None,
        category_model=_model_info(),
    )
