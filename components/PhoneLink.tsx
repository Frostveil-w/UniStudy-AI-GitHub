import { useEffect, useState } from "react";
import {
  Check,
  Copy,
  Download,
  KeyRound,
  LoaderCircle,
  Smartphone,
  Wifi,
} from "lucide-react";
import { Modal, request } from "./Common";
import type { LinkInfo } from "@/lib/lan-types";

// 浏览器支持原生安装时展示安装按钮；其他浏览器提供系统菜单路径。
type InstallEvent = Event & { prompt: () => Promise<void> };
let install: InstallEvent | undefined;
export function useInstall() {
  useEffect(() => {
    const ready = (e: Event) => {
      e.preventDefault();
      install = e as InstallEvent;
    };
    window.addEventListener("beforeinstallprompt", ready);
    if (
      window.isSecureContext &&
      "serviceWorker" in navigator &&
      process.env.NODE_ENV === "production"
    )
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    return () => window.removeEventListener("beforeinstallprompt", ready);
  }, []);
}
async function manage(body: object) {
  return request<LinkInfo>("lan", JSON.stringify(body), undefined, {
    "Content-Type": "application/json",
    "x-study-desktop": "1",
  });
}
export default function PhoneLink({
  phone,
  close,
  refresh,
}: {
  phone: boolean;
  close: () => void;
  refresh: () => void;
}) {
  const [info, setInfo] = useState<LinkInfo>(),
    [ip, choose] = useState(""),
    [password, setPassword] = useState("");
  const [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [cert, tab] = useState(false),
    [copied, copy] = useState(false);
  const running = info?.running;
  useEffect(() => {
    if (phone) return;
    let alive = true;
    const read = () =>
      manage({ action: "info" })
        .then((s) => {
          if (alive) {
            setInfo(s);
            choose((x) =>
              s.addresses.some((a) => a.ip === x)
                ? x
                : s.addresses[0]?.ip || "",
            );
          }
        })
        .catch((e) => {
          if (alive) warn(e.message);
        });
    if (!busy) void read();
    const timer = setInterval(() => {
      if (!busy && running) void read();
    }, 4000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [phone, busy, !!running]);
  async function toggle() {
    if (busy) return;
    wait(true);
    warn("");
    copy(false);
    try {
      const next = await manage(
        running ? { action: "disable" } : { action: "enable", ip, password },
      );
      setInfo(next);
      // 新设备首次配对先核对证书，再输入密码。
      tab(!!next.running);
      setPassword("");
      refresh();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const url = cert ? running?.certificateUrl : running?.url;
  return (
    <Modal
      title={phone ? "已连接电脑" : "手机连接"}
      close={() => {
        if (!busy) close();
      }}
    >
      <section className="link-panel">
        {phone ? (
          <>
            <div className="link-banner">
              <Wifi /> 正在使用电脑的书架和 AI 服务
            </div>
            <h3>添加到手机桌面</h3>
            <p>
              iPhone 用 Safari 打开，点分享 → 添加到主屏幕。安卓用 Chrome
              打开，点菜单 → 添加到主屏幕或安装应用。
            </p>
            {install && (
              <button
                className="primary"
                onClick={async () => {
                  await install?.prompt();
                  install = undefined;
                }}
              >
                <Download />
                安装 UniStudy AI
              </button>
            )}
            <p>
              电脑需保持运行并开启手机连接。AI
              密钥和教材来源在电脑端管理，拍题会使用电脑所选的模型。
            </p>
            <form method="post" action="/phone-logout">
              <button className="secondary mt-4">退出此设备</button>
            </form>
          </>
        ) : !info && !error ? (
          <p>正在读取本机网络…</p>
        ) : !running ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void toggle();
            }}
          >
            <div className="link-banner">
              <Smartphone />
              在手机拍照，在电脑上看解析
            </div>
            <p>
              让两台设备连接同一可信
              Wi-Fi。登录后会共享书架、阅读位置、页码校准和本次连接的题图与解析。
            </p>
            <label>
              电脑所在网络
              <select
                value={ip}
                onChange={(e) => choose(e.target.value)}
                disabled={busy}
              >
                {info?.addresses.map((n) => (
                  <option key={n.ip} value={n.ip}>
                    {n.name} · {n.ip}
                  </option>
                ))}
              </select>
            </label>
            {!ip && (
              <p className="error">
                未检测到局域网 IPv4 地址，请连接 Wi-Fi 后重试。
              </p>
            )}
            <label>
              本次访问密码
              <input
                autoComplete="new-password"
                type="password"
                minLength={8}
                maxLength={128}
                required
                placeholder="至少 8 位，请使用专用密码"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={busy}
              />
            </label>
            <p>
              登录设备可以阅读全部教材、上传文件及使用电脑的 AI
              额度。关闭连接或重启服务后所有设备退出。
            </p>
            <button
              className="primary"
              disabled={busy || !ip || password.trim().length < 8}
            >
              {busy ? <LoaderCircle className="animate-spin" /> : <Wifi />}
              {busy ? "正在开启…" : "开启局域网连接"}
            </button>
          </form>
        ) : (
          <>
            <div className="link-banner">
              <Wifi />
              局域网已开启
              <span className="ml-auto">{running.devices} 台手机在线</span>
            </div>
            <div className="link-tabs">
              <button
                aria-pressed={cert}
                onClick={() => {
                  tab(true);
                  copy(false);
                }}
              >
                首次使用 · 证书
              </button>
              <button
                aria-pressed={!cert}
                onClick={() => {
                  tab(false);
                  copy(false);
                }}
              >
                扫码登录
              </button>
            </div>
            <img
              className="link-qr"
              alt={cert ? "下载本机公开证书二维码" : "手机登录二维码"}
              src={cert ? running.certificateQr : running.qr}
              width="184"
              height="184"
            />
            <button
              type="button"
              className="link-url"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url!);
                  copy(true);
                } catch {
                  warn("请手动复制地址。");
                }
              }}
            >
              {url}
              {copied ? <Check /> : <Copy />}
            </button>
            {cert ? (
              <>
                <p>
                  在可信网络下载证书，安装前在手机上核对下方 SHA-256
                  指纹。无法核对时请从电脑直接传送证书。仅在个人设备安装。
                </p>
                <code>{running.fingerprint}</code>
                <p>
                  安卓在系统设置搜索「安装 CA 证书」。iPhone
                  安装描述文件，再到设置 → 通用 → 关于本机 →
                  证书信任设置开启信任。完成后切到「扫码登录」。
                </p>
                <a href={running.certificateUrl} download>
                  在电脑下载公开证书
                </a>
              </>
            ) : (
              <>
                <p>
                  首次连接请先点「首次使用 ·
                  证书」。信任证书后用手机浏览器扫码并输入密码。请勿忽略浏览器证书警告。
                </p>
                <p>
                  电脑需保持运行。扫码超时请检查网络隔离及私有网络防火墙。连接有效期为
                  12 小时。
                </p>
              </>
            )}
            <button className="secondary mt-3" disabled={busy} onClick={toggle}>
              <KeyRound />
              关闭连接并退出所有设备
            </button>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>
    </Modal>
  );
}
