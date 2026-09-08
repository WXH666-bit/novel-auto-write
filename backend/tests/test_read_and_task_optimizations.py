"""Bounded chapter reads, incremental indexes, and failed transaction recovery."""

import pytest
from sqlalchemy import event, select, text
from sqlalchemy.exc import IntegrityError

from backend.app import models
from backend.app.services.generation import _record_generation_failure
from backend.app.services.search import rebuild_search_index
from backend.tests.test_chapter_saving import create_chapter
from backend.tests.test_chapter_saving import editor as editor


def test_directory_does_not_load_prose_or_history(editor):
    client, sessions, project_id = editor
    rows = [create_chapter(editor, confirmed=False) for _ in range(10)]
    with sessions() as db:
        for row in rows:
            for number in range(2, 6):
                revision = models.ChapterRevision(
                    chapter_id=row["id"],
                    revision_number=number,
                    content="历史正文" * 1000,
                    content_hash="a" * 64,
                )
                db.add(revision)
        db.commit()
    engine = sessions.kw["bind"]
    queries = []
    loaded = []

    def count(_conn, _cursor, sql, *_args):
        if sql.lstrip().upper().startswith("SELECT"):
            queries.append(sql)

    def load(revision, _context):
        loaded.append(revision.id)

    event.listen(engine, "before_cursor_execute", count)
    event.listen(models.ChapterRevision, "load", load)
    try:
        response = client.get(f"/api/projects/{project_id}/chapters?include_content=false")
        assert response.status_code == 200, response.text
        assert len(response.json()) == 10
        assert len(queries) == 2
        assert not loaded
        assert all(
            row["current_revision"] is None and row["word_count"] == 2 for row in response.json()
        )
        queries.clear()
        response = client.get(f"/api/projects/{project_id}/chapters")
        assert response.status_code == 200
        assert len(queries) == 2
        assert len(loaded) == 10
        assert all(row["current_revision"]["content"] == "原稿" for row in response.json())
    finally:
        event.remove(engine, "before_cursor_execute", count)
        event.remove(models.ChapterRevision, "load", load)
    history = client.get(f"/api/chapters/{rows[0]['id']}/revisions?offset=2&limit=2")
    assert [row["revision_number"] for row in history.json()] == [3, 4]


def test_incremental_search_preserves_unrelated_rows_and_excludes_drafts(editor):
    _, sessions, project_id = editor
    first, second = [create_chapter(editor) for _ in range(2)]
    engine = sessions.kw["bind"]
    rebuild_search_index(engine=engine)
    with sessions() as db:
        owner_id = db.get(models.Project, project_id).owner_id
        before = db.execute(
            text("SELECT rowid, content FROM chapter_fts WHERE chapter_id=:id"),
            {"id": second["id"]},
        ).one()
        chapter = db.get(models.Chapter, first["id"])
        chapter.title = "更新标题"
        draft = models.ChapterRevision(
            chapter_id=chapter.id,
            revision_number=2,
            content="未经接受的草稿",
            content_hash="b" * 64,
        )
        db.add(draft)
        db.flush()
        chapter.current_revision_id = draft.id
        db.commit()
    statements = []

    def count(_conn, _cursor, sql, *_args):
        statements.append(sql)

    event.listen(engine, "before_cursor_execute", count)
    try:
        rebuild_search_index(
            engine=engine,
            project_id=project_id,
            owner_id=owner_id,
            chapter_ids=[first["id"]],
            canon_ids=[],
        )
    finally:
        event.remove(engine, "before_cursor_execute", count)
    assert not any("CREATE " in sql.upper() for sql in statements)
    assert sum(sql.startswith("INSERT INTO chapter_fts") for sql in statements) == 1
    with sessions() as db:
        after = db.execute(
            text("SELECT rowid, content FROM chapter_fts WHERE chapter_id=:id"),
            {"id": second["id"]},
        ).one()
        assert before == after
        indexed = db.execute(
            text("SELECT title, content FROM chapter_fts WHERE chapter_id=:id"), {"id": first["id"]}
        ).one()
        assert indexed == ("更新标题", "原稿")


def test_draft_autosave_does_not_touch_index(editor, monkeypatch):
    from backend.app.routers import chapters

    client, _, _ = editor
    chapter = create_chapter(editor, confirmed=False)
    calls = []
    monkeypatch.setattr(chapters, "rebuild_search_index", lambda **kwargs: calls.append(kwargs))
    response = client.patch(f"/api/chapters/{chapter['id']}", json={"content": "改稿"})
    assert response.status_code == 200
    assert calls == []


def test_failure_handler_rolls_back_failed_flush_before_updating_job(editor):
    _, sessions, project_id = editor
    chapter = create_chapter(editor, confirmed=False)
    with sessions() as db:
        run = models.GenerationRun(
            project_id=project_id,
            chapter_id=chapter["id"],
            stage="drafting",
            status="drafting",
            idempotency_key="failure",
        )
        db.add(run)
        db.flush()
        run_id = run.id
        job = models.Job(
            project_id=project_id, idempotency_key="failure", state="drafting", lease_owner="worker"
        )
        db.add(job)
        db.commit()
        db.add(
            models.Chapter(project_id=project_id, chapter_number=1, sort_order=1, title="冲突章节")
        )
        with pytest.raises(IntegrityError):
            db.flush()
        recovered = _record_generation_failure(
            db, run_id, "worker", state="failed", message="写入失败"
        )
        assert recovered.status == "failed"
        db.refresh(job)
        assert job.state == "failed"
        assert job.lease_owner is None
        assert db.scalar(select(models.Chapter)).status == "failed"


def test_failure_handler_does_not_resurrect_deleted_run_or_steal_lease(editor):
    _, sessions, project_id = editor
    with sessions() as db:
        assert (
            _record_generation_failure(db, "deleted", "worker", state="failed", message="失败")
            is None
        )
        run = models.GenerationRun(
            project_id=project_id, stage="drafting", status="drafting", idempotency_key="lease"
        )
        job = models.Job(
            project_id=project_id,
            idempotency_key="lease",
            state="drafting",
            lease_owner="new-worker",
        )
        db.add_all([run, job])
        db.commit()
        assert (
            _record_generation_failure(
                db, run.id, "old-worker", state="failed", message="失败"
            ).status
            == "drafting"
        )
        db.refresh(job)
        assert job.lease_owner == "new-worker"
