import { test, expect, type Page } from "@playwright/test";
import { mockStoryApi, storyProjectFixture } from "./support/story-api";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function studio(page: Page) {
  const api = await mockStoryApi(page, { initialProjects: [storyProjectFixture] });
  await page.goto("/");
  await button(page, "打开雾中灯塔").click();
  await expect(page.locator("textarea.ink-input")).toBeVisible();
  return api;
}

test("一句话规划多章，确认前可修改章纲，重进任务能继续", async ({ page }) => {
  const api = await studio(page);
  const plan = Array.from({ length: 5 }, (_, i) => ({
    title: "雾笛" + (i + 1),
    beat: "守塔人向港口出发。",
  }));
  const initial = {
    id: "run1",
    mode: "serial",
    instruction: "追查沉船",
    plan,
    first: 2,
    total: 5,
    target_words: 2400,
    version: 1,
    state: "paused",
    stage: "plan",
    pages: [],
    warnings: [],
  };
  let task = initial;
  const calls: Record<string, unknown>[] = [];
  await page.route("**/api/projects/*/writing-tasks**", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { task } });
    const body = route.request().postDataJSON();
    calls.push(body);
    if (body.action === "start")
      task = { ...task, plan: body.plan, version: 2, state: "running", stage: "drafting" };
    if (body.action === "pause") task = { ...task, state: "paused", stage: "paused", version: 3 };
    if (body.action === "resume") task = { ...task, state: "running", stage: "drafting", version: 4 };
    return route.fulfill({ json: task });
  });
  await page.getByLabel("发送给 Agent 的消息").fill("接着第一章，连写五章，每章2400字。追查沉船。");
  await button(page, "发送").click();
  await expect(page.getByLabel("自定义章数")).toHaveValue("5");
  await expect(page.getByText("第 2 – 6 章", { exact: true })).toBeVisible();
  expect(calls).toHaveLength(0);
  await button(page, "生成章纲").click();
  await button(page, "编辑第2章章纲").click();
  await page.getByLabel("第2章标题", { exact: true }).fill("失踪的水手");
  await button(page, "按章纲写 5 章").click();
  await button(page, "暂停").click();
  await expect(page.getByLabel("继续时补充要求")).toBeVisible();
  await page.reload();
  await button(page, "打开雾中灯塔").or(button(page, "任务")).first().waitFor();
  if (await button(page, "打开雾中灯塔").isVisible()) await button(page, "打开雾中灯塔").click();
  await button(page, "任务").click();
  await page.locator(".desk-inspector .serial-link").click();
  await page.getByLabel("继续时补充要求").fill("避免提前揭晓");
  await button(page, "继续").click();
  await expect(button(page, "暂停")).toBeVisible();
  expect(calls).toHaveLength(4);
  expect(calls[0]).toMatchObject({ count: 5, target_words: 2400, after_number: 1, mode: "serial" });
  expect(calls[1]).toMatchObject({
    action: "start",
    version: 1,
    plan: [{ title: "失踪的水手", beat: plan[0].beat }, ...plan.slice(1)],
  });
  expect(calls[3]).toMatchObject({ action: "resume", directive: "避免提前揭晓", version: 3 });
  expect(api.requests.some((r) => r.method === "POST" && r.path.includes("/assistant/"))).toBe(false);
});

test("手机上核对建稿范围，十章之外不能提交", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await studio(page);
  await page.getByRole("tab", { name: "Agent", exact: true }).click();
  await page.getByLabel("发送给 Agent 的消息").fill("创建十二张空白稿纸");
  await button(page, "发送").click();
  await expect(button(page, "创建空白稿纸")).toBeDisabled();
  await button(page, "10 章").click();
  await expect(button(page, "创建空白稿纸")).toBeEnabled();
  expect(await page.locator(".serial-body").evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await expect(page.getByText("第 2 – 11 章", { exact: true })).toBeVisible();
});

test("全书任务在自动模式下进入跨章会话", async ({ page }) => {
  const api = await studio(page);
  await page.getByLabel("发送给 Agent 的消息").fill("帮我检查全书伏笔");
  await button(page, "发送").click();
  await expect
    .poll(
      () =>
        api.requests.find((r) => r.method === "POST" && r.path.endsWith("/assistant/conversations"))?.body,
    )
    .toMatchObject({ purpose: "global" });
  await expect
    .poll(() => api.requests.find((r) => r.method === "POST" && r.path.endsWith("/messages"))?.body)
    .toMatchObject({ context_snapshot: { agent_mode: "global", chapter_id: null } });
});

async function packedDraft(page: Page, previousRequest?: string, missingProvider = false) {
  const api = await mockStoryApi(page, { initialProjects: [storyProjectFixture] });
  const sections = ["岸上", "潮声", "回忆", "触礁", "归来"].map((title, i) => ({
    title,
    line: i * 3,
    beat: "",
    sample: "在旧码头听到了第" + (i + 1) + "声雾笛。",
    length: 15,
  }));
  const source = { chapter_id: "chapter-1", number: 1, revision_id: "saved", title: "第1章 · 未命名稿纸" };
  const chapter = {
    ...source,
    id: source.chapter_id,
    project_id: storyProjectFixture.id,
    status: "draft",
    chapter_number: 1,
    current_revision_id: source.revision_id,
    word_count: 150,
    content: sections.map((s, i) => "第" + (i + 1) + "章 " + s.title + "\n" + s.sample).join("\n\n"),
  };
  if (previousRequest) {
    const chat = {
      id: "old",
      ...(missingProvider ? { provider_available: false, provider_profile_id: "removed" } : {}),
      project_id: "project-1",
      status: "idle",
      purpose: "global",
      title: "改前五章",
      target: { type: "project", id: "project-1" },
      messages: [],
      proposals: [],
      version: 1,
    };
    await page.route("**/assistant/conversations**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/conversations")) return route.fulfill({ json: { conversations: [chat] } });
      if (path.endsWith("/old")) return route.fulfill({ json: chat });
      if (path.endsWith("/old/messages"))
        return route.fulfill({
          json: {
            messages: [
              { id: "request", sequence: 1, role: "user", status: "completed", content: previousRequest },
              {
                id: "answer",
                sequence: 2,
                role: "assistant",
                status: "completed",
                content: "没有找到前五章。",
              },
            ],
          },
        });
      return route.fallback();
    });
  }
  let chapters = [chapter];
  await page.route("**/api/projects/project-1/chapters**", (route) =>
    route.fulfill({ json: { chapters } }),
  );
  await page.route("**/api/chapters/chapter-1", (route) => route.fulfill({ json: chapter }));
  const reads: Record<string, unknown>[] = [];
  const writes: Record<string, unknown>[] = [];
  await page.route("**/writing-plan", (route) => {
    const body = route.request().postDataJSON();
    reads.push(body);
    return route.fulfill({
      json: {
        first: 1,
        last: 5,
        sources: [source],
        sections,
        reason: "",
        mode: body.instruction.startsWith("只拆分") ? "split" : "adapt",
        target_words: 2000,
      },
    });
  });
  await page.route("**/writing-tasks", (route) => {
    const body = route.request().postDataJSON();
    writes.push(body);
    if (body.mode === "split") {
      chapters = sections.map((part, i) => ({
        ...chapter,
        id: "chapter-" + (i + 1),
        number: i + 1,
        chapter_number: i + 1,
        title: part.title,
        content: part.sample,
        revision_id: "new-" + i,
        current_revision_id: "new-" + i,
      }));
      return route.fulfill({
        json: {
          id: "split",
          mode: "split",
          first: 1,
          total: 5,
          instruction: body.instruction,
          version: 1,
          plan: sections,
          state: "completed",
          stage: "completed",
          pages: chapters.map((c) => ({ chapter_id: c.id, number: c.number, title: c.title })),
        },
      });
    }
    return route.fulfill({
      json: {
        id: "revision",
        mode: body.mode,
        instruction: body.instruction,
        first: 1,
        total: 5,
        version: 1,
        target_words: body.target_words,
        plan: sections,
        pages: [],
        state: "queued",
        stage: "drafting",
      },
    });
  });
  await page.goto("/");
  await button(page, "打开雾中灯塔").click();
  await expect(page.getByText(previousRequest ? "预览计划" : "预览分章", { exact: true })).toBeVisible();
  return { reads, writes, api };
}

test("一张稿纸里改前五章，先核对原文和目标，再提交确认的范围", async ({ page }) => {
  const { reads, writes, api } = await packedDraft(page);
  const instruction = "改一下前五章，每一章2000字左右";
  const input = page.getByLabel("发送给 Agent 的消息");
  await input.fill(instruction);
  await button(page, "发送").click();
  await expect(button(page, "确认扩写 5 章")).toBeVisible();
  expect(reads).toEqual([
    expect.objectContaining({
      chapter_id: "chapter-1",
      revision_id: "saved",
      first: 1,
      last: 5,
      target_words: 2000,
      refine: false,
    }),
  ]);
  await button(page, "只拆分原文").click();
  await expect(button(page, "确认拆分 5 章")).toBeEnabled();
  await button(page, "拆分并改写").click();
  await button(page, "核对第2章原稿").click();
  await expect(page.locator(".ms-list blockquote")).toContainText("第2声雾笛");
  await page.getByLabel("第2章改写重点").fill("暗号再短一些。");
  await page.getByLabel("改稿起始章").selectOption("2");
  await page.getByLabel("每章目标字数").fill("2500");
  expect(writes).toHaveLength(0);
  await button(page, "确认扩写 4 章").click();
  await expect(button(page, "暂停")).toBeVisible();
  expect(writes[0]).toMatchObject({
    mode: "adapt",
    instruction,
    count: 4,
    after_number: 1,
    target_words: 2500,
    source_plan: {
      sections: expect.arrayContaining([
        expect.objectContaining({ title: "潮声", beat: "暗号再短一些。" }),
      ]),
    },
  });
  expect(api.requests.some((r) => r.method === "POST" && r.path.includes("/assistant/"))).toBe(false);
});

test("书末一张稿纸里还有五章时，先核对续写起点，可以保留原结构", async ({ page }) => {
  const { writes } = await packedDraft(page);
  await page.getByLabel("发送给 Agent 的消息").fill("接着写五章");
  await button(page, "发送").click();
  await expect(button(page, "拆分并规划续写")).toBeEnabled();
  await button(page, "当作同一章接写").click();
  await expect(page.getByText("第 2 – 6 章", { exact: true })).toBeVisible();
  expect(writes).toHaveLength(0);
});

test("讨论前五章时，带上选中的未确认稿纸，保留全书讨论模式", async ({ page }) => {
  const { reads, writes, api } = await packedDraft(page);
  await page.getByLabel("发送给 Agent 的消息").fill("前五章的节奏该怎么改？");
  await button(page, "发送").click();
  await expect
    .poll(() => api.requests.find((r) => r.path.endsWith("/messages") && r.method === "POST")?.body)
    .toMatchObject({
      context_snapshot: {
        agent_mode: "global",
        chapter_id: null,
        reference_chapter_id: "chapter-1",
        reference_revision_id: "saved",
      },
    });
  expect([...reads, ...writes]).toHaveLength(0);
});

test("拆分后按新目录接写，沿用用户原来的章数和字数", async ({ page }) => {
  const { writes } = await packedDraft(page);
  await page.getByLabel("发送给 Agent 的消息").fill("接着写五章，每章2400字");
  await button(page, "发送").click();
  await button(page, "拆分并规划续写").click();
  await expect(page.getByText("第 6 – 10 章", { exact: true })).toBeVisible();
  await expect(page.getByLabel("每章目标字数")).toHaveValue("2400");
  await expect(button(page, "生成章纲")).toBeEnabled();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ mode: "split", count: 5, after_number: 0 });
});

test("从原来的全书对话恢复上一条改稿要求，预览前不自动执行", async ({ page }) => {
  const instruction = "改一下前五章，每一章2000字左右";
  const { reads, writes } = await packedDraft(page, instruction);
  expect(reads).toHaveLength(0);
  await expect(page.getByLabel("发送给 Agent 的消息")).toHaveValue("");
  await page.getByText("预览计划", { exact: true }).click();
  await expect(button(page, "确认扩写 5 章")).toBeVisible();
  expect(reads[0]).toMatchObject({ instruction, first: 1, last: 5, target_words: 2000, refine: false });
  expect(writes).toHaveLength(0);
});

test("老对话原来的模型不可用时，在计划里另选一个，不自动提交", async ({ page }) => {
  const { writes } = await packedDraft(page, "改一下前五章，每一章2000字左右", true);
  await page.getByText("预览计划", { exact: true }).click();
  const submit = button(page, "确认扩写 5 章");
  await expect(submit).toBeDisabled();
  await page.getByLabel("本次写作模型").selectOption("provider-2");
  await expect(submit).toBeEnabled();
  expect(writes).toHaveLength(0);
  await submit.click();
  await expect.poll(() => writes[0]).toMatchObject({ provider_id: "provider-2", count: 5 });
});
