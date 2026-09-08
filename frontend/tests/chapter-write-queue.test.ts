import { describe, expect, it, vi } from "vitest";
import { ChapterWriteQueue } from "../src/chapter-write-queue";
import type { Chapter } from "../src/types";

const chapter = (revision: string): Chapter => ({
  id: "chapter", project_id: "project", number: 1, title: "正文", revision_id: revision,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

describe("chapter writes", () => {
  it("waits for an in-flight save and uses its revision to complete", async () => {
    const queue = new ChapterWriteQueue();
    const pending = deferred<Chapter>();
    const save = queue.enqueue("chapter", "r1", () => pending.promise);
    const complete = vi.fn(async (expected: string | null) => {
      expect(expected).toBe("r2");
      return chapter("r2");
    });
    const finishing = queue.enqueue("chapter", "r1", complete);
    await Promise.resolve();
    expect(complete).not.toHaveBeenCalled();
    pending.resolve(chapter("r2"));
    await Promise.all([save, finishing]);
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("does not let edits overtake the confirmation part of completion", async () => {
    const queue = new ChapterWriteQueue();
    const confirm = deferred<Chapter>();
    const finishing = queue.enqueue("chapter", "r1", async (_, acknowledge) => {
      acknowledge(chapter("r2"));
      return confirm.promise;
    });
    const write = vi.fn(async (expected: string | null) => {
      expect(expected).toBe("r2");
      return chapter("r3");
    });
    const editing = queue.enqueue("chapter", "r1", write);
    await Promise.resolve();
    expect(write).not.toHaveBeenCalled();
    confirm.resolve(chapter("r2"));
    await Promise.all([finishing, editing]);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("preserves a successful save if the following confirmation fails", async () => {
    const queue = new ChapterWriteQueue();
    await expect(queue.enqueue("chapter", "r1", async (_, acknowledge) => {
      acknowledge(chapter("r2"));
      throw new Error("confirmation failed");
    })).rejects.toThrow("confirmation failed");
    await queue.enqueue("chapter", "r1", async (expected) => {
      expect(expected).toBe("r2");
      return chapter("r3");
    });
  });

  it("never advances the base revision after a conflict", async () => {
    const queue = new ChapterWriteQueue();
    await expect(queue.enqueue("chapter", "old-tab", async () => {
      throw new Error("revision_conflict");
    })).rejects.toThrow("revision_conflict");
    await queue.enqueue("chapter", "old-tab", async (expected) => {
      expect(expected).toBe("old-tab");
      return chapter("resolved");
    });
  });

  it("allows independent chapters to save while another request is pending", async () => {
    const queue = new ChapterWriteQueue();
    const pending = deferred<Chapter>();
    const first = queue.enqueue("chapter", null, () => pending.promise);
    await queue.enqueue("another", null, async (expected) => {
      expect(expected).toBeNull();
      return { ...chapter("another-r1"), id: "another" };
    });
    pending.resolve(chapter("r1"));
    await first;
  });
});
