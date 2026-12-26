"""Project notebook and stateless editing previews."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Chapter, ChapterRevision, MediaAsset, Project, User, utcnow
from ..security import get_current_user
from ..services.context import build_context
from ..services.generation import _provider_profile
from ..services.notebook import DeskRequest, Notebook, request_advice
from ..services.providers import ProviderError, ProviderRequired
from . import require_project

router = APIRouter(prefix="/api/projects/{project_id}", tags=["notebook"])


@router.get("/notebook")
def read_notebook(
    project_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Notebook:
    project = require_project(db, project_id, user)
    return Notebook(**(project.notebook or {}), version=project.notebook_version)


@router.put("/notebook")
def save_notebook(
    project_id: str,
    payload: Notebook,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Notebook:
    require_project(db, project_id, user)
    images = {c.image_id for c in payload.cards if c.image_id}
    if payload.image_id:
        images.add(payload.image_id)
    if images:
        found = set(
            db.scalars(
                select(MediaAsset.id).where(
                    MediaAsset.id.in_(images),
                    MediaAsset.project_id == project_id,
                    MediaAsset.owner_id == user.id,
                )
            )
        )
        if found != images:
            raise HTTPException(422, "图片未找到，请重新选择")
    changed = db.execute(
        update(Project)
        .where(
            Project.owner_id == user.id,
            Project.id == project_id,
            Project.notebook_version == payload.version,
        )
        .values(
            notebook=payload.model_dump(mode="json", exclude={"version"}),
            notebook_version=payload.version + 1,
            updated_at=utcnow(),
        )
    )
    if changed.rowcount != 1:
        db.rollback()
        raise HTTPException(
            409, {"code": "notebook_conflict", "message": "其他窗口已更新构思，请刷新后重新核对。"}
        )
    db.commit()
    return payload.model_copy(update={"version": payload.version + 1})


@router.post("/editor")
async def preview_edit(
    project_id: str,
    payload: DeskRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    project = require_project(db, project_id, user)
    chapter = None
    if payload.chapter_id:
        chapter = db.scalar(
            select(Chapter).where(
                Chapter.id == payload.chapter_id, Chapter.project_id == project.id
            )
        )
        if chapter is None:
            raise HTTPException(404, "章节不存在")
    if payload.action in {"rewrite", "check", "continue"} and chapter is None:
        raise HTTPException(422, "请先选择章节")
    try:
        profile = _provider_profile(db, project, payload.provider_id)
    except ProviderRequired as exc:
        raise HTTPException(409, {"code": "provider_required", "message": str(exc)}) from exc
    context = ""
    refs = []
    if payload.action == "voice" and payload.sample_ids:
        rows = db.execute(
            select(Chapter.id, ChapterRevision.content)
            .join(ChapterRevision, ChapterRevision.id == Chapter.current_revision_id)
            .where(Chapter.project_id == project.id, Chapter.id.in_(payload.sample_ids))
            .order_by(Chapter.sort_order)
        ).all()
        if len(rows) != len(set(payload.sample_ids)):
            raise HTTPException(422, "样章为空或不属于本书")
        payload.text = "\n\n".join(row.content[:6000] for row in rows)
    elif payload.action not in {"voice", "learn"}:
        snapshot = build_context(
            db,
            project,
            chapter,
            query=payload.text[:180],
            budget=min(profile.context_length or 16000, 24000),
        )
        # A search hit may be from a later chapter. The project summary also
        # covers the whole book, so exclude it from chapter-specific previews.
        previous = None
        if chapter:
            previous = set(
                db.scalars(
                    select(Chapter.id).where(
                        Chapter.project_id == project.id, Chapter.sort_order < chapter.sort_order
                    )
                )
            )
        for ref in snapshot["sources"]:
            if previous is not None and (
                ref["kind"] == "story_summary"
                or (ref["chapter_id"] and ref["chapter_id"] not in previous)
            ):
                continue
            if ref["kind"] in {"chapter", "search"} and ref["chapter_id"]:
                refs.append(ref)
            context += f"【{ref['label']}】{ref['excerpt']}\n"
    # The preview never writes revisions. Release the DB connection before the remote request.
    db.expunge(profile)
    db.rollback()
    try:
        options = await request_advice(profile, payload, context, refs)
    except ProviderError as exc:
        raise HTTPException(502, f"模型未能完成本次试写。{exc}") from exc
    return {"items": options}
