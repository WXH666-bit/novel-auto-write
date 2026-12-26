import { useRef, useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { ArrowRight, Check, FileText, Loader2, PencilLine, Sparkles } from "lucide-react";
import { apiRequest, createClientId } from "./api";
import type { Writing } from "./SerialWriting";
import type { ManuscriptInput } from "./writingIntent";

type Source = { chapter_id: string; revision_id: string; number: number; title: string };
type Part = { line: number; title: string; beat: string };
type Preview = {
  mode: "adapt" | "split";
  first: number;
  last: number;
  target_words: number;
  sources: Source[];
  sections: (Part & { sample: string; length: number })[];
  reason: string;
};
export type ManuscriptTask = {
  mode: "adapt" | "split";
  request_id: string;
  instruction: string;
  after_number: number;
  count: number;
  target_words: number;
  provider_id?: string;
  source_plan: { sources: Source[]; sections: Part[] };
};

function inspectDraft(projectId: string, request: ManuscriptInput & { provider_id?: string }) {
  return apiRequest<Preview>("/projects/" + projectId + "/writing-plan", {
    method: "POST",
    body: JSON.stringify(request),
  });
}

export function useManuscriptPlan(projectId: string) {
  return useMutation({
    mutationFn: (request: ManuscriptInput & { provider_id?: string }) => inspectDraft(projectId, request),
  });
}

type Props = { w: Writing; provider: string; providerField: ReactNode; onSubmitted: () => void };

export function ManuscriptPlan({ w, provider, providerField, onSubmitted }: Props) {
  const { data, error, isPending, variables } = w.inspect;
  if (!variables) return null;
  if (isPending)
    return (
      <div className="ms-reading" role="status">
        <Loader2 size={17} className="spin" />
        {variables.refine ? "正在推敲情节与分章…" : "正在核对原文与目录…"}
      </div>
    );
  if (error || !data)
    return (
      <>
        {providerField}
        <p role="alert">{error?.message || "无法读取稿件，请重新分析。"}</p>
        <div className="serial-cta">
          {variables.refine && (
            <button type="button" onClick={() => w.inspect.mutate({ ...variables, refine: false })}>
              按原文标题读取
            </button>
          )}
          {provider && (
            <button
              type="button"
              className="serial-primary"
              onClick={() => w.inspect.mutate({ ...variables, provider_id: provider, refine: true })}
            >
              <Sparkles size={14} />让 Agent 重新分析
            </button>
          )}
          <button type="button" onClick={() => w.show(false)}>
            返回修改要求
          </button>
        </div>
      </>
    );
  return (
    <EditPlan
      key={w.inspect.submittedAt}
      w={w}
      provider={provider}
      providerField={providerField}
      onSubmitted={onSubmitted}
      data={data}
      input={variables}
    />
  );
}

function EditPlan({
  w,
  provider,
  providerField,
  onSubmitted,
  data,
  input,
}: Props & { data: Preview; input: ManuscriptInput }) {
  const [parts, setParts] = useState(data.sections);
  const [mode, setMode] = useState(data.mode);
  const [words, setWords] = useState(String(data.target_words));
  const [index, setIndex] = useState(-1);
  const [instruction, setInstruction] = useState(input.instruction);
  const [first, setFirst] = useState(data.first);
  const [last, setLast] = useState(data.last);
  const request = useRef({ id: "", value: "" });
  const packed = data.sources.length === 1 && parts.length > 1;
  const base = data.sources[0].number;
  const split = mode === "split";
  const next = w.preview;
  const start = split ? base : first;
  const end = split ? base + parts.length - 1 : last;
  const count = end - start + 1;
  const action = split
    ? "拆分"
    : parts.slice(start - base, end - base + 1).every((p) => p.length < +words * 0.65)
      ? "扩写"
      : "改写";
  const refine = useMutation({
    mutationFn: async () => {
      // Keep the original sheet range so a narrowed selection cannot shift outline rows.
      const result = await inspectDraft(w.projectId, {
        ...input,
        target_words: +words,
        instruction,
        provider_id: provider,
        refine: true,
      });
      if (
        result.sections.length !== parts.length ||
        result.sources.length !== data.sources.length ||
        result.sources.some(
          (s, i) =>
            s.chapter_id !== data.sources[i].chapter_id || s.revision_id !== data.sources[i].revision_id,
        ) ||
        result.sections.some((part, i) => part.line !== parts[i].line)
      ) {
        throw new Error("稿件结构已变化，请返回对话重新规划。");
      }
      return result;
    },
    onSuccess: (result) => {
      // Never erase author edits if a plan arrives while the author is typing.
      setParts((current) =>
        current.map((p, i) => ({
          ...p,
          beat: p.beat || result.sections[i].beat,
        })),
      );
    },
  });
  const unsaved = data.sources.some((s) => w.hasLocalDraft(s.chapter_id));
  const stale = data.sources.some(
    (s) =>
      !w.chapters.some(
        (c) =>
          c.id === s.chapter_id &&
          c.revision_id === s.revision_id &&
          c.number === s.number &&
          c.title === s.title &&
          c.status === "draft",
      ),
  );
  const warning = unsaved
    ? "请先保存稿纸，再核对方案。"
    : stale
      ? "原稿已变化，请返回对话重新规划。"
      : !split && (!Number.isInteger(+words) || +words < 200 || +words > 12000)
        ? "每章目标为 200 至 12000 字。"
        : !instruction.trim()
          ? "请填写改稿要求。"
          : parts.some((p) => !p.title.trim())
            ? "章名不能为空。"
            : "";
  const blocked = warning || (!split && !provider);
  function submit() {
    if (blocked || w.active || w.post.isPending || refine.isPending) return;
    const body = {
      mode,
      instruction: instruction.trim(),
      provider_id: split ? undefined : provider,
      count,
      after_number: start - 1,
      target_words: split ? 2000 : +words,
      source_plan: {
        sources: data.sources,
        sections: parts.map(({ line, title, beat }) => ({
          line,
          title: title.trim(),
          beat: split ? "" : beat.trim(),
        })),
      },
    };
    const value = JSON.stringify(body);
    if (request.current.value !== value) request.current = { value, id: createClientId() };
    w.post.mutate({ ...body, request_id: request.current.id }, { onSuccess: onSubmitted });
  }
  const update = (i: number, patch: Partial<Part>) =>
    setParts((old) => old.map((p, k) => (k === i ? { ...p, ...patch } : p)));
  return (
    <>
      <header className="ms-intro">
        <span>
          <FileText size={14} />
          {packed ? "在一张稿纸里识别到 " + parts.length + " 章" : "已读取 " + parts.length + " 张草稿"}
        </span>
        <strong>
          {split
            ? "按原文拆成 " + count + " 章"
            : (packed ? "拆章并" : "") +
              action +
              (count === 1 ? "第 " + start + " 章" : "第 " + start + " – " + end + " 章")}
        </strong>
        {!split && (refine.data?.reason || data.reason) && <p>{refine.data?.reason || data.reason}</p>}
      </header>
      {next && <p>这张稿纸在目录里只占一章。拆开后，从第 {end + 1} 章开始规划续写。</p>}
      {packed && !next && (
        <div className="serial-options">
          <button
            type="button"
            aria-pressed={!split}
            onClick={() => {
              if (data.mode === "split" && instruction === input.instruction)
                setInstruction("沿用原文的情节和人物关系，逐章扩写成正文。");
              setMode("adapt");
            }}
          >
            拆分并改写
          </button>
          <button type="button" aria-pressed={split} onClick={() => setMode("split")}>
            只拆分原文
          </button>
        </div>
      )}
      {!split && (
        <>
          <div className="ms-tools">
            <details className="serial-instruction">
              <summary aria-label="编辑改稿要求">
                <PencilLine size={13} />
                <span>{instruction || "写作要求"}</span>
              </summary>
              <textarea
                aria-label="改稿要求"
                rows={3}
                maxLength={6000}
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
              />
            </details>
            {!split && provider && !input.refine && !refine.isSuccess && parts.some((p) => !p.beat) && (
              <button
                type="button"
                className="ms-refine"
                aria-label="让 Agent 细化章纲"
                disabled={!!warning || w.post.isPending || refine.isPending}
                onClick={() => refine.mutate()}
              >
                {refine.isPending ? (
                  <>
                    <Loader2 size={14} className="spin" />
                    细化中…
                  </>
                ) : (
                  <>
                    <Sparkles size={14} />
                    细化章纲
                  </>
                )}
              </button>
            )}
            {!split && refine.error && <p role="alert">{refine.error.message}</p>}
          </div>
          <div className="ms-settings">
            {parts.length > 1 && (
              <div>
                <select
                  aria-label="改稿起始章"
                  value={first}
                  onChange={(e) => {
                    setFirst(+e.target.value);
                    setLast(Math.max(last, +e.target.value));
                  }}
                >
                  {parts.map((_, i) => (
                    <option key={i} value={base + i}>
                      第 {base + i} 章
                    </option>
                  ))}
                </select>
                至
                <select aria-label="改稿结束章" value={last} onChange={(e) => setLast(+e.target.value)}>
                  {parts.map(
                    (_, i) =>
                      base + i >= first && (
                        <option key={i} value={base + i}>
                          第 {base + i} 章
                        </option>
                      ),
                  )}
                </select>
              </div>
            )}
            <label>
              每章
              <input
                aria-label="每章目标字数"
                type="number"
                min={200}
                max={12000}
                value={words}
                onChange={(e) => setWords(e.target.value)}
              />
              字
            </label>
          </div>
        </>
      )}
      <div className="serial-plan ms-list">
        {parts.map((part, i) => {
          const n = base + i;
          const selected = n >= start && n <= end;
          const edit = i === index;
          return (
            <div key={part.line} data-selected={selected}>
              <button
                type="button"
                className="serial-beat"
                aria-expanded={edit}
                aria-label={"核对第" + n + "章原稿"}
                onClick={() => setIndex(edit ? -1 : i)}
              >
                <span>{String(n).padStart(2, "0")}</span>
                <strong>
                  {part.title || "填写章名"} <em>{selected ? part.length + " 字" : "保留原文"}</em>
                </strong>
                {edit ? <Check size={14} /> : <PencilLine size={13} />}
                {!edit && <small>{(!split && part.beat) || part.sample}</small>}
              </button>
              {edit && (
                <>
                  <input
                    aria-label={"第" + n + "章标题"}
                    maxLength={80}
                    value={part.title}
                    disabled={!packed && !selected}
                    onChange={(e) => update(i, { title: e.target.value })}
                  />
                  <blockquote>
                    {part.sample}
                    {part.length > part.sample.length ? "…" : ""}
                  </blockquote>
                  {!split && selected && (
                    <textarea
                      rows={3}
                      maxLength={800}
                      value={part.beat}
                      aria-label={"第" + n + "章改写重点"}
                      placeholder="本章要保留或加强的细节"
                      onChange={(e) => update(i, { beat: e.target.value })}
                    />
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
      {!split && providerField}
      {warning && <p role="alert">{warning}</p>}
      <div className="serial-actions ms-submit">
        {next && (
          <button type="button" disabled={w.post.isPending} onClick={() => w.start(next)}>
            当作同一章接写
          </button>
        )}
        <small>
          {packed
            ? "整稿将拆为 " + parts.length + " 章，原稿保留在第 " + base + " 章修订历史。"
            : "逐章保存新草稿，原文保留在修订历史。"}
          {split && !next ? "不生成正文。" : ""}
        </small>
        <button
          className="serial-primary"
          type="button"
          disabled={!!blocked || w.post.isPending || w.active || refine.isPending}
          onClick={submit}
        >
          {next ? "拆分并规划续写" : "确认" + action + " " + count + " 章"}
          {w.post.isPending ? <Loader2 className="spin" size={14} /> : <ArrowRight size={15} />}
        </button>
      </div>
    </>
  );
}
