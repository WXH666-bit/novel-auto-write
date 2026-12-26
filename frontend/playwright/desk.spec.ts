import { test, expect, type Page } from "@playwright/test";
import { mockStoryApi, storyProjectFixture } from "./support/story-api";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const editor = (page: Page) => page.locator("textarea.ink-input");

async function studio(page: Page) {
  const mock = await mockStoryApi(page, { initialProjects: [storyProjectFixture] });
  await page.goto("/");
  await button(page, "打开雾中灯塔").click();
  await expect(editor(page)).toBeVisible();
  return mock;
}

async function selectName(page: Page) {
  await editor(page).press("Control+Home");
  await editor(page).press("Shift+ArrowRight");
  await editor(page).press("Shift+ArrowRight");
  await button(page, "润色").click();
  await expect(button(page, "写法 2")).toBeVisible();
}

test("选区试写先预览，作者可修改、撤销，旧建议无法覆盖新输入", async ({ page }) => {
  const mock = await studio(page);
  const original = await editor(page).inputValue();
  await selectName(page);
  expect(await editor(page).inputValue()).toBe(original);
  expect(mock.requests.filter((r) => r.method === "PATCH")).toHaveLength(0);
  await button(page, "写法 2").click();
  await page.getByLabel("候选正文").fill("守塔人");
  await button(page, "采用这版").click();
  await expect(editor(page)).toHaveValue("守塔人" + original.slice(2));
  await button(page, "撤销改稿").click();
  await expect(editor(page)).toHaveValue(original);
  await selectName(page);
  await editor(page).fill("刚写的新句子");
  await expect(button(page, "采用这版")).toBeDisabled();
  await expect(page.getByText(/原稿已变化/)).toBeVisible();
});

test("以章节独立保存，快速切换不取消另一章的改动", async ({ page }) => {
  const mock = await studio(page);
  await button(page, "新建稿纸").click();
  await expect(page.getByRole("heading", { name: /第2章/ })).toBeVisible();
  await editor(page).fill("第二章新写的内容");
  await button(page, "第一章 · 灯塔亮起").click();
  await editor(page).fill("第一章新写的内容");
  await expect
    .poll(() =>
      mock.requests
        .filter((r) => r.method === "PATCH" && r.path.startsWith("/chapters/"))
        .map((r) => (r.body as { content: string }).content)
        .sort(),
    )
    .toEqual(["第一章新写的内容", "第二章新写的内容"]);
});

test("稿纸聚焦、调宽、夜读与光标位置随本机作品恢复", async ({ page }) => {
  await studio(page);
  await page.getByRole("separator", { name: "目录宽度" }).press("ArrowRight");
  await button(page, "排版与权限").click();
  await button(page, "夜读").click();
  await button(page, "关闭排版").click();
  await editor(page).press("End");
  const end = await editor(page).evaluate((el: HTMLTextAreaElement) => el.selectionEnd);
  expect(end).toBeGreaterThan(0);
  await page.keyboard.press("F9");
  await expect(page.locator(".studio-sidebar")).toBeHidden();
  await expect(page.locator(".desk-dock")).toBeHidden();
  await page.keyboard.press("Escape");
  await button(page, "返回小说项目库").click();
  await button(page, "继续创作").click();
  await expect(page.locator(".z-desk")).toHaveAttribute("data-tone", "night");
  await expect(page.getByRole("separator", { name: "目录宽度" })).toHaveAttribute("aria-valuenow", "227");
  await expect(editor(page)).toHaveJSProperty("selectionEnd", end);
});

test("场景跨章调整有确认步骤，线索与灵感往返保留", async ({ page }) => {
  const mock = await studio(page);
  await button(page, "构思").click();
  await button(page, "第1章伏笔添加场景").click();
  await page.getByLabel("标题", { exact: true }).fill("密封的信");
  await button(page, "保存卡片").click();
  await button(page, "移动密封的信").click();
  await button(page, "第2章伏笔移到这里").click();
  await expect(page.getByRole("alert")).toContainText("只调整场景计划");
  await button(page, "确认移动").click();
  await expect(page.getByRole("alert")).toBeHidden();
  await button(page, "灵感板").click();
  await button(page, "记灵感").click();
  await page.getByLabel("标题", { exact: true }).fill("风吹开窗");
  await button(page, "保存卡片").click();
  await expect(page.getByText("风吹开窗")).toBeVisible();
  await button(page, "脉络").click();
  await button(page, "记录线索").click();
  await page.getByLabel("标题", { exact: true }).fill("钥匙在船上");
  await button(page, "保存卡片").click();
  await expect(page.getByRole("heading", { name: "钥匙在船上" })).toBeVisible();
  await button(page, "构思").click();
  await expect(button(page, "灵感板")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("风吹开窗")).toBeVisible();
  await button(page, "编排").click();
  await expect(button(page, "移动密封的信")).toBeVisible();
  const updates = mock.requests.filter((r) => r.method === "PUT" && r.path.endsWith("/notebook"));
  expect(updates.at(-1)?.body).toMatchObject({
    cards: [{ chapter: 2 }, { kind: "idea" }, { kind: "truth" }],
  });
  expect(mock.requests.filter((r) => r.method === "PATCH")).toHaveLength(0);
});

test("校样选取历史正文，确认后作为新稿并可撤销", async ({ page }) => {
  await studio(page);
  const before = await editor(page).inputValue();
  await button(page, "校样").click();
  page.once("dialog", (dialog) => dialog.accept());
  await button(page, "恢复为新草稿").click();
  await expect(editor(page)).toHaveValue("雾港一片漆黑。");
  await button(page, "撤销改稿").click();
  await expect(editor(page)).toHaveValue(before);
});

test("手机首屏有正文、模型选择可见，目录与旁批可返回稿纸", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await studio(page);
  await expect(editor(page)).toBeInViewport({ ratio: 0.98 });
  expect((await editor(page).boundingBox())?.height).toBeGreaterThan(400);
  await button(page, "展开或收起目录").click();
  await button(page, "第一章 · 灯塔亮起").click();
  await page.getByRole("tab", { name: "Agent" }).click();
  await expect(page.getByLabel("选择 Agent 模型")).toBeInViewport({ ratio: 0.95 });
  await button(page, "旁批").click();
  await button(page, "检查本章").click();
  await expect(page.getByText("时间疑点")).toBeVisible();
  await button(page, "林渡").click();
  await expect(editor(page)).toBeInViewport();
});

test("改名与旁批原文定位，核对来源后返回原章节", async ({ page }) => {
  await studio(page);
  await button(page, "新建稿纸").click();
  await expect(page.getByRole("heading", { name: /第2章/ })).toBeVisible();
  await button(page, "修改章名").click();
  await page.getByLabel("章名", { exact: true }).fill("北堤");
  await button(page, "保存章名").click();
  await expect(page.getByRole("heading", { name: "北堤" })).toBeVisible();
  await page.route("**/api/projects/project-1/editor", (route) =>
    route.fulfill({
      json: {
        items: [
          { title: "视角", quote: "北堤", text: "先核对地点", source: "灯塔亮起", chapter_id: "chapter-1" },
        ],
      },
    }),
  );
  await editor(page).fill("北堤的雾散了。");
  await button(page, "查看旁批").click();
  await button(page, "检查本章").click();
  await button(page, "查看 1 则旁批").click();
  await button(page, "旁批 1").click();
  await page
    .locator(".margin-note")
    .getByRole("button", { name: /第一章/ })
    .click();
  await expect(editor(page)).toHaveValue(/灯塔亮起/);
  await button(page, "← 回到第 2 章").click();
  await expect(editor(page)).toHaveValue("北堤的雾散了。");
});

test("仅建议模式保留原稿直到确认，提案可以整批拒绝", async ({ page }) => {
  const mock = await mockStoryApi(page, {
    initialProjects: [storyProjectFixture],
    assistantProposal: {
      id: "chapter-option",
      operation: "edit_chapter",
      target_type: "chapter",
      target_id: "chapter-1",
      target: { type: "chapter", id: "chapter-1", chapter_id: "chapter-1" },
      patches: [{ path: "replacement", value: "灯熄了。" }],
      summary: "熄灯",
      status: "proposed",
      base_memory_epoch: 3,
    },
  });
  await page.goto("/");
  await button(page, "打开雾中灯塔").click();
  await button(page, "排版与权限").click();
  const access = page.getByLabel("章节助手权限");
  await access.selectOption("suggest");
  await expect(access).toHaveValue("suggest");
  await button(page, "关闭排版").click();
  await page.getByLabel("发送给 Agent 的消息").fill("检查第一章的线索");
  await button(page, "发送").click();
  await expect(button(page, "全部拒绝")).toBeEnabled();
  await button(page, "全部拒绝").click();
  await expect(button(page, "全部拒绝")).toBeHidden();
  await button(page, "写作").click();
  await expect(editor(page)).toHaveValue(/灯塔亮起/);
  expect(mock.requests.some((r) => r.path.endsWith("/apply-batch"))).toBe(false);
});

test("快捷提问随范围切换，追加到草稿并等待作者发送", async ({ page }) => {
  const mock = await studio(page);
  const input = page.getByLabel("发送给 Agent 的消息");
  await input.fill("写得克制些。");
  await button(page, "续写下一段").click();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(/^写得克制些。\n顺着本章结尾/);
  const draft = await input.inputValue();
  await button(page, "全书协作").click();
  await expect(button(page, "梳理全书脉络")).toBeVisible();
  await expect(button(page, "续写下一段")).toBeHidden();
  await expect(input).toHaveValue(draft);
  const history = button(page, "查看历史对话");
  await history.click();
  await expect(page.getByLabel("搜索历史对话")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(history).toBeFocused();
  await expect(input).toHaveValue(draft);
  expect(mock.requests.some((r) => r.method === "POST" && r.path.endsWith("/messages"))).toBe(false);
});

test("回复时通知不挡发送，人物图授权不带入全书协作", async ({ page }) => {
  const mock = await mockStoryApi(page, {
    initialProjects: [storyProjectFixture],
    assistantProposal: {
      id: "proposal-1",
      target: { type: "character", id: "char-1" },
      summary: "补充人物动机",
      patches: [{ path: "motivation", value: "守护灯塔" }],
      status: "proposed",
    },
  });
  await page.goto("/");
  await button(page, "打开雾中灯塔").click();
  const input = page.getByLabel("发送给 Agent 的消息");
  await input.fill("帮我梳理林渡的经历");
  await button(page, "发送").click();
  const imagePermission = page.getByRole("checkbox", { name: "本次允许查看人物图" });
  await imagePermission.check();
  await input.fill("核对时间线");
  await button(page, "发送").click({ trial: true });
  await button(page, "全书协作").click();
  await expect(imagePermission).toBeHidden();
  await button(page, "发送").click();
  const sentMessages = () => mock.requests.filter((r) => r.method === "POST" && r.path.endsWith("/messages"));
  await expect.poll(() => sentMessages().length).toBe(2);
  expect(sentMessages()[1].body).toMatchObject({ authorized_asset_ids: [] });
});

test("选中图谱节点时对话主题和快捷提问同步切换", async ({ page }) => {
  await studio(page);
  await button(page, "故事图谱").click();
  const status = page.getByLabel("Agent 当前状态");
  const nodes = page.locator(".react-flow__node");
  await nodes.filter({ hasText: "林渡" }).click();
  await expect(status).toContainText("林渡");
  await expect(button(page, "补齐人物动力")).toBeVisible();
  const imagePermission = page.getByLabel("本次允许查看人物图");
  await imagePermission.check();
  await nodes.filter({ hasText: "灯塔秘密" }).click();
  await expect(status).toContainText("灯塔秘密");
  await expect(button(page, "梳理线索进展")).toBeVisible();
  await expect(imagePermission).toBeHidden();
  await nodes.filter({ hasText: "林渡" }).click();
  await expect(imagePermission).not.toBeChecked();
});

test("小屏输入长消息后仍能看到回复，上翻后可回到最新消息", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 650 });
  await studio(page);
  await page.getByRole("tab", { name: "Agent" }).click();
  const input = page.getByLabel("发送给 Agent 的消息");
  await input.fill("暮色渐深，林渡看见灯塔的光。".repeat(40));
  await expect(button(page, "增加关系张力")).toBeInViewport({ ratio: 0.95 });
  await button(page, "发送").click();
  const reply = page.getByText("已整理人物设定。", { exact: true });
  await expect(reply).toBeInViewport();
  await page.locator(".agent-message-user").scrollIntoViewIfNeeded();
  await button(page, "回到最新消息").click();
  await expect(reply).toBeInViewport();
});
