import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Feather, GitBranch, GripHorizontal, ImagePlus, Loader2, Plus, Trash2, X } from "lucide-react";
import { studioImageUrl } from "./api";
import {
  card,
  cardNames,
  sceneImpact,
  trackNames,
  uploadImage,
  type Card,
  type Desk,
  type Kind,
} from "./desk";
import type { CharacterCard } from "./types";

export function PageTitle({
  label,
  title,
  children,
}: {
  label: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <header className="desk-line page-title">
      <div>
        <small>{label}</small>
        <h2>{title}</h2>
      </div>
      {children}
    </header>
  );
}
export function CardDialog({ d, characters }: { d: Desk; characters: CharacterCard[] }) {
  const [draft, set] = useState<Card>(d.edit!);
  const el = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const existing = d.book.cards.find((c) => c.id === draft.id);
  const [version, setVersion] = useState(d.book.version);
  const stale = d.book.version !== version;
  const [confirm, ask] = useState(false);
  const [removing, requestDelete] = useState(false);
  const patch = (v: Partial<Card>) => {
    set((old) => ({ ...old, ...v }));
    ask(false);
  };
  useEffect(() => {
    const node = el.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const scene = draft.kind === "scene";
  const relation = draft.kind === "relation";
  const impact =
    existing && scene && draft.chapter !== existing.chapter
      ? sceneImpact(d.book.cards, existing, draft.chapter)
      : [];
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft.title.trim()) return;
    if (impact.length && !confirm) {
      ask(true);
      return;
    }
    if (await d.storeCard({ ...draft, title: draft.title.trim(), body: draft.body.trim() }))
      d.setEdit(null);
  };
  const close = () => d.setEdit(null);
  const chapter = d.chapters.find((c) => c.number === draft.chapter);
  return (
    <dialog
      className="ink-dialog"
      ref={el}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-label={cardNames[draft.kind] + "卡片"}
    >
      <form onSubmit={save}>
        <header className="desk-line">
          <h2>
            {existing ? "编辑" : "新建"}
            {cardNames[draft.kind]}
          </h2>
          <button type="button" aria-label="关闭卡片" onClick={close}>
            <X size={18} />
          </button>
        </header>
        <div className="desk-form-grid">
          <label>
            类别
            <select
              value={draft.kind}
              onChange={(e) => patch({ kind: e.target.value as Kind, until: null })}
            >
              {(Object.keys(cardNames) as Kind[]).map((key) => (
                <option key={key} value={key}>
                  {cardNames[key]}
                </option>
              ))}
            </select>
          </label>
          <label>
            关联章节
            <input
              type="number"
              min="0"
              max="999999"
              value={draft.chapter || ""}
              placeholder="全书"
              onChange={(e) => patch({ chapter: +e.target.value })}
            />
          </label>
        </div>
        <label>
          标题
          <input
            autoFocus
            required
            maxLength={200}
            value={draft.title}
            onChange={(e) => patch({ title: e.target.value })}
            placeholder={relation ? "例如，师徒关系" : scene ? "场景名" : "给它起个名字"}
          />
        </label>
        {(scene || draft.kind === "world") && (
          <div className="desk-form-grid">
            <label>
              {scene ? "剧情线" : "设定类别"}
              <input
                list="desk-tracks"
                maxLength={80}
                value={draft.track}
                placeholder={scene ? "主线" : "地点、物品、势力…"}
                onChange={(e) => patch({ track: e.target.value })}
              />
            </label>
            <datalist id="desk-tracks">
              {(scene ? trackNames : ["人物", "地点", "物品", "势力", "世界规则"]).map((t) => (
                <option key={t}>{t}</option>
              ))}
            </datalist>
            {scene && (
              <label>
                阶段
                <select
                  value={draft.stage}
                  onChange={(e) => patch({ stage: e.target.value as Card["stage"] })}
                >
                  <option value="seed">埋设</option>
                  <option value="advance">推进</option>
                  <option value="payoff">回收</option>
                </select>
              </label>
            )}
          </div>
        )}
        <div className="desk-form-grid">
          <label>
            {relation ? "关系起点" : draft.kind === "knows" ? "知情人" : "关联人物"}
            <input
              list="desk-people"
              required={relation || draft.kind === "knows"}
              maxLength={120}
              value={draft.subject}
              onChange={(e) => patch({ subject: e.target.value })}
            />
          </label>
          <datalist id="desk-people">
            {characters.map((c) => (
              <option key={c.id}>{c.name}</option>
            ))}
          </datalist>
          {relation && (
            <label>
              关系终点
              <input
                list="desk-people"
                maxLength={120}
                required
                value={draft.other}
                onChange={(e) => patch({ other: e.target.value })}
              />
            </label>
          )}
          {!["idea", "branch", "scene", "plan"].includes(draft.kind) && (
            <label>
              有效至第几章
              <input
                type="number"
                min={draft.chapter || 1}
                value={draft.until || ""}
                placeholder="持续有效"
                onChange={(e) => patch({ until: +e.target.value || null })}
              />
            </label>
          )}
        </div>
        <label>
          {relation ? "关系状态和变化原因" : draft.kind === "intent" ? "创作意图" : "内容"}
          <textarea
            rows={5}
            maxLength={30000}
            value={draft.body}
            onChange={(e) => patch({ body: e.target.value })}
            placeholder={draft.kind === "intent" ? "例如，这里在诈他，主角仍然不知道真相。" : "写下细节…"}
          />
        </label>
        {draft.chapter > 0 && (
          <label>
            原文摘录
            <textarea
              value={draft.quote}
              maxLength={2000}
              rows={2}
              onChange={(e) => patch({ quote: e.target.value })}
            />
          </label>
        )}
        {draft.kind === "idea" && (
          <div className="desk-actions">
            {draft.image_id ? (
              <>
                <img className="card-photo" src={studioImageUrl(draft.image_id)} alt="灵感参考" />
                <button type="button" onClick={() => patch({ image_id: null })}>
                  移除图片
                </button>
              </>
            ) : (
              <label className="file-choice">
                <ImagePlus size={15} />
                {busy ? "上传中…" : "附上参考图"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setBusy(true);
                    try {
                      patch({ image_id: await uploadImage(d.project.id, f, "reference") });
                    } catch (e) {
                      d.notify("error", e instanceof Error ? e.message : "图片上传失败");
                    } finally {
                      setBusy(false);
                    }
                  }}
                />
              </label>
            )}
          </div>
        )}
        {chapter && draft.quote && (
          <button
            type="button"
            onClick={() => {
              close();
              d.goto(chapter, draft.quote);
            }}
          >
            {chapter.title} · 查看原文 ↗
          </button>
        )}
        {draft.kind === "branch" && (
          <button
            type="button"
            onClick={() =>
              patch({
                kind: "scene",
                track: "主线",
                chapter: draft.chapter || (d.chapter?.number || 0) + 1,
              })
            }
          >
            <GitBranch size={15} />
            采用为场景计划
          </button>
        )}
        {confirm && (
          <p className="desk-warn">
            跨过 {impact.length} 项关联记录，请核对{" "}
            {impact
              .slice(0, 6)
              .map((i) => "第" + i.chapter + "章「" + i.title + "」")
              .join("、")}
          </p>
        )}
        {stale && (
          <div className="desk-warn">
            其他窗口已修改构思。
            <button
              type="button"
              onClick={() => {
                setVersion(d.book.version);
                set({ ...draft, id: card("idea").id });
              }}
            >
              保留为新卡片
            </button>
          </div>
        )}
        <footer className="desk-line">
          {existing ? (
            <button
              type="button"
              className="ink-danger"
              disabled={d.saving || stale}
              onClick={async () => {
                if (!removing) {
                  requestDelete(true);
                  return;
                }
                if (await d.save({ cards: d.book.cards.filter((c) => c.id !== draft.id) })) close();
              }}
            >
              <Trash2 size={14} />
              {removing ? "确认删除" : "删除"}
            </button>
          ) : (
            <span />
          )}
          <div className="desk-actions">
            <button type="button" onClick={close}>
              取消
            </button>
            <button className="ink-primary" disabled={d.saving || busy || stale || !draft.title.trim()}>
              {confirm ? "确认移动" : "保存卡片"}
            </button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}

export function CardTile({ c, d }: { c: Card; d: Desk }) {
  return (
    <button className="note-tile" onClick={() => d.setEdit(c)}>
      {c.image_id && <img src={studioImageUrl(c.image_id)} alt="参考图" />}
      <small>
        {c.chapter ? "第 " + c.chapter + " 章 · " : ""}
        {c.track || cardNames[c.kind]}
        {c.subject ? " · " + c.subject : ""}
      </small>
      <strong>{c.title}</strong>
      <span>{c.body || c.quote}</span>
    </button>
  );
}

function Ideas({ d }: { d: Desk }) {
  const rows = d.book.cards.filter((c) => c.kind === "idea");
  const board = useRef<HTMLDivElement>(null);
  const [pos, move] = useState<{ id: string; x: number; y: number } | null>(null);
  const start = useRef({ x: 0, y: 0 });
  const max = Math.max(480, ...rows.map((c) => c.y + 245));
  const [moving, setMoving] = useState(false);
  const add = () => {
    const n = rows.length;
    const cols = Math.max(1, Math.floor((board.current?.clientWidth || 560) / 237));
    d.setEdit(card("idea", { x: (n % cols) * 237 + 14, y: Math.floor(n / cols) * 226 + 16 }));
  };
  return (
    <>
      <div className="desk-line">
        <h3>灵感板</h3>
        <button className="ink-primary" onClick={add}>
          <Plus size={15} />
          记灵感
        </button>
      </div>
      <div className="idea-scroll">
        <div ref={board} className="idea-canvas" style={{ height: max }}>
          {!rows.length && (
            <button className="add-first" onClick={add}>
              <LightbulbArt />
              收起一句对白、一张图或一个结局
            </button>
          )}
          {rows.map((c) => {
            const point = pos?.id === c.id ? pos : c;
            return (
              <div
                className="idea-slip"
                key={c.id}
                style={{ left: point.x, top: point.y, zIndex: pos?.id === c.id ? 3 : 1 }}
              >
                <button
                  className="idea-grip"
                  aria-label={"移动" + c.title}
                  onPointerDown={(e) => {
                    start.current = { x: e.clientX - c.x, y: e.clientY - c.y };
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setMoving(true);
                    move({ id: c.id, x: c.x, y: c.y });
                  }}
                  onPointerMove={(e) => {
                    if (moving && e.currentTarget.hasPointerCapture(e.pointerId))
                      move({
                        id: c.id,
                        x: Math.max(0, Math.min(5000, Math.round(e.clientX - start.current.x))),
                        y: Math.max(0, Math.min(5000, Math.round(e.clientY - start.current.y))),
                      });
                  }}
                  onPointerCancel={() => {
                    setMoving(false);
                    move(null);
                  }}
                  onPointerUp={async () => {
                    setMoving(false);
                    if (pos && (pos.x !== c.x || pos.y !== c.y)) await d.storeCard({ ...c, ...pos });
                    move(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key.startsWith("Arrow")) {
                      e.preventDefault();
                      void d.storeCard({
                        ...c,
                        x: Math.max(
                          0,
                          c.x + (e.key === "ArrowLeft" ? -20 : e.key === "ArrowRight" ? 20 : 0),
                        ),
                        y: Math.max(0, c.y + (e.key === "ArrowUp" ? -20 : e.key === "ArrowDown" ? 20 : 0)),
                      });
                    }
                  }}
                >
                  <GripHorizontal size={16} />
                </button>
                <CardTile c={c} d={d} />
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

function LightbulbArt() {
  return <Feather size={28} strokeWidth={1.2} />;
}

type Move = { item: Card; to: number; track: string };
function SceneBoard({ d }: { d: Desk }) {
  const scenes = d.book.cards.filter((c) => c.kind === "scene");
  const [start, setStart] = useState(Math.max(1, (d.chapter?.number || 1) - 1));
  const [moving, setMoving] = useState<Move | null>(null);
  const [chosen, choose] = useState<Card | null>(null);
  const impact = moving ? sceneImpact(d.book.cards, moving.item, moving.to) : [];
  const tracks = [...new Set([...trackNames, ...scenes.map((c) => c.track || "主线")])];
  const cols = Array.from({ length: 6 }, (_, i) => start + i);
  const newScene = (to: number, track: string) =>
    d.setEdit(card("scene", { chapter: to, track, stage: track === "伏笔" ? "seed" : "advance" }));
  const shift = (item: Card, to: number, track: string) => {
    if (to === item.chapter && track === (item.track || "主线")) return;
    setMoving({ item, to, track });
    choose(null);
  };
  const gaps = [...new Set(scenes.filter((s) => s.subject).map((s) => s.subject))]
    .map((subject) => {
      const list = scenes
        .filter((s) => s.subject === subject)
        .map((s) => s.chapter)
        .sort((a, b) => a - b);
      const x = list.findIndex((n, i) => i > 0 && n - list[i - 1] > 5);
      return x > 0 ? subject + " 在第 " + list[x - 1] + " 至 " + list[x] + " 章之间未安排出场" : "";
    })
    .filter(Boolean);
  return (
    <>
      <div className="desk-line scene-head">
        <h3>剧情编排</h3>
        <div className="desk-actions">
          <button disabled={start === 1} onClick={() => setStart(Math.max(1, start - 5))}>
            上一段
          </button>
          <input
            type="number"
            min="1"
            max="999994"
            className="start-col"
            aria-label="起始章"
            value={start}
            onChange={(e) => setStart(Math.max(1, Math.min(999994, +e.target.value)))}
          />
          <button disabled={start >= 999994} onClick={() => setStart(Math.min(999994, start + 5))}>
            下一段
          </button>
          <button className="ink-primary" onClick={() => newScene(d.chapter?.number || start, "主线")}>
            <Plus size={14} />
            场景
          </button>
        </div>
      </div>
      {moving && (
        <div className="impact" role="alert">
          <strong>
            将「{moving.item.title}」移到第 {moving.to} 章 · {moving.track}
          </strong>
          <p>
            只调整场景计划。
            {impact.length ? "请核对沿途 " + impact.length + " 项记录。" : "没有关联的已记录事件。"}
          </p>
          {impact.map((i) => (
            <p key={i.id}>
              第 {i.chapter} 章　{i.subject} {i.title}
            </p>
          ))}
          <div className="desk-actions">
            <button onClick={() => setMoving(null)}>取消</button>
            <button
              className="ink-primary"
              disabled={d.saving}
              onClick={async () => {
                if (await d.storeCard({ ...moving.item, chapter: moving.to, track: moving.track }))
                  setMoving(null);
              }}
            >
              确认移动
            </button>
          </div>
        </div>
      )}
      {chosen && (
        <div className="desk-line">
          <small>为「{chosen.title}」点选目标格</small>
          <button onClick={() => choose(null)}>取消</button>
        </div>
      )}
      <div className="scene-scroll">
        <div className="scene-board">
          <div className="lane-title">故事线</div>
          {cols.map((n) => {
            const ch = d.chapters.find((c) => c.number === n);
            return (
              <button disabled={!ch} key={n} onClick={() => ch && d.goto(ch)} className="scene-number">
                第 {n} 章<small>{ch?.title || "待创作"}</small>
              </button>
            );
          })}
          {tracks.map((track, index) => (
            <div key={track} className={"scene-row lane-" + (index % 4)}>
              <div className="lane-title">
                <i />
                {track}
              </div>
              {cols.map((n) => (
                <div
                  key={n}
                  className="scene-cell"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const row = scenes.find((c) => c.id === e.dataTransfer.getData("text/scene"));
                    if (row) shift(row, n, track);
                  }}
                >
                  {scenes
                    .filter((c) => c.chapter === n && (c.track || "主线") === track)
                    .map((c) => (
                      <div
                        key={c.id}
                        className="scene-beat"
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData("text/scene", c.id)}
                      >
                        <button
                          className="scene-move"
                          aria-label={"移动" + c.title}
                          onClick={() => choose(c)}
                        >
                          <GripHorizontal size={13} />
                        </button>
                        <button onClick={() => d.setEdit(c)}>
                          <strong>{c.title}</strong>
                          <small>
                            {{ seed: "埋设", advance: "推进", payoff: "回收" }[c.stage]} {c.subject}
                          </small>
                        </button>
                      </div>
                    ))}
                  <button
                    className="scene-add"
                    aria-label={"第" + n + "章" + track + (chosen ? "移到这里" : "添加场景")}
                    onClick={() => (chosen ? shift(chosen, n, track) : newScene(n, track))}
                  >
                    {chosen ? "移到这里" : <Plus size={14} />}
                  </button>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      {gaps.map((s) => (
        <p className="desk-soft" key={s}>
          {s}
        </p>
      ))}
      {scenes.some((c) => !c.chapter) && (
        <>
          <h4>待安排</h4>
          <div className="note-grid">
            {scenes
              .filter((c) => !c.chapter)
              .map((c) => (
                <CardTile c={c} d={d} key={c.id} />
              ))}
          </div>
        </>
      )}
      <div className="desk-actions">
        <button onClick={() => d.setEdit(card("plan"))}>
          <Plus size={14} />
          未来计划
        </button>
        {scenes
          .filter((c) => c.chapter && !cols.includes(c.chapter))
          .map((c) => (
            <button key={c.id} onClick={() => setStart(Math.min(999994, c.chapter))}>
              第 {c.chapter} 章 · {c.title}
            </button>
          ))}
      </div>
      <div className="note-grid">
        {d.book.cards
          .filter((c) => c.kind === "plan")
          .map((c) => (
            <CardTile c={c} d={d} key={c.id} />
          ))}
      </div>
    </>
  );
}

function Branches({ d }: { d: Desk }) {
  const [prompt, setPrompt] = useState("");
  const [options, setOptions] = useState<Card[]>([]);
  const simulate = async () => {
    const result = await d.advise("branch", prompt);
    if (result)
      setOptions(
        result.map((o) =>
          card("branch", {
            title: o.title,
            body: o.text,
            chapter: d.chapter?.number || 0,
            track: prompt.slice(0, 80),
          }),
        ),
      );
  };
  return (
    <>
      <h3>如果故事走向另一边</h3>
      <textarea
        className="desk-field"
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        rows={4}
        placeholder="主角如果在这里放走对手，三章以后会发生什么？"
      />
      <div className="desk-actions">
        <button className="ink-primary" disabled={!prompt.trim() || !!d.working} onClick={simulate}>
          {d.working ? <Loader2 className="spin" size={15} /> : <GitBranch size={15} />}推演三条分支
        </button>
        {!!options.length && (
          <button
            disabled={d.saving}
            onClick={async () => {
              if (
                await d.save({
                  cards: [
                    ...d.book.cards,
                    ...options.filter((c) => !d.book.cards.some((b) => c.id === b.id)),
                  ],
                })
              )
                setOptions([]);
            }}
          >
            保留全部方案
          </button>
        )}
      </div>
      {options.map((c) => (
        <section className="branch-result" key={c.id}>
          <h4>{c.title}</h4>
          <p>{c.body}</p>
          <div className="desk-actions">
            <button onClick={() => d.setEdit(c)}>存入推演</button>
            <button
              onClick={() =>
                d.setEdit(
                  card("scene", { title: c.title, body: c.body, chapter: c.chapter + 1, track: "主线" }),
                )
              }
            >
              采用为下一章计划
            </button>
          </div>
        </section>
      ))}
      <h3>保留的分支</h3>
      <div className="note-grid">
        {d.book.cards
          .filter((c) => c.kind === "branch")
          .map((c) => (
            <CardTile key={c.id} d={d} c={c} />
          ))}
      </div>
    </>
  );
}

function Voice({ d }: { d: Desk }) {
  const [samples, setSamples] = useState<string[]>([]);
  const [voiceDraft, write] = useState<string>();
  const style = voiceDraft ?? d.book.voice;
  const [advice, propose] = useState("");
  const analyze = async (learn: boolean) => {
    const items = learn
      ? await d.advise("learn", JSON.stringify(d.decisions))
      : await d.advise("voice", "选定的样章", "", undefined, samples);
    if (items) propose(items.map((i) => i.text).join("\n"));
  };
  return (
    <>
      <h3>我的文风</h3>
      <textarea
        className="desk-field"
        aria-label="已采用的文风"
        value={style}
        disabled={d.saving}
        maxLength={6000}
        onChange={(e) => write(e.target.value)}
        rows={5}
        placeholder="例：克制对白，少用总结，动作落到具体物件。"
      />
      <button
        className="ink-primary"
        disabled={d.saving || style === d.book.voice}
        onClick={async () => {
          if (await d.save({ voice: style })) write(undefined);
        }}
      >
        保存文风
      </button>
      <h3>从样章中提炼</h3>
      <div className="sample-list">
        {d.chapters
          .filter((c) => c.word_count)
          .map((c) => (
            <label key={c.id}>
              <input
                type="checkbox"
                checked={samples.includes(c.id)}
                disabled={samples.length >= 8 && !samples.includes(c.id)}
                onChange={(e) =>
                  setSamples(e.target.checked ? [...samples, c.id] : samples.filter((id) => id !== c.id))
                }
              />
              {c.title}
            </label>
          ))}
        {!d.chapters.some((c) => c.word_count) && <p>保存有正文的章节后可选为样章。</p>}
      </div>
      <div className="desk-actions">
        <button disabled={!!d.working || !samples.length} onClick={() => void analyze(false)}>
          分析所选样章
        </button>
        <button disabled={!!d.working || !d.decisions.length} onClick={() => void analyze(true)}>
          从本次改稿提炼偏好 · {d.decisions.length}
        </button>
      </div>
      {d.working && <p role="status">正在提炼…</p>}
      {advice && (
        <section className="branch-result">
          <h4>待确认</h4>
          <p>{advice}</p>
          <button
            onClick={() => {
              write([style, advice].filter(Boolean).join("\n"));
              propose("");
            }}
          >
            加入上方草稿
          </button>
        </section>
      )}
    </>
  );
}

export function Planning({ d }: { d: Desk }) {
  const [tab, setTab] = useState(0);
  const [outlineDraft, write] = useState<string>();
  const outline = outlineDraft ?? d.book.outline;
  return (
    <div className="folio-page">
      <PageTitle label={d.project.title} title="构思" />
      <div className="desk-tabs">
        {["编排", "灵感板", "剧情推演", "文风", "大纲"].map((name, i) => (
          <button aria-pressed={tab === i} key={i} onClick={() => setTab(i)}>
            {name}
          </button>
        ))}
      </div>
      <div hidden={tab !== 0}>
        <SceneBoard d={d} />
      </div>
      <div hidden={tab !== 1}>
        <Ideas d={d} />
      </div>
      <div hidden={tab !== 2}>
        <Branches d={d} />
      </div>
      <div hidden={tab !== 3}>
        <Voice d={d} />
      </div>
      <div hidden={tab !== 4}>
        <h3>大纲草案</h3>
        <textarea
          aria-label="大纲草案"
          className="desk-field"
          rows={14}
          maxLength={30000}
          value={outline}
          disabled={d.saving}
          onChange={(e) => write(e.target.value)}
        />
        <button
          className="ink-primary"
          disabled={d.saving || outline === d.book.outline}
          onClick={async () => {
            if (await d.save({ outline })) write(undefined);
          }}
        >
          保存大纲
        </button>
      </div>
    </div>
  );
}
