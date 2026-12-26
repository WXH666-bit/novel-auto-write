import { expect, test } from "@playwright/test";
import {
  mockStoryApi,
  storyProjectFixture,
} from "./support/story-api";

test("从项目卡片安全删除小说", async ({ page }) => {
  const mock = await mockStoryApi(page, {
    initialProjects: [
      storyProjectFixture,
      {
        ...storyProjectFixture,
        id: "project-2",
        title: "潮汐手记",
        current_chapter_id: "chapter-2",
      },
    ],
  });
  await page.goto("/");

  await expect(page.getByText("2 个项目", { exact: true })).toBeVisible();
  const projectCard = page.locator(".project-card").filter({ hasText: "雾中灯塔" });
  await projectCard.hover();
  await projectCard
    .getByRole("button", { name: "删除小说《雾中灯塔》" })
    .click();

  const dialog = page.getByRole("dialog", { name: "删除小说" });
  await expect(dialog).toContainText("正文、人物卡、故事图谱、Agent 对话和历史版本");
  await expect(dialog.getByRole("button", { name: "永久删除小说" })).toBeDisabled();
  await dialog.getByRole("textbox", { name: "输入小说名称确认删除" }).fill("雾中灯");
  await expect(dialog.getByRole("button", { name: "永久删除小说" })).toBeDisabled();

  await dialog.getByRole("button", { name: "保留小说" }).click();
  await expect(dialog).toBeHidden();
  expect(mock.requests.filter((request) => request.method === "DELETE")).toHaveLength(0);

  await projectCard.hover();
  await projectCard
    .getByRole("button", { name: "删除小说《雾中灯塔》" })
    .click();
  await dialog
    .getByRole("textbox", { name: "输入小说名称确认删除" })
    .fill("雾中灯塔");
  await dialog.getByRole("button", { name: "永久删除小说" }).click();

  await expect.poll(
    () =>
      mock.requests.filter(
        (request) =>
          request.method === "DELETE" && request.path === "/projects/project-1",
      ).length,
  ).toBe(1);
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: "雾中灯塔" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "潮汐手记" })).toBeVisible();
  await expect(page.getByText("1 个项目", { exact: true })).toBeVisible();
  await expect(page.getByText("《雾中灯塔》已删除。", { exact: true })).toBeVisible();
});

test("项目卡片导入按钮始终写入被点击的小说", async ({ page }) => {
  const secondProject = {
    ...storyProjectFixture,
    id: "project-2",
    title: "潮汐手记",
    current_chapter_id: "chapter-2",
  };
  const mock = await mockStoryApi(page, {
    initialProjects: [storyProjectFixture, secondProject],
  });
  await page.goto("/");

  const projectCard = page.locator(".project-card").filter({ hasText: "潮汐手记" });
  await projectCard.hover();
  await projectCard
    .getByRole("button", { name: "向《潮汐手记》导入旧稿" })
    .click();

  const dialog = page.getByRole("dialog", { name: "导入旧稿" });
  await expect(dialog).toBeVisible();
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "旧稿.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("第一章 旧港\n潮声漫过旧港。", "utf8"),
  });
  await expect(dialog.locator('.import-chapter-row input').first()).toHaveValue(
    "第一章 · 旧港",
  );
  await dialog.getByRole("button", { name: "拆分章节" }).click();
  await expect(dialog.locator(".import-chapter-row")).toHaveCount(2);
  await dialog.getByRole("button", { name: "与上一章合并" }).click();
  await expect(dialog.locator(".import-chapter-row")).toHaveCount(1);
  await dialog.getByRole("button", { name: "取消选择章节" }).click();
  await expect(
    dialog.getByRole("button", { name: "确认并导入" }),
  ).toBeDisabled();
  await dialog.getByRole("button", { name: "选择章节" }).click();
  await expect(
    dialog.getByRole("button", { name: "确认并导入" }),
  ).toBeEnabled();
  await expect.poll(() =>
    mock.requests.some(
      (request) =>
        request.method === "POST" &&
        request.path === "/projects/project-2/import/preview",
    ),
  ).toBe(true);
  expect(
    mock.requests.some(
      (request) => request.path === "/projects/project-1/import/preview",
    ),
  ).toBe(false);

  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await expect(dialog).toBeHidden();

  await projectCard.hover();
  await projectCard
    .getByRole("button", { name: "向《潮汐手记》导入旧稿" })
    .click();
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "旧稿.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("第一章 旧港\n潮声漫过旧港。", "utf8"),
  });
  await dialog.getByRole("button", { name: "确认并导入" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() =>
    mock.requests.some(
      (request) =>
        request.method === "POST" &&
        request.path === "/projects/project-2/import/commit",
    ),
  ).toBe(true);
});

test("设置页返回按钮回到进入设置前的页面", async ({ page }) => {
  await mockStoryApi(page, { initialProjects: [storyProjectFixture] });
  await page.goto("/");

  await page.getByRole("button", { name: "工作室设置" }).click();
  await expect(page.getByRole("heading", { name: "模型与生成" })).toBeVisible();
  await page.getByRole("button", { name: "返回工作台" }).click();
  await expect(page.getByRole("heading", { name: "我的小说" })).toBeVisible();

  await page.getByRole("button", { name: "打开雾中灯塔" }).click();
  await page.getByRole("button", { name: "更多操作" }).click();
  await page.getByRole("menuitem", { name: "模型设置" }).click();
  await expect(page.getByRole("heading", { name: "模型与生成" })).toBeVisible();
  await page.getByRole("button", { name: "返回工作台" }).click();
  await expect(
    page.getByRole("textbox", { name: "第一章 · 灯塔亮起正文" }),
  ).toBeVisible();
});

test("书架页脚在手机上可打开账号与安全并返回书架", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await mockStoryApi(page);
  await page.goto("/");
  const security = page.getByRole("button", { name: "账号与安全", exact: true });
  await security.scrollIntoViewIfNeeded();
  await expect(security).toBeInViewport({ ratio: 0.99 });
  await security.click();
  await expect(page.getByRole("heading", { name: "账号与安全" })).toBeVisible();
  await page.getByRole("button", { name: "返回工作台" }).click();
  await expect(page.getByRole("heading", { name: "我的小说" })).toBeVisible();
});

test("快捷命令栏的五个动作都有明确结果", async ({ page }) => {
  const mock = await mockStoryApi(page, {
    initialProjects: [storyProjectFixture],
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "我的小说" })).toBeVisible();

  const runCommand = async (name: string) => {
    await page.getByRole("button", { name: "打开命令栏" }).click();
    const command = page.getByRole("dialog", { name: "快捷命令" });
    await expect(command).toBeVisible();
    await command.getByRole("button", { name: new RegExp(name) }).click();
  };

  await runCommand("生成下一章");
  const generation = page.getByRole("dialog", { name: "生成下一章" });
  await expect(generation).toBeVisible();
  await generation.getByRole("button", { name: "关闭" }).click();

  await runCommand("导入旧稿");
  const importer = page.getByRole("dialog", { name: "导入旧稿" });
  await expect(importer).toBeVisible();
  await importer.getByRole("button", { name: "关闭" }).click();

  await runCommand("打开审核包");
  await expect(page.getByText("当前没有待处理的审核包。", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "关闭提示" }).click();

  await runCommand("保存当前草稿");
  await expect.poll(() =>
    mock.requests.some(
      (request) =>
        request.method === "PATCH" && request.path === "/chapters/chapter-1",
    ),
  ).toBe(true);

  await runCommand("打开设置");
  await expect(page.getByRole("heading", { name: "模型与生成" })).toBeVisible();
  await page.getByRole("button", { name: "返回工作台" }).click();
  await expect(page.getByRole("heading", { name: "我的小说" })).toBeVisible();
});

test("命令栏支持键盘循环、搜索清空和中文输入法选词", async ({ page }) => {
  await mockStoryApi(page, { initialProjects: [storyProjectFixture] });
  await page.goto("/");
  const trigger = page.getByRole("button", { name: "打开命令栏" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "快捷命令" });
  const search = dialog.getByRole("textbox", { name: "搜索命令" });
  const selected = dialog.locator("button[aria-current]");
  await expect(search).toBeFocused();
  await expect(dialog).toContainText("雾中灯塔");
  await search.press("ArrowUp");
  await expect(selected).toContainText("打开设置");
  await search.press("ArrowDown");
  await expect(selected).toContainText("生成下一章");
  await search.fill("  markDown  ");
  await expect(selected).toContainText("导入旧稿");
  await dialog.getByRole("button", { name: "清空搜索" }).click();
  await expect(search).toBeFocused();
  await search.fill("找不到这个命令");
  await search.press("Enter");
  await expect(dialog.getByText("没有匹配的命令")).toBeVisible();
  await dialog.getByRole("button", { name: "查看全部命令" }).click();
  await expect(search).toHaveValue("");
  await search.press("Escape");
  await expect(trigger).toBeFocused();

  await page.keyboard.press("Control+k");
  await search.fill("设置");
  await expect(selected).toContainText("打开设置");
  await search.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(dialog).toBeVisible();
  await search.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: "模型与生成" })).toBeVisible();
});

test("空书架命令栏在小屏提供有效入口，构思直接选中 Agent 模式", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await mockStoryApi(page);
  await page.goto("/");
  await page.getByRole("button", { name: "打开命令栏" }).click();
  const dialog = page.getByRole("dialog", { name: "快捷命令" });
  await expect(dialog).toBeInViewport({ ratio: 0.99 });
  await expect(dialog.getByRole("button", { name: /保存当前草稿|打开审核包/ })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: /新建小说/ })).toBeVisible();
  await dialog.getByRole("button", { name: /和 Agent 一起构思/ }).click();
  const wizard = page.getByRole("dialog", { name: "新建小说" });
  await expect(wizard.getByRole("radio", { name: /和 Agent 一起搭建/ })).toBeChecked();
});

test("命令栏在紧凑视口中跟随键盘选项滚动，关闭时保留专注模式", async ({ page }) => {
  await mockStoryApi(page, { initialProjects: [storyProjectFixture] });
  await page.goto("/");
  await page.getByRole("button", { name: "打开雾中灯塔" }).click();
  const editor = page.getByRole("textbox", { name: "第一章 · 灯塔亮起正文" });
  await editor.focus();
  await page.keyboard.press("F9");
  await expect(page.locator(".z-desk")).toHaveClass(/in-focus/);
  await page.setViewportSize({ width: 850, height: 242 });
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "快捷命令" });
  await dialog.getByLabel("搜索命令").press("ArrowUp");
  await expect(dialog.getByRole("button", { name: /打开设置/ })).toBeInViewport({ ratio: 0.98 });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.locator(".z-desk")).toHaveClass(/in-focus/);
  await expect(editor).toBeFocused();
});

test("空账号直接配置模型，手机上切换偏好保留草稿和角色映射", async ({ page }) => {
  const mock = await mockStoryApi(page);
  await page.route("**/api/providers", (route) => route.fulfill({ json: [] }), { times: 1 });
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto("/");
  await page.getByRole("button", { name: "工作室设置" }).click();
  await expect(page.getByRole("heading", { name: "新增连接" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "我的连接" })).toHaveCount(0);

  await page.getByRole("button", { name: "保存连接" }).click();
  await expect(page.getByRole("alert")).toContainText("默认模型");
  await page.getByRole("button", { name: "填入 SenseNova 配置" }).click();
  await expect(page.getByLabel("Base URL")).toHaveValue("https://token.sensenova.cn/v1");
  await expect(page.getByLabel("默认模型")).toHaveValue("sensenova-6.9-flash");
  await page.getByLabel("API Key").fill("mock-secret");
  await page.getByRole("checkbox", { name: "支持视觉输入" }).check();
  await page.getByRole("button", { name: /角色模型映射/ }).click();
  await page.getByLabel("剧情规划").fill("planner-model");

  await page.getByRole("button", { name: "偏好与备份" }).click();
  await expect(page.getByRole("button", { name: "导出项目 ZIP" })).toBeDisabled();
  await expect(page.getByLabel("显示名称")).toBeHidden();
  await page.getByRole("button", { name: "模型连接" }).click();
  await expect(page.getByLabel("显示名称")).toHaveValue("SenseNova");
  await expect(page.getByLabel("API Key")).toHaveValue("mock-secret");
  await expect(page.getByLabel("剧情规划")).toHaveValue("planner-model");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(mock.requests.some((r) => r.path.startsWith("/providers") && r.method !== "GET")).toBe(false);

  await page.getByRole("button", { name: "保存连接" }).click();
  await expect(page.getByText("连接已保存。", { exact: true })).toBeVisible();
  expect(mock.requests.find((r) => r.method === "POST" && r.path === "/providers")?.body).toMatchObject({
    capabilities: { vision: true },
    model_roles: { planner: "planner-model" },
  });
  await expect(page.getByLabel("API Key")).toHaveValue("");
  await page.getByLabel("选择连接").selectOption("provider-2");
  await expect(page.getByLabel("显示名称")).toHaveValue("章节精修");
});

test("模型设置中的新增、测试、保存、默认项、密钥和偏好按钮可用", async ({ page }) => {
  const mock = await mockStoryApi(page, {
    initialProjects: [storyProjectFixture],
  });
  await page.goto("/");
  await page.getByRole("button", { name: "工作室设置" }).click();

  const advanced = page.getByRole("button", { name: /高级参数/ });
  await advanced.click();
  await expect(advanced).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByLabel("请求超时（毫秒）")).toBeVisible();
  await advanced.click();
  await expect(advanced).toHaveAttribute("aria-expanded", "false");

  await page.getByRole("button", { name: "测试连接" }).click();
  await expect(page.getByText(/连接成功 ·/)).toBeVisible();
  await page.getByRole("button", { name: "保存连接" }).click();
  await expect(page.getByText("连接已保存。", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "偏好与备份" }).click();
  const memoryToggle = page.getByRole("checkbox", { name: "故事记忆自动整理" });
  await expect(memoryToggle).toBeChecked();
  await memoryToggle.click();
  await expect(memoryToggle).not.toBeChecked();
  await expect.poll(() =>
    mock.requests.some(
      (request) =>
        request.method === "PATCH" &&
        request.path === "/account/preferences" &&
        JSON.stringify(request.body).includes('"auto_summary_enabled":false'),
    ),
  ).toBe(true);

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出项目 ZIP" }).click();
  await downloadPromise;
  expect(
    mock.requests.some(
      (request) =>
        request.method === "GET" &&
        request.path === "/projects/project-1/export",
    ),
  ).toBe(true);

  await page.getByRole("button", { name: "模型连接" }).click();
  await page.getByRole("button", { name: "新增", exact: true }).click();
  await page.getByLabel("显示名称").fill("备用模型");
  await page.getByLabel("默认模型").fill("mock-writer");
  await page.getByLabel(/API Key/).fill("test-key");
  await page.getByRole("button", { name: "测试连接" }).click();
  await expect(page.getByText("连接成功 · mock-writer", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "保存连接" }).click();
  await expect.poll(() =>
    mock.requests.some(
      (request) => request.method === "POST" && request.path === "/providers",
    ),
  ).toBe(true);

  await page.getByRole("button", { name: "设为账户默认" }).click();
  await expect.poll(() =>
    mock.requests.some(
      (request) =>
        request.method === "PUT" &&
        request.path === "/providers/provider-created/default",
    ),
  ).toBe(true);

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "删除已保存密钥" }).click();
  await expect.poll(() =>
    mock.requests.some(
      (request) =>
        request.method === "DELETE" &&
        request.path === "/providers/provider-created/key",
    ),
  ).toBe(true);

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "删除", exact: true }).click();
  await expect.poll(() =>
    mock.requests.some(
      (request) =>
        request.method === "DELETE" &&
        request.path === "/providers/provider-created",
    ),
  ).toBe(true);
});
