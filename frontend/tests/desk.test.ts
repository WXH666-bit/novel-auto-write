import { describe, expect, it } from "vitest";
import { card, coverFor, liveCards, putSelection, readPrefs, sceneImpact } from "../src/desk";
import type { Project } from "../src/types";

describe("写作台", () => {
  it("按选区的位置替换同一句，保留其余文字和换行", () => {
    const text = "雾🌫️。\n雾🌫️。";
    expect(putSelection(text, text, text.lastIndexOf("雾"), text.length - 1, "海")).toBe("雾🌫️。\n海。");
    expect(putSelection(text + "后记", text, 0, 1, "海")).toBeNull();
    expect(putSelection(text, text, 0, 0, "海")).toBeNull();
    expect(putSelection(text, text, 0, text.length + 1, "海")).toBeNull();
  });

  it("关系变化按章节生效，知情线索可以过期", () => {
    const first = card("relation", {
      chapter: 1,
      subject: "林渡",
      other: "岳音",
      title: "同盟",
      body: "互信",
    });
    const second = card("relation", { ...first, id: "new", chapter: 4, body: "敌对" });
    const clue = card("knows", { chapter: 2, until: 3, subject: "岳音" });
    const rows = [second, first, clue];
    expect(liveCards(rows, 1)).toEqual([first]);
    expect(liveCards(rows, 3)).toEqual([first, clue]);
    expect(liveCards(rows, 4)).toEqual([second]);
    expect(rows).toEqual([second, first, clue]);
  });

  it("后移与前移场景都列出跨过的伏笔和人物变化，不牵涉推演", () => {
    const scene = card("scene", { chapter: 6, track: "主线", subject: "林渡" });
    const clue = card("scene", { chapter: 3, track: "伏笔", subject: "林渡" });
    const fact = card("truth", { chapter: 5 });
    const rows = [
      scene,
      clue,
      fact,
      card("branch", { chapter: 5, subject: "林渡" }),
      card("reader", { chapter: 9 }),
    ];
    expect(sceneImpact(rows, scene, 2)).toEqual([clue, fact]);
    expect(sceneImpact(rows, { ...scene, chapter: 2 }, 6)).toEqual([clue, fact]);
  });

  it("按作品区分本机偏好，作者指定的封面优先于类型", () => {
    localStorage.setItem("zh:desk:a:p1", JSON.stringify({ theme: "night", last: "7" }));
    expect(readPrefs("a", "p1").theme).toBe("night");
    expect(readPrefs("b", "p1").last).toBeUndefined();
    expect(readPrefs("a", "p2").last).toBeUndefined();
    expect(coverFor({ genre: "武侠" } as Project)).toBe("peaks");
    expect(coverFor({ genre: "武侠", cover: "mist" } as Project)).toBe("mist");
  });
});
