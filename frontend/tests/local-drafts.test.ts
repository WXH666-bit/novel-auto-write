import { beforeEach, describe, expect, it, vi } from "vitest";
import { acknowledgeLocalDraft, readLocalDraft, writeLocalDraft } from "../src/local-drafts";

const draft = { content: "本机正文", baseRevision: "revision-1", updatedAt: "2026-09-08T00:00:00Z" };

describe("local draft recovery", () => {
  beforeEach(() => localStorage.clear());
  it("persists prose and its revision without crossing account or project boundaries", () => {
    expect(writeLocalDraft("alice", "book", "chapter", draft)).toBe(true);
    expect(readLocalDraft("alice", "book", "chapter")).toMatchObject(draft);
    expect(readLocalDraft("bob", "book", "chapter")).toBeNull();
    expect(readLocalDraft("alice", "other", "chapter")).toBeNull();
    expect(readLocalDraft("alice:book", "chapter", "")).toBeNull();
  });
  it("keeps newer typing when an older save completes, updating the revision for recovery", () => {
    writeLocalDraft("a", "b", "c", { ...draft, content: "较新的正文" });
    acknowledgeLocalDraft("a", "b", "c", "较旧的正文", "revision-2");
    expect(readLocalDraft("a", "b", "c")).toMatchObject({ content: "较新的正文", baseRevision: "revision-2" });
    acknowledgeLocalDraft("a", "b", "c", "较新的正文", "revision-3");
    expect(readLocalDraft("a", "b", "c")).toBeNull();
  });
  it("reports unavailable storage without dropping the editor's content", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    expect(writeLocalDraft("a", "b", "c", draft)).toBe(false);
  });
  it("ignores corrupt recovery records", () => {
    localStorage.setItem("novel-draft:v1:a:b:c", "{broken");
    expect(readLocalDraft("a", "b", "c")).toBeNull();
  });
  it("does not rebase another tab's unsaved draft when this tab finishes saving", () => {
    localStorage.setItem("novel-draft:v1:a:b:c", JSON.stringify({ ...draft, editorId: "other-tab" }));
    acknowledgeLocalDraft("a", "b", "c", "本页保存的正文", "new-revision");
    expect(readLocalDraft("a", "b", "c")).toMatchObject({ baseRevision: "revision-1", editorId: "other-tab" });
  });
});
