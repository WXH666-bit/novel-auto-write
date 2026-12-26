import { describe, expect, it } from "vitest";
import { nextWritingStep, relevantMemory, type MemorySource } from "../src/writingGuide";
import type { Chapter } from "../src/types";

const first: Chapter = {
  id: "first",
  project_id: "book",
  title: "迟到的信",
  number: 1,
  status: "confirmed",
  revision_id: "base",
};
const draft: Chapter = { id: "next", project_id: "book", title: "下山", number: 2, status: "draft" };
const memory: MemorySource = {
  kind: "item",
  subject: "铜钥匙",
  field: "持有人",
  value: "阿青",
  number: 1,
  chapter_id: first.id,
  quote: "铜钥匙交给了阿青。",
  source: "正文提取",
  revision_id: "base",
};

describe("写作中的下一步", () => {
  it("已完成章节优先进入已有下一章，不重复创建", () => {
    expect(nextWritingStep(first, [first, draft], "正文", 0)).toMatchObject({ kind: "open", next: draft });
    expect(nextWritingStep(first, [first], "正文", 0).kind).toBe("next");
    expect(nextWritingStep(null, [], "", 0).kind).toBe("blank");
  });
  it("区分开篇、续段、整稿分章和待审核章节", () => {
    expect(nextWritingStep(draft, [draft], "", 0).kind).toBe("begin");
    expect(nextWritingStep(draft, [draft], "一只雁。", 0).kind).toBe("append");
    expect(nextWritingStep(draft, [draft], "五章梗概", 5).kind).toBe("split");
    expect(nextWritingStep({ ...draft, status: "review" }, [draft], "原文", 3).kind).toBe("tasks");
  });
  it("只展示有引文、与最近输入有关且未被标为刻意安排的前文", () => {
    const pick = (row: MemorySource, ignored: string[] = []) =>
      relevantMemory([row], [first, draft], 2, "他摸出了铜钥匙。", ignored);
    expect(pick(memory)).toEqual(memory);
    expect(pick({ ...memory, revision_id: "old" })).toBeUndefined();
    expect(pick({ ...memory, number: 2 })).toBeUndefined();
    expect(pick({ ...memory, quote: "" })).toBeUndefined();
    expect(pick({ ...memory, subject: "银钥匙" })).toBeUndefined();
    expect(pick(memory, ["他摸出了铜钥匙。"])).toBeUndefined();
  });
});
