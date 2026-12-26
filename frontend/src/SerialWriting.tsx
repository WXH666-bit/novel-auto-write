import { useQuickConnect } from "./QuickConnect";
import { useState, useEffect, useRef, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  CircleAlert,
  Feather,
  Files,
  Loader2,
  Pause,
  PencilLine,
  Play,
  RefreshCw,
} from "lucide-react";
import { apiRequest, createClientId } from "./api";
import type { Chapter, ProviderProfile } from "./types";
import type { WritingIntent, ManuscriptInput } from "./writingIntent";
import { ManuscriptPlan, useManuscriptPlan, type ManuscriptTask } from "./ManuscriptPlan";

type Beat = { title: string; beat: string };
export type Issue = { severity: string; message: string; suggestion?: string };
export type Change = {
  kind: string;
  subject: string;
  field: string;
  value: string;
  quote?: string;
  before?: string;
  cause?: string;
  story_time?: string;
};
type Page = {
  chapter_id: string;
  number: number;
  title: string;
  revision_id?: string;
  summary?: string;
  changes?: Change[];
  issues?: Issue[];
};
const stages = {
  planning: "正在规划",
  plan: "核对章纲",
  queued: "等待写作",
  drafting: "起草正文",
  extracting: "整理本章变化",
  revising: "修正冲突",
  auditing: "核对前后文",
  paused: "已暂停",
  failed: "写作中断",
  blocked: "需要你核对",
  review: "等你审阅",
  completed: "已完成",
  stopped: "已结束",
};
type Task = {
  id: string;
  state: "queued" | "running" | "paused" | "failed" | "awaiting_review" | "completed" | "cancelled";
  stage: keyof typeof stages;
  version: number;
  instruction: string;
  error?: string;
  first: number;
  total: number;
  pages: Page[];
  plan: Beat[];
  directive: string;
  mode: WritingIntent["mode"] | ManuscriptTask["mode"];
  target_words: number;
  provider?: string;
  warnings: Issue[];
  review_index: number | null;
};
type Command = {
  action: "start" | "pause" | "resume" | "stop" | "retry" | "accept" | "recheck" | "finish";
  directive?: string;
  plan?: Beat[];
};
type Request = WritingIntent & { request_id: string; provider_id?: string; reuse_blank?: string };
function range(first: number, total: number) {
  return "第 " + first + (total > 1 ? " – " + (first + total - 1) : "") + " 章";
}
function running(task?: Task | null) {
  return task?.state === "queued" || task?.state === "running";
}

export function useSerialWriting(
  projectId: string,
  chapters: Chapter[],
  hasLocalDraft: (id: string) => boolean,
  open: (ch: Chapter, quote?: string) => void,
) {
  const inspect = useManuscriptPlan(projectId);
  const path = "/projects/" + projectId + "/writing-tasks";
  const key = ["writing-tasks", projectId];
  const client = useQueryClient();
  const [visible, show] = useState(false);
  const [preview, edit] = useState<WritingIntent | null>(null);
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => apiRequest<{ task: Task | null }>(path + "/latest", { signal }),
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchInterval: (q) => (running(q.state.data?.task) ? 1200 : false),
  });
  const task = query.data?.task;
  const active = Boolean(task && !["completed", "cancelled"].includes(task.state));
  const tail = chapters.reduce<Chapter | undefined>(
    (latest, c) => (!latest || latest.number < c.number ? c : latest),
    undefined,
  );
  const last = tail?.number ?? 0;
  const published = task?.state === "completed";
  const pageCount = task?.pages.length ?? 0;
  useEffect(() => {
    if (!pageCount && task?.mode !== "adapt") return;
    void client.invalidateQueries({ queryKey: ["chapters", projectId] });
    void client.invalidateQueries({ queryKey: ["projects"] });
    if (published) {
      for (const prefix of [
        "project-memory",
        "project-attention",
        "story-map",
        "story-graph",
        "continuity",
        "memory-proposals",
      ]) {
        void client.invalidateQueries({ queryKey: [prefix, projectId] });
      }
    }
  }, [client, projectId, task?.id, task?.mode, pageCount, published]);
  const post = useMutation({
    mutationFn: (body: Command | Request | ManuscriptTask) => {
      if ("action" in body) {
        if (!task) throw new Error("请刷新任务进度。");
        return apiRequest<Task>(path + "/" + task.id, {
          method: "POST",
          body: JSON.stringify({ ...body, version: task.version }),
        });
      }
      return apiRequest<Task>(path, { method: "POST", body: JSON.stringify(body) });
    },
    onSuccess: async (result) => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, { task: result });
      // A packed draft must be split before the continuation can use its real end.
      edit((previous) =>
        result.mode === "split" && previous?.mode === "serial"
          ? { ...previous, after_number: previous.after_number ?? result.first + result.total - 1 }
          : null,
      );
      inspect.reset();
    },
    onError: () => {
      void query.refetch();
    },
  });
  function planDraft(input: ManuscriptInput, provider: string, followUp?: WritingIntent) {
    if (active || post.isPending || inspect.isPending) return;
    post.reset();
    edit(followUp ?? null);
    show(true);
    inspect.mutate({ ...input, provider_id: provider || undefined });
  }
  function start(intent?: WritingIntent) {
    inspect.reset();
    post.reset();
    edit(active ? null : (intent ?? { mode: "serial", count: 5, instruction: "", target_words: 2000 }));
    show(true);
  }
  function go(page: Page, quote?: string) {
    const chapter = chapters.find((c) => c.id === page.chapter_id);
    if (chapter) open(chapter, quote);
  }
  const unsaved = chapters.some(
    (c) => (!active ? c.id === tail?.id : c.number >= (task?.first ?? 1) - 1) && hasLocalDraft(c.id),
  );
  return {
    projectId,
    visible,
    show,
    start,
    preview,
    task,
    active,
    tail,
    last,
    post,
    go,
    unsaved,
    chapters,
    query,
    inspect,
    planDraft,
    hasLocalDraft,
  };
}
export type Writing = ReturnType<typeof useSerialWriting>;

export function WritingSummary({ writing: w, onOpen }: { writing: Writing; onOpen: () => void }) {
  const t = w.task;
  return (
    <button className="serial-link" type="button" onClick={onOpen}>
      <Feather size={17} />
      <span>
        <strong>{t ? range(t.first, t.total) : "连写与稿纸"}</strong>
        <small>
          {t
            ? (t.mode === "paper" ? "空白稿纸" : t.mode === "split" ? "已拆分" : stages[t.stage]) +
              " · " +
              t.pages.length +
              " / " +
              t.total
            : "规划多章或创建空白稿纸"}
        </small>
      </span>
      <ArrowRight size={14} />
    </button>
  );
}

function Prepare({
  w,
  provider,
  providerField,
  onSubmitted,
}: {
  w: Writing;
  provider: string;
  providerField: ReactNode;
  onSubmitted: () => void;
}) {
  const intent = w.preview!;
  const [mode, setMode] = useState(intent.mode);
  const [count, setCount] = useState(String(intent.count));
  const [words, setWords] = useState(String(intent.target_words));
  const [instruction, setInstruction] = useState(intent.instruction);
  const [chosenEnd, setAfter] = useState<number>();
  const after = chosenEnd ?? intent.after_number ?? w.last;
  const [reuse, setReuse] = useState(false);
  const last = w.tail;
  const serial = mode === "serial";
  const request = useRef({ body: "", id: "" });
  const canReuse =
    serial &&
    last?.status === "draft" &&
    !last.word_count &&
    !last.content?.trim() &&
    (!last.revision_id || last.word_count === 0);
  const fromBlank = canReuse && reuse;
  const first = after + (fromBlank ? 0 : 1);
  const validCount = Number.isInteger(+count) && +count > 0 && +count <= 10;
  const warning =
    after !== w.last
      ? "目前只能从书末接写。"
      : !validCount
        ? "一次可创建 1 至 10 章。"
        : serial && w.unsaved
          ? "请先保存书末稿纸。"
          : serial && (!Number.isInteger(+words) || +words < 200 || +words > 12000)
            ? "每章目标为 200 至 12000 字。"
            : "";
  const blocked = warning || (serial && !provider);
  function submit() {
    if (blocked || w.post.isPending || w.active) return;
    const body = {
      mode,
      count: +count,
      after_number: after,
      instruction: serial ? instruction.trim() || "沿用前文与设定，推进主线。" : "新建空白稿纸",
      target_words: serial ? +words : 2000,
      provider_id: serial ? provider : undefined,
      reuse_blank: fromBlank ? last?.id : undefined,
    };
    const value = JSON.stringify(body);
    if (request.current.body !== value) request.current = { body: value, id: createClientId() };
    w.post.mutate({ ...body, request_id: request.current.id }, { onSuccess: onSubmitted });
  }
  return (
    <form
      className="serial-prepare"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="serial-options">
        <button type="button" aria-pressed={serial} onClick={() => setMode("serial")}>
          <Feather size={14} />
          连写草稿
        </button>
        <button type="button" aria-pressed={!serial} onClick={() => setMode("paper")}>
          <Files size={14} />
          只建稿纸
        </button>
      </div>
      <div className="serial-route">
        <span>
          {fromBlank ? "使用末章空白稿纸" : after > 0 ? "接在第 " + after + " 章后" : "从第一章开始"}
        </span>
        {validCount && <strong>{range(first, +count)}</strong>}
      </div>
      {canReuse && (
        <label className="serial-reuse">
          <input type="checkbox" checked={reuse} onChange={(e) => setReuse(e.target.checked)} />
          从第 {w.last} 章空白稿纸开始
        </label>
      )}
      {serial && (
        <label>
          这几章怎么写
          <textarea
            rows={5}
            maxLength={6000}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder="沿用前文与设定，推进主线。"
          />
        </label>
      )}
      <div className="serial-amount">
        章节数量
        <div className="serial-count">
          {[1, 3, 5, 10].map((n) => (
            <button key={n} type="button" aria-pressed={+count === n} onClick={() => setCount(String(n))}>
              {n} 章
            </button>
          ))}
          <input
            placeholder="自定"
            aria-label="自定义章数"
            type="number"
            min={1}
            max={10}
            value={count}
            onChange={(e) => setCount(e.target.value)}
          />
        </div>
      </div>
      {serial && (
        <label className="serial-words">
          每章目标字数
          <input
            type="number"
            min={200}
            max={12000}
            value={words}
            onChange={(e) => setWords(e.target.value)}
          />
        </label>
      )}
      {serial && providerField}
      {warning && (
        <p role="alert">
          {warning}{" "}
          {after !== w.last && (
            <button type="button" onClick={() => setAfter(w.last)}>
              改从书末开始
            </button>
          )}
        </p>
      )}
      <div className="serial-cta">
        <p>{serial ? "先生成章纲，确认后逐章写入草稿。" : "创建空白章节，不调用模型。"}</p>
        <button className="serial-primary" disabled={!!blocked || w.post.isPending || w.query.isPending}>
          {serial ? "生成章纲" : "创建空白稿纸"}
          <ArrowRight size={16} />
        </button>
      </div>
    </form>
  );
}

export function Issues({ issues }: { issues?: Issue[] }) {
  return (
    <>
      {issues?.map((issue, index) => (
        <div className="serial-issue" key={index}>
          <CircleAlert size={14} />
          <div>
            {issue.message}
            {issue.suggestion && <small>{String(issue.suggestion)}</small>}
          </div>
        </div>
      ))}
    </>
  );
}

function Progress({ w, t }: { w: Writing; t: Task }) {
  const [plan, setPlan] = useState(t.plan);
  const [editing, setEditing] = useState<number | null>(null);
  const [directive, setDirective] = useState(t.directive || "");
  useEffect(() => {
    setConfirm(false);
    setEnding(false);
  }, [t.version]);
  const [ending, setEnding] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const busy = running(t);
  const reviewing = t.stage === "review";
  const planning = t.stage === "plan";
  const stopped = t.stage === "failed" || t.stage === "paused";
  const done = t.pages.length;
  const current = t.review_index ?? done;
  const invalid = plan.some((b) => !b.title.trim() || !b.beat.trim());
  const edited = t.pages.some(
    (row) =>
      row.revision_id &&
      w.chapters.some((c) => c.id === row.chapter_id && c.revision_id && c.revision_id !== row.revision_id),
  );
  const send = (action: Command["action"]) =>
    w.post.mutate({
      action,
      ...(action === "start" ? { plan } : {}),
      ...(stopped ? { directive: directive.trim() } : {}),
    });
  return (
    <>
      <header className="serial-overview">
        <div>
          <strong>{range(t.first, t.total)}</strong>
          <span>
            {t.mode === "split"
              ? "按原文拆分"
              : t.mode === "paper"
                ? "空白稿纸"
                : t.target_words + " 字 / 章"}
          </span>
        </div>
        <div className="serial-track">
          {Array.from({ length: t.total }, (_, i) => (
            <i key={i} data-state={i < current ? "done" : i === current && busy ? "writing" : ""} />
          ))}
        </div>
        <div role="status">
          <b>
            {busy && <Loader2 className="spin" size={13} />} {stages[t.stage]}
            {busy && t.plan.length > 0 && " · 第 " + (t.first + current) + " 章"}
          </b>
          <small>
            {done} / {t.total}
          </small>
        </div>
      </header>
      {(t.mode === "serial" || t.mode === "adapt") && (
        <details className="serial-instruction">
          <summary>
            写作要求{t.provider ? " · " + t.provider : ""}
            <ChevronDown size={14} />
          </summary>
          <p>{t.instruction}</p>
          {t.directive && <p>{t.directive}</p>}
        </details>
      )}
      {t.error && <p role="alert">{t.error}</p>}
      {stopped && t.plan.length > 0 && (
        <label>
          继续时补充要求
          <textarea
            rows={2}
            maxLength={2000}
            placeholder="例如，让相认再晚一章发生"
            value={directive}
            onChange={(e) => setDirective(e.target.value)}
          />
        </label>
      )}
      <Issues issues={t.warnings} />
      {planning ? (
        <div className="serial-plan">
          {plan.map((beat, i) => (
            <div key={i}>
              <button
                className="serial-beat"
                type="button"
                aria-expanded={editing === i}
                aria-label={"编辑第" + (t.first + i) + "章章纲"}
                onClick={() => setEditing(editing === i ? null : i)}
              >
                <span>{String(t.first + i).padStart(2, "0")}</span>
                <strong>{beat.title || "填写章名"}</strong>
                {editing === i ? <Check size={14} /> : <PencilLine size={13} />}
                {editing !== i && <small>{beat.beat || "填写章纲"}</small>}
              </button>
              {editing === i && (
                <>
                  <input
                    aria-label={"第" + (t.first + i) + "章标题"}
                    maxLength={80}
                    value={beat.title}
                    onChange={(e) =>
                      setPlan(plan.map((b, k) => (k === i ? { ...b, title: e.target.value } : b)))
                    }
                  />
                  <textarea
                    aria-label={"第" + (t.first + i) + "章章纲"}
                    rows={3}
                    maxLength={800}
                    value={beat.beat}
                    onChange={(e) =>
                      setPlan(plan.map((b, k) => (k === i ? { ...b, beat: e.target.value } : b)))
                    }
                  />
                </>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="serial-pages">
          {Array.from({ length: t.plan.length || done }, (_, i) => {
            const page = t.pages[i];
            const chapter = page && w.chapters.find((c) => c.id === page.chapter_id);
            return (
              <section key={i} data-active={busy && current === i}>
                <button type="button" disabled={!chapter} onClick={() => w.go(page)}>
                  <span>{page ? <Check size={13} /> : String(t.first + i).padStart(2, "0")}</span>
                  <strong>
                    {page
                      ? "第 " + page.number + " 章 · " + page.title.replace(/^第\d+章 · /, "")
                      : t.plan[i].title}
                  </strong>
                  {!!chapter?.word_count && <small>{chapter.word_count} 字</small>}
                  {page && <ArrowRight size={14} />}
                </button>
                <Issues issues={page?.issues} />
                {page?.summary ? (
                  <details>
                    <summary>
                      摘要与变化 · {page.changes?.length || 0}
                      <ChevronDown size={13} />
                    </summary>
                    <p>{page.summary}</p>
                    {page.changes?.map((r, j) => (
                      <button
                        type="button"
                        key={j}
                        className="serial-change"
                        disabled={!chapter}
                        onClick={() => w.go(page, r.quote)}
                      >
                        {r.subject} · {r.field}　{r.value}
                        <small>{r.quote}</small>
                      </button>
                    ))}
                  </details>
                ) : (
                  !page && <p>{t.plan[i]?.beat}</p>
                )}
              </section>
            );
          })}
        </div>
      )}

      {w.active && (edited || w.unsaved) && (
        <p role="alert">{w.unsaved ? "请先保存已修改的稿纸。" : "稿纸已修改，请重新核对。"}</p>
      )}
      {t.stage === "blocked" && <p>请打开相关章节修改并保存，再重新核对。已写正文会保留。</p>}
      <fieldset className="serial-actions" disabled={w.post.isPending}>
        {ending ? (
          <>
            <p>结束这次连写？{done ? "已写章节保留为草稿。" : "尚未写入正文。"}</p>
            <button onClick={() => setEnding(false)}>返回</button>
            <button onClick={() => send("stop")}>确认结束</button>
          </>
        ) : confirm && reviewing && !edited && !w.unsaved ? (
          <>
            <p>将这 {done} 章标为已完成，作为后续写作依据。</p>
            <button onClick={() => setConfirm(false)}>返回</button>
            <button className="serial-primary" onClick={() => send("accept")}>
              确认完成 {done} 章
            </button>
          </>
        ) : (
          <>
            {w.active && <button onClick={() => setEnding(true)}>{done ? "结束并保留" : "结束"}</button>}
            {busy && (
              <button onClick={() => send("pause")}>
                <Pause size={14} />
                暂停
              </button>
            )}
            {planning && (
              <button
                className="serial-primary"
                disabled={invalid || w.unsaved}
                onClick={() => send("start")}
              >
                <Play size={13} />
                按章纲写 {t.total} 章
              </button>
            )}
            {stopped && !!done && t.review_index == null && !edited && (
              <button disabled={w.unsaved} onClick={() => send("finish")}>
                审已写章节
              </button>
            )}
            {(t.stage === "blocked" || reviewing || stopped) && (
              <button
                title="保留正文，重新核对已写章节"
                disabled={w.unsaved}
                onClick={() => send("recheck")}
              >
                <RefreshCw size={13} />
                重新核对
              </button>
            )}
            {stopped && !edited && (
              <button
                className="serial-primary"
                disabled={w.unsaved}
                onClick={() => send(t.stage === "paused" ? "resume" : "retry")}
              >
                {t.stage === "paused" ? "继续" : "重试"}
              </button>
            )}
            {reviewing && !edited && (
              <button className="serial-primary" disabled={w.unsaved} onClick={() => setConfirm(true)}>
                完成这批
              </button>
            )}
            {!w.active && (
              <button className="serial-primary" onClick={() => w.start()}>
                再写一批
                <ArrowRight size={14} />
              </button>
            )}
          </>
        )}
      </fieldset>
    </>
  );
}

export function WritingPanel({
  writing: w,
  provider: bound,
  available,
  onSubmitted,
}: {
  writing: Writing;
  provider: string;
  available: ProviderProfile[];
  onSubmitted: () => void;
}) {
  const connect = useQuickConnect();
  const [choice, setChoice] = useState("");
  const provider = bound || available.find((item) => item.id === choice)?.id || "";
  const providerField =
    !bound &&
    (available.length ? (
      <label>
        本次写作模型
        <select value={provider} onChange={(event) => setChoice(event.target.value)}>
          <option value="" disabled>
            选择可用模型
          </option>
          {available.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name} · {item.default_model}
            </option>
          ))}
        </select>
      </label>
    ) : (
      <button className="serial-primary" type="button" onClick={() => connect()}>
        连接模型 <ArrowRight size={16} />
      </button>
    ));
  const preparing = w.preview && !w.active;
  const reading = !!w.inspect.variables && !w.active;
  return (
    <section className="serial-panel" aria-label="连写与稿纸">
      <header>
        <button type="button" onClick={() => w.show(false)}>
          <ArrowLeft size={15} />
          对话
        </button>
        <strong>
          {reading
            ? w.preview
              ? "核对续写起点"
              : "核对改稿计划"
            : preparing
              ? "连写与稿纸"
              : w.task?.mode === "paper"
                ? "空白稿纸"
                : w.task?.mode === "split"
                  ? "分章完成"
                  : w.task?.mode === "adapt"
                    ? "逐章改稿"
                    : "连续创作"}
        </strong>
        <button
          type="button"
          disabled={w.query.isFetching}
          aria-label="刷新写作进度"
          onClick={() => void w.query.refetch()}
        >
          <RefreshCw size={14} />
        </button>
      </header>
      <div className="serial-body">
        {w.post.error && <p role="alert">{w.post.error.message}</p>}
        {w.query.isError && <p role="alert">进度读取失败，请刷新重试。</p>}
        {reading ? (
          <ManuscriptPlan
            w={w}
            provider={provider}
            providerField={providerField}
            onSubmitted={w.preview ? () => {} : onSubmitted}
          />
        ) : preparing ? (
          <Prepare w={w} provider={provider} providerField={providerField} onSubmitted={onSubmitted} />
        ) : w.task ? (
          <Progress key={w.task.id + (w.task.stage === "plan" ? "plan" : "")} w={w} t={w.task} />
        ) : (
          <p>正在打开任务…</p>
        )}
      </div>
    </section>
  );
}
