"""A writing session owns one durable Job. Each pass commits at most one new page."""

from __future__ import annotations

import json
from datetime import timedelta
from types import SimpleNamespace
from uuid import uuid4

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..models import AuditLog, Chapter, ChapterRevision, Job, Project, ReviewBundle, User
from .common import token_estimate, utcnow
from .context import build_context
from .continuity import (
    CHECK,
    EXTRACT,
    MEMORY_SCHEMA,
    chapter_changes,
    conflicts,
    describe,
    latest,
    observations,
    visible_changes,
)
from .generation import (
    AUDIT_SCHEMA,
    _active_run,
    _messages,
    _normalize_issues,
    _provider_complete,
    _provider_profile,
    _provider_profile_for_run,
    _provider_structured,
    is_blocker,
)
from .manuscript import materialize
from .providers import ProviderError, provider_config_snapshot, provider_for

PLAN = {
    "type": "object",
    "properties": {
        "chapters": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"title": {"type": "string"}, "beat": {"type": "string"}},
                "required": ["title", "beat"],
            },
        }
    },
    "required": ["chapters"],
}
RECORD = {
    "type": "object",
    "properties": {"summary": {"type": "string"}, "continuity": MEMORY_SCHEMA},
    "required": ["summary", "continuity"],
}
ENDED = ("completed", "cancelled")
LEASE = timedelta(minutes=10)


class WritingConflict(ValueError):
    pass


class Interrupted(Exception):
    pass


def lock_project(db, project_id):
    return db.scalar(
        select(Project)
        .where(Project.id == project_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


def current_task(db, project_id, *, active=False):
    q = select(Job).where(Job.project_id == project_id, Job.kind == "serial")
    if active:
        q = q.where(Job.state.notin_(ENDED))
    return db.scalar(q.order_by(Job.created_at.desc(), Job.id.desc()).limit(1))


def snapshot(job):
    if not job:
        return None
    p = job.payload
    return {
        "id": job.id,
        "state": job.state,
        "stage": job.current_stage,
        "error": job.last_error,
        "instruction": p["instruction"],
        "first": p["first"],
        "total": p["total"],
        "pages": p["pages"],
        "plan": p["plan"],
        "directive": p.get("directive", ""),
        "mode": p["mode"],
        "target_words": p["target_words"],
        "provider": p.get("profile", {}).get("name"),
        "version": p.get("version", 0),
        "warnings": p.get("warnings", []),
        "review_index": p.get("review_index"),
    }


def last_page(db, pid):
    return db.scalar(
        select(Chapter)
        .where(Chapter.project_id == pid)
        .order_by(Chapter.chapter_number.desc())
        .limit(1)
    )


def append_page(db, project, number, title, *, paper=False):
    order = db.scalar(select(func.max(Chapter.sort_order)).where(Chapter.project_id == project.id))
    tail = last_page(db, project.id)
    chapter = Chapter(
        project_id=project.id,
        chapter_number=number,
        sort_order=order + 1 if order is not None else 0,
        volume_number=tail.volume_number if tail else 1,
        title=f"第{number}章 · {title}",
        source_type="manual" if paper else "agent_serial",
        status="draft",
        summary_status="unprocessed",
    )
    db.add(chapter)
    db.flush()
    return chapter


def begin(db, project, request):
    project = lock_project(db, project.id)
    token = "serial:" + request.request_id
    old = db.scalar(select(Job).where(Job.project_id == project.id, Job.idempotency_key == token))
    if old:
        if old.kind != "serial" or old.payload["request"] != request.model_dump():
            raise WritingConflict("请求编号已用于其他写作任务。")
        return old
    if current_task(db, project.id, active=True) or _active_run(db, project.id):
        raise WritingConflict("已有创作任务，请先在任务栏处理。")
    adapting = request.mode in {"split", "adapt"}
    if adapting != bool(request.source_plan) or (
        adapting and (request.reuse_blank or request.after_number is None)
    ):
        raise WritingConflict("请先核对改稿范围和原文。")
    if request.mode in {"serial", "adapt"}:
        _require_current_memory(db, project)
    anchor = last_page(db, project.id)
    first = anchor.chapter_number + 1 if anchor else 1
    if adapting:
        first = request.after_number + 1
        anchor = None
    elif request.after_number is not None and request.after_number != first - 1:
        raise WritingConflict(f"当前书末是第 {first - 1} 章，请核对续写起点。")
    if request.reuse_blank:
        if (
            not anchor
            or anchor.id != request.reuse_blank
            or anchor.accepted_revision_id
            or anchor.status != "draft"
        ):
            raise WritingConflict("只能使用书末的空白稿纸。")
        if (
            anchor.current_revision_id
            and db.get(ChapterRevision, anchor.current_revision_id).content.strip()
        ):
            raise WritingConflict("稿纸已有内容，请新建下一章。")
        first -= 1
    data = dict(
        request=request.model_dump(),
        mode=request.mode,
        total=request.count,
        first=first,
        instruction=request.instruction,
        target_words=request.target_words,
        anchor_id=anchor.id if anchor else None,
        anchor_revision=anchor.current_revision_id if anchor else None,
        plan=[],
        pages=[],
        version=1,
    )
    job = Job(
        id=str(uuid4()),
        project_id=project.id,
        kind="serial",
        idempotency_key=token,
        state="queued",
        current_stage="planning",
    )
    if adapting:
        source_plan = request.source_plan
        pages = materialize(
            db, project, source_plan, first, request.count, request.mode, append_page
        )
        offset = first - source_plan.sources[0].number
        selected = pages[offset : offset + request.count]
        data["plan"] = [
            {"title": r.title, "beat": r.beat or "沿用原稿事件、人物关系与叙事顺序。"}
            for r in source_plan.sections[offset : offset + request.count]
        ]
        data["targets"] = [
            {
                "number": c.chapter_number,
                "chapter_id": c.id,
                "revision_id": c.current_revision_id,
                "title": c.title,
            }
            for c in selected
        ]
        data["approved"] = True
        if request.mode == "split":
            data["pages"] = data["targets"]
            job.state = job.current_stage = "completed"
        elif first > 1:
            anchor = db.scalar(
                select(Chapter).where(
                    Chapter.project_id == project.id, Chapter.chapter_number == first - 1
                )
            )
            if anchor:
                data.update(anchor_id=anchor.id, anchor_revision=anchor.current_revision_id)
    elif request.mode == "paper":
        if request.reuse_blank:
            raise WritingConflict("新建空稿纸不能覆盖已有章节。")
        for index in range(request.count):
            page = append_page(db, project, first + index, "未命名稿纸", paper=True)
            data["pages"].append(
                {"number": page.chapter_number, "chapter_id": page.id, "title": page.title}
            )
        job.state = job.current_stage = "completed"
    if request.mode in {"serial", "adapt"}:
        profile = _provider_profile(db, project, request.provider_id)
        data["profile"] = provider_config_snapshot(profile)
        data["epoch"] = project.memory_epoch
        data["notebook"] = project.notebook_version
    project.updated_at = utcnow()
    job.payload = data
    db.add(job)
    db.commit()
    return job


def _chapters(db, project, p, *, lock=False):
    ids = [r["chapter_id"] for r in p["pages"] + p.get("targets", [])]
    if p["anchor_id"]:
        ids.append(p["anchor_id"])
    q = select(Chapter).where(Chapter.project_id == project.id, Chapter.id.in_(ids))
    if lock:
        q = q.with_for_update().execution_options(populate_existing=True)
    return {c.id: c for c in db.scalars(q)}


def _require_current_memory(db, project):
    owner = db.get(User, project.owner_id)
    if not owner or not owner.auto_summary_enabled:
        return
    if project.needs_rebuild:
        raise WritingConflict("前文有修改，请先确认改稿并重新整理全书记忆。")
    pending = db.scalar(
        select(Chapter.chapter_number)
        .where(
            Chapter.project_id == project.id,
            Chapter.accepted_revision_id.is_not(None),
            Chapter.status.in_(("confirmed", "accepted", "published", "committed")),
            Chapter.summary_status.in_(("queued", "running", "stale", "failed", "needs_review")),
        )
        .limit(1)
    )
    if pending:
        raise WritingConflict(f"请先完成第 {pending} 章的记忆整理。")


def _validate(db, project, p, *, lock=False):
    _require_current_memory(db, project)
    chapters = _chapters(db, project, p, lock=lock)
    if project.memory_epoch != p["epoch"] or project.notebook_version != p["notebook"]:
        raise WritingConflict("设定或已确认章节有变化，请重新核对后继续。")
    if p["anchor_id"] and not (p["request"]["reuse_blank"] and p["pages"]):
        anchor = chapters.get(p["anchor_id"])
        if not anchor or anchor.current_revision_id != p["anchor_revision"]:
            raise WritingConflict("起点章节已修改，请重新核对后继续。")
    for target in p.get("targets", [])[len(p["pages"]) : p["total"]]:
        c = chapters.get(target["chapter_id"])
        if (
            not c
            or c.status != "draft"
            or c.accepted_revision_id
            or c.current_revision_id != target["revision_id"]
            or c.chapter_number != target["number"]
            or c.title != target["title"]
        ):
            raise WritingConflict(
                f"第 {target['number']} 章原稿已变化。已保留修改，请重新核对再继续。"
            )
    for row in p["pages"]:
        c = chapters.get(row["chapter_id"])
        if not c or c.current_revision_id != row["revision_id"] or c.accepted_revision_id:
            raise WritingConflict(f"第 {row['number']} 章已变化，请重新核对。")
    return chapters


def _accepted_bundle(project, payload, row):
    return ReviewBundle(
        project_id=project.id,
        chapter_id=row["chapter_id"],
        draft_revision_id=row["revision_id"],
        status="accepted",
        resolved_at=utcnow(),
        base_memory_epoch=payload["epoch"],
        base_canon_version=project.canon_version,
        summary_candidate=row["summary"],
        audit_issues=row["issues"],
        structured_candidates={"continuity": row["changes"]},
    )


def confirm_detached_draft(db, project, revision):
    """An explicit per-chapter confirmation after stopping a session."""
    job_id = (revision.extra or {}).get("serial_id")
    job = db.get(Job, job_id) if job_id else None
    if not job or job.project_id != project.id or job.kind != "serial":
        raise WritingConflict("稿纸没有对应的连写任务。")
    if job.state != "cancelled":
        raise WritingConflict("请在连写任务中审阅并完成这批草稿。")
    row = next(
        (
            r
            for r in job.payload["pages"]
            if r["chapter_id"] == revision.chapter_id and r["revision_id"] == revision.id
        ),
        None,
    )
    if not row or any(
        is_blocker(issue) for issue in row["issues"] + job.payload.get("warnings", [])
    ):
        raise WritingConflict("此稿仍有未解决的连续性冲突，请修订正文后再完成本章。")
    bundle = _accepted_bundle(project, job.payload, row)
    db.add(bundle)
    return bundle


def _confirm(db, project, job, user):
    from .memory import create_memory_run, store_summary

    p = job.payload
    chapters = _validate(db, project, p, lock=True)
    if len(p["pages"]) != p["total"] or p.get("review_index") is not None:
        raise WritingConflict("请先完成本批核对。")
    if any(is_blocker(issue) for row in p["pages"] for issue in row["issues"]) or any(
        is_blocker(issue) for issue in p.get("warnings", [])
    ):
        raise WritingConflict("请先修正冲突并重新核对。")
    project.memory_epoch += 1
    now = utcnow()
    for row in p["pages"]:
        c = chapters[row["chapter_id"]]
        rev = db.get(ChapterRevision, c.current_revision_id)
        c.status, c.accepted_revision_id, c.confirmed_at = "confirmed", rev.id, now
        c.summary_status = "current" if user.auto_summary_enabled else "unprocessed"
        if rev.is_generated:
            db.add(_accepted_bundle(project, p, row))
        db.add(
            AuditLog(
                project_id=project.id,
                actor_user_id=user.id,
                action="chapter.confirmed",
                entity_type="chapter",
                entity_id=c.id,
                after_json={"serial_id": job.id},
            )
        )
    project.current_chapter_id = p["pages"][-1]["chapter_id"]
    db.flush()
    if user.auto_summary_enabled:
        for row in p["pages"]:
            c = chapters[row["chapter_id"]]
            store_summary(
                db,
                project=project,
                chapter=c,
                source_revision=db.get(ChapterRevision, c.current_revision_id),
                payload={"summary": row["summary"], "continuity": row["changes"]},
                expected_revision_id=c.current_revision_id,
            )
        db.flush()
        if user.default_provider_id:
            create_memory_run(db, project, scope="project", actor_user_id=user.id, commit=False)
    job.state = job.current_stage = "completed"


def control(db, project, job_id, cmd, user: User):
    project = lock_project(db, project.id)
    job = db.scalar(
        select(Job)
        .where(Job.id == job_id, Job.kind == "serial", Job.project_id == project.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if not job or job.state in ENDED or cmd.version != job.payload["version"]:
        raise WritingConflict("任务已经更新，请刷新进度。")
    p = dict(job.payload)
    action = cmd.action
    if action == "pause" and job.state in {"queued", "running"}:
        job.state, job.current_stage = "paused", "paused"
    elif action == "finish" and p["pages"] and job.current_stage in {"paused", "failed"}:
        _validate(db, project, p, lock=True)
        if p.get("review_index") is not None:
            raise WritingConflict("请先完成重新核对。")
        p["total"] = len(p["pages"])
        p["plan"] = p["plan"][: p["total"]]
        if p["total"] > 1:
            # Run the final cross-chapter audit on the shortened manuscript.
            p["review_index"] = p["total"] - 1
            job.state, job.current_stage = "queued", "queued"
        else:
            job.state, job.current_stage = "awaiting_review", "review"
    elif action == "stop":
        job.state, job.current_stage = "cancelled", "stopped"
    elif action == "accept" and job.current_stage == "review" and p["pages"]:
        _confirm(db, project, job, user)
    elif action in {"start", "resume", "retry", "recheck"} and job.state in {
        "paused",
        "failed",
        "awaiting_review",
    }:
        if action == "start":
            if job.current_stage != "plan" or len(cmd.plan) != p["total"]:
                raise WritingConflict("请核对章纲和章节数量。")
            p["plan"] = [row.model_dump() for row in cmd.plan]
            p["approved"] = True
        if cmd.directive or (action in {"resume", "retry"} and "directive" in cmd.model_fields_set):
            p["directive"] = cmd.directive
        if action == "recheck":
            p["pages"] = [dict(r) for r in p["pages"]]
            chapters = _chapters(db, project, p, lock=True)
            if p["anchor_id"] and not (p["request"]["reuse_blank"] and p["pages"]):
                anchor = chapters.get(p["anchor_id"])
                if not anchor or (
                    p["request"]["reuse_blank"]
                    and anchor.current_revision_id != p["anchor_revision"]
                ):
                    raise WritingConflict("起点稿纸已变化，请保留草稿并重新开始。")
                p["anchor_revision"] = anchor.current_revision_id
            if p.get("targets"):
                p["targets"] = [dict(r) for r in p["targets"]]
                for target in p["targets"][len(p["pages"]) : p["total"]]:
                    c = chapters.get(target["chapter_id"])
                    rev = (
                        db.get(ChapterRevision, c.current_revision_id)
                        if c and c.current_revision_id
                        else None
                    )
                    if (
                        not c
                        or c.chapter_number != target["number"]
                        or c.status != "draft"
                        or c.accepted_revision_id
                        or not rev
                        or rev.is_generated
                        or not rev.content.strip()
                    ):
                        raise WritingConflict(
                            "原稿已移除、已确认或没有可用正文，请结束任务并重新规划。"
                        )
                    if c.title != target["title"]:
                        p["plan"] = [dict(r) for r in p["plan"]]
                        p["plan"][c.chapter_number - p["first"]]["title"] = c.title.removeprefix(
                            f"第{c.chapter_number}章 · "
                        )
                    target.update(revision_id=rev.id, title=c.title)
            for row in p["pages"]:
                c = chapters.get(row["chapter_id"])
                if not c or not c.current_revision_id or c.accepted_revision_id:
                    raise WritingConflict("章节已确认或移除，请结束任务并保留草稿。")
                row["revision_id"] = c.current_revision_id
                row["title"] = c.title.removeprefix(f"第{c.chapter_number}章 · ")
            p["epoch"], p["notebook"] = project.memory_epoch, project.notebook_version
            if p["pages"]:
                p["review_index"] = 0
            p.pop("warnings", None)
        elif action != "start":
            if job.current_stage in {"plan", "review", "blocked"}:
                raise WritingConflict("请先核对当前步骤。")
        job.state, job.current_stage = "queued", "queued"
        job.attempts = 0
    else:
        raise WritingConflict("当前进度不支持此操作。")
    job.last_error = job.lease_owner = job.lease_expires_at = None
    job.payload = {**p, "version": p["version"] + 1}
    db.commit()
    return job


def _context(db, project, p, i, profile):
    # Only this task can see these temporary chapters, and only ones before i.
    number = p["first"] + i
    target = Chapter(project_id=project.id, chapter_number=number, sort_order=10**9)
    limit = int(profile.context_length or 32768)
    book = project.notebook or {}
    pov = book.get("viewpoints", {}).get(str(number))
    prior = p["pages"][:i]
    history = chapter_changes(db, project.id, p["first"] - 1)
    notes = []
    if p["anchor_id"] and not p["request"]["reuse_blank"]:
        anchor = db.get(Chapter, p["anchor_id"])
        if anchor.current_revision_id and anchor.current_revision_id != anchor.accepted_revision_id:
            notes.append(
                "起点未确认草稿结尾："
                + db.get(ChapterRevision, anchor.current_revision_id).content[-1800:]
            )
    changes = []
    for row in prior:
        changes.extend({**r, "number": row["number"]} for r in row["changes"])
        notes.append(f"第{row['number']}章：{row['summary']}")
    history += changes
    notes.extend(describe(r) for r in visible_changes(latest(changes), pov))
    if prior:
        text = db.get(ChapterRevision, prior[-1]["revision_id"]).content
        notes.append("上章结尾：" + text[-1800:])
    temp = "\n".join(notes)
    source = ""
    if p.get("targets"):
        ref = p["targets"][i]
        original = db.get(ChapterRevision, ref["revision_id"])
        if not original or original.chapter_id != ref["chapter_id"]:
            raise WritingConflict("无法读取这一章的原稿，请重新核对。")
        source = "\n【本章待改原稿，非已确认事实】\n" + original.content
    ctx = build_context(
        db,
        project,
        target,
        query=p["instruction"] + (" " + p["plan"][i]["beat"] if p.get("approved") else ""),
        budget=max(512, limit - token_estimate(temp + source) - 2048),
    )
    if temp:
        ctx["text"] += "\n【本任务尚未确认的前文，最新状态优先】\n" + temp
    ctx["text"] += source
    if token_estimate(ctx["text"]) >= limit - 512:
        raise WritingConflict("该模型上下文不足，请缩短资料或提高模型上下文长度。")
    return ctx, history


def _plan(provider, context, p):
    prompt = (
        f"从第{p['first']}章开始，连续规划{p['total']}章。每章一个标题 title 和一个具体情节 beat。"
        f"每章约{p['target_words']}字。不要在标题中写章号，不输出正文。"
        "每章独立交给执笔者，在各章 beat 中写清视角、文风、须遵守的限制与当章才可揭晓的信息。"
        "尊重每章的作者安排，不提前泄密。作者要求：" + p["instruction"]
    )
    payload, _ = _provider_structured(
        provider, _messages("你是长篇小说的分章策划。", context, prompt), PLAN, role="planner"
    )
    rows = payload.get("chapters")
    if (
        not isinstance(rows, list)
        or len(rows) != p["total"]
        or not all(
            isinstance(r, dict)
            and all(isinstance(r.get(k), str) and r[k].strip() for k in ("title", "beat"))
            for r in rows
        )
    ):
        raise WritingConflict("模型返回的章纲不完整，可重试规划。")
    return [{"title": r["title"].strip()[:80], "beat": r["beat"].strip()[:800]} for r in rows]


def _inspect(provider, context, history, content, checkpoint):
    checkpoint("extracting")
    result, _ = _provider_structured(
        provider,
        _messages(
            "提取本章摘要与变化。" + EXTRACT,
            context,
            "只从下列本章正文中提取，不超过20条，摘要300字以内。\n" + content,
        ),
        RECORD,
        role="extractor",
    )
    changes = observations(result.get("continuity"), content)
    summary = str(result.get("summary") or "").strip()[:600]
    if not summary:
        raise WritingConflict("本章摘要为空，未推进后续章节。")
    checkpoint("auditing")
    review, _ = _provider_structured(
        provider,
        _messages(
            "你是小说连续性编辑。" + CHECK,
            context,
            "审查本章正文，返回 issues 列表，包含 severity、message、suggestion。\n" + content,
        ),
        AUDIT_SCHEMA,
        role="auditor",
    )
    issues = _normalize_issues(review.get("issues", [])) + conflicts(history, changes)
    return dict(summary=summary, changes=changes, issues=issues)


def execute_pass(db: Session, job_id: str):
    """Fence every result with a lease. Pausing invalidates even an in-flight response."""
    token = str(uuid4())
    claimed = db.execute(
        update(Job)
        .where(Job.id == job_id, Job.kind == "serial", Job.state == "queued")
        .values(state="running", lease_owner=token, lease_expires_at=utcnow() + LEASE)
    )
    if claimed.rowcount != 1:
        db.rollback()
        return
    db.commit()
    db.expire_all()
    job = db.get(Job, job_id)
    project_id = job.project_id
    p = dict(job.payload)

    def checkpoint(stage):
        db.commit()
        updated = db.execute(
            update(Job)
            .where(Job.id == job_id, Job.lease_owner == token, Job.state == "running")
            .values(current_stage=stage, lease_expires_at=utcnow() + LEASE)
        )
        db.commit()
        if updated.rowcount != 1:
            raise Interrupted

    try:
        project = db.get(Project, project_id)
        _validate(db, project, p)
        profile = _provider_profile_for_run(
            db, project, SimpleNamespace(provider_snapshot=p["profile"])
        )
        provider = provider_for(profile)
        checking = p.get("review_index")
        i = checking if checking is not None else len(p["pages"])
        planning = not p.get("approved")
        if not planning and checking is None:
            if p.get("targets"):
                reuse = p["targets"][i]["chapter_id"]
            else:
                tail = last_page(db, project_id)
                reuse = i == 0 and p["request"]["reuse_blank"]
                if (tail.chapter_number if tail else 0) != p["first"] + i - (0 if reuse else 1):
                    raise WritingConflict(
                        "章节编号已被占用，已写稿纸已保留。请结束并从书末重新开始。"
                    )
        ctx, history = _context(db, project, p, i, profile)
        if planning:
            checkpoint("planning")
            arrangements = []
            for number in range(p["first"], p["first"] + p["total"]):
                # The planner may see the scheduled scenes, the drafter only its own.
                pov = (project.notebook or {}).get("viewpoints", {}).get(str(number))
                if pov:
                    arrangements.append(f"第{number}章视角：{pov}")
                for card in (project.notebook or {}).get("cards", []):
                    if card["kind"] == "scene" and card.get("chapter") == number:
                        arrangements.append(
                            f"第{number}章计划（未发生）：{card['title']} {card['body']}"
                        )
            if arrangements:
                ctx["text"] += "\n" + "\n".join(arrangements)
            p["plan"] = _plan(provider, ctx, p)
        else:
            step = p["plan"][i]
            number = p["first"] + i
            goal = (
                f"第{number}章《{step['title']}》：{step['beat']}。"
                f"仅写本章，约{p['target_words']}字。不要提前写后续情节。"
            )
            if p.get("targets"):
                goal = (
                    "作者整批要求：" + p["instruction"] + "\n"
                    "本次是逐章改稿。以本章待改原稿为底，保留原有情节、视角和人物关系，"
                    "将梗概展开成场景和对白，已有正文则按要求修订，避免复述上章或擅自续写下一章。"
                    "章号、标题、改写重点和字数以作者最后确认的本章计划为准。\n" + goal
                )
            if p.get("directive"):
                goal += "作者追加要求：" + p["directive"]
            if checking is not None:
                content = db.get(ChapterRevision, p["pages"][i]["revision_id"]).content
            else:
                checkpoint("drafting")
                response = _provider_complete(
                    provider,
                    _messages(
                        "你是小说作者。保持视角、文风与前文一致，只输出正文，不含标题、解释与提纲。",
                        ctx,
                        goal,
                    ),
                    role="drafter",
                )
                content = response.content.strip()
            if not content.strip():
                raise WritingConflict("本章没有正文，请检查模型或稿纸。")
            audit_ctx = {
                **ctx,
                "text": ctx["text"]
                + ("\n作者总要求：" + p["instruction"] if not p.get("targets") else "")
                + "\n本章要求："
                + goal,
            }
            record = _inspect(provider, audit_ctx, history, content, checkpoint)
            blockers = [r for r in record["issues"] if is_blocker(r)]
            if blockers and checking is None:
                checkpoint("revising")
                revised = _provider_complete(
                    provider,
                    _messages(
                        "只修正明确冲突，保留叙事与作者意图。只输出修订后的完整正文。",
                        audit_ctx,
                        "原稿：" + content + "\n问题：" + json.dumps(blockers, ensure_ascii=False),
                    ),
                    role="reviser",
                )
                if revised.content.strip():
                    content = revised.content.strip()
                    record = _inspect(provider, audit_ctx, history, content, checkpoint)
            if checking is None:
                p["pages"] = [*p["pages"], {**record, "number": number, "title": step["title"]}]
            else:
                p["pages"][i] = {**p["pages"][i], **record}
            if i + 1 == p["total"] and p["total"] > 1:
                checkpoint("auditing")
                overview = "\n".join(
                    f"第{r['number']}章 {r['summary']}\n"
                    + "\n".join(
                        describe({**change, "number": r["number"]}) for change in r["changes"]
                    )
                    for r in p["pages"]
                )
                result, _ = _provider_structured(
                    provider,
                    _messages(
                        "通读本批次摘要，检查跨章矛盾、遗漏和提前揭密。" + CHECK,
                        {},
                        p["instruction"] + "\n" + overview,
                    ),
                    AUDIT_SCHEMA,
                    role="auditor",
                )
                p["warnings"] = _normalize_issues(result.get("issues", []))
        db.rollback()
        project = lock_project(db, project_id)
        job = db.scalar(
            select(Job)
            .where(Job.id == job_id, Job.lease_owner == token)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if not job:
            raise Interrupted
        original = job.payload
        chapters = _validate(db, project, original, lock=True)
        if planning:
            job.state, job.current_stage = "paused", "plan"
        else:
            if checking is None:
                if reuse:
                    chapter = chapters[reuse]
                    if chapter.accepted_revision_id or chapter.status != "draft":
                        raise WritingConflict("起点稿纸已变化。")
                    chapter.title = f"第{number}章 · {step['title']}"
                else:
                    chapter = append_page(db, project, number, step["title"])
                previous = (
                    db.get(ChapterRevision, chapter.current_revision_id)
                    if chapter.current_revision_id
                    else None
                )
                revision = ChapterRevision(
                    chapter_id=chapter.id,
                    revision_number=previous.revision_number + 1 if previous else 1,
                    content=content,
                    content_hash=ChapterRevision.hash_content(content),
                    source_type="agent_serial",
                    is_generated=True,
                    model_name=response.model,
                    parent_revision_id=chapter.current_revision_id,
                    extra={"serial_id": job.id},
                )
                db.add(revision)
                db.flush()
                chapter.current_revision_id = revision.id
                project.updated_at = utcnow()
                p["pages"][i].update(chapter_id=chapter.id, revision_id=revision.id)
            if checking is not None:
                if i + 1 < len(p["pages"]):
                    p["review_index"] = i + 1
                else:
                    p.pop("review_index", None)
            if any(is_blocker(r) for r in record["issues"] + p.get("warnings", [])):
                job.state, job.current_stage = "paused", "blocked"
            elif i + 1 == p["total"]:
                job.state, job.current_stage = "awaiting_review", "review"
            else:
                job.state, job.current_stage = "queued", "queued"
        job.payload = {**p, "version": p["version"] + 1}
        job.lease_owner = job.lease_expires_at = None
        job.attempts = 0
        db.commit()
    except Interrupted:
        db.rollback()
    except Exception as exc:
        db.rollback()
        if not isinstance(exc, (WritingConflict, ProviderError)):
            import logging

            logging.getLogger(__name__).exception("Serial drafting pass failed for %s", job_id)
        message = (
            str(exc)
            if isinstance(exc, (WritingConflict, ProviderError))
            else "本章未完成，请重试。"
        )
        db.execute(
            update(Job)
            .where(Job.id == job_id, Job.lease_owner == token)
            .values(
                state="failed",
                current_stage="failed",
                last_error=message[:400],
                lease_owner=None,
                lease_expires_at=None,
            )
        )
        db.commit()
