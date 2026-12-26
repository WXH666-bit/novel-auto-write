import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowUpRight, History, Search } from "lucide-react";
import { analyzeProjectMemory, apiRequest } from "./api";
import { Issues, type Change, type Issue } from "./SerialWriting";
import type { Chapter, MemoryRun } from "./types";

const kinds: Record<string, string> = {
  state: "人物状态",
  relation: "关系",
  knows: "人物所知",
  belief: "误信与猜测",
  secret: "有意隐瞒",
  reader: "读者所知",
  item: "物品归属",
  event: "事件",
  thread: "伏笔",
  world: "世界规则",
  truth: "事实",
  intent: "刻意安排",
};
type Entry = Change & {
  number: number;
  chapter_id?: string;
  source: string;
  revision_id?: string;
  start?: number;
};
type Archive = {
  unindexed: number;
  state: Entry[];
  history: Entry[];
  issues: Issue[];
  impacts: { number: number; from: number; chapter_id: string; subjects: string[] }[];
};

export function ContinuityArchive({
  projectId,
  chapters,
  open,
  version,
  run,
  onRun,
}: {
  projectId: string;
  chapters: Chapter[];
  open: (chapter: Chapter, quote?: string, offset?: number) => void;
  version: number;
  run: MemoryRun | null;
  onRun?: (run: MemoryRun) => void;
}) {
  const [cut, setCut] = useState("");
  const [history, setHistory] = useState(false);
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [size, setSize] = useState(5);
  const [expanded, setExpanded] = useState(false);
  const chaptersById = new Map(chapters.map((c) => [c.id, c]));
  const q = useQuery({
    queryKey: [
      "continuity",
      projectId,
      cut,
      version,
      run?.status,
      chapters.map((c) => [c.revision_id, c.summary_status, c.status]),
    ],
    queryFn: ({ signal }) =>
      apiRequest<Archive>("/projects/" + projectId + "/continuity" + (cut ? "?through=" + cut : ""), {
        signal,
      }),
    staleTime: 0,
  });
  const backfill = useMutation({
    mutationFn: () => analyzeProjectMemory(projectId, { scope: "project", include_legacy: true }),
    onSuccess: (result) => {
      onRun?.(result);
      void q.refetch();
    },
  });
  const data = q.data;
  const entries = history ? data?.history : data?.state;
  const results = (entries || [])
    .filter(
      (r) =>
        (!filter || r.kind === filter) &&
        [r.subject, r.field, r.value, r.quote, r.cause].join(" ").includes(search.trim()),
    )
    .reverse();
  return (
    <section className="continuity-archive">
      <header>
        <History size={17} />
        <h3>故事档案</h3>
        <select
          value={cut}
          aria-label="查看截至哪章的记忆"
          onChange={(e) => {
            setCut(e.target.value);
            setSize(5);
            setExpanded(true);
          }}
        >
          <option value="">截至最新章节</option>
          <option value="0">开篇之前</option>
          {chapters.map((c) => (
            <option key={c.id} value={c.number}>
              截至第 {c.number} 章
            </option>
          ))}
        </select>
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? "收起" : "查看档案"}
        </button>
      </header>
      {q.isError && (
        <p role="alert">
          读取档案失败。
          <button type="button" onClick={() => void q.refetch()}>
            重新读取
          </button>
        </p>
      )}
      {data?.impacts.map((r) => (
        <button
          className="archive-impact"
          key={r.from + "-" + r.number}
          onClick={() => {
            const c = chaptersById.get(r.chapter_id);
            if (c) open(c, r.subjects[0]);
          }}
        >
          第 {r.from} 章的原句已更改，核对第 {r.number} 章的{r.subjects.join("、")}{" "}
          <ArrowUpRight size={13} />
        </button>
      ))}
      {expanded && (
        <>
          <div className="archive-controls">
            <div className="serial-options">
              <button
                type="button"
                aria-pressed={!history}
                onClick={() => {
                  setHistory(false);
                  if (filter === "event") setFilter("");
                  setSize(5);
                }}
              >
                当前状态
              </button>
              <button
                type="button"
                aria-pressed={history}
                onClick={() => {
                  setHistory(true);
                  setSize(5);
                }}
              >
                变化记录
              </button>
            </div>
            <select
              aria-label="档案类别"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                if (e.target.value === "event") setHistory(true);
                setSize(5);
              }}
            >
              <option value="">全部类别</option>
              {Object.entries(kinds).map(([k, label]) => (
                <option value={k} key={k}>
                  {label}
                </option>
              ))}
            </select>
            <label>
              <Search size={14} />
              <input
                type="search"
                value={search}
                aria-label="搜索故事档案"
                placeholder="人物、物品、原句…"
                onChange={(e) => {
                  setSearch(e.target.value);
                  setSize(5);
                }}
              />
            </label>
          </div>
          {!!data?.unindexed && !cut && (
            <p>
              还有 {data.unindexed} 章已确认的正文没有档案。
              <button
                type="button"
                disabled={backfill.isPending || run?.status === "running" || run?.status === "queued"}
                onClick={() => backfill.mutate()}
              >
                用模型补齐这 {data.unindexed} 章
              </button>
            </p>
          )}
          {backfill.error && <p role="alert">{backfill.error.message}</p>}
          <Issues issues={data?.issues} />
          {q.isPending ? (
            <p role="status">正在读取档案…</p>
          ) : !results.length && !q.isError ? (
            <p>
              {filter || search
                ? "没有匹配的记录。"
                : history
                  ? "这一时期还没有变化记录。"
                  : "暂无状态记录。确认章节后整理故事记忆，或在设定中添加标注。"}
            </p>
          ) : null}
          {results.slice(0, size).map((r, i) => {
            const chapter = chaptersById.get(r.chapter_id || "");
            return (
              <article key={i}>
                <div>
                  <small>{kinds[r.kind] || r.kind}</small>
                  <strong>{r.subject}</strong>
                  {r.field && r.field !== r.subject && <span>{r.field}</span>}
                  {chapter ? (
                    <button type="button" onClick={() => open(chapter, r.quote)}>
                      {r.source} · 第 {r.number} 章<ArrowUpRight size={12} />
                    </button>
                  ) : (
                    <small>{r.source}</small>
                  )}
                </div>
                <p>
                  {r.before && <span>{r.before} → </span>}
                  {r.value}
                </p>
                {(r.story_time || r.cause) && (
                  <small>{[r.story_time, r.cause].filter(Boolean).join(" · ")}</small>
                )}
                {r.quote && <blockquote>{r.quote}</blockquote>}
              </article>
            );
          })}
          {results.length > size && (
            <button type="button" onClick={() => setSize(size + 10)}>
              再看 {Math.min(results.length - size, 10)} 条
            </button>
          )}
        </>
      )}
    </section>
  );
}
