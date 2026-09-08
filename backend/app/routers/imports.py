"""TXT/Markdown import preview and commit endpoints."""

from __future__ import annotations

from pathlib import PurePath
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import DATA_DIR
from ..db import get_db, rebuild_search_index
from ..models import AuditLog, ImportSource, User
from ..security import get_current_user
from ..services.importer import ImportPreview, apply_preview_edits, persist_import, preview_import
from . import chapter_payload, require_project

router = APIRouter(prefix="/api/projects", tags=["imports"])
MAX_IMPORT_BYTES = 50 * 1024 * 1024
UPLOAD_DIR = DATA_DIR / "uploads"


class ImportChapterPayload(BaseModel):
    ordinal: int = Field(default=1, ge=1)
    title: str = "未命名章节"
    content: str = ""
    source_start: int = Field(default=0, ge=0)
    source_end: int | None = Field(default=None, ge=0)
    source_type: str = "import"
    merge_with_previous: bool = False


class ImportCommitPayload(BaseModel):
    filename: str = "未命名稿件.txt"
    source_hash: str | None = None
    encoding: str | None = None
    content: str | None = None
    chapters: list[ImportChapterPayload] | None = None


def _preview_response(preview: ImportPreview) -> dict[str, Any]:
    return preview.as_dict()


def _cache_source(raw: bytes, source_hash: str, *, user_id: str, project_id: str) -> str:
    if len(raw) > MAX_IMPORT_BYTES:
        raise HTTPException(status_code=413, detail="首版单个导入文件不能超过 50 MB")
    if len(source_hash) != 64 or any(
        char not in "0123456789abcdef" for char in source_hash.lower()
    ):
        raise HTTPException(status_code=422, detail="导入文件哈希无效")
    tenant_dir = (UPLOAD_DIR / user_id / project_id).resolve()
    if UPLOAD_DIR.resolve() not in tenant_dir.parents:
        raise HTTPException(status_code=422, detail="导入缓存路径无效")
    tenant_dir.mkdir(parents=True, exist_ok=True)
    stored_name = f"{user_id}/{project_id}/{source_hash.lower()}.source"
    destination = (UPLOAD_DIR / stored_name).resolve()
    if destination.parent != tenant_dir:
        raise HTTPException(status_code=422, detail="导入缓存路径无效")
    if not destination.exists():
        destination.write_bytes(raw)
    return stored_name


@router.post("/{project_id}/import/preview")
@router.post("/{project_id}/imports/preview")
def import_preview(
    project_id: str,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    require_project(db, project_id, current_user)
    raw = file.file.read(MAX_IMPORT_BYTES + 1)
    if len(raw) > MAX_IMPORT_BYTES:
        raise HTTPException(status_code=413, detail="首版单个导入文件不能超过 50 MB")
    preview = preview_import(raw, file.filename or "未命名稿件")
    _cache_source(raw, preview.source_hash, user_id=current_user.id, project_id=project_id)
    return _preview_response(preview)


@router.post("/{project_id}/imports/preview-text")
def import_preview_text(
    project_id: str,
    payload: ImportCommitPayload,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    require_project(db, project_id, current_user)
    if payload.content is None:
        raise HTTPException(status_code=422, detail="content 不能为空")
    raw = payload.content.encode("utf-8")
    preview = preview_import(raw, payload.filename)
    _cache_source(raw, preview.source_hash, user_id=current_user.id, project_id=project_id)
    return _preview_response(preview)


@router.post("/{project_id}/import/commit")
@router.post("/{project_id}/imports/commit")
def import_commit(
    project_id: str,
    payload: ImportCommitPayload,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    project = require_project(db, project_id, current_user)
    chapters = payload.chapters
    source_hash = payload.source_hash
    if chapters is None:
        if payload.content is None:
            raise HTTPException(status_code=422, detail="请提供 chapters 或 content")
        preview = preview_import(payload.content.encode("utf-8"), payload.filename)
        chapters = [
            ImportChapterPayload(
                ordinal=chapter.ordinal,
                title=chapter.title,
                content=chapter.content,
                source_start=chapter.source_start,
                source_end=chapter.source_end,
                source_type=chapter.source_type,
            )
            for chapter in preview.chapters
        ]
        source_hash = source_hash or preview.source_hash
    # ``apply_preview_edits`` handles merge and makes ordinal ordering explicit.
    preview = ImportPreview(payload.filename, "provided", source_hash or "", [])
    edited = apply_preview_edits(preview, [chapter.model_dump() for chapter in chapters])
    if not edited:
        raise HTTPException(status_code=422, detail="没有可导入的正文")
    created = persist_import(db, project, edited, source_hash=source_hash)
    if not created:
        return {"created": [], "count": 0, "idempotent": True, "source_hash": source_hash}
    memory_runs: list[str] = []
    auto_summary = bool(getattr(current_user, "auto_summary_enabled", True))
    if auto_summary:
        from ..services.memory import create_memory_run

        for chapter in created:
            queued = create_memory_run(
                db,
                project,
                chapter=chapter,
                actor_user_id=current_user.id,
                commit=False,
            )
            memory_runs.append(str(queued.run.id))
    else:
        for chapter in created:
            chapter.summary_status = "unprocessed"
    if source_hash:
        stored_name = f"{current_user.id}/{project.id}/{source_hash.lower()}.source"
        tenant_dir = (UPLOAD_DIR / current_user.id / project.id).resolve()
        stored_path = (UPLOAD_DIR / stored_name).resolve()
        if stored_path.parent == tenant_dir and stored_path.is_file():
            existing_source = db.scalar(
                select(ImportSource).where(
                    ImportSource.project_id == project.id,
                    ImportSource.source_hash == source_hash,
                )
            )
            if existing_source is None:
                db.add(
                    ImportSource(
                        project_id=project.id,
                        filename=PurePath(payload.filename).name[:255] or "未命名稿件.txt",
                        source_hash=source_hash,
                        encoding=payload.encoding,
                        stored_name=stored_name,
                        byte_size=stored_path.stat().st_size,
                    )
                )
        project.source_filename = PurePath(payload.filename).name[:255]
        project.source_encoding = payload.encoding
    db.add(
        AuditLog(
            project_id=project.id,
            action="import.committed",
            entity_type="project",
            entity_id=project.id,
            after_json={"source_hash": source_hash, "chapter_count": len(created)},
            actor_user_id=current_user.id,
        )
    )
    db.commit()
    try:
        rebuild_search_index(
            db_engine=db.get_bind(),
            owner_id=current_user.id,
            project_id=project.id,
            chapter_ids=[chapter.id for chapter in created],
            canon_ids=[],
        )
    except Exception:
        pass
    chapter_payloads = [chapter_payload(chapter).model_dump(mode="json") for chapter in created]
    return {
        "created": chapter_payloads,
        "chapters": chapter_payloads,
        "count": len(created),
        "source_hash": source_hash,
        "memory_run_ids": memory_runs,
        "auto_summary_enabled": auto_summary,
    }


# A short alias is useful for clients that do not distinguish preview/commit in
# their navigation.
@router.post("/{project_id}/import")
def import_commit_alias(
    project_id: str,
    payload: ImportCommitPayload,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return import_commit(project_id, payload, current_user, db)
