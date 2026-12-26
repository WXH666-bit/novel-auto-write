import { useState } from "react";
import { BookOpen, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Background, Controls, MarkerType, Position, ReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { CanonItem, StoryMap } from "./types";
import { card, cardNames, liveCards, type Card, type Desk, type Kind } from "./desk";
import { CardTile, PageTitle } from "./Planning";

function Changes({ d, rows }: { d: Desk; rows: Card[] }) {
  return (
    <div className="trace-changes">
      {rows.map((c) => {
        const ch = d.chapters.find((ch) => ch.number === c.chapter);
        return (
          <article key={c.id}>
            <div className="desk-line">
              <small>
                {c.chapter ? "第 " + c.chapter + " 章" : "全书"} · {cardNames[c.kind]}　{c.subject}
                {c.other && " → " + c.other}
              </small>
              <button onClick={() => d.setEdit(c)}>编辑</button>
            </div>
            <h4>{c.title}</h4>
            <p>{c.body}</p>
            {ch && (
              <button className="excerpt-link" onClick={() => d.inspect(ch, c.quote)}>
                {c.quote || ch.title} ↗
              </button>
            )}
          </article>
        );
      })}
    </div>
  );
}

function Relations({ d, at }: { d: Desk; at: number }) {
  const [selected, setSelected] = useState("");
  const rows = d.book.cards.filter((c) => c.kind === "relation" && c.chapter <= at);
  const valid = liveCards(rows, at);
  const names = [...new Set(valid.flatMap((c) => [c.subject, c.other]))];
  const nodes = names.map((label, i) => ({
    id: label,
    position: { x: (i % 2) * 335, y: Math.floor(i / 2) * 100 + (i % 2) * 20 },
    data: { label },
    sourcePosition: Position.Right,
    targetPosition: Position.Left,
  }));
  const edges = valid.map((c) => ({
    id: c.id,
    source: c.subject,
    target: c.other,
    label: c.body.slice(0, 13) || c.title,
    type: "smoothstep",
    markerEnd: { type: MarkerType.ArrowClosed },
    selected: c.id === selected,
  }));
  const active = valid.find((c) => c.id === selected);
  const highlights = active
    ? rows.filter((c) => c.subject === active.subject && c.other === active.other)
    : rows;
  return (
    <>
      <div className="desk-line">
        <h3>关系沿革</h3>
        <button
          className="ink-primary"
          onClick={() => d.setEdit(card("relation", { chapter: at, title: "人物关系" }))}
        >
          <Plus size={15} />
          记录变化
        </button>
      </div>
      {nodes.length ? (
        <div className="story-snapshot">
          <ReactFlow
            key={at}
            nodes={nodes}
            edges={edges}
            nodesConnectable={false}
            nodesDraggable={false}
            fitView
            onEdgeClick={(_, edge) => setSelected(edge.id)}
            onPaneClick={() => setSelected("")}
            minZoom={0.2}
            maxZoom={1.6}
          >
            <Background color="var(--line)" gap={20} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </div>
      ) : (
        <p className="desk-soft">本章还没有关系记录。为同一对人物使用相同的关系标题，可按章追踪变化。</p>
      )}
      {active && (
        <div className="desk-line">
          <h4>
            {active.subject} → {active.other}
          </h4>
          <button
            onClick={() =>
              d.setEdit(
                card("relation", {
                  chapter: at,
                  subject: active.subject,
                  other: active.other,
                  title: active.title,
                }),
              )
            }
          >
            追加变化
          </button>
        </div>
      )}
      <Changes d={d} rows={[...highlights].sort((a, b) => b.chapter - a.chapter)} />
    </>
  );
}

const lenses: Kind[] = ["truth", "knows", "reader", "intent"];
export function Threads({ d, story }: { d: Desk; story: StoryMap }) {
  const [view, setView] = useState(0);
  const [at, pick] = useState(d.chapter?.number || 1);
  const { trace: filter, setTrace: filterBy } = d;
  const [name, who] = useState("");
  const max = Math.max(1, ...d.chapters.map((c) => c.number), ...d.book.cards.map((c) => c.chapter));
  const from = Math.max(1, Math.min(max - 5, at - 2));
  const cols = Array.from({ length: Math.min(6, max) }, (_, i) => i + from);
  const all = d.book.cards.filter((c) => lenses.includes(c.kind));
  const facts = all.filter(
    (c) =>
      !filter ||
      [c.title, c.body, c.subject, c.quote].some((s) => s && (s.includes(filter) || filter.includes(s))),
  );
  const people = [...new Set(facts.filter((c) => c.kind === "knows").map((c) => c.subject))];
  const rows = facts.filter((c) => !name || c.kind !== "knows" || c.subject === name);
  const current = d.chapters.find((c) => c.number === at);
  return (
    <div className="folio-page">
      <PageTitle label={d.project.title} title="故事脉络">
        <div className="desk-tabs">
          {["谁知道什么", "关系沿革", "时间线"].map((v, i) => (
            <button aria-pressed={view === i} key={v} onClick={() => setView(i)}>
              {v}
            </button>
          ))}
        </div>
      </PageTitle>
      <div className="trace-slider">
        <button aria-label="上一章" disabled={at === 1} onClick={() => pick(at - 1)}>
          <ChevronLeft size={15} />
        </button>
        <strong>第 {at} 章</strong>
        <input
          aria-label="故事时间"
          type="range"
          min={1}
          max={max}
          value={at}
          onChange={(e) => pick(+e.target.value)}
        />
        <button aria-label="下一章" disabled={at >= max} onClick={() => pick(at + 1)}>
          <ChevronRight size={15} />
        </button>
        {current && (
          <button onClick={() => d.goto(current)}>
            <BookOpen size={14} />
            原文
          </button>
        )}
      </div>
      {view === 0 ? (
        <>
          <div className="desk-actions">
            <input
              className="desk-field"
              placeholder="追踪一条线索"
              aria-label="追踪线索"
              value={filter}
              onChange={(e) => filterBy(e.target.value)}
            />
            {filter && <button onClick={() => filterBy("")}>清除</button>}
            <select aria-label="视角人物" value={name} onChange={(e) => who(e.target.value)}>
              <option value="">所有人物</option>
              {people.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </div>
          <div
            className="trace-grid"
            style={{
              gridTemplateColumns: "minmax(72px,auto) repeat(" + cols.length + ",minmax(52px,1fr))",
            }}
          >
            <div />
            {cols.map((n) => (
              <button key={n} aria-pressed={at === n} className="trace-num" onClick={() => pick(n)}>
                {n} 章
              </button>
            ))}
            {lenses.map((kind, i) => (
              <div key={kind} className={"trace-row trace-" + i}>
                <button
                  className="trace-kind"
                  onClick={() =>
                    d.setEdit(
                      card(kind, { chapter: at, subject: kind === "knows" ? name : "", title: filter }),
                    )
                  }
                >
                  {cardNames[kind]}
                  <Plus size={12} />
                </button>
                {cols.map((n) => {
                  const points = rows.filter((c) => c.kind === kind && c.chapter === n);
                  const caption = points.map((c) => c.title).join("、");
                  return (
                    <button
                      key={n}
                      aria-pressed={n === at}
                      className={"trace-cell" + (points.length ? " has-point" : "")}
                      title={caption}
                      aria-label={"第" + n + "章" + cardNames[kind] + caption}
                      onClick={() => pick(n)}
                    >
                      <i />
                      <span>{caption}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="desk-line">
            <h3>{current?.title || "第 " + at + " 章"}</h3>
            <button
              className="ink-primary"
              onClick={() => d.setEdit(card("truth", { chapter: at, title: filter }))}
            >
              <Plus size={14} />
              记录线索
            </button>
          </div>
          <Changes d={d} rows={liveCards(rows, at).reverse()} />
          {!rows.length && (
            <p className="desk-soft">用「＋」分别记录发生了什么、谁在何时知情，或作者刻意保留的误导。</p>
          )}
        </>
      ) : view === 1 ? (
        <Relations d={d} at={at} />
      ) : (
        <>
          <div className="desk-line">
            <h3>事件与伏笔</h3>
            <button onClick={() => d.setMode("planning")}>打开编排</button>
          </div>
          <Changes
            d={d}
            rows={d.book.cards
              .filter((c) => c.chapter <= at && ["truth", "scene", "world"].includes(c.kind))
              .sort((a, b) => a.chapter - b.chapter)}
          />
          {story.timeline
            ?.filter(
              (t) => (t.chapter_number || d.chapters.find((c) => c.id === t.chapter_id)?.number || 0) <= at,
            )
            .map((t) => (
              <article className="timeline-note" key={t.id}>
                <small>{t.date_label}</small>
                <h4>{t.title}</h4>
                <p>{t.description}</p>
              </article>
            ))}
          {story.threads?.map((t) => (
            <div className="timeline-note" key={t.id}>
              <h4>{t.title}</h4>
              <p>{t.next_beat}</p>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
export function World({ d, canon }: { d: Desk; canon: CanonItem[] }) {
  const [find, search] = useState("");
  const values = d.book.cards.filter(
    (c) =>
      ["world", "truth", "relation", "knows", "reader", "intent"].includes(c.kind) &&
      [c.title, c.body, c.subject, c.track].some((s) => s.includes(find)),
  );
  return (
    <div className="folio-page">
      <PageTitle label={d.project.title} title="世界设定">
        <button className="ink-primary" onClick={() => d.setEdit(card("world"))}>
          <Plus size={14} />
          新增设定
        </button>
      </PageTitle>
      <input
        className="desk-field"
        value={find}
        onChange={(e) => search(e.target.value)}
        placeholder="搜索地点、物件、势力或规则"
        aria-label="搜索设定"
      />
      <div className="note-grid">
        {values.map((c) => (
          <CardTile c={c} d={d} key={c.id} />
        ))}
      </div>
      <h3>正典</h3>
      {canon.length === 0 && <p className="desk-soft">本书尚未确认正典条目。</p>}
      {canon
        .filter((c) => (c.subject + c.value).includes(find))
        .map((c) => {
          const ref = c.source_ref || c.source;
          const ch = d.chapters.find((row) => row.id === ref?.chapter_id);
          return (
            <section key={c.id} className="margin-note">
              <small>
                {c.status === "confirmed" ? "已确认" : c.status === "needs_review" ? "需复核" : "未生效"}
              </small>
              <h4>
                {c.subject} {c.predicate}
              </h4>
              <p>{c.value}</p>
              {ch && (
                <button className="excerpt-link" onClick={() => d.inspect(ch, ref?.quote)}>
                  {ch.title} ↗
                </button>
              )}
            </section>
          );
        })}
    </div>
  );
}
