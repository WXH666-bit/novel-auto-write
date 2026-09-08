export interface LocalDraft {
  content: string;
  baseRevision: string | null;
  updatedAt: string;
  editorId?: string;
}

const editorId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

function key(user: string, project: string, chapter: string) {
  return `novel-draft:v1:${[user, project, chapter].map(encodeURIComponent).join(":")}`;
}

export function readLocalDraft(user: string, project: string, chapter: string): LocalDraft | null {
  try {
    const raw = localStorage.getItem(key(user, project, chapter));
    const value = raw ? JSON.parse(raw) : null;
    return value && typeof value.content === "string" &&
      (value.baseRevision === null || typeof value.baseRevision === "string") &&
      typeof value.updatedAt === "string" ? value : null;
  } catch { return null; }
}

export function writeLocalDraft(user: string, project: string, chapter: string, draft: LocalDraft): boolean {
  try {
    localStorage.setItem(key(user, project, chapter), JSON.stringify({ ...draft, editorId }));
    return true;
  } catch { return false; }
}

/** A slow response must not erase a newer draft typed while it was in flight. */
export function acknowledgeLocalDraft(
  user: string, project: string, chapter: string, content: string, revision: string | null,
) {
  const draft = readLocalDraft(user, project, chapter);
  if (!draft) return;
  if (draft.editorId !== editorId) return;
  if (draft.content === content) {
    discardLocalDraft(user, project, chapter);
  } else {
    writeLocalDraft(user, project, chapter, { ...draft, baseRevision: revision });
  }
}

export function discardLocalDraft(user: string, project: string, chapter: string) {
  try { localStorage.removeItem(key(user, project, chapter)); } catch { /* Storage may be disabled. */ }
}
