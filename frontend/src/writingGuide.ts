import type { Chapter } from "./types";
import type { Change } from "./SerialWriting";

export type GuideAction = {
  label: string;
  note: string;
  run: () => void;
  disabled?: boolean;
  prompt?: { label: string; text: string };
};
export function nextWritingStep(
  chapter: Chapter | null,
  chapters: Chapter[],
  text: string,
  headings: number,
) {
  if (!chapter) return { kind: "blank", label: "开始写正文", note: "先铺一张第一章稿纸。" } as const;
  if (["review", "generating", "queued", "failed"].includes(chapter.status || "")) {
    return { kind: "tasks", label: "查看进度", note: "这一章还有任务待处理。" } as const;
  }
  if (chapter.status === "confirmed" || chapter.status === "accepted") {
    const next = chapters.find((c) => c.number === chapter.number + 1);
    if (next)
      return { kind: "open", next, label: "继续第 " + next.number + " 章", note: next.title } as const;
    return { kind: "next", label: "写下一章", note: "先拟下一章的章纲，确认后再写。" } as const;
  }
  if (headings > 1)
    return {
      kind: "split",
      label: "预览分章",
      note: "这张稿纸里有 " + headings + " 个章名。可以先预览分章，也可以告诉我想怎么改。",
      prompt: { label: "逐章改写", text: "按照原来的章名逐章改写，保留主要情节，先给我看看计划。" },
    } as const;
  return text.trim()
    ? ({
        kind: "append",
        label: "继续写",
        note: "沿着最后一句试写一段，采用后才会追加。",
        prompt: {
          label: "一起想想接下来的情节",
          text: "从本章最后一个场景出发，给我三个不同的情节走向，先不改正文。",
        },
      } as const)
    : ({
        kind: "begin",
        label: "试写开头",
        note: "先试写一段，采用后再放进正文。",
        prompt: {
          label: "聊聊怎么开场",
          text: "根据已有的故事设定，帮我想三个具体的开场场景，先不写正文。",
        },
      } as const);
}

export type MemorySource = Change & {
  number: number;
  chapter_id?: string;
  revision_id?: string;
  source: string;
};
export function relevantMemory(
  rows: MemorySource[],
  chapters: Chapter[],
  number: number,
  text: string,
  ignored: string[],
) {
  const tail = text.trimEnd().slice(-600);
  let best: MemorySource | undefined;
  let at = -1;
  for (const row of rows) {
    if (
      row.number >= number ||
      !row.chapter_id ||
      !row.quote ||
      !row.subject ||
      row.subject.trim().length < 2 ||
      !["item", "thread", "relation", "world", "truth", "knows", "location", "state"].includes(row.kind)
    )
      continue;
    const chapter = chapters.find((c) => c.id === row.chapter_id);
    if (
      !chapter ||
      chapter.number !== row.number ||
      (row.revision_id && chapter.revision_id !== row.revision_id)
    )
      continue;
    const pos = tail.lastIndexOf(row.subject);
    if (pos < 0 || ignored.some((quote) => quote.includes(row.subject) && tail.includes(quote))) continue;
    if (pos > at || (pos === at && row.number > (best?.number ?? 0))) {
      best = row;
      at = pos;
    }
  }
  return best;
}
