import { test, expect, type Page } from "@playwright/test";
import { mockStoryApi, storyProjectFixture } from "./support/story-api";
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
async function noProvider(page: Page) {
  const mock = await mockStoryApi(page);
  await page.route("**/api/providers", (r) => r.fulfill({ json: [] }), { times: 1 });
  await page.goto("/");
  await expect(button(page, "连接模型")).toBeVisible();
  return mock;
}
test("免配置试写可以换写法和改稿，只有明确采用才会建书", async ({ page }) => {
  const mock = await noProvider(page);
  await button(page, "免配置体验").click();
  await button(page, "试写开头").click();
  const preview = page.getByLabel("试写正文");
  await expect(preview).toHaveValue(/渔网/);
  await button(page, "换个写法").click();
  await expect(preview).toHaveValue(/邮差/);
  await preview.fill("门外传来敲门声。");
  expect(mock.createdProjectIds).toHaveLength(0);
  await button(page, "采用这个开头").click();
  await expect(page.locator("textarea.ink-input")).toHaveValue("门外传来敲门声。");
  expect(mock.createdProjectIds).toHaveLength(1);
  expect(
    mock.requests.some((r) => r.path.endsWith("opening-preview") || r.path.endsWith("/messages")),
  ).toBeFalsy();
  await expect(button(page, "创作工具")).toBeVisible();
  await button(page, "创作工具").click();
  await expect(button(page, "构思")).toBeVisible();
});
test("灵感与连接面板共存，测试成功才保存和试写", async ({ page }) => {
  const mock = await noProvider(page);
  const field = page.getByLabel("故事灵感或正文");
  await field.fill("渔港的夜里，船自己开走了。");
  let query: unknown;
  await page.route("**/api/projects/opening-preview", (r) => {
    query = r.request().postDataJSON();
    return r.fulfill({
      json: { title: "夜航", chapter_title: "小船", style: "简洁", genre: "悬疑", opening: "船缆断了。" },
    });
  });
  await button(page, "试写开头").click();
  const dialog = page.getByRole("dialog", { name: "连接写作模型" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("API Key").fill("test-only-value");
  await dialog.getByLabel("服务商").selectOption("1");
  await expect(dialog.getByLabel("API Key")).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(field).toHaveValue(/渔港/);
  await button(page, "试写开头").click();
  await dialog.getByLabel("API Key").fill("test-only-value");
  await page.route(
    "**/api/providers/test",
    (r) => r.fulfill({ json: { ok: false, message: "测试失败" } }),
    { times: 1 },
  );
  await button(page, "测试并试写").click();
  await expect(dialog.getByRole("alert")).toContainText("测试失败");
  expect(mock.requests.filter((r) => r.path === "/providers" && r.method === "POST")).toHaveLength(0);
  await button(page, "测试并试写").click();
  await expect(page.getByLabel("试写正文")).toHaveValue("船缆断了。");
  expect(query).toMatchObject({ idea: "渔港的夜里，船自己开走了。", provider_id: "provider-created" });
  expect(mock.requests.some((r) => r.method === "PUT" && r.path.endsWith("/default"))).toBeTruthy();
  expect(mock.createdProjectIds).toHaveLength(0);
  await page.getByLabel("试写正文").fill("我解开了船缆。");
  await button(page, "换个写法").click();
  await expect(page.getByLabel("试写正文")).toHaveValue("船缆断了。");
  expect(query).toMatchObject({ previous: "我解开了船缆。" });
  await button(page, "切换两版").click();
  await button(page, "返回灵感").click();
  await expect(field).toHaveValue(/渔港/);
  await button(page, "回到试写").click();
  await expect(page.getByLabel("试写正文")).toHaveValue("我解开了船缆。");
});
test("正文接写只追加，可以撤销，新的输入不会被旧建议覆盖", async ({ page }) => {
  await mockStoryApi(page);
  await page.goto("/");
  await page.getByLabel("故事灵感或正文").fill("风从海上来。");
  await button(page, "当作正文写").click();
  const editor = page.locator("textarea.ink-input");
  await expect(editor).toHaveValue("风从海上来。");
  await button(page, "更换封面 · 未命名小说").click();
  await page.getByRole("textbox", { name: "书名", exact: true }).fill("海上的风");
  await button(page, "保存书名").click();
  await expect(button(page, "更换封面 · 海上的风")).toBeVisible();
  await button(page, "一起想想接下来的情节").click();
  const chat = page.getByLabel("发送给 Agent 的消息");
  await expect(chat).toHaveValue(/三个不同的情节走向/);
  await expect(editor).toHaveValue("风从海上来。");
  await chat.fill("");
  const action = button(page, "继续写");
  await action.click();
  await expect(button(page, "采用这版")).toBeVisible();
  await expect(editor).toHaveValue("风从海上来。");
  await button(page, "采用这版").click();
  await expect(editor).toHaveValue("风从海上来。\n\n向海港寻找线索");
  await button(page, "撤销改稿").click();
  await expect(editor).toHaveValue("风从海上来。");
  await action.click();
  await expect(button(page, "采用这版")).toBeEnabled();
  await editor.fill("我自己补了这一句。");
  await expect(button(page, "采用这版")).toBeDisabled();
});
test("回到书架可继续上次那本书", async ({ page }) => {
  await mockStoryApi(page, {
    initialProjects: [
      storyProjectFixture,
      { ...storyProjectFixture, id: "other-book", title: "潮声回廊", current_chapter_id: "chapter-other" },
    ],
  });
  await page.goto("/");
  await button(page, "打开潮声回廊").click();
  await page.locator("textarea.ink-input").waitFor();
  await page.reload();
  await expect(page.locator(".resume-title")).toHaveText("潮声回廊");
});
test("手机可以留在原处手写，配置模型时保留对话输入", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 790 });
  await noProvider(page);
  await button(page, "自己写").click();
  const editor = page.locator("textarea.ink-input");
  await expect(editor).toHaveValue("");
  await editor.fill("塔里有人。");
  await page.getByRole("tab", { name: "Agent", exact: true }).click();
  const msg = page.getByLabel("发送给 Agent 的消息");
  await msg.fill("先讨论一下守塔人。");
  await button(page, "发送").click();
  await expect(page.getByRole("dialog", { name: "连接写作模型" })).toBeVisible();
  await button(page, "关闭连接窗口").click();
  await expect(msg).toHaveValue("先讨论一下守塔人。");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});

test("新书直接导入旧稿，先选章节再确认", async ({ page }) => {
  const mock = await noProvider(page);
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), button(page, "导入旧稿").click()]);
  await chooser.setFiles({
    name: "旧港.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("第一章 旧港\n潮声漫过旧港。"),
  });
  const submit = button(page, "确认并导入");
  await expect(submit).toBeEnabled();
  expect(mock.requests.some((r) => r.path.endsWith("/import/commit"))).toBe(false);
  await submit.click();
  await expect(page.getByRole("heading", { name: "第一章 · 旧港" })).toBeVisible();
  expect(mock.requests.filter((r) => r.path.endsWith("/import/commit"))).toHaveLength(1);
});

test("前文提示限定在当前章以前，查看来源后可以回来核对原句", async ({ page }) => {
  const mock = await mockStoryApi(page, {
    initialProjects: [{ ...storyProjectFixture, current_chapter_id: "chapter-2" }],
  });
  const quote = "铜钥匙交给了阿青。";
  const sentence = "林渡拿出了铜钥匙。";
  const first = {
    project_id: "project-1",
    title: "第一章 · 交接",
    id: "chapter-1",
    number: 1,
    chapter_number: 1,
    revision_id: "rev-1",
    status: "confirmed",
    content: quote,
    word_count: quote.length,
  };
  const second = {
    ...first,
    id: "chapter-2",
    number: 2,
    chapter_number: 2,
    revision_id: "rev-2",
    title: "第二章 · 归来",
    status: "draft",
    content: "门开了。" + sentence,
  };
  await page.route("**/api/projects/project-1/chapters**", (r) =>
    r.fulfill({ json: { chapters: [first, second] } }),
  );
  await page.route(/\/api\/chapters\/chapter-[12]$/, (r) =>
    r.fulfill({ json: r.request().url().endsWith("-1") ? first : second }),
  );
  await page.route("**/api/projects/project-1/continuity?through=1", (r) =>
    r.fulfill({
      json: {
        through: 1,
        state: [
          {
            kind: "item",
            number: 1,
            chapter_id: first.id,
            revision_id: first.revision_id,
            source: "正文提取",
            subject: "铜钥匙",
            field: "持有人",
            value: "阿青",
            quote,
          },
        ],
      },
    }),
  );
  await page.goto("/");
  await button(page, "打开雾中灯塔").click();
  const memory = page.getByText("前文 · 铜钥匙");
  await memory.click();
  await expect(page.locator(".leaf-hint blockquote")).toHaveText(quote);
  await button(page, "查看原文").click();
  const editor = page.locator("textarea.ink-input");
  await expect(editor).toHaveValue(quote);
  await button(page, "← 回到第 2 章").click();
  await expect(editor).toHaveValue(second.content);
  await memory.click();
  expect(mock.requests.some((r) => r.path.endsWith("/editor"))).toBe(false);
  await button(page, "核对这句").click();
  await expect
    .poll(() => mock.requests.find((r) => r.path.endsWith("/editor"))?.body)
    .toMatchObject({
      action: "check",
      text: sentence,
      chapter_id: "chapter-2",
      instruction: expect.stringContaining(quote),
    });
});
test("没有模型时在连写计划里就能连接，保留写作目标", async ({ page }) => {
  await noProvider(page);
  await page.getByLabel("故事灵感或正文").fill("他等了十年。");
  await button(page, "当作正文写").click();
  await button(page, "连写与稿纸").click();
  const words = page.getByLabel("每章目标字数");
  await words.fill("2350");
  await page.locator(".serial-prepare").getByRole("button", { name: "连接模型" }).click();
  await page.getByRole("dialog").getByLabel("API Key").fill("test-only-value");
  await button(page, "测试并连接").click();
  await expect(button(page, "生成章纲")).toBeEnabled();
  await expect(words).toHaveValue("2350");
});
