import { describe, expect, it } from "vitest";
import {
  chapterMention,
  hasBookScope,
  writingIntent,
  headingCount,
  manuscriptRequest,
} from "../src/writingIntent";

describe("Agent 续写范围", () => {
  it.each([
    ["接着第十二章，连写五章，最后一章才听见父亲。", 5, 12],
    ["从第13章开始写十章", 10, 12],
    ["创作第十三到十七章", 5, 12],
    ["续写第 13 章至第 22 章", 10, 12],
    ["一口气写１０章，不要提前暴露真相", 10, undefined],
    ["继续写下一章", 1, undefined],
    ["接着第十二章，写第十三章", 1, 12],
    ["写五章，不要写结局", 5, undefined],
    ["连写十二章", 12, undefined],
  ] as const)("解析 %s", (input, count, after_number) => {
    expect(writingIntent(input)).toMatchObject({ mode: "serial", count, after_number });
  });
  it("解析字数和建稿指令", () => {
    expect(writingIntent("写五章，每章三千字")?.target_words).toBe(3000);
    expect(writingIntent("建两张空白稿纸")).toMatchObject({ mode: "paper", count: 2 });
    expect(writingIntent("帮我新建稿纸")).toMatchObject({ mode: "paper", count: 1 });
    expect(writingIntent("帮我建五张稿纸，再写5章")).toMatchObject({ mode: "serial", count: 5 });
    expect(chapterMention("重写第一百零二章")).toBe(102);
  });
  it.each([
    "改写第五章",
    "重写前五章",
    "帮我改写第3章到第5章",
    "检查前十章的冲突",
    "先不要写5章",
    "如果我想写五章怎么办？",
    "聊聊续写五章的方向",
    "写五章的大纲",
    "帮我仿写第一章",
    "能不能新建稿纸",
  ])("避免误触发 %s", (text) => {
    expect(writingIntent(text)).toBeNull();
  });
  it("仅跨章任务自动切到全书", () => {
    expect(hasBookScope("改写第一章")).toBe(false);
    expect(hasBookScope("分析前5章")).toBe(true);
    expect(hasBookScope("检查第3到7章")).toBe(true);
    expect(hasBookScope("梳理全书伏笔")).toBe(true);
  });
});

describe("按原稿规划", () => {
  const draft = {
    id: "sheet",
    revision_id: "r1",
    project_id: "book",
    status: "draft" as const,
    number: 1,
    title: "未命名稿纸",
    word_count: 502,
  };
  const whole = (text: string) => manuscriptRequest(text, draft, [draft], 5);
  it("识别一张稿纸上的五个真实章名", () => {
    const text = [..."一二三四五"].map((n) => "## 第" + n + "章 岸上\n\n第一章的旧暗号响了。").join("\n\n");
    expect(headingCount(text)).toBe(5);
    expect(headingCount("Chapter 1 Shore\nOld pier\nChapter 2 At Sea")).toBe(2);
    expect(whole("改一下前五章，每一章2000字左右")).toMatchObject({
      chapter_id: "sheet",
      revision_id: "r1",
      first: 1,
      last: 5,
      target_words: 2000,
      refine: false,
    });
    expect(whole("扩写第2到第4章，每章三千字")).toMatchObject({ first: 2, last: 4, target_words: 3000 });
    expect(whole("先拆分，再改写第3章")).toMatchObject({ first: 3, last: 3 });
    expect(whole("只拆分，不要改原文")).toMatchObject({ refine: false });
    expect(whole("这几个片段太干了")).toMatchObject({ refine: true });
  });
  it("没有标题时交给模型判断段落边界", () => {
    expect(manuscriptRequest("把梗概写成五章，每一章两千字", draft, [draft], 0)).toMatchObject({
      first: 1,
      last: 5,
      target_words: 2000,
      refine: true,
    });
  });
  it("主动规划、一句含蓄的需求和没有章名的片段也能走模型分析", () => {
    expect(whole("请规划一下扩写方案")).toMatchObject({ refine: true });
    expect(manuscriptRequest("把这几个片段写成连贯的小说", draft, [draft], 0)).toMatchObject({
      refine: true,
    });
    expect(whole("初稿才 500 字，帮我扩写前五章，每一章控制在两千字")).toMatchObject({
      target_words: 2000,
    });
    expect(whole("一口气写五章")).toBeNull();
  });
  it("目录已有连续草稿时直接核对，不重复拆章，不改确认稿", () => {
    const next = { ...draft, id: "other", number: 2 };
    expect(manuscriptRequest("重写前两章", draft, [draft, next], 0)).toMatchObject({
      first: 1,
      last: 2,
      refine: false,
    });
    expect(manuscriptRequest("重写前两章", draft, [draft, { ...next, status: "confirmed" }], 0)).toBeNull();
    expect(manuscriptRequest("重写前两章", { ...draft, status: "confirmed" }, [draft, next], 5)).toBeNull();
  });
  it.each([
    "聊聊怎么拆章",
    "先不要写这五章",
    "分析前五章，每章两千字够吗？",
    "检查前五章",
    "不要拆分",
    "接着写五章",
    "新建两张空白稿纸",
  ])("不把 %s 当成原稿改写", (text) => {
    expect(whole(text)).toBeNull();
  });
});
