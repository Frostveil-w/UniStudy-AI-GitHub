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
  ExternalLink,
} from "lucide-react";
import type { Settings } from "@/lib/providers";
import {
  labels,
  normalizePortal,
  portalURL,
  schoolSearch,
  type PortalId,
  type SourceId,
} from "@/lib/catalog";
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
  school = "",
  focus,
  change,
  close,
}: {
  settings: Settings;
  school?: string;
  focus?: PortalId;
  change: (s: Settings) => void;
  close: () => void;
}) {
  const [persist, keep] = useState(
    settings.persistent || settings.revision === "default",
  );
  const initial = settings.sourceState;
  const [enabled, set] = useState<SourceId[]>(
    focus && !initial.enabled.includes(focus)
      ? [...initial.enabled, focus]
      : initial.enabled,
  );
  const [schoolName, setSchoolName] = useState(school);

  const [campus, setCampus] = useState(initial.campus),
    [zlibrary, setZ] = useState(initial.zlibrary);
  const [token, type] = useState(""),
    [forget, remove] = useState(false);
  const [error, warn] = useState(""),
    [busy, wait] = useState(false);
  const testLink = portalURL(zlibrary, "test");
  const domain = testLink ? new URL(testLink).origin : undefined;
  async function save() {
    if (busy) return;
    warn("");
    const data = {
      action: "sources",
      persist,
      enabled,
      campus: normalizePortal(campus),
      zlibrary: normalizePortal(zlibrary),
      token: token.trim() || undefined,
      forget,
    };
    if (
      [data.campus, data.zlibrary].some(
        (link) => link && !portalURL(link, "test"),
      )
    )
      return warn("请输入可信的 HTTPS 检索地址，不要包含登录信息。");
    if (enabled.includes("campus") && !data.campus)
      return warn("请填写图书馆首页或检索模板。");
    if (
      enabled.includes("zlibrary") &&
      !data.zlibrary &&
      (focus === "zlibrary" || (!data.token && (!initial.hasZToken || forget)))
    )
      return warn("请填写可信的 Z-Library 域名。");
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
      <div
        key={id}
        className={
          id === "campus" || id === "zlibrary" ? "portal-config" : undefined
        }
      >
        {!focus && (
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
        )}
        {on && (id === "zlibrary" || id === "campus") && (
          <div className="origin-extra">
            {id === "campus" ? (
              <>
                <label>
                  学校名称
                  <input
                    value={schoolName}
                    onChange={(e) => setSchoolName(e.target.value)}
                    placeholder="例如，同济大学"
                    maxLength={100}
                  />
                </label>
                <div className="source-find">
                  {(["baidu", "google"] as const).map((engine) => (
                    <a
                      key={engine}
                      href={schoolSearch(schoolName, engine)}
                      aria-disabled={!schoolName.trim()}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {engine === "baidu" ? "百度" : "Google"} 搜本校图书馆{" "}
                      <ExternalLink size={13} />
                    </a>
                  ))}
                </div>
                <label>
                  本校图书馆检索链接模板或官网首页
                  <input
                    autoComplete="off"
                    maxLength={600}
                    value={campus}
                    onChange={(e) => {
                      setCampus(e.target.value);
                      warn("");
                    }}
                    placeholder="https://lib.example.edu.cn/search?q={query}"
                  />
                </label>
                <p>
                  将 OPAC 检索链接中的搜索词换成 <code>{"{query}"}</code>
                  ，也可直接粘贴图书馆首页。请勿包含登录凭据。
                </p>
                <ol className="portal-steps">
                  <li>连接校园网，或打开学校 VPN。</li>
                  <li>
                    点击「去本校图书馆查找」会复制 ISBN 或书名。在馆藏搜索框按
                    Ctrl+V 粘贴。
                  </li>
                  <li>
                    可从超星汇雅、文泉学堂、SpringerLink 等校内资源获取授权
                    PDF，再拖回本地导入区。
                  </li>
                </ol>
              </>
            ) : (
              <>
                <label>
                  Z-Library 镜像域名
                  <input
                    autoComplete="off"
                    maxLength={600}
                    value={zlibrary}
                    placeholder="https://zh.z-library.sk"
                    onChange={(e) => {
                      setZ(e.target.value);
                      warn("");
                    }}
                  />
                </label>
                <div className="source-find">
                  <a
                    href={domain}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-disabled={!domain}
                  >
                    测试打开域名 <ExternalLink size={13} />
                  </a>
                </div>
                <p>
                  示例仅作格式参考。请自行核对域名和授权，应用不会代你登录。
                </p>
                <ol className="portal-steps">
                  <li>
                    在浏览器打开保存的域名，确认可信后登录。免费账号通常有每日下载次数限制。
                  </li>
                  <li>
                    确认教材后点击「去 Z-Library 搜索」，在新标签页核对版本。
                  </li>
                  <li>
                    将有权使用的 PDF
                    拖回本地导入区，点击「加载教材」建立页码索引。
                  </li>
                </ol>
                {!focus && (
                  <details>
                    <summary>高级选项 · 本机书目服务</summary>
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
                  </details>
                )}
              </>
            )}
          </div>
        )}
      </div>
    );
  }
  return (
    <Modal
      title={
        focus === "campus"
          ? "配置本校图书馆"
          : focus === "zlibrary"
            ? "配置 Z-Library"
            : "教材来源"
      }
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
          {focus ? (
            item(focus)
          ) : (
            <>
              <p>确认教材后并行查询所选来源。多个搜索引擎可能分别计费。</p>
              <h3 className="origin-title">公开 PDF</h3>
              {item("archive")}
              {item("openstax")}
              {item("serper")}
              {item("tavily")}
              <h3 className="origin-title">核对书目 · 手动导入</h3>
              {item("openlibrary")}
              <h3 className="origin-title">站外检索 · 点击开关配置</h3>
              {item("zlibrary")}
              {item("campus")}
            </>
          )}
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
              {focus
                ? "保存并启用"
                : "保存来源" +
                  (enabled.length ? " · " + enabled.length : " · 仅本地")}
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
