import Persistence from "./Persistence";
import OllamaSettings from "./OllamaSettings";
import { useState } from "react";
import {
  ArrowUpRight,
  Check,
  Eye,
  EyeOff,
  LoaderCircle,
  ShieldCheck,
  Trash2,
  Unplug,
  Zap,
} from "lucide-react";
import {
  display,
  providers,
  textOnly,
  type Settings,
  type Vendor,
} from "@/lib/providers";
import SearchSettings from "./SearchSettings";
import { Modal, request } from "./Common";

// 每个服务单独保存。切换选项时清空未提交的密钥，防止发给错误的供应商。
export default function ApiSettings({
  settings,
  change,
  close,
}: {
  settings: Settings;
  change: (s: Settings) => void;
  close: () => void;
}) {
  const [persist, keep] = useState(
    settings.persistent || settings.revision === "default",
  );
  const [search, openSearch] = useState(false);
  const [local, openLocal] = useState(settings.service === "ollama");
  const first =
    settings.service === "demo" || settings.service === "ollama"
      ? "glm"
      : settings.service;
  const [vendor, select] = useState<Vendor>(first);
  const [model, setModel] = useState<string>(
    settings.saved[first] || providers[first].model,
  );
  const [secret, setSecret] = useState(""),
    [visible, show] = useState(false);
  const [busy, wait] = useState(""),
    [tested, verified] = useState(false),
    [error, warn] = useState("");
  const [confirm, ask] = useState(false);
  const saved = settings.saved[vendor];
  const info = providers[vendor];
  const canSubmit = !!(secret.trim() || saved) && !!model.trim();
  function reset() {
    verified(false);
    warn("");
    ask(false);
  }
  function switchTo(next: Vendor) {
    if (next === vendor) return;
    reset();
    show(false);
    setSecret("");
    select(next);
    setModel(settings.saved[next] || providers[next].model);
  }
  async function submit(
    action: "save" | "test" | "remove" | "demo" | "default",
  ) {
    if (busy) return;
    wait(action);
    reset();
    show(false);
    try {
      const body =
        action === "save" || action === "test"
          ? {
              action,
              persist,
              service: vendor,
              key: secret.trim(),
              model: model.trim(),
            }
          : action === "remove"
            ? { action, service: vendor }
            : { action };
      const result = await request<Settings | { ok: true }>(
        "settings",
        JSON.stringify(body),
        settings.revision,
      );
      if ("ok" in result) {
        verified(true);
        return;
      }
      setSecret("");
      change(result);
      close();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait("");
    }
  }
  return (
    <Modal
      title="API 设置"
      close={() => {
        if (!busy) close();
      }}
    >
      <div className="model-summary" role="status">
        当前使用
        {settings.service === "demo"
          ? "离线演示"
          : settings.service === "ollama"
            ? "本地模型 · " + settings.model
            : "云端 API · " + display(settings.service)}
      </div>
      <div className="api-switch">
        <button
          aria-pressed={!search && !local}
          disabled={!!busy}
          onClick={() => {
            openLocal(false);
            openSearch(false);
          }}
        >
          云端 API
        </button>
        <button
          aria-pressed={local && !search}
          disabled={!!busy}
          onClick={() => {
            setSecret("");
            show(false);
            reset();
            openLocal(true);
            openSearch(false);
          }}
        >
          本地模型
        </button>
        <button
          disabled={!!busy}
          aria-pressed={search}
          onClick={() => {
            setSecret("");
            show(false);
            reset();
            openSearch(true);
          }}
        >
          联网搜索
        </button>
      </div>
      {search ? (
        <SearchSettings settings={settings} close={close} change={change} />
      ) : local ? (
        <OllamaSettings
          settings={settings}
          change={change}
          persist={persist}
          keep={keep}
          lock={wait}
        />
      ) : (
        <form
          className="api-config"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) void submit("save");
          }}
          autoComplete="off"
        >
          <fieldset disabled={!!busy}>
            <div className="api-current">
              <span>
                当前使用 <b>{display(settings.service)}</b>
              </span>
              {settings.service !== "demo" && (
                <button type="button" onClick={() => submit("demo")}>
                  <Unplug />
                  切换到离线
                </button>
              )}
            </div>
            <div className="vendors" role="group" aria-label="服务商">
              {(Object.keys(providers) as Vendor[])
                .filter((v) => v !== "ollama")
                .map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={vendor === v}
                    onClick={() => switchTo(v)}
                  >
                    {providers[v].name}
                    {settings.saved[v] && <Check aria-label="已保存" />}
                  </button>
                ))}
            </div>
            <label>
              模型
              {vendor === "glm" ? (
                <select
                  value={model}
                  onChange={(e) => {
                    reset();
                    setModel(e.target.value);
                  }}
                >
                  <option value="glm-4.6v-flash">
                    GLM-4.6V-Flash · 视觉理解
                  </option>
                  <option value="glm-4.6v">GLM-4.6V</option>
                  <option value="glm-4.6v-flashx">GLM-4.6V-FlashX</option>
                  <option value="glm-4v-flash">GLM-4V-Flash</option>
                </select>
              ) : vendor === "deepseek" ? (
                <select
                  value={model}
                  onChange={(e) => {
                    reset();
                    setModel(e.target.value);
                  }}
                >
                  <option value="deepseek-flash">DeepSeek Flash</option>
                  <option value="deepseek-v4-pro">DeepSeek V4 Pro</option>
                </select>
              ) : (
                <input
                  type="text"
                  value={model}
                  placeholder={info.model}
                  onChange={(e) => {
                    reset();
                    setModel(e.target.value);
                  }}
                  maxLength={120}
                  required
                  spellCheck={false}
                />
              )}
            </label>
            <p className="api-cap">
              {vendor === "glm"
                ? "支持拍照搜题、文本解析和考纲匹配。联网可单独配置。"
                : vendor === "compatible"
                  ? "密钥和请求将发送至 " +
                    settings.compatibleBase +
                    "，请核对服务地址。"
                  : textOnly(vendor, model)
                    ? "仅文本解题和教材检索。使用拍照或联网请选 Flash。"
                    : vendor === "deepseek"
                      ? "支持文本解题、题图识别和联网搜索。"
                      : "可输入账户可用的模型 ID。图片与联网能力取决于所选模型。"}
            </p>
            <div className="key-heading">
              <label htmlFor="apiKey">API Key</label>
              {vendor !== "compatible" && (
                <a target="_blank" rel="noopener noreferrer" href={info.link}>
                  获取 {info.name} 密钥 <ArrowUpRight size={14} />
                </a>
              )}
            </div>
            <div className="secret-field">
              <input
                id="apiKey"
                type={visible ? "text" : "password"}
                value={secret}
                autoComplete="new-password"
                spellCheck={false}
                autoCapitalize="none"
                maxLength={1024}
                placeholder={
                  saved
                    ? "已保存，留空继续使用原密钥"
                    : "粘贴 " + info.name + " API Key"
                }
                onChange={(e) => {
                  reset();
                  setSecret(e.target.value);
                }}
              />
              <button
                className="icon"
                type="button"
                aria-label={visible ? "隐藏密钥" : "显示密钥"}
                onClick={() => show(!visible)}
              >
                {visible ? <EyeOff /> : <Eye />}
              </button>
            </div>
            {saved && (
              <div className="remove-row">
                {confirm ? (
                  <>
                    <span>移除 {info.name} 的密钥？</span>
                    <button type="button" onClick={() => ask(false)}>
                      取消
                    </button>
                    <button
                      className="remove-key"
                      type="button"
                      onClick={() => submit("remove")}
                    >
                      确认移除
                    </button>
                  </>
                ) : (
                  <button
                    className="remove-key"
                    type="button"
                    onClick={() => ask(true)}
                  >
                    <Trash2 />
                    移除已保存的密钥
                  </button>
                )}
              </div>
            )}
            <Persistence
              value={persist}
              set={keep}
              long={settings.persistent}
            />
            <div className="privacy">
              <ShieldCheck />
              <div>
                清除本站 Cookie
                后需重新配置。测试会调用一次模型，可能产生少量费用。
              </div>
            </div>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            {tested && (
              <p role="status" className="test-ok">
                <Check size={16} />
                连接成功。已验证简短 JSON 响应，长文档处理需单独验证。
              </p>
            )}
            <div className="actions">
              <button
                type="button"
                className="secondary"
                disabled={!canSubmit}
                onClick={() => submit("test")}
              >
                {busy === "test" ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <Zap />
                )}
                测试连接
              </button>
              <button
                type="submit"
                className="primary"
                disabled={!canSubmit || confirm}
              >
                {busy === "save" && <LoaderCircle className="animate-spin" />}
                保存并启用
              </button>
            </div>
            {!settings.usingDefault && settings.defaultService !== "demo" && (
              <button
                className="restore"
                type="button"
                onClick={() => submit("default")}
              >
                恢复服务器默认服务 · {display(settings.defaultService)}
              </button>
            )}
          </fieldset>
        </form>
      )}
    </Modal>
  );
}
