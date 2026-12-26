"""Author-only chapter archive, blank pages and serial drafting controls."""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import get_db, rebuild_search_index
from ..models import User
from ..security import get_current_user
from ..services.continuity import archive
from ..services.manuscript import (
    InspectRequest,
    ManuscriptError,
    ManuscriptPlan,
    inspect_manuscript,
)
from ..services.providers import ProviderError
from ..services.serial import WritingConflict, begin, control, current_task, snapshot
from . import require_project

router = APIRouter(prefix="/api/projects/{project_id}", tags=["writing"])


class NewTask(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    request_id: str = Field(min_length=1, max_length=120)
    mode: Literal["serial", "paper", "adapt", "split"] = "serial"
    source_plan: ManuscriptPlan | None = None
    count: int = Field(ge=1, le=10, strict=True)
    instruction: str = Field(min_length=1, max_length=6000)
    provider_id: str | None = None
    after_number: int | None = Field(None, ge=0)
    target_words: int = Field(default=2000, ge=200, le=12000)
    reuse_blank: str | None = None


class Beat(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=80)
    beat: str = Field(min_length=1, max_length=800)


class Command(BaseModel):
    version: int
    action: Literal["start", "pause", "resume", "stop", "retry", "accept", "recheck", "finish"]
    plan: list[Beat] = Field(default_factory=list, max_length=10)
    directive: str = Field(default="", max_length=2000)


@router.get("/continuity")
def read_archive(
    project_id: str,
    through: int | None = Query(None, ge=0),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return archive(db, require_project(db, project_id, user), through)


@router.post("/writing-plan")
def preview_manuscript(
    project_id: str,
    payload: InspectRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = require_project(db, project_id, user)
    try:
        return inspect_manuscript(db, project, payload)
    except (ManuscriptError, ProviderError) as exc:
        raise HTTPException(409, str(exc)) from exc


@router.get("/writing-tasks/latest")
def read_task(
    project_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    project = require_project(db, project_id, user)
    return {"task": snapshot(current_task(db, project.id))}


@router.post("/writing-tasks")
def start_task(
    project_id: str,
    payload: NewTask,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = require_project(db, project_id, user)
    try:
        return snapshot(begin(db, project, payload))
    except (WritingConflict, ManuscriptError, ProviderError) as exc:
        raise HTTPException(409, str(exc)) from exc
    except IntegrityError as exc:
        raise HTTPException(409, "稿纸编号已变化，请刷新后重试。") from exc


@router.post("/writing-tasks/{job_id}")
def change_task(
    project_id: str,
    job_id: str,
    payload: Command,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = require_project(db, project_id, user)
    try:
        job = control(db, project, job_id, payload, user)
    except (WritingConflict, ManuscriptError, ProviderError) as exc:
        raise HTTPException(409, str(exc)) from exc
    result = snapshot(job)
    if payload.action == "accept":
        rebuild_search_index(
            db_engine=db.get_bind(),
            owner_id=user.id,
            project_id=project_id,
            chapter_ids=[r["chapter_id"] for r in result["pages"]],
            canon_ids=[],
        )
    return result
