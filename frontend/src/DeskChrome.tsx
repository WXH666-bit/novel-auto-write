import { useId, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  BookOpenCheck,
  Check,
  Feather,
  FolderOpen,
  Globe,
  Lightbulb,
  Network,
  NotebookPen,
  PanelLeft,
  PanelRight,
  PenLine,
  Plus,
  Scan,
  Settings2,
  Sparkles,
  Users,
  Waypoints,
  X,
} from "lucide-react";
import type { GuideAction } from "./writingGuide";
import { studioImageUrl, updateProject } from "./api";
import { coverFor, uploadImage, type Cover, type Desk } from "./desk";
import type { Project, StudioMode } from "./types";

const sections = [
  ["manuscript", "写作", Feather],
  ["planning", "构思", Lightbulb],
  ["characters", "世界", Globe],
  ["threads", "脉络", Waypoints],
  ["proof", "校样", BookOpenCheck],
] as const;

export function WorkspaceTabs({
  mode,
  change,
  simple,
}: {
  mode: StudioMode;
  change: (mode: StudioMode) => void;
  simple: boolean;
}) {
  const [expanded, expand] = useState(false);
  const compact = simple && mode === "manuscript" && !expanded;
  const active =
    mode === "story-map"
      ? "threads"
      : mode === "global-diff"
        ? "proof"
        : mode === "world" || mode === "memory"
          ? "characters"
          : mode;
  return (
    <nav className="desk-spaces" aria-label="创作空间">
      {(compact ? sections.slice(0, 1) : sections).map(([key, label, Icon]) => (
        <button
          key={key}
          aria-pressed={active === key}
          onClick={() => {
            change(key);
            window.dispatchEvent(new CustomEvent("story-studio-mobile-panel", { detail: "content" }));
          }}
        >
          <Icon size={16} />
          {label}
        </button>
      ))}
      {compact && (
        <button type="button" onClick={() => expand(true)}>
          <FolderOpen size={15} />
          创作工具
        </button>
      )}
    </nav>
  );
}

export function BookArt({
  project,
  cover = coverFor(project),
  image = project.cover_image_id,
}: {
  project: Project;
  cover?: Cover;
  image?: string | null;
}) {
  const id = useId().replace(/:/g, "");
  const sea = cover === "mist";
  return (
    <div aria-hidden="true" className={"book-art jacket-" + cover + (image ? " jacket-photo" : "")}>
      {image ? (
        <img src={studioImageUrl(image)} alt="" />
      ) : (
        <svg viewBox="0 0 240 173" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
          <defs>
            <linearGradient id={id + "hill"} x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".47" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={id + "shore"} x1="1" y1=".2" x2="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".94" />
              <stop offset="1" stopColor="currentColor" stopOpacity=".22" />
            </linearGradient>
          </defs>
          <circle cx="170" cy="66" r={cover === "dusk" ? 25 : 15} fill="var(--sun)" opacity=".85" />
          {cover === "stars" ? (
            <>
              <ellipse
                cx="170"
                cy="66"
                rx="33"
                ry="6"
                stroke="currentColor"
                opacity=".64"
                fill="none"
                transform="rotate(-22 170 66)"
              />
              {Array.from({ length: 42 }, (_, i) => (
                <circle
                  key={i}
                  cx={(i * 149) % 240}
                  cy={(i * i * 41) % 134}
                  r={i % 7 === 0 ? 1.35 : 0.65}
                  fill="currentColor"
                  opacity=".8"
                />
              ))}
            </>
          ) : (
            <path
              d="M84 74q3-1 6 2q3-5 7-4M97 65q4-1 6 2q3-5 7-4M77 63q2 0 4 2q2-4 5-3"
              stroke="currentColor"
              fill="none"
              opacity=".78"
            />
          )}
          <path
            d="M0 71L27 85 37 80 60 95 71 92 89 105 117 108 163 94 186 85 198 91 220 72 240 63V135H0Z"
            fill={"url(#" + id + "hill)"}
            opacity=".57"
          />
          <path
            d="M0 92L28 102 39 98 70 113 102 115 134 121 167 114 194 100 219 95 240 84V142H0Z"
            fill={"url(#" + id + "hill)"}
          />
          {cover === "peaks" && (
            <path
              d="M0 102L37 120 76 114 112 121 142 92 151 89 160 74 176 82 187 49 198 72 203 65 223 92 240 69V161H0Z"
              fill={"url(#" + id + "shore)"}
            />
          )}
          {cover === "dusk" &&
            Array.from({ length: 16 }, (_, i) => (
              <rect
                key={i}
                x={i * 15}
                y={126 - ((i * 37) % 40)}
                width={12 + (i % 4)}
                height={((i * 37) % 40) + 8}
                fill="currentColor"
                opacity={0.2 + (i % 4) * 0.07}
              />
            ))}
          {sea && (
            <g fill="var(--sky)" stroke="currentColor" strokeWidth="1.15">
              <path d="M185 118L190 77H196L201 118Z M190 76V69H196V76Z M188 76H198V78H188Z" />
              <path d="M187 69L193 64 199 69Z" fill="var(--sun)" />
              <path d="M193 64V60 M193 84V89 M193 98V101" />
              <path
                d="M195 78L199 116H201L196 78Z M173 119V108H186V119Z M171 108L176 103H186V108Z"
                fill="currentColor"
              />
              <path d="M190 71L75 62V80L190 73Z" stroke="none" fill="#fffdf4" opacity=".5" />
            </g>
          )}
          <path
            d="M240 96L226 100 221 107 211 110 206 115 187 114 172 116 165 114 155 123 141 127 136 134 121 136 160 138 179 136 207 141H240Z"
            fill={"url(#" + id + "shore)"}
          />
          <path
            d="M240 116L223 120 219 124 197 127 188 134 165 139 213 139 219 143 240 145Z"
            fill={"url(#" + id + "shore)"}
          />
          <path
            d="M8 145H43M53 136H81M72 142H122M95 152H122M155 154H200M189 149H216M63 158H87M14 164H63M107 168H144M121 145H170M141 143H158M163 164H181"
            stroke="currentColor"
            opacity=".29"
          />
          {cover !== "stars" && (
            <g fill="currentColor">
              <path d="M32 150q16 4 33-1l-5 4H37Z M49 148H38L49 132Z" />
              <path d="M49 131V151" stroke="currentColor" />
            </g>
          )}
        </svg>
      )}
      <strong>{project.title}</strong>
    </div>
  );
}

export function BookHeader({ d }: { d: Desk }) {
  const [options, setOptions] = useState(false);
  const cache = useQueryClient();
  const rename = useMutation({
    mutationFn: (title: string) => updateProject(d.project.id, { title }),
    onSuccess: (saved) => {
      cache.setQueryData<Project[]>(["projects"], (books) =>
        books?.map((book) => (book.id === saved.id ? { ...book, title: saved.title } : book)),
      );
      setOptions(false);
    },
    onError: (error) => d.notify("error", error.message || "保存书名失败"),
  });
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button
        type="button"
        className="jacket-button"
        aria-label={"更换封面 · " + d.project.title}
        title="编辑书名和封面"
        aria-expanded={options}
        onClick={() => setOptions((v) => !v)}
      >
        <BookArt project={d.project} cover={d.book.cover} image={d.book.image_id} />
        <span>
          <PenLine size={13} />
        </span>
      </button>
      {options && (
        <div className="jacket-choices">
          <form
            className="jacket-title"
            onSubmit={(e) => {
              e.preventDefault();
              const title = String(new FormData(e.currentTarget).get("title") || "").trim();
              if (title && title !== d.project.title && !rename.isPending) rename.mutate(title);
            }}
          >
            <input
              name="title"
              aria-label="书名"
              placeholder="输入书名"
              required
              maxLength={255}
              defaultValue={d.project.title === "未命名小说" ? "" : d.project.title}
              readOnly={rename.isPending}
            />
            <button type="submit" title="保存书名" aria-label="保存书名" disabled={rename.isPending}>
              <Check size={15} />
            </button>
          </form>
          {(["mist", "peaks", "stars", "dusk"] as Cover[]).map((key, i) => (
            <button
              key={key}
              onClick={async () => {
                if (await d.save({ cover: key, image_id: null })) setOptions(false);
              }}
            >
              {["雾港", "远山", "星轨", "落日"][i]}
            </button>
          ))}
          <label>
            {busy ? "上传中…" : "上传封面"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={busy}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setBusy(true);
                try {
                  const image_id = await uploadImage(d.project.id, file, "cover");
                  if (await d.save({ image_id })) setOptions(false);
                } catch (e) {
                  d.notify("error", e instanceof Error ? e.message : "上传失败");
                } finally {
                  setBusy(false);
                }
              }}
            />
          </label>
        </div>
      )}
    </>
  );
}

export function DeskTools({
  d,
  pending,
  next,
  onRewrite,
  onNew,
}: {
  d: Desk;
  pending: number;
  next: GuideAction;
  onRewrite: () => void;
  onNew: () => void;
}) {
  const mode = d.mode;
  const world = ["characters", "world", "memory"].includes(mode);
  const plot = ["threads", "story-map"].includes(mode);
  const proof = ["proof", "global-diff"].includes(mode);
  const nav = (key: StudioMode, title: string, icon?: ReactNode) => (
    <button aria-pressed={mode === key} onClick={() => d.setMode(key)}>
      {icon}
      {title}
    </button>
  );
  return (
    <div className="desk-tools">
      <button
        className="rail-trigger"
        title="目录"
        aria-label="展开或收起目录"
        onClick={() => {
          if (matchMedia("(max-width: 1080px)").matches) d.setMenu(!d.menu);
          else d.adjust({ left: !d.prefs.left });
        }}
      >
        <PanelLeft size={16} />
      </button>
      <div className="desk-path">
        {mode === "manuscript" && (
          <>
            {d.chapter && (
              <button
                className="desk-forward"
                disabled={next.disabled}
                title={next.note}
                aria-label={next.label}
                onClick={next.run}
              >
                <Sparkles size={15} />
                <span>{next.label}</span>
              </button>
            )}
            {d.content.trim() && (
              <button
                title={d.selection ? "试改选中的文字" : "试改本章正文"}
                aria-label="改一改"
                disabled={next.disabled || !!d.working}
                onClick={onRewrite}
              >
                <PenLine size={15} />
                <span>{d.selection ? "改选段" : "改一改"}</span>
              </button>
            )}
            <button onClick={onNew} title="新建空白章" aria-label="新建稿纸">
              <Plus size={15} />
              <span>空白章</span>
            </button>
            {!(d.chapters.length === 1 && d.chapter?.status === "draft") && (
              <>
                <button className="desk-shortcut" onClick={() => d.setMode("characters")}>
                  <Users size={15} />
                  人物
                </button>
                <button className="desk-shortcut" onClick={() => d.setMode("story-map")}>
                  <Network size={15} />
                  故事图谱
                </button>
              </>
            )}
          </>
        )}
        {mode !== "manuscript" && mode !== "story-map" && (
          <button onClick={onNew} aria-label="新建稿纸" title="新建稿纸">
            <Plus size={15} />
          </button>
        )}
        {mode === "story-map" && nav("characters", "人物", <Users size={15} />)}
        {world && (
          <>
            {nav("characters", "人物", <Users size={15} />)}
            {nav("world", "设定", <Globe size={15} />)}
            {nav("memory", "全书记忆", <NotebookPen size={15} />)}
            {nav("story-map", "故事图谱", <Network size={15} />)}
          </>
        )}
        {plot && (
          <>
            {nav("threads", "故事线", <Waypoints size={15} />)}
            {nav("story-map", "故事图谱", <Network size={15} />)}
          </>
        )}
        {proof && (
          <>
            {nav("proof", "章节校样")}
            {nav("global-diff", "全书 Diff" + (pending ? " " + pending : ""))}
          </>
        )}
        {mode === "planning" && (
          <span className="desk-path-title">
            <FolderOpen size={15} /> 构思手记
          </span>
        )}
      </div>
      <div className="desk-right-tools">
        {pending > 0 && !proof && (
          <button className="has-diff" aria-label="全书 Diff" onClick={() => d.setMode("global-diff")}>
            校样 {pending}
          </button>
        )}
        <button
          title="排版与权限"
          aria-label="排版与权限"
          aria-pressed={d.format}
          onClick={() => d.setFormat(!d.format)}
        >
          <Settings2 size={16} />
          <span>排版</span>
        </button>
        {mode === "manuscript" && d.chapter && (
          <button title="专注写作 F9" aria-label="专注写作" onClick={() => d.setFocus(true)}>
            <Scan size={16} />
            <span>专注</span>
          </button>
        )}
        <button
          className="dock-trigger"
          title="右侧栏"
          aria-label="展开或收起右栏"
          onClick={() => d.adjust({ right: !d.prefs.right })}
        >
          <PanelRight size={16} />
        </button>
      </div>
      {d.format && <FormatMenu d={d} />}
    </div>
  );
}

export function FormatMenu({ d }: { d: Desk }) {
  const { prefs, adjust } = d;
  return (
    <>
      <button className="desk-dismiss" aria-label="关闭排版" onClick={() => d.setFormat(false)} />
      <section className="desk-popover" aria-label="稿纸设置">
        <div className="desk-line">
          <strong>稿纸设置</strong>
          <button aria-label="关闭" onClick={() => d.setFormat(false)}>
            <X size={16} />
          </button>
        </div>
        <div className="paper-tones">
          {(["paper", "warm", "night", "white"] as const).map((theme, i) => (
            <button key={theme} aria-pressed={prefs.theme === theme} onClick={() => adjust({ theme })}>
              <i data-tone={theme} />
              {["浅纸", "暖纸", "夜读", "纯白"][i]}
            </button>
          ))}
        </div>
        {(
          [
            ["size", "字号", 15, 26, 1],
            ["line", "行距", 1.4, 2.6, 0.1],
            ["gap", "阅览段距", 0, 24, 2],
            ["width", "版心", 420, 940, 20],
          ] as const
        ).map(([key, label, min, max, step]) => (
          <label className="desk-range" key={key}>
            {label}
            <input
              type="range"
              min={min}
              max={max}
              step={step}
              value={prefs[key]}
              onChange={(e) => adjust({ [key]: Number(e.target.value) })}
            />
            <span>{prefs[key]}</span>
          </label>
        ))}
        <label className="desk-line">
          宋体正文
          <input
            type="checkbox"
            checked={prefs.serif}
            onChange={(e) => adjust({ serif: e.target.checked })}
          />
        </label>
        <label className="desk-line">
          打字机模式
          <input
            type="checkbox"
            checked={prefs.typewriter}
            onChange={(e) => adjust({ typewriter: e.target.checked })}
          />
        </label>
        <label className="desk-line">
          章节助手权限
          <select
            aria-label="章节助手权限"
            value={d.book.permissions}
            disabled={!d.ready || d.saving}
            onChange={(e) => void d.save({ permissions: e.target.value as typeof d.book.permissions })}
          >
            <option value="suggest">仅建议</option>
            <option value="draft">自动写入草稿</option>
            <option value="batch">自动应用整批</option>
          </select>
        </label>
        <small>
          {d.book.permissions === "suggest"
            ? "逐次确认助手的改动。"
            : d.book.permissions === "draft"
              ? "预览后写入草稿，完成本章时确认。"
              : "章节对话结束后立即应用整批改动。"}{" "}
          全书改稿仍需确认。
        </small>
      </section>
    </>
  );
}

export function Divider({ d, side }: { d: Desk; side: "dock" | "rail" }) {
  const drag = useRef({ x: 0, size: 0 });
  const [min, max, sign] = side === "rail" ? [168, 340, 1] : [282, 530, -1];
  const resize = (v: number) => d.adjust({ [side]: Math.min(max, Math.max(min, v)) });
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      resize(drag.current.size + (e.clientX - drag.current.x) * sign);
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={side === "rail" ? "目录宽度" : "右栏宽度"}
      tabIndex={0}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={d.prefs[side]}
      className={"desk-split " + side}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { x: e.clientX, size: d.prefs[side] };
      }}
      onPointerMove={move}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          resize(d.prefs[side] + sign * (e.key === "ArrowLeft" ? -12 : 12));
        }
      }}
    />
  );
}
