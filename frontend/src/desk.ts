import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest, apiErrorCode, createClientId } from "./api";
import { useQuickConnect } from "./QuickConnect";
import type { Chapter, Project, StudioMode } from "./types";

export const cardNames = {
  idea: "灵感",
  scene: "场景",
  branch: "推演",
  plan: "未来计划",
  world: "设定",
  truth: "故事真相",
  knows: "人物所知",
  reader: "读者所知",
  relation: "关系变化",
  intent: "刻意安排",
};
export const trackNames = ["主线", "人物成长", "感情线", "反派行动", "伏笔", "世界事件"];
export type Kind = keyof typeof cardNames;
export interface Card {
  id: string;
  kind: Kind;
  title: string;
  body: string;
  chapter: number;
  until?: number | null;
  track: string;
  subject: string;
  other: string;
  quote: string;
  image_id?: string | null;
  x: number;
  y: number;
  stage: "seed" | "advance" | "payoff";
}
export type Cover = NonNullable<Project["cover"]>;
export type Notebook = {
  version: number;
  cards: Card[];
  voice: string;
  cover: Cover;
  image_id?: string | null;
  viewpoints: Record<string, string>;
  outline: string;
  permissions: "suggest" | "draft" | "batch";
};
export type Advice = {
  original?: string;
  title: string;
  text: string;
  quote?: string;
  source?: string;
  chapter_id?: string;
  revision_id?: string;
};
export type EditorAction = "continue" | "rewrite" | "check" | "voice" | "branch" | "learn";
export type Panel = "chat" | "notes" | "refs" | "tasks";
export type DeskPrefs = {
  theme: "paper" | "warm" | "night" | "white";
  size: number;
  line: number;
  gap: number;
  width: number;
  typewriter: boolean;
  serif: boolean;
  rail: number;
  dock: number;
  left: boolean;
  right: boolean;
  panel: Panel;
  last?: string;
};
export const defaults: DeskPrefs = {
  theme: "paper",
  size: 18,
  line: 2,
  width: 680,
  gap: 6,
  typewriter: false,
  serif: true,
  rail: 215,
  dock: 344,
  left: true,
  right: true,
  panel: "chat",
};
export function emptyBook(cover: Cover = "mist"): Notebook {
  return { version: 0, cards: [], voice: "", cover, viewpoints: {}, outline: "", permissions: "draft" };
}
export function card(kind: Kind, values: Partial<Card> = {}): Card {
  return {
    id: createClientId(),
    kind,
    title: "",
    body: "",
    chapter: 0,
    track: "",
    subject: "",
    other: "",
    quote: "",
    x: 0,
    y: 0,
    stage: "advance",
    ...values,
  };
}
export function liveCards(cards: Card[], chapter: number) {
  const map = new Map<string, Card>();
  for (const item of cards
    .filter((c) => c.chapter <= chapter && (!c.until || c.until >= chapter))
    .sort((a, b) => a.chapter - b.chapter)) {
    const key = item.kind === "relation" ? JSON.stringify([item.subject, item.other, item.title]) : item.id;
    map.set(key, item);
  }
  return [...map.values()];
}
export function readPrefs(user: string, project: string): DeskPrefs {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem("zh:desk:" + user + ":" + project) || "{}") };
  } catch {
    return defaults;
  }
}
export function coverFor(project: Project): Cover {
  if (project.cover) return project.cover;
  const type = project.genre || "";
  if (/科幻|星际|太空/.test(type)) return "stars";
  if (/古代|仙侠|玄幻|武侠|历史/.test(type)) return "peaks";
  if (/都市|言情|青春/.test(type)) return "dusk";
  return "mist";
}
export function putSelection(current: string, source: string, start: number, end: number, next: string) {
  if (current !== source || start < 0 || end <= start || end > source.length) return null;
  return source.slice(0, start) + next + source.slice(end);
}
export function sceneImpact(cards: Card[], scene: Card, to: number) {
  const [a, b] = [scene.chapter, to].sort((x, y) => x - y);
  return cards.filter(
    (c) =>
      c.id !== scene.id &&
      c.chapter >= a &&
      c.chapter <= b &&
      c.kind !== "idea" &&
      c.kind !== "branch" &&
      (c.track === scene.track ||
        (c.subject && c.subject === scene.subject) ||
        ["relation", "knows", "truth", "reader"].includes(c.kind)),
  );
}
export async function uploadImage(project: string, file: File, kind: "cover" | "reference") {
  const data = new FormData();
  data.append("file", file);
  data.append("kind", kind);
  return (
    await apiRequest<{ id: string }>("/projects/" + project + "/media", { method: "POST", body: data })
  ).id;
}
export type DeskInput = {
  userId: string;
  project: Project;
  chapters: Chapter[];
  chapter: Chapter | null;
  content: string;
  provider?: string;
  change: (value: string) => void;
  open: (chapter: Chapter) => void;
  mode: StudioMode;
  setMode: (next: StudioMode) => void;
  notify: (tone: "info" | "success" | "error" | "warning", msg: string) => void;
};
export type Selection = { id: string; start: number; end: number; source: string };
type Trial = { origin: Selection; action: EditorAction; items: Advice[]; chosen: number };
export type Decision = { from: string; result: string; choice: string };

export function useDesk(input: DeskInput) {
  const connect = useQuickConnect();
  const { project, userId, chapter, content, notify } = input;
  const cache = useQueryClient();
  const [prefs, setPrefs] = useState(() => readPrefs(userId, project.id));
  const adjust = (patch: Partial<DeskPrefs>) => setPrefs((prev) => ({ ...prev, ...patch }));
  const [focus, setFocus] = useState(false);
  const [menu, setMenu] = useState(false);
  const [format, setFormat] = useState(false);
  const [edit, setEdit] = useState<Card | null>(null);
  const [selection, select] = useState<Selection | null>(null);
  const [trial, setTrial] = useState<Trial | null>(null);
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [jump, setJump] = useState<{ id: string; quote: string; offset?: number } | null>(null);
  const [returnPoint, setReturnPoint] = useState<{ from: Chapter; quote: string } | null>(null);
  const [trace, setTrace] = useState("");
  const [undo, setUndo] = useState<{ id: string; before: string; after: string } | null>(null);
  const [working, setWorking] = useState<EditorAction | null>(null);
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const current = useRef(input);
  current.current = input;
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const bookKey = ["notebook", project.id];
  const base = "/projects/" + project.id;
  const bookQuery = useQuery({
    queryKey: bookKey,
    queryFn: async () => {
      const result = await apiRequest<Notebook>(base + "/notebook");
      return {
        ...emptyBook(coverFor(project)),
        ...result,
        ...(result?.version === 0 ? { cover: coverFor(project) } : {}),
      };
    },
  });
  const book = bookQuery.data ?? emptyBook(coverFor(project));
  useEffect(() => {
    if (chapter) adjust({ last: chapter.id });
  }, [chapter?.id]);
  useEffect(() => {
    try {
      localStorage.setItem("zh:desk:" + userId + ":" + project.id, JSON.stringify(prefs));
    } catch {}
  }, [prefs, project.id, userId]);
  useEffect(() => {
    select(null);
  }, [chapter?.id]);
  useEffect(() => {
    if (input.mode !== "manuscript") setFocus(false);
  }, [input.mode]);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
        setFocus(false);
        setFormat(false);
        setMenu(false);
        select(null);
      }
      if (
        e.key === "F9" &&
        input.mode === "manuscript" &&
        chapter &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        setFocus((f) => !f);
      }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [input.mode, chapter?.id]);
  const save = async (patch: Partial<Notebook>) => {
    if (lock.current || !bookQuery.data) {
      notify("warning", "构思尚未就绪，请稍后重试");
      return false;
    }
    lock.current = true;
    setSaving(true);
    try {
      const next = await apiRequest<Notebook>(base + "/notebook", {
        method: "PUT",
        body: JSON.stringify({ ...book, ...patch }),
      });
      cache.setQueryData(bookKey, next);
      if ("cover" in patch || "image_id" in patch) void cache.invalidateQueries({ queryKey: ["projects"] });
      return true;
    } catch (e) {
      if (apiErrorCode(e) === "notebook_conflict") void bookQuery.refetch();
      notify("error", e instanceof Error ? e.message : "保存失败");
      return false;
    } finally {
      lock.current = false;
      setSaving(false);
    }
  };
  const storeCard = async (c: Card) => {
    const exists = book.cards.some((r) => r.id === c.id);
    return save({ cards: exists ? book.cards.map((r) => (r.id === c.id ? c : r)) : [...book.cards, c] });
  };
  const panel = (tab: Panel) => {
    setFocus(false);
    adjust({ panel: tab, right: true });
    setMenu(false);
    if (window.matchMedia("(max-width: 760px)").matches)
      window.dispatchEvent(new CustomEvent("story-studio-mobile-panel", { detail: "agent" }));
  };
  const goto = (ch: Chapter, quote = "", offset?: number) => {
    setMenu(false);
    input.setMode("manuscript");
    input.open(ch);
    setJump(quote ? { id: ch.id, quote, offset } : null);
    setReturnPoint(null);
    window.dispatchEvent(new CustomEvent("story-studio-mobile-panel", { detail: "content" }));
  };
  const inspect = (ch: Chapter, quote = "", back = "") => {
    goto(ch, quote);
    if (chapter && chapter.id !== ch.id) setReturnPoint(returnPoint || { from: chapter, quote: back });
  };
  const follow = (keyword: string) => {
    setTrace(keyword.slice(0, 80));
    input.setMode("threads");
    window.dispatchEvent(new CustomEvent("story-studio-mobile-panel", { detail: "content" }));
  };
  const advise = async (
    action: EditorAction,
    text: string,
    instruction = "",
    range?: Selection,
    sample_ids?: string[],
    provider = input.provider,
  ) => {
    if (working) return null;
    if (provider === "__unavailable__") {
      notify("warning", "请在对话中选择可用的模型");
      return null;
    }
    if (!text.trim()) {
      notify("info", "先写下或选中要处理的内容");
      return null;
    }
    if (range && (range.id !== chapter?.id || range.source !== content)) {
      notify("warning", "原文已变化，请重新选择");
      return null;
    }
    setWorking(action);
    try {
      const { items } = await apiRequest<{ items: Advice[] }>(base + "/editor", {
        method: "POST",
        body: JSON.stringify({
          action,
          text,
          instruction,
          chapter_id: chapter?.id,
          provider_id: provider || undefined,
          sample_ids,
          before: range?.source.slice(Math.max(0, range.start - 1200), range.start),
          after: range?.source.slice(range.end, range.end + 1200),
        }),
      });
      if (!live.current) return null;
      if (!Array.isArray(items)) throw new Error("没有收到编辑建议，请检查服务连接");
      return items;
    } catch (e) {
      if (live.current) notify("error", e instanceof Error ? e.message : "模型调用失败");
      return null;
    } finally {
      setWorking(null);
    }
  };
  const run = async (
    action: "rewrite" | "check" | "continue",
    instruction = "",
    range = selection,
    provider = input.provider,
  ) => {
    if (!chapter || working) return;
    const append = action === "continue";
    const origin = append
      ? { id: chapter.id, start: content.length, end: content.length, source: content }
      : range || { id: chapter.id, start: 0, end: content.length, source: content };
    if (!provider) {
      connect({
        label: action === "check" ? "测试并核对" : "测试并试写",
        run: (p) => void run(action, instruction, origin, p.id),
      });
      return;
    }
    if (provider === "__unavailable__") {
      panel("chat");
      notify("warning", "原连接不可用，请先在对话中选择模型");
      return;
    }
    panel("notes");
    select(null);
    const text = append
      ? content.trim().slice(-4000) || "本章尚空。故事梗概：" + (project.logline || project.title)
      : origin.source.slice(origin.start, origin.end);
    const items = await advise(action, text, instruction, append ? undefined : origin, undefined, provider);
    if (items) setTrial({ origin, items, action, chosen: 0 });
  };
  const remember = (choice: string, from: string, result: string) =>
    setDecisions((rows) => [
      ...rows.slice(-14),
      { choice, from: from.slice(0, 500), result: result.slice(0, 500) },
    ]);
  const apply = (origin: Selection, next: string) => {
    const liveInput = current.current;
    const appending = trial?.action === "continue" && trial.origin === origin;
    const after = appending
      ? liveInput.content === origin.source
        ? origin.source + (origin.source && !origin.source.endsWith("\n") ? "\n\n" : "") + next
        : null
      : origin.source === "" && liveInput.content === ""
        ? next
        : putSelection(liveInput.content, origin.source, origin.start, origin.end, next);
    if (after === null || origin.id !== liveInput.chapter?.id) {
      notify("warning", "原文或章节已变化，请重新选取，未覆盖任何内容");
      return false;
    }
    if (liveInput.chapter.status === "review" || liveInput.chapter.status === "generating") {
      notify("warning", "本章正在生成或审核，请先处理审核包");
      return false;
    }
    liveInput.change(after);
    setUndo({ id: origin.id, before: origin.source, after });
    if (trial?.origin === origin) {
      const suggested = trial.items[trial.chosen].original;
      remember(
        suggested && suggested !== next ? "修改后采用" : "采用",
        suggested || origin.source.slice(origin.start, origin.end),
        next,
      );
    }
    setTrial(null);
    select(null);
    goto(
      liveInput.chapter,
      trial?.origin === origin ? next : "",
      appending ? after.length - next.length : origin.start,
    );
    return true;
  };
  const revert = () => {
    if (!undo || chapter?.id !== undo.id || content !== undo.after) {
      notify("warning", "本章已有其他改动，可从校样中查看历史版本");
      return;
    }
    input.change(undo.before);
    setUndo(null);
    setTrial(null);
    select(null);
  };
  return {
    ...input,
    prefs,
    adjust,
    book,
    save,
    saving,
    storeCard,
    edit,
    setEdit,
    menu,
    setMenu,
    focus,
    setFocus,
    format,
    setFormat,
    panel,
    goto,
    inspect,
    returnPoint,
    follow,
    trace,
    setTrace,
    select,
    selection,
    trial,
    setTrial,
    decisions,
    remember,
    advise,
    run,
    apply,
    working,
    revert,
    undo,
    jump,
    setJump,
    bookError: bookQuery.isError,
    reload: () => void bookQuery.refetch(),
    ready: !!bookQuery.data,
  };
}
export type Desk = ReturnType<typeof useDesk>;
