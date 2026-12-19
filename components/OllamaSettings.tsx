import { useEffect, useRef, useState } from "react";
import { Check, Copy, Cpu, Download, RefreshCw, Server } from "lucide-react";
import {
  choices,
  readPull,
  recommendModel,
  type Hardware,
  type PullEvent,
} from "@/lib/ollama-models";
import type { Settings } from "@/lib/providers";
import { request } from "./Common";
import Persistence from "./Persistence";

const startup = "首次启动本地模型会花一段时间进行相关工具的部署，请耐心等待";
type Status = { online: boolean; models: string[] };
async function query<T>(action: string, signal: AbortSignal): Promise<T> {
  const response = await fetch("/api/ollama?action=" + action, {
    cache: "no-store",
    signal,
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "无法检测本机服务");
  return data;
}
export default function OllamaSettings({
  settings,
  change,
  persist,
  keep,
  lock,
}: {
  settings: Settings;
  change: (s: Settings) => void;
  persist: boolean;
  keep: (v: boolean) => void;
  lock: (action: string) => void;
}) {
  const [base, setBase] = useState(
    settings.ollamaBase || "http://127.0.0.1:11434/v1",
  );
  const [status, setStatus] = useState<Status>();
  const [hardware, setHardware] = useState<Hardware>();
  const [checking, check] = useState(false),
    [detecting, detect] = useState(false);
  const [memory, setMemory] = useState<number>();
  const [choice, choose] = useState("");
  const [message, notify] = useState(""),
    [error, warn] = useState("");
  const [progress, report] = useState<PullEvent>();
  const [busy, setBusy] = useState(false);
  const connection = useRef<AbortController | null>(null),
    gpu = useRef<AbortController | null>(null),
    job = useRef<AbortController | null>(null);
  const recommended = memory !== undefined ? recommendModel(memory) : undefined;
  const options = recommended
    ? [
        recommended,
        ...recommended.alternatives,
        ...choices.filter(
          (c) =>
            c.modelTag !== recommended.modelTag &&
            !recommended.alternatives.some((a) => a.modelTag === c.modelTag),
        ),
      ]
    : choices;
  const current = options.find((c) => c.modelTag === choice) || recommended;
  const installed = !!current && status?.models.includes(current.modelTag);
  const percent =
    progress?.status === "success"
      ? 100
      : progress?.total && progress.completed !== undefined
        ? Math.min(100, Math.round((progress.completed / progress.total) * 100))
        : null;
  const endpoint = "status&baseUrl=" + encodeURIComponent(base.trim());
  async function refresh() {
    connection.current?.abort();
    const controller = (connection.current = new AbortController());
    check(true);
    warn("");
    setStatus(undefined);
    try {
      const s = await query<Status>(endpoint, controller.signal);
      if (!controller.signal.aborted) setStatus(s);
    } catch (e) {
      if (!controller.signal.aborted) warn((e as Error).message);
    } finally {
      if (!controller.signal.aborted) check(false);
    }
  }
  async function detectGpu() {
    gpu.current?.abort();
    const controller = (gpu.current = new AbortController());
    detect(true);
    try {
      const h = await query<Hardware>("detect", controller.signal);
      if (!controller.signal.aborted) {
        setHardware(h);
        setMemory(h.vramGb);
        choose("");
      }
    } catch {
      if (!controller.signal.aborted) {
        setHardware({ detected: false, systemMemoryGb: 0 });
        setMemory(undefined);
        choose("");
      }
    } finally {
      if (!controller.signal.aborted) detect(false);
    }
  }
  useEffect(() => {
    void refresh();
    void detectGpu();
    return () => {
      connection.current?.abort();
      gpu.current?.abort();
      job.current?.abort();
    };
  }, []);
  // 下载只更新进度。重新核验模型存在后才切换，失败或取消保留原配置。
  async function activate() {
    if (!current || job.current || !status?.online) return;
    const controller = (job.current = new AbortController());
    const signal = controller.signal;
    const model = current.modelTag;
    setBusy(true);
    lock("ollama");
    warn("");
    notify("");
    report(undefined);
    try {
      if (!installed) {
        report({ status: "正在请求下载" });
        const response = await fetch("/api/ollama/pull", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-study-profile": settings.revision,
          },
          body: JSON.stringify({ baseUrl: base, model }),
          signal,
        });
        if (!response.ok || !response.body)
          throw Error((await response.json()).error || "下载失败");
        await readPull(response.body, report);
      }
      const fresh = await query<Status>(endpoint, signal);
      setStatus(fresh);
      if (!fresh.online || !fresh.models.includes(model))
        throw Error("未找到已安装的模型，请重新检测连接");
      report(undefined);
      const next = await request<Settings>(
        "settings",
        JSON.stringify({
          action: "save",
          service: "ollama",
          model,
          baseUrl: base,
          persist,
        }),
        settings.revision,
        undefined,
        signal,
      );
      change(next);
      notify("已启用 " + model + "。" + startup);
    } catch (e) {
      warn(
        signal.aborted
          ? "已取消等待，未切换模型。请重新检测下载状态。"
          : (e as Error).message,
      );
    } finally {
      report(undefined);
      job.current = null;
      setBusy(false);
      lock("");
    }
  }
  async function copy() {
    if (!current) return;
    try {
      await navigator.clipboard.writeText(current.pullCommand);
      notify("已复制下载命令");
    } catch {
      notify("请手动复制 " + current.pullCommand);
    }
  }
  return (
    <div className="ollama-panel api-config">
      <div className="ollama-line">
        <b>
          <Server />
          本地模型 (Ollama / Qwen3.5)
        </b>
        <span className="ollama-status" data-online={status?.online}>
          {checking
            ? "检测中"
            : status?.online
              ? "在线"
              : status
                ? "离线"
                : "待检测"}
        </span>
      </div>
      <p className="ollama-notice">{startup}</p>
      <fieldset disabled={busy}>
        <details>
          <summary>服务地址</summary>
          <label>
            运行服务的电脑上的 Ollama 地址
            <input
              value={base}
              spellCheck={false}
              onChange={(e) => {
                connection.current?.abort();
                check(false);
                setBase(e.target.value);
                setStatus(undefined);
                warn("");
                notify("");
              }}
            />
          </label>
        </details>
        {status && !status.online && (
          <ol className="ollama-steps">
            <li>
              前往{" "}
              <a
                href="https://ollama.com/download"
                target="_blank"
                rel="noreferrer"
              >
                Ollama 官网
              </a>{" "}
              下载并安装。
            </li>
            <li>
              启动 Ollama 桌面端，或在终端运行 <code>ollama serve</code>。
            </li>
            <li>点击下方「重新检测连接」。</li>
          </ol>
        )}
        <button
          className="ollama-link"
          disabled={checking || !base.trim()}
          onClick={refresh}
        >
          <RefreshCw className={checking ? "animate-spin" : ""} />
          重新检测连接
        </button>
        <div className="ollama-block">
          <div className="ollama-line">
            <button
              className="secondary"
              disabled={detecting}
              onClick={detectGpu}
            >
              <Cpu />
              {detecting ? "检测中…" : "自动检测本机 GPU"}
            </button>
            <small>检测到的是运行本服务的电脑显卡</small>
          </div>
          {hardware && (
            <p>
              {hardware.name}{" "}
              {hardware.vramGb ? " · " + hardware.vramGb + " GB 显存" : ""}
              {hardware.systemMemoryGb > 0
                ? " · 系统内存 " + hardware.systemMemoryGb + " GB"
                : ""}
            </p>
          )}
          {hardware?.estimated && (
            <p>Windows 提供的估计值可能偏低，请核对显存。</p>
          )}
          {hardware?.unified && (
            <p>统一内存由系统和显卡共享，请按可用预算选择档位。</p>
          )}
          {hardware && !hardware.detected && (
            <p>
              请手动选择显卡显存大小（如不确定，可在 Windows 任务管理器 → 性能 →
              GPU 中查看）
            </p>
          )}
          <label>
            显存档位
            <select
              disabled={detecting}
              value={memory ?? ""}
              onChange={(e) => {
                setMemory(Number(e.target.value));
                choose("");
                notify("");
              }}
            >
              <option disabled value="">
                请选择显存大小
              </option>
              {[
                ...new Set([
                  2,
                  4,
                  6,
                  8,
                  12,
                  16,
                  24,
                  32,
                  96,
                  ...(hardware?.vramGb ? [hardware.vramGb] : []),
                ]),
              ]
                .sort((a, b) => a - b)
                .map((n) => (
                  <option key={n} value={n}>
                    {n === 2 ? "不足 4 GB" : n === 96 ? "96 GB+" : n + " GB"}
                    {n === hardware?.vramGb ? "（检测值）" : ""}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <div className="ollama-block">
          <label>
            {recommended ? "推荐 " + recommended.modelTag : "手动选择模型"}
            <select
              disabled={detecting}
              value={current?.modelTag ?? ""}
              onChange={(e) => {
                choose(e.target.value);
                notify("");
                warn("");
              }}
            >
              <option disabled value="">
                选择 Qwen3.5 版本
              </option>
              {options.map((c) => (
                <option key={c.modelTag} value={c.modelTag}>
                  {c.modelTag} · 约 {c.estimatedSizeGb} GB
                  {recommended?.alternatives.some(
                    (a) => a.modelTag === c.modelTag,
                  )
                    ? " · 备选"
                    : ""}
                  {status?.models.includes(c.modelTag) ? " · 已安装" : ""}
                </option>
              ))}
            </select>
          </label>
          {current && (
            <>
              <div className="ollama-line">
                <b>{current.modelTag}</b>
                <span className="ollama-status" data-online={installed}>
                  {installed
                    ? "已安装"
                    : status?.online
                      ? "未安装"
                      : "安装状态未知"}
                </span>
              </div>
              <p>
                {current.reason} 建议上下文 {current.recommendedContext}{" "}
                tokens。
              </p>
              {memory !== undefined && memory < 24 && (
                <p>
                  长文档划重点时若回复较慢或截断，可随时切回云端 API
                  或改用更小版本（如 <code>qwen3.5:4b</code>）。
                </p>
              )}
              {!installed && (
                <p>首次下载需等待模型拉取完成，也可复制命令在终端手动执行。</p>
              )}
              <Persistence
                value={persist}
                set={keep}
                long={settings.persistent}
              />
              <div className="ollama-actions">
                {!installed && (
                  <button className="secondary" onClick={copy}>
                    <Copy />
                    复制命令
                  </button>
                )}
                <button
                  className="primary"
                  onClick={activate}
                  disabled={!status?.online || detecting || checking}
                >
                  {installed ? <Check /> : <Download />}
                  {busy
                    ? progress
                      ? "正在下载"
                      : "正在启用…"
                    : installed
                      ? "切换为当前模型"
                      : "一键下载并启用"}
                </button>
              </div>
            </>
          )}
        </div>
      </fieldset>
      {progress && (
        <div role="status" className="ollama-progress">
          <div className="ollama-line">
            <span>
              {progress.status}
              {percent !== null ? " · 当前分层 " + percent + "%" : ""}
            </span>
            <button onClick={() => job.current?.abort()}>取消</button>
          </div>
          <progress
            max={100}
            value={percent ?? undefined}
            aria-label="当前分层下载进度"
          />
        </div>
      )}
      {message && (
        <div role="status" className="ollama-toast">
          {message}
        </div>
      )}
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
    </div>
  );
}
