import { useState, type ReactNode } from "react";
import {
  ArrowLeft,
  Cable,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Download,
  FileArchive,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Network,
  Plus,
  ServerCog,
  SlidersHorizontal,
  Sparkles,
  Star,
  Trash2,
  WandSparkles,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { normalizeProviderCapabilities, testProvider } from "./api";
import { CONTEXT_LENGTH_PRESETS, MAX_OUTPUT_TOKENS_PRESETS, PresetNumberField } from "./PresetNumberField";
import type { ProviderProfile } from "./types";

const roles = [
  ["planner", "剧情规划"],
  ["drafter", "正文写作"],
  ["extractor", "事实提取"],
  ["auditor", "连续性审查"],
  ["style_auditor", "风格审查"],
  ["reviser", "定向修订"],
  ["summarizer", "故事摘要"],
  ["assistant", "Agent 设定"],
] as const;

const openAI = "https://api.openai.com/v1";
const anthropic = "https://api.anthropic.com/v1";

function providerDraft(provider?: ProviderProfile): ProviderProfile {
  if (provider) {
    return { ...provider, api_key: "", capabilities: normalizeProviderCapabilities(provider.capabilities) };
  }
  return {
    name: "",
    base_url: openAI,
    protocol: "chat_completions",
    default_model: "",
    model_roles: {},
    context_length: 32768,
    timeout_ms: 60000,
    max_output_tokens: 4096,
    api_key: "",
    capabilities: { vision: false },
  };
}

function ConnectionOptions({
  icon: Icon,
  title,
  summary,
  children,
}: {
  icon: LucideIcon;
  title: string;
  summary: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="connection-options">
      <button type="button" className="connection-row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon size={16} />
        <strong>{title}</strong>
        <small>{summary}</small>
        <ChevronDown className="connection-caret" size={16} />
      </button>
      {open && <div className="connection-fields">{children}</div>}
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <span className="toggle-control">
      <input
        type="checkbox"
        aria-label={label}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="toggle-track" aria-hidden="true">
        <span />
      </span>
    </span>
  );
}

type Action = "save" | "test" | "default" | "vision" | "remove" | "clearKey";
type Notice = { text: string; error?: boolean };

export default function SettingsView({
  providers,
  defaultProviderId,
  autoSummaryEnabled,
  projectTitle,
  onChangeAutoSummary,
  onChangeDefault,
  onCreate,
  onUpdate,
  onDelete,
  onSetDefault,
  onDeleteKey,
  onExport,
  onBack,
}: {
  providers: ProviderProfile[];
  defaultProviderId: string;
  autoSummaryEnabled: boolean;
  projectTitle?: string;
  onChangeAutoSummary: (enabled: boolean) => void;
  onChangeDefault: (provider: ProviderProfile | null) => void;
  onCreate: (provider: Partial<ProviderProfile>) => Promise<ProviderProfile>;
  onUpdate: (id: string, provider: Partial<ProviderProfile>) => Promise<ProviderProfile>;
  onDelete: (id: string) => Promise<void>;
  onSetDefault: (id: string) => Promise<void>;
  onDeleteKey: (id: string) => Promise<unknown>;
  onExport: () => void;
  onBack: () => void;
}) {
  const defaultProvider = providers.find((item) => item.id === defaultProviderId);
  const [preferences, setPreferences] = useState(false);
  // Keep the in-progress form independent from refetches after a single-setting change.
  const [draft, setDraft] = useState(() => providerDraft(defaultProvider ?? providers[0]));
  const [pending, setPending] = useState<Action | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const id = draft.id;
  const isDefault = id === defaultProviderId;
  const isAnthropic = draft.protocol === "anthropic_messages";
  const vision = Boolean(draft.capabilities?.vision);
  const customRoles = roles.filter(([key]) => draft.model_roles?.[key]?.trim()).length;
  const context = draft.context_length ?? 32768;
  const output = draft.max_output_tokens ?? 4096;
  const tokens = (value: number) => (value % 1024 ? String(value) : String(value / 1024) + "K");

  const select = (profile?: ProviderProfile) => {
    if (profile?.id === id) return;
    setDraft(providerDraft(profile));
    setNotice(null);
  };

  const change = (fields: Partial<ProviderProfile>) => {
    setDraft({ ...draft, ...fields });
    setNotice(null);
  };

  const switchProtocol = (protocol: ProviderProfile["protocol"]) => {
    const base = draft.base_url.trim().replace(/\/$/, "");
    if (protocol === "anthropic_messages" && (!base || base === openAI)) {
      change({ protocol, base_url: anthropic, api_version: "2023-06-01" });
    } else if (protocol !== "anthropic_messages" && (!base || base === anthropic)) {
      change({ protocol, base_url: openAI, api_version: undefined });
    } else {
      change({ protocol });
    }
  };

  const run = async (action: Action, operation: () => Promise<string>) => {
    setPending(action);
    setNotice(null);
    try {
      const text = await operation();
      setNotice({ text });
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : "操作失败，请重试。", error: true });
    } finally {
      setPending(null);
    }
  };

  const save = () => {
    if (!draft.name.trim() || !draft.base_url.trim() || !draft.default_model?.trim()) {
      setNotice({ text: "请填写显示名称、Base URL 和默认模型。", error: true });
      return;
    }
    void run("save", async () => {
      const saved = id ? await onUpdate(id, draft) : await onCreate(draft);
      setDraft(providerDraft(saved));
      onChangeDefault(saved.id === defaultProviderId ? saved : (defaultProvider ?? null));
      return "连接已保存。";
    });
  };

  const test = () =>
    run("test", async () => {
      const result = await testProvider(draft);
      if (!result.ok) throw new Error(result.message || "连接未通过，请检查地址和密钥。");
      return "连接成功 · " + (result.model || draft.default_model);
    });

  const remove = () => {
    if (!id || !window.confirm("确定删除「" + draft.name + "」吗？")) return;
    void run("remove", async () => {
      await onDelete(id);
      select(providers.find((item) => item.id !== id));
      if (isDefault) onChangeDefault(null);
      return "连接已删除。";
    });
  };

  const clearKey = () => {
    if (!id || !window.confirm("删除后，使用此连接需要重新输入密钥。继续吗？")) return;
    void run("clearKey", async () => {
      await onDeleteKey(id);
      change({ api_key_set: false, api_key: "" });
      return "已删除保存的密钥。";
    });
  };

  const changeVision = (enabled: boolean) => {
    const capabilities = { ...draft.capabilities, vision: enabled };
    if (!id) {
      change({ capabilities });
      return;
    }
    void run("vision", async () => {
      await onUpdate(id, { capabilities });
      change({ capabilities });
      return "视觉输入设置已保存。";
    });
  };

  return (
    <div className={providers.length ? "model-settings has-connections" : "model-settings"}>
      <header className="model-heading">
        <button
          type="button"
          className="model-back"
          onClick={onBack}
          aria-label="返回工作台"
          title="返回工作台"
        >
          <ArrowLeft size={17} />
        </button>
        <h1>模型与生成</h1>
        <div className="model-sections" role="group" aria-label="设置分类">
          <button aria-pressed={!preferences} onClick={() => setPreferences(false)}>
            <Cable size={15} /> 模型连接
          </button>
          <button aria-pressed={preferences} onClick={() => setPreferences(true)}>
            <SlidersHorizontal size={15} /> 偏好与备份
          </button>
        </div>
      </header>

      <div hidden={preferences}>
        <fieldset className="model-sheet" disabled={pending !== null} aria-label="模型连接">
          {providers.length > 0 && (
            <aside className="connection-library" aria-label="我的连接">
              <div className="connection-library-heading">
                <h2>我的连接</h2>
                <select
                  aria-label="选择连接"
                  value={id || ""}
                  onChange={(event) => select(providers.find((item) => item.id === event.target.value))}
                >
                  {!id && (
                    <option value="" disabled>
                      切换到已有连接
                    </option>
                  )}
                  {providers.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                      {item.id === defaultProviderId && "（默认）"}
                    </option>
                  ))}
                </select>
                {id && (
                  <button className="connection-link" onClick={() => select()}>
                    <Plus size={15} /> 新增
                  </button>
                )}
              </div>
              <div className="connection-list">
                {providers.map((item) => (
                  <button
                    key={item.id}
                    aria-pressed={item.id === id}
                    onClick={() => select(item)}
                    title={item.name + " · " + item.default_model}
                  >
                    <ServerCog size={16} />
                    <span>
                      <strong>{item.name}</strong>
                      <small>{item.default_model}</small>
                    </span>
                    {item.id === defaultProviderId && (
                      <Star size={13} fill="currentColor" aria-label="账户默认" />
                    )}
                  </button>
                ))}
              </div>
            </aside>
          )}
          <section className="connection-editor" key={id || "new"}>
            <div className="connection-heading">
              <h2>{id ? "连接详情" : "新增连接"}</h2>
              {!id ? (
                <button
                  className="connection-link preset-link"
                  onClick={() =>
                    change({
                      name: "SenseNova",
                      protocol: "chat_completions",
                      base_url: "https://token.sensenova.cn/v1",
                      default_model: "sensenova-6.9-flash",
                      api_key: "",
                    })
                  }
                >
                  <WandSparkles size={14} /> 填入 SenseNova 配置
                </button>
              ) : isDefault ? (
                <span className="connection-default">
                  <CheckCircle2 size={14} /> 账户默认
                </span>
              ) : (
                <button
                  className="connection-link"
                  onClick={() =>
                    void run("default", async () => {
                      await onSetDefault(id);
                      return "已设为账户默认，生成时仍可临时切换。";
                    })
                  }
                >
                  <Star size={14} /> 设为账户默认
                </button>
              )}
            </div>

            <div className="connection-fields">
              <label className="field">
                <span>显示名称</span>
                <input
                  value={draft.name}
                  onChange={(event) => change({ name: event.target.value })}
                  placeholder="例如：写作助手"
                />
              </label>
              <label className="field">
                <span>协议</span>
                <select
                  value={draft.protocol}
                  onChange={(event) => switchProtocol(event.target.value as ProviderProfile["protocol"])}
                >
                  <option value="chat_completions">OpenAI Chat Completions</option>
                  <option value="responses">OpenAI Responses</option>
                  <option value="anthropic_messages">Anthropic Messages</option>
                </select>
              </label>
              <label className="field">
                <span>Base URL</span>
                <input
                  value={draft.base_url}
                  onChange={(event) => change({ base_url: event.target.value })}
                  placeholder={isAnthropic ? anthropic : openAI}
                  spellCheck={false}
                />
              </label>
              <label className="field">
                <span>默认模型</span>
                <input
                  value={draft.default_model || ""}
                  onChange={(event) => change({ default_model: event.target.value })}
                  placeholder={isAnthropic ? "claude-sonnet-4-5" : "填写模型 ID"}
                  spellCheck={false}
                />
              </label>
              <div className="field connection-key">
                <span>
                  <label htmlFor="connection-key">API Key</label>
                  {draft.api_key_set && (
                    <button className="connection-link remove-link" onClick={clearKey}>
                      删除已保存密钥
                    </button>
                  )}
                </span>
                <div>
                  <KeyRound size={15} />
                  <input
                    id="connection-key"
                    type="password"
                    autoComplete="new-password"
                    value={draft.api_key || ""}
                    onChange={(event) => change({ api_key: event.target.value })}
                    placeholder={draft.api_key_set ? "留空继续使用已保存的密钥" : "粘贴密钥，无需密钥时可留空"}
                  />
                </div>
                <small>密钥仅当前账号可用，保存在系统凭据库中，不随项目导出。</small>
              </div>
            </div>

            <div className="connection-extras">
              <label className="connection-row connection-vision">
                <ImageIcon size={16} />
                <strong>支持视觉输入</strong>
                <small>{id ? "更改即保存，" : ""}发送人物图片仍需单独授权</small>
                <Toggle
                  label="支持视觉输入"
                  checked={pending === "vision" ? !vision : vision}
                  onChange={changeVision}
                />
              </label>
              <ConnectionOptions
                icon={SlidersHorizontal}
                title="高级参数"
                summary={tokens(context) + " 上下文 · " + tokens(output) + " 输出"}
              >
                <PresetNumberField
                  label="上下文长度"
                  value={context}
                  options={CONTEXT_LENGTH_PRESETS}
                  min={1024}
                  helpText=""
                  onChange={(value) => change({ context_length: value })}
                />
                <PresetNumberField
                  label="最大输出 tokens"
                  value={output}
                  options={MAX_OUTPUT_TOKENS_PRESETS}
                  min={256}
                  helpText=""
                  onChange={(value) => change({ max_output_tokens: value })}
                />
                <label className="field">
                  <span>请求超时（毫秒）</span>
                  <input
                    type="number"
                    min="1000"
                    value={draft.timeout_ms || 60000}
                    onChange={(event) => change({ timeout_ms: Number(event.target.value) })}
                  />
                </label>
                {isAnthropic && (
                  <>
                    <label className="field">
                      <span>Anthropic API 版本</span>
                      <input
                        value={draft.api_version || "2023-06-01"}
                        onChange={(event) => change({ api_version: event.target.value })}
                      />
                    </label>
                    <label className="field">
                      <span>
                        Anthropic Workspace ID <small>可选</small>
                      </span>
                      <input
                        value={draft.anthropic_workspace_id || ""}
                        onChange={(event) => change({ anthropic_workspace_id: event.target.value })}
                        placeholder="workspace_…"
                      />
                    </label>
                  </>
                )}
              </ConnectionOptions>
              <ConnectionOptions
                icon={Network}
                title="角色模型映射"
                summary={customRoles ? customRoles + " 个角色已指定" : "沿用默认模型"}
              >
                {roles.map(([key, label]) => (
                  <label className="field" key={key}>
                    <span>{label}</span>
                    <input
                      value={draft.model_roles?.[key] || ""}
                      placeholder={draft.default_model || "沿用默认模型"}
                      onChange={(event) =>
                        change({ model_roles: { ...draft.model_roles, [key]: event.target.value } })
                      }
                    />
                  </label>
                ))}
              </ConnectionOptions>
            </div>

            {notice && (
              <p className="connection-notice" role={notice.error ? "alert" : "status"}>
                {notice.error ? <CircleAlert size={15} /> : <CheckCircle2 size={15} />}
                {notice.text}
              </p>
            )}
            <footer className="connection-actions">
              {id && (
                <button className="connection-link remove-link" onClick={remove}>
                  <Trash2 size={14} /> 删除
                </button>
              )}
              <button className="button button-secondary" onClick={test}>
                {pending === "test" ? <Loader2 size={15} className="spin" /> : <Zap size={15} />}
                {pending === "test" ? "测试中…" : "测试连接"}
              </button>
              <button className="button button-primary" onClick={save}>
                {pending === "save" ? <Loader2 size={15} className="spin" /> : <Check size={16} />}
                {pending === "save" ? "保存中…" : "保存连接"}
              </button>
            </footer>
          </section>
        </fieldset>
      </div>

      {preferences && (
        <section className="model-sheet model-preferences" aria-label="偏好与备份">
          <div className="model-preference">
            <Sparkles size={19} />
            <div>
              <h2>故事记忆自动整理</h2>
              <p>完成或导入章节后，自动整理章节摘要、人物关系和剧情线。关闭后仍可手动整理。</p>
            </div>
            <Toggle label="故事记忆自动整理" checked={autoSummaryEnabled} onChange={onChangeAutoSummary} />
          </div>
          <div className="model-preference">
            <FileArchive size={19} />
            <div>
              <h2>完整备份</h2>
              <p>
                {projectTitle
                  ? "导出《" + projectTitle + "》的正文、故事资料、修改历史和原始导入文件，不含密钥。"
                  : "打开一本小说后，可导出正文、故事资料、修改历史和原始导入文件。"}
              </p>
            </div>
            <button className="button button-secondary" onClick={onExport} disabled={!projectTitle}>
              <Download size={15} /> 导出项目 ZIP
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
