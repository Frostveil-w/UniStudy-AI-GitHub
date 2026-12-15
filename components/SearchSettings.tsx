import Persistence from "./Persistence";
import { useState } from "react";
import type { Settings } from "@/lib/providers";
import { request } from "./Common";
// 搜索密钥与模型密钥独立。移除网页设置后恢复环境变量。
export default function SearchSettings({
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
  const [engine, select] = useState(
    settings.search === "off" ? "serper" : settings.search,
  );
  const [secret, type] = useState(""),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  async function save(remove = false) {
    if (busy) return;
    wait(true);
    warn("");
    try {
      const body = remove
        ? { action: "reset-search" }
        : { action: "search", persist, engine, key: secret.trim() };
      change(
        await request<Settings>(
          "settings",
          JSON.stringify(body),
          settings.revision,
        ),
      );
      close();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <form
      className="api-config"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <fieldset disabled={busy}>
        <p>
          当前搜索服务 ·{" "}
          {settings.search === "off"
            ? "未配置"
            : settings.search === "serper"
              ? "Serper"
              : "Tavily"}
          　{settings.archive ? "已启用 Internet Archive" : ""}
        </p>
        <div className="vendors search-vendors">
          {(["serper", "tavily"] as const).map((e) => (
            <button
              type="button"
              key={e}
              aria-pressed={engine === e}
              onClick={() => {
                if (e !== engine) {
                  select(e);
                  type("");
                  warn("");
                }
              }}
            >
              {e === "serper" ? "Serper" : "Tavily"}
              {settings.sourceState.available.includes(e) ? " ✓" : ""}
            </button>
          ))}
        </div>
        <div className="key-heading">
          <label htmlFor="searchKey">搜索 API Key</label>
          <a
            href={
              engine === "serper"
                ? "https://serper.dev/"
                : "https://app.tavily.com/"
            }
            target="_blank"
            rel="noopener noreferrer"
          >
            获取密钥 ↗
          </a>
        </div>
        <input
          id="searchKey"
          required
          type="password"
          placeholder="粘贴搜索服务密钥"
          autoComplete="new-password"
          value={secret}
          onChange={(e) => type(e.target.value)}
        />
        <p>
          两种密钥可分别保存。最后保存的服务用于教材推测和联网解题。在「教材管理
          →
          教材来源」可同时启用两个引擎找书。使用时发送查询内容，可能消耗计费额度。
        </p>
        <Persistence value={persist} set={keep} long={settings.persistent} />
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="actions">
          {settings.customSearch && (
            <button
              type="button"
              className="secondary"
              onClick={() => save(true)}
            >
              移除网页搜索密钥
            </button>
          )}
          <button className="primary" disabled={secret.trim().length < 8}>
            保存搜索设置
          </button>
        </div>
      </fieldset>
    </form>
  );
}
