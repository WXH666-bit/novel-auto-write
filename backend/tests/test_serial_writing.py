"""Exercise the same worker, revision and memory boundary as the studio."""

import re

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app import models as m
from backend.app.db import Base, create_engine_for_url
from backend.app.routers.writing import Command, NewTask
from backend.app.services import serial
from backend.app.services.context import build_context
from backend.app.services.continuity import archive, chapter_changes, conflicts, observations
from backend.app.services.memory import store_summary
from backend.app.services.providers import ProviderError, ProviderResponse
from backend.app.services.tasks import DurableTaskRunner
from backend.tests.helpers import FakeProvider, seed_tenant


class Writer(FakeProvider):
    def __init__(self):
        self.calls = []
        self.blocked = False

    async def structured(self, messages, schema, *, role="extractor", **kwargs):
        text = messages[-1]["content"]
        if role == "planner":
            n = int(re.search(r"连续规划(\d+)章", text)[1])
            return {"chapters": [dict(title=f"海雾{i}", beat=f"追踪{i}") for i in range(n)]}, None
        if role == "auditor":
            return {
                "issues": [{"severity": "blocker", "message": "钥匙冲突"}] if self.blocked else []
            }, None
        return {
            "summary": "雾中遇见林渡",
            "continuity": [
                dict(
                    kind="item",
                    subject="铜钥匙",
                    field="持有人",
                    value="林渡",
                    quote="林渡拾起铜钥匙。",
                ),
                dict(
                    kind="truth", subject="假的", field="假设", value="秘密", quote="不存在的文字"
                ),
            ],
        }, None

    async def complete(self, messages, *, role, **kwargs):
        self.calls.append(messages[-1]["content"])
        return ProviderResponse(
            content="雾气浓重，林渡拾起铜钥匙。", raw={}, model="test", usage={}
        )


@pytest.fixture()
def setup(tmp_path, monkeypatch):
    engine = create_engine_for_url(f"sqlite:///{(tmp_path / 'book.db').as_posix()}")
    Base.metadata.create_all(engine)
    with Session(engine, expire_on_commit=False, autoflush=False) as db:
        user, _ = seed_tenant(db)
        user.auto_summary_enabled = True
        project = m.Project(owner_id=user.id, name="雾海")
        db.add(project)
        db.commit()
        writer = Writer()
        monkeypatch.setattr(serial, "provider_for", lambda _: writer)
        yield db, user, project, writer
    engine.dispose()


def page(db, project, number, body):
    c = m.Chapter(
        project_id=project.id,
        chapter_number=number,
        sort_order=number,
        title=f"第{number}章",
        status="confirmed",
    )
    db.add(c)
    db.flush()
    rev = m.ChapterRevision(
        chapter_id=c.id,
        revision_number=1,
        content=body,
        content_hash=m.ChapterRevision.hash_content(body),
    )
    db.add(rev)
    db.flush()
    c.current_revision_id = c.accepted_revision_id = rev.id
    db.flush()
    return c, rev


def act(db, user, project, job, action, **kwargs):
    return serial.control(
        db, project, job.id, Command(action=action, version=job.payload["version"], **kwargs), user
    )


def run(db, job, stage):
    DurableTaskRunner._dispatch(db, job.id)
    db.refresh(job)
    assert job.current_stage == stage, job.last_error


def plan(db, user, project, count):
    request = NewTask(request_id="once", instruction="接着写", count=count)
    job = serial.begin(db, project, request)
    assert serial.begin(db, project, request).id == job.id
    run(db, job, "plan")
    assert len(job.payload["plan"]) == count
    return act(db, user, project, job, "start", plan=job.payload["plan"])


@pytest.mark.parametrize("n", [5, 10])
def test_temporary_memory_is_private_until_review(setup, n):
    db, user, project, writer = setup
    job = plan(db, user, project, n)
    run(db, job, "queued")
    act(db, user, project, job, "pause")
    run(db, job, "paused")
    assert len(writer.calls) == 1
    act(db, user, project, job, "resume", directive="不要提前揭晓")
    for i in range(1, n):
        run(db, job, "review" if i == n - 1 else "queued")
    assert "物品持有者" in writer.calls[1] and "不要提前揭晓" in writer.calls[1]
    assert "不存在的文字" not in writer.calls[-1]
    assert "追踪4" not in writer.calls[0]
    assert chapter_changes(db, project.id, 100) == []
    chapters = list(db.scalars(select(m.Chapter).order_by(m.Chapter.chapter_number)))
    assert len(chapters) == n and not any(c.accepted_revision_id for c in chapters)
    act(db, user, project, job, "accept")
    assert all(c.accepted_revision_id for c in chapters)
    assert len(chapter_changes(db, project.id, 100)) == n
    assert archive(db, project, 2)["state"][0]["number"] == 2
    with pytest.raises(serial.WritingConflict):
        act(db, user, project, job, "accept")


def test_no_provider_for_blank_pages_and_no_overwrite(setup):
    db, user, project, writer = setup
    page(db, project, 12, "保留")
    user.default_provider_id = None
    db.commit()
    task = NewTask(mode="paper", count=5, instruction="五张", after_number=12, request_id="paper")
    job = serial.begin(db, project, task)
    assert [r["number"] for r in job.payload["pages"]] == [13, 14, 15, 16, 17]
    assert not writer.calls
    with pytest.raises(serial.WritingConflict):
        serial.begin(db, project, task.model_copy(update={"request_id": "new"}))


def test_retry_pause_and_late_response(setup, monkeypatch):
    db, user, project, writer = setup
    job = plan(db, user, project, 2)
    original = writer.complete

    async def fail(*args, **kwargs):
        raise ProviderError("暂不可用", retryable=True)

    monkeypatch.setattr(writer, "complete", fail)
    run(db, job, "failed")
    act(db, user, project, job, "retry")

    async def interrupt(*args, **kwargs):
        with Session(db.get_bind(), expire_on_commit=False) as other:
            act(
                other,
                other.get(m.User, user.id),
                other.get(m.Project, project.id),
                other.get(m.Job, job.id),
                "pause",
            )
        return await original(*args, **kwargs)

    monkeypatch.setattr(writer, "complete", interrupt)
    run(db, job, "paused")
    assert not list(db.scalars(select(m.Chapter)))
    monkeypatch.setattr(writer, "complete", original)
    act(db, user, project, job, "resume")
    run(db, job, "queued")
    act(db, user, project, job, "pause")
    act(db, user, project, job, "finish")
    assert job.payload["total"] == 1


def test_edited_draft_requires_recheck_and_preserves_writer_text(setup):
    db, user, project, writer = setup
    job = plan(db, user, project, 2)
    run(db, job, "queued")
    run(db, job, "review")
    c = db.scalar(select(m.Chapter).where(m.Chapter.chapter_number == 1))
    rev = m.ChapterRevision(
        chapter_id=c.id, revision_number=2, content="作者的版本", content_hash="user"
    )
    db.add(rev)
    db.flush()
    c.current_revision_id = rev.id
    db.commit()
    with pytest.raises(serial.WritingConflict):
        act(db, user, project, job, "accept")
    act(db, user, project, job, "recheck")
    run(db, job, "queued")
    run(db, job, "review")
    assert not job.payload["pages"][0]["changes"]
    assert c.current_revision_id == rev.id and len(writer.calls) == 2


def test_blockers_stop_after_one_revision(setup):
    db, user, project, writer = setup
    writer.blocked = True
    job = plan(db, user, project, 2)
    run(db, job, "blocked")
    assert len(writer.calls) == 2
    assert len(job.payload["pages"]) == 1
    with pytest.raises(serial.WritingConflict):
        act(db, user, project, job, "accept")


def test_context_in_the_past_and_evidence(setup):
    db, _, project, _ = setup
    first, rev = page(db, project, 1, "他以为灯灭了。林渡拾起铜钥匙。")
    early, _ = page(db, project, 2, "老港口")
    late, _ = page(db, project, 102, "百章后才揭开的秘密")
    db.add(m.Character(project_id=project.id, name="林渡", appearance="未来的机械手"))
    project.notebook = {
        "viewpoints": {"2": "林渡"},
        "cards": [
            {"id": "one", "kind": "reader", "title": "隐藏", "body": "凶手是船长", "chapter": 1},
            {
                "id": "two",
                "kind": "knows",
                "title": "亲历",
                "body": "我去过码头",
                "subject": "林渡",
                "chapter": 1,
            },
        ],
    }
    db.add(
        m.CanonItem(
            project_id=project.id,
            key="左手",
            value_text="未来的机械手",
            source_chapter_id=late.id,
            status="confirmed",
        )
    )
    db.commit()
    store_summary(
        db,
        project=project,
        chapter=first,
        source_revision=rev,
        payload={
            "summary": "灯塔",
            "continuity": [
                dict(
                    kind="belief",
                    subject="林渡",
                    field="灯光",
                    value="熄灭",
                    quote="他以为灯灭了。",
                ),
                dict(
                    kind="item",
                    subject="铜钥匙",
                    field="持有者",
                    value="林渡",
                    quote="林渡拾起铜钥匙。",
                ),
            ],
        },
    )
    store_summary(
        db, project=project, chapter=None, source_revision=None, payload={"summary": "未来的机械手"}
    )
    db.commit()
    ctx = build_context(db, project, early, query="百章后才揭开的秘密", include_change_overlay=True)
    assert "人物相信" in ctx["text"] and "我去过码头" in ctx["text"]
    for secret in ["百章后才揭开的秘密", "未来的机械手", "凶手是船长"]:
        assert secret not in ctx["text"]
    assert "未来的机械手" in build_context(db, project)["text"]
    assert {r["kind"] for r in archive(db, project, 1)["state"]} == {
        "belief",
        "item",
        "reader",
        "knows",
    }
    assert observations([{"kind": "truth", "quote": "不存在"}], rev.content) == []
    item = chapter_changes(db, project.id, 1)[1]
    assert (
        conflicts([item], [{**item, "before": "船长", "value": "父亲"}])[0]["severity"] == "blocker"
    )
    assert not conflicts([item], [{**item, "before": "林渡", "value": "父亲"}])


def test_reuse_blank_and_keep_stopped_draft(setup):
    db, user, project, writer = setup
    from fastapi import HTTPException

    from backend.app.routers.chapters import confirm_chapter

    blank = serial.append_page(db, project, 1, "空白", paper=True)
    db.commit()
    req = NewTask(
        request_id="blank", instruction="续写", count=2, reuse_blank=blank.id, after_number=1
    )
    job = serial.begin(db, project, req)
    run(db, job, "plan")
    act(db, user, project, job, "start", plan=job.payload["plan"])
    run(db, job, "queued")
    assert job.payload["pages"][0]["chapter_id"] == blank.id
    assert len(list(db.scalars(select(m.Chapter)))) == 1
    with pytest.raises(HTTPException, match="连写任务"):
        confirm_chapter(blank.id, user, db)
    act(db, user, project, job, "stop")
    confirm_chapter(blank.id, user, db)
    db.refresh(blank)
    assert blank.accepted_revision_id and blank.accepted_revision_id == blank.current_revision_id
    assert db.scalar(select(m.ReviewBundle)).status == "accepted"


def test_serial_disabled_memory_and_duplicate_prevention(setup):
    db, user, project, writer = setup
    user.auto_summary_enabled = False
    db.commit()
    job = plan(db, user, project, 1)
    with pytest.raises(serial.WritingConflict):
        serial.begin(
            db, project, NewTask(request_id="dupe", instruction="新建", mode="paper", count=1)
        )
    run(db, job, "review")
    act(db, user, project, job, "accept")
    assert db.scalar(select(m.Chapter)).summary_status == "unprocessed"
    assert not db.scalar(select(m.StorySummary))
    assert not db.scalar(select(m.MemoryBuildRun))
    assert not archive(db, project, None)["history"]


def test_background_recheck_and_changes_to_previous_chapter(setup):
    db, user, project, writer = setup
    origin, rev = page(db, project, 1, "青铜钥匙在许平手上。")
    later, _ = page(db, project, 2, "许平拿出青铜钥匙。")
    page(db, project, 3, "风很大。")
    store_summary(
        db,
        project=project,
        chapter=origin,
        source_revision=rev,
        payload={
            "summary": "钥匙",
            "continuity": [
                dict(
                    kind="item", subject="青铜钥匙", field="持有人", value="许平", quote=rev.content
                )
            ],
        },
    )
    db.commit()
    assert archive(db, project, None)["unindexed"] == 2
    job = plan(db, user, project, 4)
    run(db, job, "queued")
    run(db, job, "queued")
    act(db, user, project, job, "pause")
    act(db, user, project, job, "finish")
    run(db, job, "review")
    assert len(writer.calls) == 2
    user_edit = m.ChapterRevision(
        chapter_id=origin.id, revision_number=2, content="许平收起书。", content_hash="a"
    )
    db.add(user_edit)
    db.flush()
    origin.current_revision_id = user_edit.id
    project.needs_rebuild = True
    db.scalar(select(m.StorySummary)).status = "stale"
    db.commit()
    assert archive(db, project, None)["impacts"] == [
        {"from": 1, "number": 2, "subjects": ["青铜钥匙"], "chapter_id": later.id}
    ]
    assert not archive(db, project, 1)["impacts"]
    with pytest.raises(serial.WritingConflict):
        act(db, user, project, job, "accept")


def test_backfill_is_opt_in_and_ignores_unaccepted_drafts(setup, monkeypatch):
    from backend.app.services import memory

    db, user, project, writer = setup
    legacy, rev = page(db, project, 8, "林渡拾起铜钥匙。")
    legacy.summary = "旧版摘要"
    legacy.summary_status = "current"
    serial.append_page(db, project, 9, "空", paper=True)
    db.commit()
    monkeypatch.setattr(memory, "provider_for", lambda *a, **kw: writer)
    before = memory.create_memory_run(db, project, scope="project")
    memory.execute_memory_run(db, before.run.id)
    assert archive(db, project, None)["unindexed"] == 1
    task = memory.create_memory_run(db, project, scope="project", include_legacy=True)
    assert task.created
    memory.execute_memory_run(db, task.run.id)
    assert archive(db, project, None)["unindexed"] == 0
    assert chapter_changes(db, project.id, 8)[0]["revision_id"] == rev.id
    assert not memory.create_memory_run(db, project, scope="project", include_legacy=True).created


def _draft(db, project, number, text):
    c, rev = page(db, project, number, text)
    c.status = "draft"
    c.accepted_revision_id = None
    db.commit()
    return c, rev


def _preview(db, project, c, instruction="改一下前五章，每一章2000字左右", **kwargs):
    from backend.app.services.manuscript import InspectRequest, inspect_manuscript

    req = InspectRequest(
        chapter_id=c.id, revision_id=c.current_revision_id, instruction=instruction, **kwargs
    )
    return inspect_manuscript(db, project, req)


def _adapt(plan, request_id="adapt", instruction="加强雾中的压迫感"):
    return NewTask(
        request_id=request_id,
        mode=plan["mode"],
        instruction=instruction,
        after_number=plan["first"] - 1,
        target_words=plan["target_words"],
        count=plan["last"] - plan["first"] + 1,
        source_plan={"sections": plan["sections"], "sources": plan["sources"]},
    )


def test_one_sheet_to_five_originals_and_sequential_revision(setup):
    db, user, project, writer = setup
    text = "\n\n".join(f"第{n}章 暗礁{n}\n\n片段{n}的特有线索。" for n in "一二三四五")
    c, rev = _draft(db, project, 1, text)
    result = _preview(db, project, c, first=1, last=5, target_words=2000)
    assert result["mode"] == "adapt" and result["sections"][-1]["title"] == "暗礁五"
    assert not writer.calls and not list(db.scalars(select(m.Job)))
    assert list(db.scalars(select(m.Chapter))) == [c]
    assert c.current_revision_id == rev.id
    request = _adapt(result)
    job = serial.begin(db, project, request)
    assert serial.begin(db, project, request).id == job.id
    chapters = list(db.scalars(select(m.Chapter).order_by(m.Chapter.chapter_number)))
    assert len(chapters) == 5 and chapters[0].id == c.id
    for chapter, n in zip(chapters, "一二三四五", strict=True):
        split = db.get(m.ChapterRevision, chapter.current_revision_id)
        assert split.content == f"片段{n}的特有线索。"
        assert not chapter.accepted_revision_id
    assert db.get(m.ChapterRevision, c.current_revision_id).parent_revision_id == rev.id
    assert rev.content == text
    run(db, job, "queued")
    assert "片段一的特有线索" in writer.calls[0] and "片段五" not in writer.calls[0]
    assert "加强雾中的压迫感" in writer.calls[0] and "2000字" in writer.calls[0]
    act(db, user, project, job, "pause")
    changed = m.ChapterRevision(
        chapter_id=chapters[1].id,
        revision_number=2,
        content="作者的临时修改",
        content_hash="modified",
    )
    db.add(changed)
    db.flush()
    chapters[1].current_revision_id = changed.id
    db.commit()
    act(db, user, project, job, "resume")
    run(db, job, "failed")
    assert len(writer.calls) == 1 and chapters[1].current_revision_id == changed.id
    act(db, user, project, job, "recheck")
    run(db, job, "queued")
    for i in range(1, 5):
        run(db, job, "review" if i == 4 else "queued")
    assert "作者的临时修改" in writer.calls[1]
    assert not archive(db, project, None)["history"]
    act(db, user, project, job, "accept")
    assert len(list(db.scalars(select(m.Chapter)))) == 5
    assert all(c.accepted_revision_id == c.current_revision_id for c in chapters)
    assert rev.content == text


def test_split_only_no_provider_and_no_side_effect_on_stale_plan(setup):
    from backend.app.services.manuscript import ManuscriptError

    db, user, project, writer = setup
    original = "卷首札记\n\n## 第一章 渡口\n\n原文甲\n\n## 第二章 灯台\n\n原文乙"
    c, rev = _draft(db, project, 1, original)
    user.default_provider_id = None
    db.commit()
    plan = _preview(db, project, c, "只拆分，保持原文")
    assert plan["mode"] == "split" and len(plan["sections"]) == 2
    c.title = "新标题"
    db.commit()
    with pytest.raises(ManuscriptError):
        serial.begin(db, project, _adapt(plan))
    db.rollback()
    assert not db.scalar(select(m.Job)) and c.current_revision_id == rev.id
    plan = _preview(db, project, c, "只拆分")
    job = serial.begin(db, project, _adapt(plan))
    assert job.state == "completed"
    pieces = [db.get(m.ChapterRevision, p["revision_id"]).content for p in job.payload["pages"]]
    assert "卷首札记" in pieces[0] and "原文甲" in pieces[0] and pieces[1] == "原文乙"
    assert not writer.calls


def test_planner_uses_real_paragraphs_and_rejects_invented_boundaries(setup, monkeypatch):
    from backend.app.services import manuscript

    db, user, project, writer = setup
    c, rev = _draft(
        db, project, 1, "第一段未命名的原文。\n\n第二段未命名的原文。\n第三段未命名的原文。"
    )
    proposed = [dict(line=0, title="船", beat="登船"), dict(line=2, title="雾", beat="入雾")]

    async def analyze(messages, schema, *, role, **kw):
        assert role == "planner" and "第二段未命名" in messages[-1]["content"]
        return dict(action="adapt", reason="分成两章", target_words=1500, sections=proposed), None

    monkeypatch.setattr(writer, "structured", analyze)
    monkeypatch.setattr(manuscript, "provider_for", lambda _: writer)
    plan = _preview(db, project, c, "写得有画面感", refine=True)
    assert plan["target_words"] == 1500 and "第三段" in plan["sections"][1]["sample"]
    proposed[1]["line"] = 77
    with pytest.raises(manuscript.ManuscriptError):
        _preview(db, project, c, "再分析", refine=True)
    assert not db.scalar(select(m.Job)) and c.current_revision_id == rev.id


def test_distinct_draft_sheets_and_confirmed_boundary(setup):
    from backend.app.services.manuscript import ManuscriptError

    db, user, project, writer = setup
    c, _ = _draft(db, project, 1, "海雾")
    second, _ = _draft(db, project, 2, "雷声")
    page(db, project, 3, "终点")
    db.commit()
    with pytest.raises(ManuscriptError):
        _preview(db, project, c, "润色前三章", first=1, last=3)
    db.rollback()
    plan = _preview(db, project, second, "改前两章", first=1, last=2)
    job = serial.begin(db, project, _adapt(plan))
    run(db, job, "queued")
    assert (
        "海雾" in writer.calls[0]
        and "雷声" not in writer.calls[0]
        and "终点" not in writer.calls[0]
    )
    run(db, job, "review")
    assert len(list(db.scalars(select(m.Chapter)))) == 3
    assert "雷声" in writer.calls[1]


def test_global_discussion_reads_only_selected_saved_draft(setup):
    from backend.app.services import assistant

    db, user, project, _ = setup
    profile = db.get(m.ProviderProfile, user.default_provider_id)
    c, rev = _draft(db, project, 1, "第一章 渡口\n原稿渡船\n第二章 入雾\n浅滩灯塔")
    _draft(db, project, 2, "未选择的后续草稿")
    chat = m.AgentConversation(
        project_id=project.id, created_by_user_id=user.id, title="讨论前文", purpose="global"
    )
    db.add(chat)
    db.flush()
    message = m.AgentMessage(
        project_id=project.id,
        conversation_id=chat.id,
        sequence=1,
        role="user",
        content="前两章的节奏该怎么改？",
        status="completed",
        target_json={"type": "project"},
        context_snapshot={"reference_chapter_id": c.id, "reference_revision_id": rev.id},
    )
    db.add(message)
    db.flush()
    run = m.AgentRun(
        project_id=project.id,
        conversation_id=chat.id,
        message_id=message.id,
        idempotency_key="draft-discussion",
        status="queued",
        stage="queued",
    )
    db.add(run)
    db.flush()
    messages, _ = assistant._provider_messages(db, chat, run, project, user, profile)
    assert "浅滩灯塔" in str(messages) and "未选择的后续草稿" not in str(messages)
    assert run.input_snapshot["server_context"]["sources"][-1]["kind"] == "draft_reference"
    assert "浅滩灯塔" not in build_context(db, project, None)["text"]
    message.context_snapshot = {"reference_chapter_id": c.id, "reference_revision_id": "old"}
    with pytest.raises(ProviderError, match="稿纸"):
        assistant._provider_messages(db, chat, run, project, user, profile)


def test_structural_request_keeps_intended_action_and_range(setup):
    db, _, project, _ = setup
    c, _ = _draft(db, project, 1, "第一章 岸\n水声\n第二章 风\n铃声\n第三章 雷\n雨声")
    assert _preview(db, project, c, "只拆分，不要扩写")["mode"] == "split"
    assert _preview(db, project, c, "分成三张独立稿纸")["mode"] == "split"
    plan = _preview(db, project, c, "先拆分，再扩写第2到3章，不要改剧情", first=2, last=3)
    assert plan["mode"] == "adapt"
    job = serial.begin(db, project, _adapt(plan))
    assert [s["number"] for s in job.payload["targets"]] == [2, 3]
    assert job.payload["anchor_id"] == c.id
    run(db, job, "queued")
    assert db.get(m.ChapterRevision, c.current_revision_id).content == "水声"
