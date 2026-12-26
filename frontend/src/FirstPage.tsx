import { useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Feather,
  FileUp,
  Loader2,
  PenLine,
  RefreshCcw,
  Sparkles,
  X,
} from "lucide-react";
import { apiRequest } from "./api";
import { useQuickConnect } from "./QuickConnect";
import { PaperBoat } from "./AgentWelcome";
import type { ProviderProfile, StartMode } from "./types";

export type BookStart = {
  mode: StartMode;
  title: string;
  logline: string;
  genre: string;
  tone: string;
  chapterTitle?: string;
  opening?: string;
  file?: File;
};
type Opening = { title: string; chapter_title: string; genre: string; style: string; opening: string };

const ideaSample = "父亲去世七年后，守塔人收到一封他的来信。邮戳上的日期是明天。";
const sampleOpenings = [
  "信是晾在渔网上的。\n\n林渡把信取下来时，墨水还沾手。他认得那个「渡」字，最后一笔总要拐个弯，像一条鱼的尾巴。\n\n父亲已经去世七年了。",
  "“明天的邮船，今天就到了？”\n\n邮差笑了，伸手来拿信。等他看清寄信人的名字，手却缩了回去。\n\n“小渡，这封信你可千万别在塔里拆。”",
];

export function FirstPage({
  onStart,
  provider,
  busy,
  onClose,
}: {
  onStart: (input: BookStart) => void;
  provider?: ProviderProfile;
  busy: boolean;
  onClose?: () => void;
}) {
  const [idea, setIdea] = useState("");
  const [sample, setSample] = useState(false);
  const [previous, setPrevious] = useState<Opening | null>(null);
  const [draft, setDraft] = useState<Opening | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const connect = useQuickConnect();
  const pending = running || busy;
  const starter = { mode: "blank" as const, title: "未命名小说", logline: "", genre: "", tone: "" };
  const preview = async (profile?: ProviderProfile) => {
    if (!idea.trim() || pending) return;
    setError("");
    if (sample) {
      setPrevious(draft);
      setDraft(
        previous ?? {
          title: "明日来信",
          chapter_title: "没有邮票的信",
          genre: "悬疑",
          style: "克制，留白",
          opening: sampleOpenings[draft ? 1 : 0],
        },
      );
      return;
    }
    if (!profile?.id) {
      connect({ label: "测试并试写", run: (p) => void preview(p) });
      return;
    }
    setRunning(true);
    try {
      const result = await apiRequest<Opening>("/projects/opening-preview", {
        method: "POST",
        body: JSON.stringify({ idea: idea.trim(), previous: draft?.opening, provider_id: profile.id }),
      });
      setPrevious(draft);
      setDraft(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "试写失败，你可以保留灵感继续写。");
    } finally {
      setRunning(false);
    }
  };
  const fields = [
    ["title", "书名", 80],
    ["chapter_title", "首章标题", 80],
    ["genre", "类型", 80],
    ["style", "文风", 150],
  ] as const;
  return (
    <section className="first-leaf" aria-label="从灵感开始">
      <div className="leaf-art">
        <PaperBoat />
      </div>
      <header>
        <p className="leaf-eyebrow">{sample ? "体验本 · 预设范文" : draft ? "第一章 · 试写" : "新故事"}</p>
        <h1>{draft ? draft.title || "未命名小说" : "从一句灵感开始"}</h1>
        {onClose && (
          <button
            className="quiet-icon leaf-close"
            type="button"
            aria-label="收起新故事"
            disabled={pending}
            onClick={onClose}
          >
            <X size={17} />
          </button>
        )}
      </header>
      {!draft ? (
        <div className="leaf-input">
          <textarea
            rows={3}
            maxLength={3000}
            aria-label="故事灵感或正文"
            value={idea}
            disabled={pending}
            placeholder="写下脑海里的一个画面，或直接写第一句…"
            onChange={(e) => {
              setIdea(e.target.value);
              setPrevious(null);
              setError("");
              setSample(false);
            }}
          />
          <div className="leaf-meta">
            <span>
              {sample ? "使用示例，不调用模型" : provider?.id ? provider.name : "自己写无需连接模型"}
            </span>
            {previous && (
              <button
                type="button"
                className="text-button"
                disabled={pending}
                onClick={() => {
                  setDraft(previous);
                  setPrevious(null);
                  setError("");
                }}
              >
                回到试写
              </button>
            )}
            {!idea && (
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setSample(true);
                  setIdea(ideaSample);
                  setError("");
                }}
              >
                <Sparkles size={14} />
                免配置体验
              </button>
            )}
            {sample && (
              <button
                type="button"
                disabled={pending}
                className="text-button"
                onClick={() => {
                  setSample(false);
                  setPrevious(null);
                  setIdea("");
                }}
              >
                退出示例
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="leaf-input">
            <textarea
              rows={7}
              aria-label="试写正文"
              maxLength={10000}
              disabled={pending}
              value={draft.opening}
              onChange={(e) => setDraft({ ...draft, opening: e.target.value })}
            />
            <div className="leaf-meta">
              {previous && !sample ? (
                <button
                  type="button"
                  className="text-button"
                  disabled={pending}
                  onClick={() => {
                    setPrevious(draft);
                    setDraft(previous);
                    setError("");
                  }}
                >
                  <RefreshCcw size={13} />
                  切换两版
                </button>
              ) : (
                <span>还没写入正文</span>
              )}
              <span>{draft.opening.trim().length} 字</span>
            </div>
          </div>
          <details className="leaf-settings">
            <summary>
              {draft.chapter_title} · {draft.genre}
              <PenLine size={13} /> 编辑书名和设定
            </summary>
            <div>
              {fields.map(([key, name, max]) => (
                <label className="field" key={key}>
                  <span>{name}</span>
                  <input
                    value={draft[key]}
                    maxLength={max}
                    disabled={pending}
                    onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                  />
                </label>
              ))}
            </div>
          </details>
        </>
      )}
      {error && (
        <p role="alert" className="leaf-error">
          {error}
        </p>
      )}
      <div className="leaf-actions">
        {draft ? (
          <>
            <button
              type="button"
              disabled={pending}
              className="text-button"
              onClick={() => {
                setPrevious(draft);
                setDraft(null);
                setError("");
              }}
            >
              <ArrowLeft size={15} />
              返回灵感
            </button>
            <button
              type="button"
              disabled={pending}
              className="text-button"
              onClick={() => void preview(provider)}
            >
              <RefreshCcw size={14} />
              换个写法
            </button>
            <button
              type="button"
              className="button button-primary"
              disabled={
                pending || !draft.opening.trim() || !draft.title.trim() || !draft.chapter_title.trim()
              }
              onClick={() =>
                onStart({
                  ...starter,
                  title: draft.title.trim(),
                  logline: idea,
                  genre: draft.genre,
                  tone: draft.style,
                  opening: draft.opening,
                  chapterTitle: "第一章 · " + draft.chapter_title.trim(),
                })
              }
            >
              {pending ? <Loader2 size={15} className="spin" /> : <Check size={16} />}
              {running ? "试写中…" : "采用这个开头"}
            </button>
          </>
        ) : (
          <>
            <input
              ref={file}
              type="file"
              hidden
              accept=".txt,.md,.markdown"
              aria-label="选择新书旧稿"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                if (!f.size || !/\.(txt|md|markdown)$/i.test(f.name)) {
                  setError("请选择有内容的 TXT 或 Markdown 文件。");
                  return;
                }
                onStart({
                  ...starter,
                  mode: "import",
                  title: f.name.replace(/\.[^.]+$/, "").slice(0, 255) || "未命名小说",
                  file: f,
                });
              }}
            />
            <button
              type="button"
              className="text-button"
              disabled={pending}
              onClick={() => file.current?.click()}
            >
              <FileUp size={15} />
              导入旧稿
            </button>
            <button
              type="button"
              className="text-button"
              disabled={pending}
              onClick={() => onStart({ ...starter, opening: idea.trim() ? idea : undefined })}
            >
              <Feather size={15} />
              {idea.trim() ? "当作正文写" : "自己写"}
            </button>
            <button
              type="button"
              className="button button-primary"
              disabled={pending || !idea.trim()}
              onClick={() => void preview(provider)}
            >
              {running ? (
                <>
                  <Loader2 className="spin" size={16} />
                  正在试写…
                </>
              ) : (
                <>
                  试写开头
                  <ArrowRight size={16} />
                </>
              )}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
