"""Chapter-scoped projections of author notes and revision-backed observations."""

from __future__ import annotations

import re
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import (
    CanonItem,
    Chapter,
    ChapterRevision,
    Project,
    StorySummary,
    StorySummaryRevision,
    TimelineEvent,
)

KINDS = {
    "state": "人物状态",
    "relation": "关系",
    "event": "事件",
    "item": "物品持有者",
    "knows": "人物获知",
    "belief": "人物相信",
    "secret": "有意隐瞒",
    "reader": "读者所知",
    "thread": "伏笔",
    "truth": "事实",
    "world": "世界规则",
    "intent": "作者安排",
}
MEMORY_SCHEMA = {
    "type": "array",
    "items": {
        "type": "object",
        "properties": {
            "kind": {"type": "string", "enum": list(KINDS)[:-1]},
            **{
                k: {"type": "string"}
                for k in ("subject", "field", "before", "value", "quote", "story_time", "cause")
            },
        },
        "required": ["kind", "subject", "field", "value", "quote"],
    },
}
EXTRACT = (
    " 在 continuity 数组中逐条记录本章实际发生的变化，按原文顺序。每条包括 kind、subject"
    "（人物实名或物品、伏笔名）、field（属性名或事件名）、before（明确的原状态，否则空）、"
    "value（新状态）、quote（逐字复制能证明此变化的连续原句，至多300字）、story_time（故事时间）、"
    "cause（触发事件）。kind 取 state 人物属性、relation 关系、event 事件、item 物品转交"
    "（subject 为物品名，field 为持有人，value 为人名）、knows 实际获知、belief 误信或猜测、"
    "secret 隐瞒、reader 读者获知、thread 伏笔（field 为进度，value 为埋设/推进/回收）、"
    "truth 客观事实、world 世界规则。未知、计划、比喻、假设不要当作事实。"
    "谎言、梦境、倒叙不能覆盖当前人物状态。没有变化返回空数组。"
)
CHECK = (
    " 对照前文核查时间地点、物品归属、人物能力和生死、关系动机、视角与知情边界、"
    "读者揭密进度、伏笔和重复桥段。区分谎言、误信、闪回、复活及刻意误导。"
    "给出可核对的原句。只有明确矛盾为 blocker，疑点为 warning，风格建议为 suggestion。"
)


def observations(rows: Any, content: str) -> list[dict[str, Any]]:
    """A model cannot choose a source revision or fabricate a quote offset."""
    found = []
    if not isinstance(rows, list):
        return found
    for raw in rows:
        if not isinstance(raw, dict):
            continue
        row = {
            k: v.strip()[:300]
            for k, v in raw.items()
            if isinstance(v, str) and k in MEMORY_SCHEMA["items"]["properties"]
        }
        if row.get("kind") not in KINDS or row["kind"] == "intent":
            continue
        if not all(row.get(k) for k in ("subject", "field", "value", "quote")):
            continue
        start = content.find(row["quote"])
        if start < 0:
            continue
        if row["kind"] == "item":
            row["field"] = "持有人"
        elif row["kind"] == "thread":
            row["field"] = "进度"
        row["start"] = start
        row["end"] = start + len(row["quote"])
        if row not in found:
            found.append(row)
    return sorted(found, key=lambda x: x["start"])


def key(row):
    return row["kind"], row["subject"], row["field"]


def latest(history):
    state = {}
    for row in history:
        if row["kind"] != "event":
            state[key(row)] = row
    return list(state.values())


def conflicts(history, updates):
    """Compare transitions, not values: legitimate changes need not be blocked."""
    state = {key(row): row for row in history}
    issues = []
    for row in updates:
        old = state.get(key(row))
        if (
            old
            and row.get("before")
            and row["before"] != old["value"]
            and row["kind"]
            in {
                "state",
                "item",
                "relation",
                "thread",
            }
        ):
            issues.append(
                {
                    "code": "continuity.transition",
                    "severity": "blocker" if row["kind"] == "item" else "warning",
                    "message": f"{row['subject']} · {row['field']}：前文为“{old['value']}”，本章从“{row['before']}”开始。",
                    "suggestion": "补足中间变化或核对前文。",
                    "source_refs": [old, row],
                }
            )
        state[key(row)] = row
    return issues


def ordinal(value):
    match = re.fullmatch(r"\s*第?\s*(\d+)\s*章?\s*", str(value or ""))
    return int(match[1]) if match else None


def canon_at(items, chapters, number):
    by_id = {item.id: item for item in items}

    def visible(item):
        origin = chapters.get(item.source_chapter_id)
        if item.source_chapter_id and (not origin or origin.chapter_number > number):
            return False
        if (
            origin
            and item.source_revision_id
            and item.source_revision_id != origin.accepted_revision_id
        ):
            return False
        return (ordinal(item.valid_from) or 0) <= number <= (ordinal(item.valid_to) or 10**9)

    for item in items:
        if not visible(item):
            continue
        if item.status in {"active", "confirmed", "已确认"}:
            yield item
        elif item.status == "superseded" and item.superseded_by_id in by_id:
            successor = by_id[item.superseded_by_id]
            source = chapters.get(successor.source_chapter_id)
            if (source and source.chapter_number > number) or (
                ordinal(successor.valid_from) or 0
            ) > number:
                yield item


def chapters_without_archive(db: Session, project_id: str) -> set[str]:
    """Older summaries lack the continuity field, even when their text is current."""
    rows = db.execute(
        select(Chapter.id, StorySummaryRevision.structured_json)
        .outerjoin(
            StorySummary,
            (StorySummary.chapter_id == Chapter.id)
            & (StorySummary.project_id == project_id)
            & (StorySummary.scope == "chapter"),
        )
        .outerjoin(
            StorySummaryRevision,
            (StorySummaryRevision.id == StorySummary.current_revision_id)
            & (StorySummaryRevision.source_revision_id == Chapter.accepted_revision_id),
        )
        .where(
            Chapter.project_id == project_id,
            Chapter.accepted_revision_id.is_not(None),
            Chapter.status.in_(("confirmed", "accepted", "published", "committed")),
        )
    )
    return {cid for cid, payload in rows if "continuity" not in (payload or {})}


def chapter_changes(
    db: Session, project_id: str, through: int, *, include_stale=False
) -> list[dict[str, Any]]:
    """Only read the confirmed revision. A replaced or stale summary cannot leak back."""
    result = []
    rows = db.execute(
        select(
            Chapter.id,
            Chapter.chapter_number,
            Chapter.accepted_revision_id,
            StorySummaryRevision.structured_json,
        )
        .join(StorySummary, StorySummary.chapter_id == Chapter.id)
        .join(StorySummaryRevision, StorySummaryRevision.id == StorySummary.current_revision_id)
        .where(
            Chapter.project_id == project_id,
            Chapter.chapter_number <= through,
            Chapter.accepted_revision_id == StorySummaryRevision.source_revision_id,
            StorySummary.project_id == project_id,
            StorySummary.status.in_(("current", "stale") if include_stale else ("current",)),
            StorySummaryRevision.story_summary_id == StorySummary.id,
            StorySummary.scope == "chapter",
        )
        .order_by(Chapter.chapter_number)
    )
    for cid, number, rev, payload in rows:
        for entry in (payload or {}).get("continuity", []):
            if (
                not isinstance(entry, dict)
                or entry.get("kind") not in KINDS
                or "start" not in entry
            ):
                continue
            result.append(
                {
                    **entry,
                    "number": number,
                    "chapter_id": cid,
                    "revision_id": rev,
                    "source": "正文提取",
                }
            )
    return result


def visible_changes(history, pov):
    return [
        row
        for row in history
        if not pov
        or row["kind"] not in {"knows", "belief", "secret", "reader"}
        or (row["kind"] != "reader" and row["subject"] == pov)
    ]


def describe(row):
    detail = " · ".join(filter(None, [row.get("story_time"), row.get("cause")]))
    return (
        f"第{row['number']}章 · {KINDS[row['kind']]}｜{row['subject']} · "
        f"{row['field']}：{row['value']}" + (f"（{detail}）" if detail else "")
    )


def archive(db: Session, project: Project, through: int | None) -> dict[str, Any]:
    chapters = {
        c.id: c
        for c in db.scalars(
            select(Chapter).where(Chapter.project_id == project.id).order_by(Chapter.chapter_number)
        )
    }
    maximum = max((c.chapter_number for c in chapters.values()), default=0)
    number = maximum if through is None else min(through, maximum)
    history = chapter_changes(db, project.id, number)
    for event in db.scalars(
        select(TimelineEvent)
        .where(
            TimelineEvent.project_id == project.id,
            TimelineEvent.status.in_(("confirmed", "current")),
            TimelineEvent.needs_review.is_(False),
        )
        .order_by(TimelineEvent.sequence)
    ):
        origin = chapters.get(event.chapter_id)
        if (
            not origin
            or origin.chapter_number > number
            or (
                event.source_revision_id and event.source_revision_id != origin.accepted_revision_id
            )
        ):
            continue
        history.append(
            dict(
                kind="event",
                subject=event.title,
                field="事件",
                value=event.description or event.title,
                story_time=event.story_time,
                number=origin.chapter_number,
                chapter_id=origin.id,
                source="时间线",
            )
        )
    for item in canon_at(
        db.scalars(select(CanonItem).where(CanonItem.project_id == project.id)).all(),
        chapters,
        number,
    ):
        origin = chapters.get(item.source_chapter_id)
        history.append(
            dict(
                kind="world" if item.is_hard else "truth",
                subject=item.key,
                field=item.category,
                value=item.value_text or str(item.value),
                quote=item.source_excerpt,
                revision_id=item.source_revision_id,
                number=origin.chapter_number if origin else ordinal(item.valid_from) or 0,
                chapter_id=item.source_chapter_id,
                source="正典",
            )
        )
    by_number = {c.chapter_number: c for c in chapters.values()}
    for card in (project.notebook or {}).get("cards", []):
        start = card.get("chapter") or 0
        if card["kind"] not in KINDS or not start <= number <= (card.get("until") or maximum):
            continue
        origin = by_number.get(start)
        history.append(
            dict(
                kind=card["kind"],
                number=start,
                source="作者标注",
                subject=card.get("subject") or card["title"],
                field=card.get("other") or card["title"],
                value=card["body"],
                quote=card.get("quote"),
                chapter_id=origin.id if origin else None,
            )
        )
    history.sort(key=lambda x: x["number"])
    # Link affected chapters to the actual subject/prop mentioned in their text.
    changed = [
        c
        for c in chapters.values()
        if c.accepted_revision_id
        and c.current_revision_id != c.accepted_revision_id
        and c.chapter_number <= number
    ]
    impacts = []
    if changed:
        previous = chapter_changes(db, project.id, number, include_stale=True)
        texts = dict(
            db.execute(
                select(ChapterRevision.id, ChapterRevision.content).where(
                    ChapterRevision.chapter_id.in_(chapters),
                    ChapterRevision.id.in_([c.current_revision_id for c in chapters.values()]),
                )
            ).all()
        )
        for chapter in changed:
            removed = [
                r
                for r in previous + history
                if r.get("chapter_id") == chapter.id
                and r.get("quote")
                and r["quote"] not in texts.get(chapter.current_revision_id, "")
            ]
            for later in chapters.values():
                if chapter.chapter_number < later.chapter_number <= number:
                    hits = sorted(
                        {
                            r["subject"]
                            for r in removed
                            if r["subject"] in texts.get(later.current_revision_id, "")
                        }
                    )
                    if hits:
                        impacts.append(
                            {
                                "from": chapter.chapter_number,
                                "chapter_id": later.id,
                                "number": later.chapter_number,
                                "subjects": hits,
                            }
                        )
    return {
        "through": number,
        "maximum": maximum,
        "unindexed": len(chapters_without_archive(db, project.id)) if through is None else 0,
        "history": history,
        "state": latest(history),
        "impacts": impacts,
        "issues": conflicts([], history),
    }
