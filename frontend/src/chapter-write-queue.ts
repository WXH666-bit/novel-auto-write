import type { Chapter } from "./types";

/** Keep local writes ordered without adopting revisions written by another editor. */
export class ChapterWriteQueue {
  private tails = new Map<string, Promise<Chapter>>();
  private revisions = new Map<string, Map<string | null, string>>();
  private conflicts = new Map<string, unknown>();

  async reset(chapterId: string) {
    await this.tails.get(chapterId)?.catch(() => undefined);
    this.revisions.delete(chapterId);
    this.conflicts.delete(chapterId);
  }

  enqueue(
    chapterId: string,
    baseRevision: string | null,
    write: (expectedRevision: string | null, acknowledge: (saved: Chapter) => void) => Promise<Chapter>,
  ): Promise<Chapter> {
    const previous = this.tails.get(chapterId);
    const next = (previous ? previous.catch(() => undefined) : Promise.resolve()).then(async () => {
      if (this.conflicts.has(chapterId)) throw this.conflicts.get(chapterId);
      const revisions = this.revisions.get(chapterId) || new Map<string | null, string>();
      let expected = baseRevision;
      while (revisions.has(expected)) expected = revisions.get(expected)!;
      const acknowledge = (saved: Chapter) => {
        if (saved.revision_id && saved.revision_id !== expected) {
          revisions.set(expected, saved.revision_id);
          this.revisions.set(chapterId, revisions);
          expected = saved.revision_id;
        }
      };
      let saved: Chapter;
      try {
        saved = await write(expected, acknowledge);
      } catch (error) {
        if ((error as { code?: string })?.code === "revision_conflict") this.conflicts.set(chapterId, error);
        throw error;
      }
      acknowledge(saved);
      return saved;
    });
    this.tails.set(chapterId, next);
    const cleanup = () => {
      if (this.tails.get(chapterId) === next) this.tails.delete(chapterId);
    };
    void next.then(cleanup, cleanup);
    return next;
  }
}
