import { expect, test } from "@playwright/test";
import { mockStoryApi, storyProjectFixture } from "./support/story-api";

test("立即完成本章会取消尚未触发的自动保存", async ({ page }) => {
  const mock = await mockStoryApi(page, { initialProjects: [storyProjectFixture] });
  await page.goto("/");
  await page.getByRole("button", { name: "打开雾中灯塔" }).click();
  const editor = page.getByRole("textbox", { name: "第一章 · 灯塔亮起正文" });
  await expect(editor).toBeVisible();
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await editor.fill("刚刚写完的正文");
  await page.getByRole("button", { name: "完成本章", exact: true }).click();
  await expect.poll(() => mock.requests.filter((request) =>
    request.method === "POST" && request.path.endsWith("/complete"),
  ).length).toBe(1);
  await page.clock.runFor(2000);
  const saves = mock.requests.filter((request) =>
    request.method === "PATCH" && request.path === "/chapters/chapter-1",
  );
  expect(saves).toHaveLength(1);
  expect(saves[0].body).toMatchObject({
    content: "刚刚写完的正文", expected_revision_id: "revision-1",
  });
});

test("刷新后恢复本机稿件，核对并保存后移除副本", async ({ page }) => {
  const mock = await mockStoryApi(page, { initialProjects: [storyProjectFixture] });
  await page.goto("/");
  await page.getByRole("button", { name: "打开雾中灯塔" }).click();
  const editor = page.getByRole("textbox", { name: "第一章 · 灯塔亮起正文" });
  await expect(editor).toBeVisible();
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await editor.fill("尚未上传的本机稿件");
  await page.reload();
  await page.clock.resume();
  await page.getByRole("button", { name: "打开雾中灯塔" }).click();
  const dialog = page.getByRole("dialog", { name: "恢复与核对草稿" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("本机草稿或合并稿")).toHaveValue("尚未上传的本机稿件");
  await expect(dialog.getByLabel("服务器正文")).toHaveValue(/林渡/);
  await dialog.getByLabel("本机草稿或合并稿").fill("核对后的合并稿");
  await dialog.getByRole("button", { name: "保存合并稿" }).click();
  await expect(dialog).toBeHidden();
  await expect(editor).toHaveValue("核对后的合并稿");
  await expect.poll(() => mock.requests.filter((request) => request.method === "PATCH" && request.path === "/chapters/chapter-1").length).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem("novel-draft:v1:user-1:project-1:chapter-1"))).toBeNull();
});

test("版本冲突显示服务器稿件，作者核对后才能重新保存", async ({ page }) => {
  await mockStoryApi(page, { initialProjects: [storyProjectFixture] });
  await page.goto("/");
  await page.getByRole("button", { name: "打开雾中灯塔" }).click();
  const editor = page.getByRole("textbox", { name: "第一章 · 灯塔亮起正文" });
  await expect(editor).toBeVisible();
  let writes = 0;
  await page.route("**/api/chapters/chapter-1", async (route) => {
    if (route.request().method() === "PATCH") {
      writes += 1;
      if (writes === 1) {
        await route.fulfill({ status: 409, json: { detail: { code: "revision_conflict", message: "版本冲突" } } });
        return;
      }
      expect(route.request().postDataJSON().expected_revision_id).toBe("remote-revision");
      await route.fulfill({ json: { id: "chapter-1", project_id: "project-1", title: "第一章 · 灯塔亮起", revision_id: "merged-revision", content: route.request().postDataJSON().content } });
      return;
    }
    await route.fulfill({ json: { id: "chapter-1", project_id: "project-1", title: "第一章 · 灯塔亮起", revision_id: "remote-revision", content: "另一个页面保存的正文" } });
  });
  await editor.fill("当前页面的稿件");
  const dialog = page.getByRole("dialog", { name: "恢复与核对草稿" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("服务器正文")).toHaveValue("另一个页面保存的正文");
  await expect(dialog.getByLabel("本机草稿或合并稿")).toHaveValue("当前页面的稿件");
  await dialog.getByLabel("本机草稿或合并稿").fill("手动合并的正文");
  await dialog.getByRole("button", { name: "保存合并稿" }).click();
  await expect(dialog).toBeHidden();
  expect(writes).toBe(2);
  await expect(editor).toHaveValue("手动合并的正文");
});
