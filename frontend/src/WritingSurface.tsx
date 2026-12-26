import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  Check,
  Feather,
  Highlighter,
  Loader2,
  Maximize2,
  NotebookPen,
  PenLine,
  Plus,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";
import { apiRequest, getProjectAttention, updateChapter } from "./api";
import { relevantMemory, type MemorySource } from "./writingGuide";
import { card, cardNames, liveCards, type Desk, type Selection } from "./desk";
import type { ChapterAgentDraft } from "./StoryStudio";
import type { Chapter, CharacterCard, CanonItem, MemoryRun, GenerationJob } from "./types";

const edits = ["润色", "扩写", "精简", "增强画面感", "调整情绪", "转换视角"];
function saveCursor(key: string, el: HTMLTextAreaElement) {
  try {
    localStorage.setItem(key, JSON.stringify({ p: el.selectionEnd, top: el.scrollTop }));
  } catch {}
}
function centerLine(el: HTMLTextAreaElement, mirror: HTMLDivElement, pos: number) {
  mirror.style.width = el.clientWidth + "px";
  mirror.textContent = el.value.slice(0, pos) + "\u200b";
  const style = getComputedStyle(el);
  el.scrollTop =
    mirror.offsetHeight -
    parseFloat(style.lineHeight) / 2 -
    el.clientHeight / 2 +
    parseFloat(style.paddingTop);
}
function ChapterTitle({ d, title, locked }: { d: Desk; title: string; locked: boolean }) {
  const [name, rename] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cache = useQueryClient();
  const ch = d.chapter!;
  if (name === null)
    return (
      <div className="ink-title">
        <h2>{title}</h2>
        {!locked && (
          <button aria-label="修改章名" title="修改章名" onClick={() => rename(title)}>
            <PenLine size={15} />
          </button>
        )}
      </div>
    );
  return (
    <form
      className="desk-actions"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim() || busy) return;
        if (name.trim() === title) {
          rename(null);
          return;
        }
        setBusy(true);
        try {
          const saved = await updateChapter(ch.id, {
            title: name.trim(),
            expected_revision_id: ch.revision_id ?? null,
          });
          const key = ["chapters", d.project.id];
          cache.setQueryData<Chapter[]>(key, (rows) =>
            rows?.map((c) => (c.id === ch.id ? { ...c, title: saved.title } : c)),
          );
          cache.setQueryData<Chapter>([...key, "detail", ch.id], (c) =>
            c ? { ...c, title: saved.title } : saved,
          );
          void cache.invalidateQueries({ queryKey: ["projects"] });
          rename(null);
        } catch (err) {
          d.notify("error", err instanceof Error ? err.message : "章名保存失败");
        } finally {
          setBusy(false);
        }
      }}
    >
      <input
        className="desk-field"
        autoFocus
        maxLength={255}
        aria-label="章名"
        value={name}
        onChange={(e) => rename(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") rename(null);
        }}
      />
      <button className="ink-primary" disabled={busy || locked || !name.trim()}>
        保存章名
      </button>
      <button type="button" disabled={busy} onClick={() => rename(null)}>
        取消
      </button>
    </form>
  );
}

function MemoryHint({ d }: { d: Desk }) {
  const chapter = d.chapter!;
  const through = chapter.number - 1;
  const [dismissed, hide] = useState("");
  const preceding = d.chapters.filter((c) => c.number <= through);
  const q = useQuery({
    queryKey: [
      "continuity",
      d.project.id,
      "writing",
      through,
      d.book.version,
      preceding.map((c) => [c.revision_id, c.summary_status]),
    ],
    queryFn: ({ signal }) =>
      apiRequest<{ state: MemorySource[] }>(
        "/projects/" + d.project.id + "/continuity?through=" + through,
        { signal },
      ),
    enabled: through > 0 && !d.focus,
  });
  if (!q.data?.state || d.focus) return null;
  const ignored = d.book.cards
    .filter((c) => c.kind === "intent" && c.chapter === chapter.number && c.quote)
    .map((c) => c.quote);
  const memory = relevantMemory(q.data.state, preceding, chapter.number, d.content, ignored);
  if (!memory || dismissed === memory.subject) return null;
  const from = preceding.find((c) => c.id === memory.chapter_id)!;
  const index = d.content.lastIndexOf(memory.subject);
  const before =
    d.content
      .slice(0, index)
      .split(/[。！？\n]/)
      .at(-1) || "";
  const after = d.content.slice(index).match(/^[^。！？\n]*[。！？]?/)?.[0] || memory.subject;
  const start = index - Math.min(180, before.length);
  const end = index + Math.min(240, after.length);
  const quote = d.content.slice(start, end);
  return (
    <details className="leaf-memory" key={memory.subject}>
      <summary>
        <BookOpen size={13} />
        <span>前文 · {memory.subject}</span>
      </summary>
      <div className="leaf-hint">
        <header>
          <strong>
            第 {memory.number} 章 · {memory.subject}
          </strong>
          <button type="button" aria-label="暂时收起这条提示" onClick={() => hide(memory.subject)}>
            <X size={14} />
          </button>
        </header>
        <p>
          {memory.field} · {memory.value}
        </p>
        <blockquote>{memory.quote}</blockquote>
        <div className="desk-actions">
          <button onClick={() => d.inspect(from, memory.quote, quote)}>查看原文</button>
          <button
            disabled={!!d.working}
            onClick={() =>
              void d.run(
                "check",
                "请核对与第 " +
                  memory.number +
                  " 章的前文是否一致。前文原句为「" +
                  memory.quote?.slice(0, 360) +
                  "」。有合理变化时不报冲突。",
                { id: chapter.id, source: d.content, start, end },
              )
            }
          >
            核对这句
          </button>
          <button
            onClick={() =>
              d.setEdit(
                card("intent", {
                  title: memory.subject + " · 有意安排",
                  quote,
                  subject: memory.subject,
                  chapter: chapter.number,
                  until: chapter.number,
                }),
              )
            }
          >
            有意为之
          </button>
        </div>
      </div>
    </details>
  );
}

export function Manuscript({
  d,
  draft,
  characters,
}: {
  d: Desk;
  draft?: ChapterAgentDraft | null;
  characters: CharacterCard[];
}) {
  const ch = d.chapter!;
  const key = "zh:cursor:" + d.userId + ":" + d.project.id + ":" + ch.id;
  const editor = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const [reading, read] = useState(false);
  const [ask, setAsk] = useState("");
  const [custom, setCustom] = useState(false);
  const [pov, setPov] = useState(false);
  const value = draft?.after ?? d.content;
  const range = d.selection?.id === ch.id && d.selection.source === value && !draft ? d.selection : null;
  const prefs = d.prefs;
  const currentPov = d.book.viewpoints[ch.number] || "";
  const last = d.trial?.origin;
  const selection = range && range.source.slice(range.start, range.end);
  const measure = () => {
    const el = editor.current;
    if (el && mirror.current) centerLine(el, mirror.current, el.selectionEnd);
  };
  useLayoutEffect(() => {
    const el = editor.current;
    if (!el) return;
    try {
      const cursor = JSON.parse(localStorage.getItem(key) || "null");
      if (cursor) {
        el.setSelectionRange(cursor.p, cursor.p);
        el.scrollTop = cursor.top;
      }
    } catch {}
  }, [key]);
  useLayoutEffect(() => {
    if (!d.jump || d.jump.id !== ch.id || !editor.current) return;
    if (reading) {
      read(false);
      return;
    }
    const el = editor.current;
    const start = d.jump.offset ?? value.indexOf(d.jump.quote);
    if (start >= 0) {
      const end = start + d.jump.quote.length;
      el.focus({ preventScroll: true });
      el.setSelectionRange(d.jump.offset == null ? start : end, end);
      if (mirror.current) centerLine(el, mirror.current, start);
    } else d.notify("info", "这一段在当前稿纸中已变化，可从校样查看旧版。");
    d.setJump(null);
  }, [ch.id, d.jump, value, reading]);
  useLayoutEffect(() => {
    if (prefs.typewriter && !reading) measure();
  }, [prefs.typewriter, prefs.size, prefs.line, prefs.width, reading]);
  const capture = () => {
    const el = editor.current;
    if (!el || draft) return;
    saveCursor(key, el);
    const start = el.selectionStart,
      end = el.selectionEnd;
    if (start !== end && value.slice(start, end).trim()) {
      d.select({ id: ch.id, start, end, source: value });
    } else if (document.activeElement === el) {
      d.select(null);
      setCustom(false);
    }
  };
  const width = {
    "--size": prefs.size + "px",
    "--leading": prefs.line,
    "--gap": prefs.gap + "px",
    "--measure": prefs.width + "px",
    "--face": prefs.serif ? "var(--serif)" : "var(--sans)",
  } as CSSProperties;
  const title = ch.title || "第 " + ch.number + " 章";
  const lines = reading ? value.split("\n") : [];
  const checked =
    d.trial?.action === "check" && last?.source === value && last.id === ch.id ? d.trial.items : [];
  const followIssue = (index: number) => {
    d.panel("notes");
    requestAnimationFrame(() =>
      document.getElementById("margin-note-" + index)?.scrollIntoView({ block: "nearest" }),
    );
  };
  const submit = (instruction: string) => {
    if (range) void d.run("rewrite", instruction, range);
    setCustom(false);
  };
  return (
    <article
      className={
        "ink-manuscript" + (prefs.typewriter ? " typewriter" : "") + (draft ? " is-agent-writing" : "")
      }
      style={width}
      aria-label="正文稿纸"
    >
      <header className="ink-heading">
        <div className="folio-kicker">
          <span>{ch.volume_title || "卷 " + (ch.volume || 1)}</span>
          {!draft && ch.number > 1 && !d.returnPoint && <MemoryHint d={d} />}
          {d.returnPoint && (
            <button onClick={() => d.goto(d.returnPoint!.from, d.returnPoint!.quote)}>
              ← 回到第 {d.returnPoint.from.number} 章
            </button>
          )}
          {!!checked.length && (
            <button
              onClick={() => {
                read(!reading);
                d.select(null);
              }}
            >
              {reading ? "回到正文" : "查看 " + checked.length + " 则旁批"}
            </button>
          )}
        </div>
        <ChapterTitle d={d} title={title} locked={!!draft} />
      </header>
      <div className="ink-writing">
        <div className="ink-measure" ref={mirror} aria-hidden="true" />
        <textarea
          ref={editor}
          hidden={reading && !draft}
          data-chapter-id={ch.id}
          className="manuscript-textarea ink-input"
          aria-label={title + "正文"}
          value={value}
          readOnly={!!draft}
          placeholder="从一个具体动作开始……"
          spellCheck
          onChange={(e) => {
            d.change(e.target.value);
            d.select(null);
            if (prefs.typewriter) requestAnimationFrame(measure);
          }}
          onSelect={capture}
          onScroll={(e) => {
            if (!draft) saveCursor(key, e.currentTarget);
          }}
          onKeyUp={(e) => {
            if (prefs.typewriter && ["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) measure();
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.currentTarget.setSelectionRange(e.currentTarget.selectionEnd, e.currentTarget.selectionEnd);
              d.select(null);
            }
          }}
        />
        {reading && !draft && (
          <div className="ink-reading" aria-label="排版阅览">
            {lines.map((s, i) => {
              const marks = checked
                .map((note, index) => ({
                  index,
                  quote: note.quote || "",
                  at: note.quote ? s.indexOf(note.quote) : -1,
                }))
                .filter((m) => m.at >= 0)
                .sort((a, b) => a.at - b.at);
              const fragments: ReactNode[] = [];
              let pos = 0;
              for (const mark of marks) {
                if (mark.at < pos) continue;
                fragments.push(
                  s.slice(pos, mark.at),
                  <mark key={mark.index}>
                    {mark.quote}
                    <button
                      aria-label={"旁批 " + (mark.index + 1)}
                      onDoubleClick={(e) => e.stopPropagation()}
                      onClick={() => followIssue(mark.index)}
                    >
                      {mark.index + 1}
                    </button>
                  </mark>,
                );
                pos = mark.at + mark.quote.length;
              }
              fragments.push(s.slice(pos));
              return (
                <p
                  key={i}
                  onDoubleClick={() => {
                    read(false);
                    requestAnimationFrame(() => {
                      const el = editor.current;
                      if (!el) return;
                      const n = lines.slice(0, i).join("\n").length + (i ? 1 : 0);
                      el.focus();
                      el.setSelectionRange(n, n);
                      measure();
                    });
                  }}
                >
                  {s ? fragments : <br />}
                </p>
              );
            })}
          </div>
        )}
        {range && selection && !reading && (
          <div className="ink-selection" role="toolbar" aria-label="选区编辑">
            {custom ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submit(ask);
                }}
              >
                <input
                  autoFocus
                  aria-label="自定义改写要求"
                  maxLength={2000}
                  placeholder="这段想怎么改？"
                  value={ask}
                  onChange={(e) => setAsk(e.target.value)}
                />
                <button disabled={!ask.trim() || !!d.working} className="ink-primary">
                  试写
                </button>
              </form>
            ) : (
              <>
                {edits.map((t) => (
                  <button disabled={!!d.working} key={t} onClick={() => submit(t)}>
                    {t}
                  </button>
                ))}
                <button onClick={() => setCustom(true)}>自定义</button>
                <button disabled={!!d.working} onClick={() => void d.run("check", "检查选文逻辑", range)}>
                  查逻辑
                </button>
                <button onClick={() => d.follow(selection)}>追溯</button>
                <button
                  onClick={() =>
                    d.setEdit(
                      card("idea", {
                        title: selection.slice(0, 16),
                        chapter: ch.number,
                        body: selection,
                        quote: selection.slice(0, 2000),
                      }),
                    )
                  }
                >
                  <Plus size={13} />
                  灵感
                </button>
              </>
            )}
            <button
              aria-label="关闭选区工具"
              onClick={() => {
                setCustom(false);
                d.select(null);
              }}
            >
              <X size={14} />
            </button>
          </div>
        )}
      </div>
      <footer className="ink-footer">
        {draft ? (
          <span className="manuscript-live-status" role="status">
            <Sparkles size={13} />
            {draft.status === "building" ? "Agent 正在写入正文" : "正在自动保存正文"}
          </span>
        ) : (
          <>
            <span className="ink-count">
              {Array.from(value.replace(/\s/g, "")).length.toLocaleString()} 字
            </span>
            <button className="ink-pov" onClick={() => setPov(!pov)}>
              视角 · {currentPov || d.project.viewpoint || "未指定"}
            </button>
            {pov && (
              <form
                className="ink-pov-edit"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const name = String(new FormData(e.currentTarget).get("pov") || "").trim();
                  if (await d.save({ viewpoints: { ...d.book.viewpoints, [ch.number]: name } }))
                    setPov(false);
                }}
              >
                <input
                  aria-label="本章视角人物"
                  name="pov"
                  defaultValue={currentPov}
                  list="desk-cast"
                  placeholder="视角人物或全知"
                  maxLength={120}
                />
                <datalist id="desk-cast">
                  {characters.map((c) => (
                    <option key={c.id} value={c.name} />
                  ))}
                </datalist>
                <button className="ink-primary" disabled={d.saving}>
                  保存
                </button>
                <button type="button" onClick={() => setPov(false)}>
                  取消
                </button>
              </form>
            )}
            {d.undo?.id === ch.id && d.undo.after === value && (
              <button aria-label="撤销改稿" onClick={d.revert}>
                <RotateCcw size={14} />
                撤销
              </button>
            )}
            <button
              className="ink-read-btn"
              aria-pressed={reading}
              onClick={() => {
                read(!reading);
                d.select(null);
              }}
            >
              <BookOpen size={14} />
              {reading ? "编辑" : "阅览"}
            </button>
            <button className="ink-note-btn" aria-label="查看旁批" onClick={() => d.panel("notes")}>
              <Highlighter size={14} />
              旁批
            </button>
          </>
        )}
      </footer>
      {d.focus && (
        <button className="exit-focus" aria-label="退出专注" onClick={() => d.setFocus(false)}>
          <Maximize2 size={16} /> 退出专注
        </button>
      )}
    </article>
  );
}

function beforeAfter(original: string, result: string) {
  let first = 0,
    tail = 0;
  while (first < original.length && first < result.length && original[first] === result[first]) first++;
  while (
    tail < Math.min(original.length, result.length) - first &&
    original.at(-1 - tail) === result.at(-1 - tail)
  )
    tail++;
  return {
    from: original.slice(first, original.length - tail),
    to: result.slice(first, result.length - tail),
    left: original.slice(Math.max(0, first - 55), first),
    right: original.slice(original.length - tail).slice(0, 55),
  };
}
export function DiffRead({ before, after }: { before: string; after: string }) {
  const diff = beforeAfter(before, after);
  return (
    <div className="desk-diff">
      {diff.left}
      <del>{diff.from}</del>
      <ins>{diff.to}</ins>
      {diff.right}
    </div>
  );
}

export function Notes({ d }: { d: Desk }) {
  const trial = d.trial;
  const [custom, setCustom] = useState("");
  const chosen = trial?.items[trial.chosen];
  const original = trial?.origin;
  const selected = original?.source.slice(original.start, original.end) || "";
  const draft = chosen?.text || "";
  const update = (text: string) => {
    if (trial)
      d.setTrial({
        ...trial,
        items: trial.items.map((item, i) =>
          i === trial.chosen ? { ...item, original: item.original ?? item.text, text } : item,
        ),
      });
  };
  const stale = original && (original.id !== d.chapter?.id || original.source !== d.content);
  const ignored = d.book.cards.filter((row) => row.kind === "intent" && row.chapter === d.chapter?.number);
  const check = (range?: Selection) => void d.run("check", "检查可能的逻辑问题与角色越界。", range);
  return (
    <div className="desk-inspector" aria-label="正文旁批">
      <div className="desk-line">
        <h3>
          {trial?.action === "continue"
            ? trial.origin.source.trim()
              ? "续写试读"
              : "开头试读"
            : trial?.action === "rewrite"
              ? "选区试写"
              : "编辑旁批"}
        </h3>
        <button disabled={!!d.working || !d.content.trim()} onClick={() => check()}>
          <Feather size={14} />
          {d.selection ? "检查选段" : "检查本章"}
        </button>
      </div>
      {d.working && (
        <p className="desk-soft" role="status">
          <Loader2 className="spin" size={15} /> 正在阅读书稿…
        </p>
      )}
      {!trial && !d.working && (
        <div className="inspector-empty">
          <NotebookPen size={25} />
          <h4>读到这一句时…</h4>
          <p>选中正文可以逐句试写，或让编辑核对本章的时间、视角与前文。</p>
        </div>
      )}
      {trial && original && !d.working && (
        <>
          {stale && (
            <p role="alert" className="desk-warn">
              原稿已变化或切换了章节，暂不应用。
            </p>
          )}
          {trial.action === "check" && !stale && <button onClick={() => check(original)}>重新核对</button>}
          {(trial.action === "rewrite" || trial.action === "continue") && chosen && (
            <>
              {trial.action === "continue" ? (
                <p className="desk-soft">采用后追加到本章末尾。</p>
              ) : (
                <blockquote>{selected}</blockquote>
              )}
              {trial.items.length > 1 && (
                <div className="desk-tabs">
                  {trial.items.map((item, i) => (
                    <button
                      key={i}
                      title={item.title}
                      aria-pressed={i === trial.chosen}
                      onClick={() => d.setTrial({ ...trial, chosen: i })}
                    >
                      写法 {i + 1}
                    </button>
                  ))}
                </div>
              )}
              <h4>{chosen.title}</h4>
              <textarea
                className="desk-field"
                aria-label="候选正文"
                value={draft}
                rows={6}
                onChange={(e) => update(e.target.value)}
              />
              {trial.action === "rewrite" && <DiffRead before={selected} after={draft} />}
              <div className="desk-actions">
                <button
                  className="ink-primary"
                  disabled={stale || !draft.trim()}
                  onClick={() => d.apply(original, draft)}
                >
                  <Check size={15} />
                  采用这版
                </button>
                <button
                  onClick={() => {
                    d.remember("拒绝", selected, chosen.original ?? chosen.text);
                    d.setTrial(null);
                  }}
                >
                  保留原文
                </button>
              </div>
              <form
                className="desk-actions"
                onSubmit={(e) => {
                  e.preventDefault();
                  void d.run(trial.action === "continue" ? "continue" : "rewrite", custom, original);
                }}
              >
                <input
                  aria-label="追加要求"
                  className="desk-field"
                  value={custom}
                  onChange={(e) => setCustom(e.target.value)}
                  placeholder="换个角度写…"
                />
                <button disabled={stale || !!d.working || !custom.trim()}>再试</button>
              </form>
            </>
          )}
          {trial.action === "check" && (
            <>
              {!trial.items.length && <p>这次没有发现明确的矛盾。</p>}
              {trial.items.map((issue, i) => {
                const src = d.chapters.find((c) => c.id === issue.chapter_id);
                const pos = issue.quote ? selected.indexOf(issue.quote) : -1;
                const intent = ignored.some((c) => c.quote === issue.quote && c.title === issue.title);
                return (
                  <section className="margin-note" id={"margin-note-" + i} key={i}>
                    <small>
                      {String(i + 1).padStart(2, "0")}　{intent ? "作者有意安排" : "待核对"}
                    </small>
                    <h4>{issue.title}</h4>
                    {issue.quote && (
                      <button
                        className="excerpt-link"
                        disabled={!!stale}
                        onClick={() => d.goto(d.chapter!, issue.quote)}
                      >
                        {issue.quote}
                      </button>
                    )}
                    <p>{issue.text}</p>
                    {src && (
                      <button
                        className="excerpt-link"
                        onClick={() => d.inspect(src, issue.source, issue.quote)}
                      >
                        {src.title} ↗<br />
                        {issue.source}
                      </button>
                    )}
                    {!intent && (
                      <div className="desk-actions">
                        {issue.quote && pos >= 0 && (
                          <button
                            className="ink-primary"
                            disabled={stale}
                            onClick={() =>
                              void d.run("rewrite", issue.text, {
                                ...original,
                                start: original.start + pos,
                                end: original.start + pos + issue.quote!.length,
                              })
                            }
                          >
                            试写一句
                          </button>
                        )}
                        {issue.quote && <button onClick={() => d.follow(issue.quote!)}>追溯线索</button>}
                        <button
                          disabled={stale}
                          onClick={() =>
                            d.setEdit(
                              card("intent", {
                                title: issue.title,
                                body: "",
                                chapter: d.chapter?.number || 0,
                                until: d.chapter?.number,
                                quote: issue.quote || "",
                                subject: d.book.viewpoints[d.chapter?.number || 0] || "",
                              }),
                            )
                          }
                        >
                          有意为之
                        </button>
                      </div>
                    )}
                  </section>
                );
              })}
            </>
          )}
        </>
      )}
      {ignored.map((c) => (
        <button key={c.id} className="excerpt-link" onClick={() => d.setEdit(c)}>
          有意安排 · {c.title}
          <br />
          {c.body}
        </button>
      ))}
    </div>
  );
}

export function References({
  d,
  characters,
  canon,
}: {
  d: Desk;
  characters: CharacterCard[];
  canon: CanonItem[];
}) {
  const [keyword, search] = useState("");
  const relevant = (s: string) => (keyword ? s.includes(keyword) : !!s && d.content.includes(s));
  const cast = characters.filter((c) => [c.name, ...c.aliases].some(relevant));
  const items = canon.filter((c) => c.status === "confirmed" && relevant(c.subject));
  const notes = liveCards(d.book.cards, d.chapter?.number || 1).filter(
    (c) =>
      !["branch", "idea", "plan"].includes(c.kind) &&
      (keyword
        ? [c.title, c.body, c.subject, c.other].some(relevant)
        : c.chapter === d.chapter?.number || [c.title, c.subject, c.other].some(relevant)),
  );
  const ideas = d.book.cards.filter(
    (c) =>
      c.kind === "idea" &&
      (c.chapter === d.chapter?.number || [c.subject, c.title, c.other].some(relevant)),
  );
  const jump = (c: Chapter, quote?: string) => d.inspect(c, quote);
  return (
    <div className="desk-inspector">
      <h3>随章资料</h3>
      <input
        className="desk-field"
        aria-label="查找人物与设定"
        placeholder="查找人物与设定"
        value={keyword}
        onChange={(e) => search(e.target.value)}
      />
      {cast.map((c) => (
        <section className="margin-note" key={c.id}>
          <small>{c.role || "人物"}</small>
          <h4>{c.name}</h4>
          <p>{[c.personality, c.motivation, c.goals, c.voice].filter(Boolean).join(" · ")}</p>
        </section>
      ))}
      {items.map((c) => {
        const ref = c.source_ref || c.source;
        const ch = d.chapters.find((r) => r.id === ref?.chapter_id);
        return (
          <section className="margin-note" key={c.id}>
            <h4>
              {c.subject} · {c.predicate}
            </h4>
            <p>{c.value}</p>
            {ch && (
              <button className="excerpt-link" onClick={() => jump(ch, ref?.quote)}>
                {ch.title} ↗
              </button>
            )}
          </section>
        );
      })}
      {[...notes, ...ideas].map((c) => (
        <button key={c.id} className="excerpt-link" onClick={() => d.setEdit(c)}>
          {cardNames[c.kind]} · {c.title}
          <br />
          {c.body.slice(0, 180)}
        </button>
      ))}
      {!cast.length && !items.length && !notes.length && !ideas.length && (
        <p className="desk-soft">暂未匹配到相关资料。</p>
      )}
      <button onClick={() => d.setMode("world")}>浏览全书设定 →</button>
    </div>
  );
}

export function Tasks({
  serial,
  d,
  job,
  memory,
  review,
  retry,
}: {
  d: Desk;
  serial?: ReactNode;
  job: GenerationJob | null;
  memory: MemoryRun | null;
  review: () => void;
  retry: () => void;
}) {
  const q = useQuery({
    queryKey: ["project-attention", d.project.id],
    queryFn: () => getProjectAttention(d.project.id),
    staleTime: 0,
  });
  return (
    <div className="desk-inspector">
      <div className="desk-line">
        <h3>任务与审核</h3>
        <button onClick={() => void q.refetch()}>刷新</button>
      </div>
      {serial}
      {job && (
        <section className="margin-note">
          <h4>正文生成</h4>
          <p>
            {job.phase_label} · {Math.round(job.progress || 0)}%
          </p>
          {job.review_bundle_id && (
            <button className="ink-primary" onClick={review}>
              打开审核包
            </button>
          )}
        </section>
      )}
      {memory && (
        <section className="margin-note">
          <h4>故事记忆</h4>
          <p>
            {memory.phase_label} · {Math.round(memory.progress || 0)}%
          </p>
          {["failed", "needs_retry"].includes(memory.status) && <button onClick={retry}>重试</button>}
        </section>
      )}
      {q.data?.items.map((row) => (
        <section key={row.id} className="margin-note">
          <h4>{row.title}</h4>
          <p>{row.detail}</p>
          {row.chapter_id && (
            <button
              onClick={() => {
                const c = d.chapters.find((c) => c.id === row.chapter_id);
                if (c) d.goto(c);
              }}
            >
              查看章节
            </button>
          )}
          {row.kind === "proposal" && <button onClick={() => d.panel("chat")}>查看对话</button>}
        </section>
      ))}
      {q.isError ? (
        <p>任务读取失败</p>
      ) : (
        !job &&
        !memory &&
        !q.data?.total && <p className="desk-soft">{q.isLoading ? "正在读取…" : "没有待处理的任务"}</p>
      )}
    </div>
  );
}

type Revision = {
  id: string;
  revision_number: number;
  content: string;
  created_at: string;
  source_type: string;
};
export function Proof({
  d,
  onExport,
  onReview,
  reviewAvailable,
}: {
  d: Desk;
  onExport: () => void;
  onReview: () => void;
  reviewAvailable: boolean;
}) {
  const [page, setPage] = useState(0);
  const [pick, setPick] = useState("");
  const ch = d.chapter;
  const q = useQuery({
    queryKey: ["revisions", ch?.id, ch?.revision_id, page],
    enabled: !!ch,
    queryFn: () =>
      apiRequest<Revision[]>(
        "/chapters/" + ch!.id + "/revisions?limit=20&offset=" + page * 20 + "&newest=true",
      ),
  });
  const rows = Array.isArray(q.data) ? q.data : [];
  const revision = rows.find((r) => r.id === pick) || rows.find((r) => r.id !== ch?.revision_id) || rows[0];
  return (
    <div className="folio-page">
      <div className="desk-line">
        <h2>章节校样</h2>
        <button onClick={onExport}>导出项目 ZIP</button>
      </div>
      {reviewAvailable && (
        <button className="ink-primary" onClick={onReview}>
          打开生成审核包
        </button>
      )}
      {ch ? (
        <>
          <div className="desk-actions">
            <h3>{ch.title}</h3>
            <button onClick={() => d.goto(ch)}>去写作</button>
          </div>
          <div className="desk-line">
            <strong>修订历史</strong>
            <div>
              <button disabled={!page} onClick={() => setPage(page - 1)}>
                较新
              </button>
              <button disabled={rows.length < 20} onClick={() => setPage(page + 1)}>
                更早
              </button>
            </div>
          </div>
          {revision ? (
            <>
              <select
                className="desk-field"
                aria-label="选择修订"
                value={revision.id}
                onChange={(e) => setPick(e.target.value)}
              >
                {rows.map((r) => (
                  <option value={r.id} key={r.id}>
                    第 {r.revision_number} 版 · {new Date(r.created_at).toLocaleString()}{" "}
                    {r.id === ch.revision_id ? " · 当前" : ""}
                  </option>
                ))}
              </select>
              {revision.content !== d.content ? (
                <>
                  <DiffRead before={d.content} after={revision.content} />
                  <button
                    className="ink-primary"
                    onClick={() => {
                      if (!window.confirm("以这版内容新建一条草稿修订？历史版本将保留。")) return;
                      d.apply(
                        { id: ch.id, source: d.content, start: 0, end: d.content.length },
                        revision.content,
                      );
                    }}
                  >
                    恢复为新草稿
                  </button>
                </>
              ) : (
                <p className="desk-soft">与当前稿纸一致</p>
              )}
              <div className="read-version">{revision.content}</div>
            </>
          ) : (
            <p className="desk-soft">
              {q.isLoading ? "读取中…" : q.isError ? "无法读取历史版本" : "没有更多修订"}
            </p>
          )}
        </>
      ) : (
        <p>尚未创建章节。</p>
      )}
    </div>
  );
}
