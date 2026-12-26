"""Chapter, immutable revision, and invalidation endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..db import get_db, rebuild_search_index
from ..models import (
    AuditLog,
    CanonItem,
    Chapter,
    ChapterRevision,
    GenerationRun,
    Job,
    Project,
    ReviewBundle,
    TimelineEvent,
    User,
    utcnow,
)
from ..schemas import (
    ChapterCreate,
    ChapterRead,
    ChapterRevisionCreate,
    ChapterRevisionRead,
    ChapterUpdate,
)
from ..security import get_current_user
from . import chapter_payload, require_chapter, require_project

router = APIRouter(prefix="/api", tags=["chapters"])


class CompleteChapterPayload(BaseModel):
    """Optimistic completion request used by the editor's explicit action."""

    expected_revision_id: str | None = None
    analyze: bool = True


def _new_revision(chapter: Chapter, payload: ChapterRevisionCreate) -> ChapterRevision:
    previous = chapter.revisions[-1] if chapter.revisions else None
    parent_id = payload.parent_revision_id or (previous.id if previous else None)
    return ChapterRevision(
        chapter_id=chapter.id,
        revision_number=(previous.revision_number + 1 if previous else 1),
        content=payload.content,
        content_hash=ChapterRevision.hash_content(payload.content),
        source_type=payload.source_type,
        prompt_version=payload.prompt_version,
        model_name=payload.model_name,
        parent_revision_id=parent_id,
        is_generated=payload.is_generated,
        extra=payload.extra,
    )


def _is_confirmed(chapter: Chapter) -> bool:
    return (
        chapter.status in {"confirmed", "accepted", "published", "committed"}
        or chapter.confirmed_at is not None
    )


def _stale_review_bundles(
    db: Session,
    project: Project,
    *,
    chapter_id: str | None = None,
    error: str,
) -> int:
    """CAS pending bundles to stale without overwriting a concurrent accept."""

    conditions = [
        ReviewBundle.project_id == project.id,
        ReviewBundle.status.in_(("pending", "needs_review")),
    ]
    if chapter_id is not None:
        conditions.append(ReviewBundle.chapter_id == chapter_id)
    candidates = db.execute(
        select(ReviewBundle.id, ReviewBundle.generation_run_id).where(*conditions)
    ).all()
    claimed = 0
    for bundle_id, generation_run_id in candidates:
        result = db.execute(
            update(ReviewBundle)
            .where(
                ReviewBundle.id == bundle_id,
                ReviewBundle.status.in_(("pending", "needs_review")),
            )
            .values(status="stale")
            .execution_options(synchronize_session=False)
        )
        if result.rowcount != 1:
            continue
        claimed += 1
        if not generation_run_id:
            continue
        run = db.get(GenerationRun, generation_run_id)
        if run is None:
            continue
        run.status = "cancelled"
        run.error = error
        if run.idempotency_key:
            job = db.scalar(
                select(Job).where(
                    Job.project_id == project.id,
                    Job.idempotency_key == run.idempotency_key,
                )
            )
            if job is not None:
                job.state = "cancelled"
                job.current_stage = run.stage
                job.last_error = run.error
                job.lease_owner = None
                job.lease_expires_at = None
    return claimed


def _stale_chapter_reviews(db: Session, project: Project, chapter: Chapter) -> int:
    """Invalidate review output tied to prose that a manual edit replaced."""

    return _stale_review_bundles(
        db,
        project,
        chapter_id=chapter.id,
        error="章节手动修改使审核上下文失效",
    )


def _invalidate_after_edit(
    db: Session,
    project: Project,
    chapter: Chapter,
    *,
    previous_sort_order: int | None = None,
    prose_changed: bool = True,
) -> dict[str, int | list[str]]:
    """Mark all downstream derived memory as stale after a confirmed edit."""

    first_order = (
        min(chapter.sort_order, previous_sort_order)
        if previous_sort_order is not None
        else chapter.sort_order
    )
    first_number = (
        0
        if previous_sort_order is not None and previous_sort_order != chapter.sort_order
        else chapter.chapter_number
    )
    impacted_chapters = db.scalars(
        select(Chapter).where(
            Chapter.project_id == project.id,
            or_(
                Chapter.sort_order > first_order,
                and_(
                    Chapter.sort_order == first_order,
                    Chapter.chapter_number > first_number,
                ),
            ),
        )
    ).all()
    impacted_ids = {item.id for item in impacted_chapters}
    impacted_ids.add(chapter.id)
    old_revision_ids = {
        revision.id for revision in chapter.revisions if revision.id != chapter.current_revision_id
    }
    for later in impacted_chapters:
        later.summary_status = "needs_review"
    chapter.summary_status = "needs_review"

    # Versioned summaries keep the precise stale state while the legacy
    # chapter mirror retains ``needs_review`` for older clients.
    try:
        from ..models import StorySummary

        summaries = db.scalars(
            select(StorySummary).where(
                StorySummary.project_id == project.id,
                or_(
                    StorySummary.scope == "project",
                    StorySummary.chapter_id.in_(impacted_ids),
                ),
            )
        ).all()
        for summary in summaries:
            summary.status = "stale"
    except ImportError:  # pragma: no cover - rolling upgrade compatibility
        pass

    affected_canon = db.scalars(
        select(CanonItem).where(
            CanonItem.project_id == project.id,
            (CanonItem.source_chapter_id.in_(impacted_ids))
            | (CanonItem.source_revision_id.in_(old_revision_ids) if old_revision_ids else False),
        )
    ).all()
    for item in affected_canon:
        item.status = "needs_review"
    timeline = db.scalars(
        select(TimelineEvent).where(
            TimelineEvent.project_id == project.id,
            TimelineEvent.chapter_id.in_(impacted_ids),
        )
    ).all()
    for event in timeline:
        event.needs_review = True
    _stale_review_bundles(
        db,
        project,
        error="旧章修改使生成上下文失效",
    )
    # Increment from the database value so a concurrent accept cannot make
    # this invalidation lose an epoch update through a stale ORM snapshot.
    db.execute(
        update(Project)
        .where(Project.id == project.id)
        .values(
            needs_rebuild=True,
            memory_epoch=Project.memory_epoch + 1,
        )
        .execution_options(synchronize_session=False)
    )
    db.refresh(project, attribute_names=["needs_rebuild", "memory_epoch"])
    if prose_changed:
        chapter.status = "needs_review"
        chapter.confirmed_at = None
    return {
        "chapters": len(impacted_chapters),
        "canon_items": len(affected_canon),
        "chapter_ids": list(impacted_ids),
        "canon_ids": [item.id for item in affected_canon],
    }


@router.get("/projects/{project_id}/chapters", response_model=list[ChapterRead])
def list_chapters(
    project_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    include_content: bool = True,
) -> list[ChapterRead]:
    require_project(db, project_id, current_user)
    rows = db.execute(
        select(
            Chapter, ChapterRevision if include_content else func.length(ChapterRevision.content)
        )
        .outerjoin(
            ChapterRevision,
            and_(
                ChapterRevision.id == Chapter.current_revision_id,
                ChapterRevision.chapter_id == Chapter.id,
            ),
        )
        .where(Chapter.project_id == project_id)
        .order_by(Chapter.sort_order, Chapter.chapter_number)
    ).all()
    result = []
    for chapter, revision_or_length in rows:
        data = ChapterRead.model_validate(chapter)
        if include_content and revision_or_length is not None:
            data.current_revision = ChapterRevisionRead.model_validate(revision_or_length)
            data.word_count = len(revision_or_length.content)
        elif not include_content:
            data.word_count = revision_or_length or 0
        result.append(data)
    return result


@router.post(
    "/projects/{project_id}/chapters",
    response_model=ChapterRead,
    status_code=status.HTTP_201_CREATED,
)
def create_chapter(
    project_id: str,
    payload: ChapterCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ChapterRead:
    project = require_project(db, project_id, current_user)
    chapters = db.scalars(select(Chapter).where(Chapter.project_id == project_id)).all()
    next_number = max((chapter.chapter_number for chapter in chapters), default=0) + 1
    next_order = max((chapter.sort_order for chapter in chapters), default=-1) + 1
    chapter = Chapter(
        project_id=project_id,
        volume_number=payload.volume_number,
        chapter_number=payload.chapter_number or next_number,
        sort_order=payload.sort_order if payload.sort_order is not None else next_order,
        title=payload.title,
        status=payload.status,
        summary=payload.summary,
        summary_status="current" if payload.summary else "unprocessed",
        source_type="manual",
    )
    db.add(chapter)
    try:
        db.flush()
        if payload.content is not None:
            revision = _new_revision(
                chapter,
                ChapterRevisionCreate(content=payload.content, source_type="manual"),
            )
            db.add(revision)
            db.flush()
            chapter.current_revision_id = revision.id
        project.current_chapter_id = chapter.id
        db.add(
            AuditLog(
                project_id=project_id,
                action="chapter.created",
                entity_type="chapter",
                entity_id=chapter.id,
                actor_user_id=current_user.id,
            )
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="章节编号已存在") from exc
    db.refresh(chapter)
    return chapter_payload(chapter)


@router.get("/chapters/{chapter_id}", response_model=ChapterRead)
def get_chapter(
    chapter_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ChapterRead:
    return chapter_payload(require_chapter(db, chapter_id, current_user))


@router.patch("/chapters/{chapter_id}", response_model=ChapterRead)
def update_chapter(
    chapter_id: str,
    payload: ChapterUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ChapterRead:
    chapter = require_chapter(db, chapter_id, current_user)
    project = require_project(db, chapter.project_id, current_user)
    values = payload.model_dump(exclude_unset=True)
    expected_revision = values.pop("expected_revision_id", None)
    has_expected_revision = "expected_revision_id" in payload.model_fields_set
    base_revision_id = chapter.current_revision_id
    if has_expected_revision and expected_revision != base_revision_id:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "revision_conflict",
                "message": "稿纸已产生新版本，草稿未覆盖服务器内容，请刷新并核对后再保存",
            },
        )
    content = values.pop("content", None)
    source_type = values.pop("source_type", None) or "manual"
    is_generated = bool(values.pop("is_generated", False))
    was_confirmed = _is_confirmed(chapter)
    current_revision = db.get(ChapterRevision, base_revision_id) if base_revision_id else None
    content_changed = content is not None and (
        current_revision is None or current_revision.content != content
    )
    previous_sort_order = chapter.sort_order
    order_changed = "sort_order" in values and values["sort_order"] != previous_sort_order
    # Older editor clients include a draft status on every save. An identical
    # body must not undo an explicit confirmation.
    if content is not None and not content_changed and was_confirmed:
        values.pop("status", None)
    if content_changed or order_changed:
        if was_confirmed or order_changed:
            _stale_review_bundles(db, project, error="章节修改使生成上下文失效")
        else:
            _stale_chapter_reviews(db, project, chapter)
    # Bundle -> project -> chapter matches review acceptance's lock order.
    # A real UPDATE also serializes SQLite, where FOR UPDATE is ignored.
    db.execute(
        update(Project)
        .where(Project.id == project.id)
        .values(
            memory_epoch=Project.memory_epoch,
        )
        .execution_options(synchronize_session=False)
    )
    claimed = db.execute(
        update(Chapter)
        .where(
            Chapter.id == chapter.id,
            Chapter.current_revision_id == base_revision_id,
        )
        .values(current_revision_id=base_revision_id)
        .execution_options(synchronize_session=False)
    )
    if claimed.rowcount != 1:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail={
                "code": "revision_conflict",
                "message": "稿纸已产生新版本，请核对后再保存",
            },
        )
    # Use a locking/current read on MySQL as well: a plain refresh can still
    # observe the older repeatable-read snapshot after a concurrent confirm.
    chapter = db.scalar(
        select(Chapter)
        .where(Chapter.id == chapter_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    db.expire(chapter, ["revisions"])
    was_confirmed = _is_confirmed(chapter)
    if content is not None and not content_changed and was_confirmed:
        values.pop("status", None)
    previous_sort_order = chapter.sort_order
    order_changed = "sort_order" in values and values["sort_order"] != previous_sort_order
    before = {key: getattr(chapter, key) for key in values}
    for key, value in values.items():
        setattr(chapter, key, value)
    if content_changed:
        revision = _new_revision(
            chapter,
            ChapterRevisionCreate(
                content=content,
                source_type=source_type,
                is_generated=is_generated,
            ),
        )
        db.add(revision)
        db.flush()
        chapter.current_revision_id = revision.id
        project.current_chapter_id = chapter.id
        project.updated_at = utcnow()
    index_chapters = [chapter.id] if {"title", "summary"}.intersection(values) else []
    index_canon = []
    if (content_changed and was_confirmed) or order_changed:
        invalidation = _invalidate_after_edit(
            db,
            project,
            chapter,
            previous_sort_order=previous_sort_order,
            prose_changed=content_changed and was_confirmed,
        )
        index_chapters = invalidation["chapter_ids"]
        index_canon = invalidation["canon_ids"]
    chapter.updated_at = utcnow()
    db.add(
        AuditLog(
            project_id=chapter.project_id,
            action="chapter.updated",
            entity_type="chapter",
            entity_id=chapter.id,
            before_json=before,
            after_json={key: getattr(chapter, key) for key in values},
            actor_user_id=current_user.id,
        )
    )
    db.commit()
    db.refresh(chapter)
    if index_chapters or index_canon:
        try:
            rebuild_search_index(
                db_engine=db.get_bind(),
                owner_id=current_user.id,
                project_id=project.id,
                chapter_ids=index_chapters,
                canon_ids=index_canon,
            )
        except Exception:
            pass
    return chapter_payload(chapter)


@router.post(
    "/chapters/{chapter_id}/revisions",
    response_model=ChapterRevisionRead,
    status_code=status.HTTP_201_CREATED,
)
@router.post(
    "/chapters/{chapter_id}/revision",
    response_model=ChapterRevisionRead,
    status_code=status.HTTP_201_CREATED,
    include_in_schema=False,
)
def create_revision(
    chapter_id: str,
    payload: ChapterRevisionCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ChapterRevisionRead:
    chapter = require_chapter(db, chapter_id, current_user)
    project = require_project(db, chapter.project_id, current_user)
    was_confirmed = _is_confirmed(chapter)
    if was_confirmed:
        stale_reviews = _stale_review_bundles(
            db,
            project,
            error="旧章修改使生成上下文失效",
        )
    else:
        stale_reviews = _stale_chapter_reviews(db, project, chapter)
    revision = _new_revision(chapter, payload)
    db.add(revision)
    try:
        db.flush()
        chapter.current_revision_id = revision.id
        chapter.updated_at = utcnow()
        invalidation = {"chapters": 0, "canon_items": 0}
        if was_confirmed:
            invalidation = _invalidate_after_edit(db, project, chapter)
        else:
            invalidation["review_bundles"] = stale_reviews
        db.add(
            AuditLog(
                project_id=project.id,
                action="chapter.revision.created",
                entity_type="chapter_revision",
                entity_id=revision.id,
                after_json={
                    "revision_number": revision.revision_number,
                    "content_hash": revision.content_hash,
                    "invalidation": invalidation,
                },
                reason=(
                    "confirmed chapter edited; downstream memory invalidated"
                    if was_confirmed
                    else None
                ),
                actor_user_id=current_user.id,
            )
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="修订编号冲突，请重试") from exc
    # Draft-only revisions do not affect accepted search content.
    try:
        if was_confirmed:
            rebuild_search_index(
                db_engine=db.get_bind(),
                owner_id=current_user.id,
                project_id=project.id,
                chapter_ids=invalidation["chapter_ids"],
                canon_ids=invalidation["canon_ids"],
            )
    except Exception:
        # A later startup can rebuild the index.  Never undo an accepted
        # revision because a derived search index was temporarily unavailable.
        pass
    db.refresh(revision)
    return ChapterRevisionRead.model_validate(revision)


@router.get("/chapters/{chapter_id}/revisions", response_model=list[ChapterRevisionRead])
def list_revisions(
    chapter_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    newest: bool = False,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=200),
) -> list[ChapterRevisionRead]:
    chapter = require_chapter(db, chapter_id, current_user)
    revisions = db.scalars(
        select(ChapterRevision)
        .where(ChapterRevision.chapter_id == chapter.id)
        .order_by(ChapterRevision.revision_number.desc() if newest else ChapterRevision.revision_number)
        .offset(offset)
        .limit(limit)
    ).all()
    return [ChapterRevisionRead.model_validate(revision) for revision in revisions]


@router.get("/chapters/{chapter_id}/revisions/{revision_id}", response_model=ChapterRevisionRead)
def get_revision(
    chapter_id: str,
    revision_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ChapterRevisionRead:
    require_chapter(db, chapter_id, current_user)
    revision = db.scalar(
        select(ChapterRevision).where(
            ChapterRevision.id == revision_id,
            ChapterRevision.chapter_id == chapter_id,
        )
    )
    if revision is None:
        raise HTTPException(status_code=404, detail="修订不存在")
    return ChapterRevisionRead.model_validate(revision)


@router.post("/chapters/{chapter_id}/confirm", response_model=ChapterRead)
def confirm_chapter(
    chapter_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    expected_revision_id: str | None = None,
) -> ChapterRead:
    chapter = require_chapter(db, chapter_id, current_user)
    project = require_project(db, chapter.project_id, current_user)
    db.execute(
        update(Project)
        .where(Project.id == project.id)
        .values(
            memory_epoch=Project.memory_epoch,
        )
        .execution_options(synchronize_session=False)
    )
    project = db.scalar(
        select(Project)
        .where(Project.id == project.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    chapter = db.scalar(
        select(Chapter)
        .where(Chapter.id == chapter_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if project is None or chapter is None:  # pragma: no cover - guarded tenant lookup
        raise HTTPException(status_code=404, detail="章节不存在")
    if expected_revision_id is not None and chapter.current_revision_id != expected_revision_id:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail={
                "code": "revision_conflict",
                "message": "稿纸已产生新版本，请刷新后再完成本章",
            },
        )
    if not chapter.current_revision_id:
        raise HTTPException(status_code=422, detail="章节还没有可确认的修订")
    current_revision = db.get(ChapterRevision, chapter.current_revision_id)
    unresolved_bundle = db.scalar(
        select(ReviewBundle).where(
            ReviewBundle.chapter_id == chapter.id,
            ReviewBundle.draft_revision_id == chapter.current_revision_id,
            ReviewBundle.status.notin_(("accepted", "force_accepted")),
        )
    )
    accepted_bundle = db.scalar(
        select(ReviewBundle).where(
            ReviewBundle.chapter_id == chapter.id,
            ReviewBundle.draft_revision_id == chapter.current_revision_id,
            ReviewBundle.status.in_(("accepted", "force_accepted")),
        )
    )
    if (
        current_revision is not None and current_revision.is_generated
        and current_revision.source_type == "agent_serial"
        and accepted_bundle is None and unresolved_bundle is None
    ):
        from ..services.serial import WritingConflict, confirm_detached_draft

        try:
            accepted_bundle = confirm_detached_draft(db, project, current_revision)
        except WritingConflict as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
    if unresolved_bundle is not None or (
        current_revision is not None and current_revision.is_generated and accepted_bundle is None
    ):
        raise HTTPException(
            status_code=409,
            detail="生成草稿必须通过审核包接受，不能直接确认",
        )
    if (
        chapter.status == "confirmed"
        and chapter.accepted_revision_id == chapter.current_revision_id
        and chapter.confirmed_at is not None
    ):
        return chapter_payload(chapter)
    chapter.status = "confirmed"
    chapter.confirmed_at = utcnow()
    chapter.summary_status = "current"
    chapter.accepted_revision_id = chapter.current_revision_id
    project.memory_epoch = int(project.memory_epoch or 0) + 1
    db.add(
        AuditLog(
            project_id=chapter.project_id,
            action="chapter.confirmed",
            entity_type="chapter",
            entity_id=chapter.id,
            actor_user_id=current_user.id,
        )
    )
    db.commit()
    try:
        rebuild_search_index(
            db_engine=db.get_bind(),
            owner_id=current_user.id,
            project_id=project.id,
            chapter_ids=[chapter.id],
            canon_ids=[],
        )
    except Exception:
        # Search is derived state and is rebuilt again on startup.
        pass
    db.refresh(chapter)
    return chapter_payload(chapter)


@router.post("/chapters/{chapter_id}/complete")
def complete_chapter(
    chapter_id: str,
    payload: CompleteChapterPayload | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """Confirm stable prose, then enqueue derived memory when enabled."""

    request = payload or CompleteChapterPayload()
    confirmed = confirm_chapter(
        chapter_id,
        current_user,
        db,
        expected_revision_id=request.expected_revision_id,
    )
    chapter = require_chapter(db, chapter_id, current_user)
    project = require_project(db, chapter.project_id, current_user)
    auto_summary = bool(getattr(current_user, "auto_summary_enabled", True))
    memory_run = None
    memory_runs: list[dict[str, object]] = []
    if request.analyze and auto_summary:
        from ..services.memory import create_memory_run, memory_run_snapshot

        created = create_memory_run(
            db,
            project,
            chapter=chapter,
            actor_user_id=current_user.id,
        )
        memory_run = memory_run_snapshot(created.run)
        memory_runs.append(memory_run)
        if project.needs_rebuild:
            # Rebuild stale later chapters in narrative order.  The durable
            # dispatcher serialises jobs per project, so each project summary
            # is based on the preceding chapter's newly-current memory.
            downstream = db.scalars(
                select(Chapter)
                .where(
                    Chapter.project_id == project.id,
                    Chapter.id != chapter.id,
                    Chapter.status.in_(("confirmed", "accepted", "published", "committed")),
                    Chapter.summary_status != "current",
                )
                .order_by(Chapter.sort_order, Chapter.chapter_number)
            ).all()
            for later in downstream:
                queued = create_memory_run(
                    db,
                    project,
                    chapter=later,
                    actor_user_id=current_user.id,
                )
                memory_runs.append(memory_run_snapshot(queued.run))
        db.refresh(chapter)
        confirmed = chapter_payload(chapter)
    else:
        chapter.summary_status = "unprocessed"
        if auto_summary and not request.analyze:
            db.add(
                AuditLog(
                    project_id=project.id,
                    action="chapter.memory_skipped_once",
                    entity_type="chapter",
                    entity_id=chapter.id,
                    actor_user_id=current_user.id,
                    reason="用户完成本章时明确选择本次跳过故事记忆整理",
                )
            )
        # With derived memory disabled, accepted prose and confirmed manual
        # settings are the authoritative context; stale summaries must not
        # keep the writing desk locked.
        if not auto_summary:
            project.needs_rebuild = False
        db.commit()
        db.refresh(chapter)
        confirmed = chapter_payload(chapter)
    return {
        "chapter": confirmed.model_dump(mode="json"),
        "memory_run": memory_run,
        "memory_runs": memory_runs,
        "auto_summary_enabled": auto_summary,
    }


__all__ = ["router"]
