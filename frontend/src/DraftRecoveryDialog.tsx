import { useEffect, useRef, useState } from "react";
import type { Chapter } from "./types";
import type { LocalDraft } from "./local-drafts";

export default function DraftRecoveryDialog({ server, draft, busy, onResolve, onClose, onEdit }: {
  server: Chapter;
  draft: LocalDraft;
  busy: boolean;
  onResolve: (content: string | null) => void;
  onClose: () => void;
  onEdit: (content: string) => void;
}) {
  const [content, setContent] = useState(draft.content);
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector<HTMLTextAreaElement>('textarea:not([readonly])')?.focus();
    return () => previous?.focus();
  }, []);
  return <div className="draft-recovery-backdrop">
    <section ref={dialog} role="dialog" aria-modal="true" aria-labelledby="draft-recovery-title" className="draft-recovery-dialog" onKeyDown={(event) => {
      if (event.key === "Escape" && !busy) onClose();
      if (event.key !== "Tab") return;
      const controls = Array.from(dialog.current?.querySelectorAll<HTMLElement>('textarea:not([disabled]),button:not([disabled])') || []);
      const first = controls[0]; const last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }}>
      <h2 id="draft-recovery-title">恢复与核对草稿</h2>
      <p>《{server.title}》有保存在本机的草稿。请核对服务器正文，编辑右侧稿件后再保存。</p>
      <div className="draft-recovery-columns">
        <label>服务器正文<textarea aria-label="服务器正文" value={server.content || ""} readOnly /></label>
        <label>本机草稿 / 合并稿<textarea aria-label="本机草稿或合并稿" value={content} onChange={(e) => { setContent(e.target.value); onEdit(e.target.value); }} disabled={busy} /></label>
      </div>
      <div className="form-actions">
        <button className="button button-secondary" disabled={busy} onClick={onClose}>稍后处理</button>
        <button className="button button-secondary" disabled={busy} onClick={() => onResolve(null)}>使用服务器正文</button>
        <button className="button button-primary" disabled={busy} onClick={() => onResolve(content)}>{busy ? "保存中…" : "保存合并稿"}</button>
      </div>
    </section>
  </div>;
}
