import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Loader2, Plug, X } from "lucide-react";
import { createProvider, setDefaultProvider, testProvider } from "./api";
import type { ProviderProfile } from "./types";

const presets = [
  { name: "SenseNova", base_url: "https://token.sensenova.cn/v1", default_model: "sensenova-6.9-flash" },
  { name: "OpenAI", base_url: "https://api.openai.com/v1", default_model: "gpt-4o-mini" },
  { name: "自定义连接", base_url: "", default_model: "" },
];
type Resume = { label: string; run: (profile: ProviderProfile) => void };
const Connect = createContext<(next?: Resume) => void>(() => {});
export const useQuickConnect = () => useContext(Connect);

export function Connections({
  children,
  onReady,
}: {
  children: ReactNode;
  onReady: (profile: ProviderProfile) => void;
}) {
  const [request, open] = useState<{ next?: Resume } | null>(null);
  return (
    <Connect.Provider value={(next) => open({ next })}>
      {children}
      {request && (
        <ConnectForm
          next={request.next}
          onClose={() => open(null)}
          onReady={(p) => {
            open(null);
            onReady(p);
            request.next?.run(p);
          }}
        />
      )}
    </Connect.Provider>
  );
}

function ConnectForm({
  next,
  onReady,
  onClose,
}: {
  next?: Resume;
  onReady: (p: ProviderProfile) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState(0);
  const [fields, setFields] = useState(presets[0]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const connect = async () => {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      let id = saved;
      if (!id) {
        const draft: ProviderProfile = {
          name: fields.name.trim(),
          base_url: fields.base_url.trim(),
          default_model: fields.default_model.trim(),
          protocol: "chat_completions",
          api_key: input.current?.value.trim(),
          enabled: true,
          timeout_ms: 120000,
          context_length: 32768,
          max_output_tokens: 4096,
        };
        if (!draft.api_key || !draft.name || !draft.base_url || !draft.default_model)
          throw new Error("请补全连接信息。");
        const response = await testProvider(draft);
        if (!response.ok) throw new Error(response.message || "连接测试失败，请检查密钥和模型。");
        const profile = await createProvider(draft);
        if (!profile.id) throw new Error("未能读取已保存的连接。");
        id = profile.id;
        setSaved(id);
        if (input.current) input.current.value = "";
      }
      const profile = await setDefaultProvider(id);
      onReady(profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : "连接失败，请检查密钥与网络。");
    } finally {
      setBusy(false);
    }
  };
  const custom = choice === presets.length - 1;
  return (
    <dialog
      className="leaf-connect"
      aria-labelledby="leaf-connect-title"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void connect();
        }}
      >
        <header>
          <h2 id="leaf-connect-title">连接写作模型</h2>
          <button
            type="button"
            className="quiet-icon"
            aria-label="关闭连接窗口"
            disabled={busy}
            onClick={onClose}
          >
            <X size={17} />
          </button>
        </header>
        {!saved ? (
          <fieldset disabled={busy}>
            <label className="field">
              <span>服务商</span>
              <select
                value={choice}
                onChange={(e) => {
                  const i = +e.target.value;
                  setChoice(i);
                  setFields(presets[i]);
                  setError("");
                  if (input.current) input.current.value = "";
                }}
              >
                {presets.map((p, i) => (
                  <option key={p.name} value={i}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>API Key</span>
              <input ref={input} required type="password" autoComplete="off" placeholder="粘贴自己的密钥" />
            </label>
            <details key={choice} open={custom}>
              <summary>
                <ChevronDown size={14} />
                {fields.default_model || "连接地址和模型"}
              </summary>
              {custom && (
                <label className="field">
                  <span>连接名称</span>
                  <input
                    value={fields.name}
                    onChange={(e) => setFields({ ...fields, name: e.target.value })}
                  />
                </label>
              )}
              <label className="field">
                <span>Base URL</span>
                <input
                  type="url"
                  readOnly={!custom}
                  value={fields.base_url}
                  placeholder="https://…/v1"
                  onChange={(e) => setFields({ ...fields, base_url: e.target.value })}
                />
              </label>
              <label className="field">
                <span>模型名称</span>
                <input
                  value={fields.default_model}
                  onChange={(e) => setFields({ ...fields, default_model: e.target.value })}
                />
              </label>
            </details>
          </fieldset>
        ) : (
          <p>
            <Check size={15} /> 已保存 {fields.name}，还需设为默认。
          </p>
        )}
        {!saved && (
          <p>
            测试成功后保存为默认连接。{next ? "会接着执行你刚才的操作。" : "你刚写的内容会保留在原处。"}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? <Loader2 size={16} className="spin" /> : <Plug size={16} />}
          {busy ? "连接中…" : saved ? "重试设为默认" : next?.label || "测试并连接"}
        </button>
      </form>
    </dialog>
  );
}
