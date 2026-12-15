import Persistence from "./Persistence";
import { useState } from "react";
import {
  BookOpen,
  LibraryBig,
  Search,
  Globe,
  Landmark,
  BookMarked,
  Library,
  Check,
} from "lucide-react";
import type { Settings } from "@/lib/providers";
import { labels, portalURL, type SourceId } from "@/lib/catalog";
import { Modal, request } from "./Common";

const icons = {
  serper: Search,
  tavily: Globe,
  archive: Landmark,
  openstax: BookOpen,
  openlibrary: LibraryBig,
  zlibrary: BookMarked,
  campus: Library,
};
const detail = {
  archive: "按书名或 ISBN 查找公开授权资源",
  openstax: "按英文书名查找官方教材",
  openlibrary: "核对作品、作者与 ISBN",
  zlibrary: "本机书目查询或站外检索",
  campus: "使用学校的馆藏检索页",
};
// 可在核对教材时原地调整，保存后仅刷新来源结果。
export default function SourceSettings({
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
  const initial = settings.sourceState;
  const [enabled, set] = useState(initial.enabled);
  const [campus, setCampus] = useState(initial.campus),
    [zlibrary, setZ] = useState(initial.zlibrary);
  const [token, type] = useState(""),
    [forget, remove] = useState(false);
  const [error, warn] = useState(""),
    [busy, wait] = useState(false);
  async function save() {
    if (busy) return;
    warn("");
    const data = {
      action: "sources",
      persist,
      enabled,
      campus: campus.trim(),
      zlibrary: zlibrary.trim(),
      token: token.trim() || undefined,
      forget,
    };
    if (
      [data.campus, data.zlibrary].some(
        (link) => link && !portalURL(link, "test"),
      )
    )
      return warn("请输入可信的 HTTPS 检索地址，不要包含登录信息。");
    if (data.token && !/^[a-zA-Z0-9_-]{32,256}$/.test(data.token))
      return warn("请填写本机书目服务签发的 32–256 位令牌。");
    wait(true);
    try {
      change(
        await request<Settings>(
          "settings",
          JSON.stringify(data),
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
  function item(id: SourceId) {
    const Icon = icons[id],
      on = enabled.includes(id);
    const engine = id === "serper" || id === "tavily";
    const missing = engine && !initial.available.includes(id);
    return (
      <div key={id}>
        <button
          type="button"
          className="origin-row"
          role="switch"
          aria-label={labels[id]}
          aria-checked={on}
          disabled={missing && !on}
          onClick={() => {
            set(on ? enabled.filter((x) => x !== id) : [...enabled, id]);
            warn("");
          }}
        >
          <span className="origin-icon">
            <Icon />
          </span>
          <span>
            <b>{labels[id]}</b>
            <small>
              {engine
                ? missing
                  ? "请先在 API 设置中添加密钥"
                  : "已配置 · 按次查询公开 PDF"
                : detail[id]}
            </small>
          </span>
          <i aria-hidden="true" />
        </button>
        {on && (id === "zlibrary" || id === "campus") && (
          <div className="origin-extra">
            <label>
              {labels[id]} 检索地址{id === "zlibrary" ? "（可选）" : ""}
              <input
                maxLength={600}
                value={id === "campus" ? campus : zlibrary}
                onChange={(e) =>
                  (id === "campus" ? setCampus : setZ)(e.target.value)
                }
                placeholder="https://…/search?q={q}"
                autoComplete="off"
              />
            </label>
            <p>
              在地址中用 <code>{"{q}"}</code> 代表 ISBN
              或书名。只填首页时可复制关键词后前往。
            </p>
            {id === "zlibrary" && (
              <>
                <label>
                  本机书目服务令牌（可选）
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={token}
                    maxLength={256}
                    onChange={(e) => {
                      type(e.target.value);
                      remove(false);
                    }}
                    placeholder={
                      initial.hasZToken && !forget
                        ? "已配置，留空沿用"
                        : "本机接口的 Bearer 令牌"
                    }
                  />
                </label>
                {initial.localToken && (
                  <button
                    type="button"
                    className="try"
                    onClick={() => {
                      type("");
                      remove(!forget);
                    }}
                  >
                    {forget ? "撤销移除" : "移除网页令牌"}
                  </button>
                )}
                <p>
                  两项至少填一项。仅向本机书目服务查询元数据，不要填写 Z
                  站账号、密码或 Cookie。
                </p>
              </>
            )}
          </div>
        )}
      </div>
    );
  }
  return (
    <Modal
      title="教材来源"
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <fieldset disabled={busy}>
          <p>确认教材后并行查询所选来源。多个搜索引擎可能分别计费。</p>
          <h3 className="origin-title">公开 PDF</h3>
          {item("archive")}
          {item("openstax")}
          {item("serper")}
          {item("tavily")}
          <h3 className="origin-title">核对书目 · 手动导入</h3>
          {item("openlibrary")}
          {item("zlibrary")}
          {item("campus")}
          <Persistence value={persist} set={keep} long={settings.persistent} />
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="actions">
            <button type="button" className="secondary" onClick={close}>
              取消
            </button>
            <button className="primary">
              <Check />
              保存来源{enabled.length ? " · " + enabled.length : " · 仅本地"}
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
