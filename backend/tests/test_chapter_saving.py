"""Editor saves must preserve accepted prose and reject competing revisions."""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker

from backend.app import models
from backend.app.db import Base, create_engine_for_url, get_db
from backend.app.routers import chapters
from backend.app.security import get_current_user
from backend.tests.helpers import seed_tenant


@pytest.fixture
def editor(tmp_path, monkeypatch):
    engine = create_engine_for_url(f"sqlite:///{(tmp_path / 'saving.sqlite3').as_posix()}")
    Base.metadata.create_all(engine)
    sessions = sessionmaker(engine, autoflush=False, expire_on_commit=False)
    with sessions() as db:
        user, _ = seed_tenant(db, with_provider=False)
        user.auto_summary_enabled = False
        project = models.Project(owner_id=user.id, title="保存测试")
        db.add(project)
        db.commit()
        project_id = project.id
    application = FastAPI()
    application.include_router(chapters.router)

    def database():
        with sessions() as db:
            yield db

    application.dependency_overrides[get_db] = database
    application.dependency_overrides[get_current_user] = lambda: user
    monkeypatch.setattr(chapters, "rebuild_search_index", lambda **kwargs: None)
    with TestClient(application) as client:
        yield client, sessions, project_id
    engine.dispose()


def create_chapter(editor, *, content="原稿", confirmed=True):
    client, _, project_id = editor
    response = client.post(f"/api/projects/{project_id}/chapters", json={"content": content})
    assert response.status_code == 201, response.text
    chapter = response.json()
    if confirmed:
        response = client.post(f"/api/chapters/{chapter['id']}/confirm")
        assert response.status_code == 200, response.text
        chapter = response.json()
    return chapter


def test_identical_save_keeps_confirmation_and_memory(editor):
    client, sessions, project_id = editor
    chapter = create_chapter(editor)
    with sessions() as db:
        epoch = db.get(models.Project, project_id).memory_epoch
    response = client.patch(
        f"/api/chapters/{chapter['id']}",
        json={
            "content": "原稿",
            "status": "review",
            "expected_revision_id": chapter["current_revision_id"],
        },
    )
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "confirmed"
    assert response.json()["current_revision_id"] == chapter["current_revision_id"]
    with sessions() as db:
        project = db.get(models.Project, project_id)
        assert project.memory_epoch == epoch
        assert not project.needs_rebuild
        assert len(db.scalars(select(models.ChapterRevision)).all()) == 1


def test_stale_editor_cannot_overwrite_or_complete_new_revision(editor):
    client, sessions, project_id = editor
    chapter = create_chapter(editor)
    path = f"/api/chapters/{chapter['id']}"
    first = client.patch(
        path,
        json={
            "content": "新稿",
            "expected_revision_id": chapter["current_revision_id"],
        },
    )
    assert first.status_code == 200, first.text
    with sessions() as db:
        epoch = db.get(models.Project, project_id).memory_epoch
    for method, url, payload in [
        ("PATCH", path, {"content": "旧页面的稿子"}),
        ("POST", f"{path}/complete", {"analyze": False}),
    ]:
        response = client.request(
            method,
            url,
            json={
                **payload,
                "expected_revision_id": chapter["current_revision_id"],
            },
        )
        assert response.status_code == 409, response.text
        assert response.json()["detail"]["code"] == "revision_conflict"
    assert client.get(path).json()["current_revision_id"] == first.json()["current_revision_id"]
    with sessions() as db:
        assert db.get(models.Project, project_id).memory_epoch == epoch
        assert len(db.scalars(select(models.ChapterRevision)).all()) == 2


def test_explicit_null_version_protects_first_save(editor):
    client, _, project_id = editor
    chapter = client.post(f"/api/projects/{project_id}/chapters", json={}).json()
    path = f"/api/chapters/{chapter['id']}"
    first = client.patch(path, json={"content": "第一份稿子", "expected_revision_id": None})
    assert first.status_code == 200, first.text
    second = client.patch(path, json={"content": "旧空白页面", "expected_revision_id": None})
    assert second.status_code == 409


def test_delayed_identical_save_does_not_undo_completion(editor):
    client, _, _ = editor
    chapter = create_chapter(editor, confirmed=False)
    path = f"/api/chapters/{chapter['id']}"
    saved = client.patch(path, json={"content": "完成的稿子"}).json()
    completed = client.post(
        f"{path}/complete",
        json={
            "expected_revision_id": saved["current_revision_id"],
            "analyze": False,
        },
    )
    assert completed.status_code == 200, completed.text
    late = client.patch(
        path,
        json={
            "content": "完成的稿子",
            "status": "review",
            "expected_revision_id": saved["current_revision_id"],
        },
    )
    assert late.status_code == 200, late.text
    assert late.json()["status"] == "confirmed"
    assert late.json()["accepted_revision_id"] == saved["current_revision_id"]


@pytest.mark.parametrize(("moving_index", "destination"), [(0, 4), (2, 0)])
def test_reordering_invalidates_from_earliest_position(editor, moving_index, destination):
    client, sessions, project_id = editor
    rows = [create_chapter(editor, content=f"第{i}章正文") for i in range(3)]
    with sessions() as db:
        epoch = db.get(models.Project, project_id).memory_epoch
        for row in rows:
            db.add(
                models.StorySummary(
                    project_id=project_id,
                    chapter_id=row["id"],
                    scope="chapter",
                    status="current",
                    summary_text="旧摘要",
                )
            )
            db.add(
                models.CanonItem(
                    project_id=project_id,
                    key=row["id"],
                    source_chapter_id=row["id"],
                    status="confirmed",
                )
            )
            db.add(models.TimelineEvent(project_id=project_id, chapter_id=row["id"], title="事件"))
        db.add(
            models.ReviewBundle(project_id=project_id, chapter_id=rows[1]["id"], status="pending")
        )
        db.commit()
    moved = rows[moving_index]
    response = client.patch(f"/api/chapters/{moved['id']}", json={"sort_order": destination})
    assert response.status_code == 200, response.text
    assert response.json()["current_revision_id"] == moved["current_revision_id"]
    assert response.json()["status"] == "confirmed"
    with sessions() as db:
        project = db.get(models.Project, project_id)
        assert project.needs_rebuild
        assert project.memory_epoch == epoch + 1
        assert all(row.status == "stale" for row in db.scalars(select(models.StorySummary)))
        assert all(row.status == "needs_review" for row in db.scalars(select(models.CanonItem)))
        assert all(row.needs_review for row in db.scalars(select(models.TimelineEvent)))
        assert db.scalar(select(models.ReviewBundle)).status == "stale"


def test_simultaneous_saves_only_commit_one_revision(editor, monkeypatch):
    client, sessions, _ = editor
    chapter = create_chapter(editor, confirmed=False)
    barrier = Barrier(2)
    original = chapters._stale_chapter_reviews

    def synchronize(*args):
        barrier.wait(timeout=10)
        return original(*args)

    monkeypatch.setattr(chapters, "_stale_chapter_reviews", synchronize)

    def save(content):
        return client.patch(
            f"/api/chapters/{chapter['id']}",
            json={
                "content": content,
                "expected_revision_id": chapter["current_revision_id"],
            },
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(save, ["标签页 A", "标签页 B"]))
    assert sorted(response.status_code for response in results) == [200, 409]
    with sessions() as db:
        assert len(db.scalars(select(models.ChapterRevision)).all()) == 2
