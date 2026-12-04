"""
Pydantic schemas for request/response models.

Validation lives here so every route gets the same guarantees: valid label
types, timeline bounds, character offsets, relation codes, and review
decisions. Business rules that need database state (ownership, status
transitions) remain in the route/service layer.
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

from allen.relations import VALID_CODES
from config import MAX_STEM_CHARS, TIMELINE_MAX, TIMELINE_MIN

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_LABEL_TYPES = Literal["Event", "Time"]
_SPAN_SOURCES = Literal["manual", "import"]


def _clean_email(value: str) -> str:
    email = (value or "").strip().lower()
    if not _EMAIL_RE.match(email):
        raise ValueError("Enter a valid email address")
    return email


def _clean_password(value: str) -> str:
    password = value or ""
    if len(password) < 8:
        raise ValueError("Password must be at least 8 characters")
    if len(password.encode("utf-8")) > 72:
        raise ValueError("Password must be at most 72 bytes")
    return password


# ---------------------------------------------------------------------------
# Legacy session models (kept while the legacy API is deprecated)
# ---------------------------------------------------------------------------

class SessionCreate(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    stem_text: str = Field(min_length=1, max_length=MAX_STEM_CHARS)


class SessionStatusUpdate(BaseModel):
    status: Literal["in_progress", "done"]


class SpanCreate(BaseModel):
    label_type: _LABEL_TYPES
    span_text: str = Field(min_length=1, max_length=MAX_STEM_CHARS)
    char_start: int = Field(ge=0)
    char_end: int = Field(ge=0)
    tl_start: float = Field(default=10.0, ge=TIMELINE_MIN, le=TIMELINE_MAX)
    tl_end: float = Field(default=30.0, ge=TIMELINE_MIN, le=TIMELINE_MAX)
    source: _SPAN_SOURCES = "manual"
    is_point: bool = False

    @model_validator(mode="after")
    def validate_offsets_and_interval(self):
        if self.char_end <= self.char_start:
            raise ValueError("char_end must be greater than char_start")
        if self.is_point:
            self.tl_end = self.tl_start
        elif self.tl_end < self.tl_start:
            raise ValueError("tl_end must be greater than or equal to tl_start")
        return self


class SpanUpdate(BaseModel):
    tl_start: Optional[float] = Field(default=None, ge=TIMELINE_MIN, le=TIMELINE_MAX)
    tl_end: Optional[float] = Field(default=None, ge=TIMELINE_MIN, le=TIMELINE_MAX)
    is_point: Optional[bool] = None

    @model_validator(mode="after")
    def validate_interval(self):
        if self.tl_start is not None and self.tl_end is not None:
            if self.is_point:
                self.tl_end = self.tl_start
            elif self.tl_end < self.tl_start:
                raise ValueError("tl_end must be greater than or equal to tl_start")
        return self


class MatrixOverride(BaseModel):
    i: int = Field(ge=0)
    j: int = Field(ge=0)
    relation_code: int

    @field_validator("relation_code")
    @classmethod
    def validate_relation_code(cls, value: int) -> int:
        if value not in VALID_CODES:
            raise ValueError(f"relation_code must be one of {sorted(VALID_CODES)}")
        return value


class SpanOut(BaseModel):
    id: int
    session_id: int
    label_type: str
    seq_label: str
    span_text: str
    char_start: int
    char_end: int
    tl_start: float
    tl_end: float
    source: str = "manual"
    is_point: bool = False
    created_at: datetime


class SessionOut(BaseModel):
    id: int
    username: str
    stem_text: str
    status: str
    completed_at: Optional[datetime]
    created_at: datetime
    spans: List[SpanOut] = []


# ---------------------------------------------------------------------------
# Auth models
# ---------------------------------------------------------------------------

class SignupRequest(BaseModel):
    email: str
    password: str
    username: str = Field(min_length=2, max_length=50)
    # Kept for wire compatibility, but ignored by the route. Roles are never
    # self-assigned; an admin promotes accounts explicitly.
    role: Optional[str] = None

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        return _clean_email(value)

    @field_validator("password")
    @classmethod
    def validate_password(cls, value: str) -> str:
        return _clean_password(value)

    @field_validator("username")
    @classmethod
    def validate_username(cls, value: str) -> str:
        username = (value or "").strip()
        if not username:
            raise ValueError("Username cannot be empty")
        return username


class LoginRequest(BaseModel):
    email: str
    password: str = Field(min_length=1)

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        return _clean_email(value)


class UserOut(BaseModel):
    id: int
    email: str
    username: str
    role: str = "annotator"
    created_at: datetime


class UserRoleUpdate(BaseModel):
    role: Literal["annotator", "reviewer", "admin"]


class AuthMeResponse(BaseModel):
    user: UserOut
    csrf_token: str


# ---------------------------------------------------------------------------
# Stems models
# ---------------------------------------------------------------------------

class StemOut(BaseModel):
    id: int
    text: str
    word_count: int
    literature_category: Optional[str] = None
    author_composer: Optional[str] = None
    written_year: Optional[str] = None
    source_reference: Optional[str] = None
    state: str  # 'available' | 'booked' | 'pending-review' | 're-evaluate' | 'completed' | 'blacklisted'
    booked_by: Optional[Dict[str, Any]] = None
    locked_until: Optional[datetime] = None
    completed_by: Optional[Dict[str, Any]] = None
    completed_at: Optional[datetime] = None
    completed_batch_stem_id: Optional[int] = None
    completed_batch_id: Optional[int] = None
    is_blacklisted: bool = False
    blacklist_reason: Optional[str] = None
    blacklisted_by: Optional[Dict[str, Any]] = None
    blacklisted_at: Optional[datetime] = None
    latest_review: Optional[Dict[str, Any]] = None


class StemsListResponse(BaseModel):
    items: List[StemOut]
    total: int
    page: int
    page_size: int


class StemStatsResponse(BaseModel):
    total_stems: int
    completed_stems: int
    under_review_stems: int
    remaining_stems: int


class UserStemStatItem(BaseModel):
    user_id: int
    username: str
    email: str
    role: str
    done: int
    under_review: int
    in_lock: int
    total: int


class UserStemStatsResponse(BaseModel):
    my_stats: UserStemStatItem
    users: List[UserStemStatItem]


class CompletedStemItem(BaseModel):
    batch_stem_id: int
    batch_id: int
    batch_name: str
    stem_id: int
    stem_text: str
    word_count: int
    status: str = "done"
    completed_by: Optional[Dict[str, Any]] = None
    completed_at: Optional[datetime] = None
    reviewer: Optional[Dict[str, Any]] = None
    reviewed_at: Optional[datetime] = None
    event_count: int = 0
    time_count: int = 0
    latest_review: Optional[Dict[str, Any]] = None


class CompletedStemsResponse(BaseModel):
    items: List[CompletedStemItem]
    total: int
    page: int
    page_size: int


class StemsImportResponse(BaseModel):
    created: int
    skipped: int
    metadata_updated: int = 0
    source_rows: int = 0


# ---------------------------------------------------------------------------
# Batch models
# ---------------------------------------------------------------------------

class BatchCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    stem_ids: List[int] = Field(min_length=1, max_length=500)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        name = value.strip()
        if not name:
            raise ValueError("Batch name cannot be empty")
        return name

    @field_validator("stem_ids")
    @classmethod
    def unique_stem_ids(cls, value: List[int]) -> List[int]:
        seen: set[int] = set()
        result: List[int] = []
        for stem_id in value:
            if stem_id <= 0:
                raise ValueError("stem_ids must be positive integers")
            if stem_id not in seen:
                seen.add(stem_id)
                result.append(stem_id)
        return result


class BatchOut(BaseModel):
    id: int
    name: str
    owner_id: int
    owner_username: str
    created_at: datetime
    locked_at: datetime
    expires_at: datetime
    rebook_count: int
    status: str
    remaining_seconds: int
    progress: Dict[str, int]  # {"done": N, "total": M, "pending_review": P, "re_evaluate": R}


class BatchDetailOut(BatchOut):
    stems: List[Dict[str, Any]]


class BatchStemOut(BaseModel):
    id: int
    stem_id: int
    stem_text: str
    word_count: int
    status: str  # 'not_started' | 'in_progress' | 'pending-review' | 'done' | 're-evaluate' | 'blacklisted' | 'released'
    completed_by: Optional[Dict[str, Any]] = None
    completed_at: Optional[datetime] = None
    reviewer: Optional[Dict[str, Any]] = None
    reviewed_at: Optional[datetime] = None
    latest_review: Optional[Dict[str, Any]] = None
    updated_at: Optional[datetime] = None


# ---------------------------------------------------------------------------
# Batch annotation (spans/relations scoped to batch_stem)
# ---------------------------------------------------------------------------

class BatchSpanCreate(BaseModel):
    batch_stem_id: Optional[int] = None
    label_type: _LABEL_TYPES
    span_text: str = Field(min_length=1, max_length=MAX_STEM_CHARS)
    char_start: int = Field(ge=0)
    char_end: int = Field(ge=0)
    tl_start: float = Field(default=10.0, ge=TIMELINE_MIN, le=TIMELINE_MAX)
    tl_end: float = Field(default=30.0, ge=TIMELINE_MIN, le=TIMELINE_MAX)
    source: _SPAN_SOURCES = "manual"
    is_point: bool = False

    @model_validator(mode="after")
    def validate_offsets_and_interval(self):
        if self.char_end <= self.char_start:
            raise ValueError("char_end must be greater than char_start")
        if self.is_point:
            self.tl_end = self.tl_start
        elif self.tl_end < self.tl_start:
            raise ValueError("tl_end must be greater than or equal to tl_start")
        return self


class BatchSpanOut(BaseModel):
    id: int
    batch_stem_id: int
    label_type: str
    seq_label: str
    span_text: str
    char_start: int
    char_end: int
    tl_start: float
    tl_end: float
    source: str
    is_point: bool = False
    created_at: datetime


class ConflictResponse(BaseModel):
    message: str
    conflict_stem_ids: List[int]


# ---------------------------------------------------------------------------
# Review models
# ---------------------------------------------------------------------------

class ReviewDecisionRequest(BaseModel):
    decision: Literal["accept", "re-evaluate", "blacklist", "release_to_pool"]
    comment: Optional[str] = Field(default=None, max_length=5000)

    @model_validator(mode="after")
    def require_comment_for_rejection(self):
        if self.decision != "accept" and not (self.comment or "").strip():
            raise ValueError(f"Comment is required when decision is '{self.decision}'")
        return self


class StemReviewOut(BaseModel):
    id: int
    batch_stem_id: int
    stem_id: int
    reviewer_id: int
    reviewer_username: str
    decision: str
    comment: Optional[str] = None
    created_at: datetime


class PendingReviewItemOut(BaseModel):
    batch_stem_id: int
    batch_id: int
    batch_name: str
    stem_id: int
    stem_text: str
    word_count: int
    annotator_id: int
    annotator_username: str
    status: str
    submitted_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    event_count: int = 0
    latest_comment: Optional[str] = None


class BatchStemUpdateText(BaseModel):
    stem_text: str = Field(min_length=1, max_length=MAX_STEM_CHARS)

    @field_validator("stem_text")
    @classmethod
    def clean_text(cls, value: str) -> str:
        text = value.strip()
        if not text:
            raise ValueError("Stem text cannot be empty")
        return text
