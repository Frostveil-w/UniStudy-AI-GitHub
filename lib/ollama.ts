import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { totalmem } from "node:os";
import { Failure } from "./http";
import { providers } from "./providers";
import type { Hardware } from "./ollama-models";
export { recommendModel } from "./ollama-models";

const run = promisify(execFile);
const size = (gb: number) => Math.round(gb * 100) / 100;
// 部分驱动为系统保留少量显存，例如 12227 MiB 对应标称 12 GB。
function nominal(gb: number) {
  return Math.ceil(gb) - gb < 0.12 ? Math.ceil(gb) : size(gb);
}
export function parseNvidia(output: string) {
  return output
    .split(/\r?\n/)
    .flatMap((line) => {
      const m = /^(.+),\s*(\d+)\s*$/.exec(line.trim());
      return m && +m[2] > 0
        ? [{ name: m[1].trim(), vramGb: nominal(+m[2] / 1024) }]
        : [];
    })
    .sort((a, b) => b.vramGb - a.vramGb)[0];
}
export async function detectHardware(): Promise<Hardware> {
  const systemMemoryGb = size(totalmem() / 1024 ** 3);
  const opts = { timeout: 6000, windowsHide: true, encoding: "utf8" as const };
  if (process.platform === "win32" || process.platform === "linux") {
    try {
      const { stdout } = await run(
        "nvidia-smi",
        ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
        opts,
      );
      const gpu = parseNvidia(stdout);
      if (gpu) return { detected: true, systemMemoryGb, ...gpu };
    } catch {
      /* 无驱动时继续尝试系统工具 */
    }
  }
  try {
    if (process.platform === "win32") {
      const { stdout } = await run(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_VideoController | Sort-Object AdapterRAM -Descending | Select-Object -First 1 Name,AdapterRAM | ConvertTo-Json -Compress",
        ],
        opts,
      );
      const gpu = JSON.parse(stdout);
      // AdapterRAM 可能受 32 位上限限制，界面允许手工校正。
      if (gpu?.Name && gpu.AdapterRAM > 0)
        return {
          detected: true,
          systemMemoryGb,
          name: gpu.Name,
          vramGb: nominal(gpu.AdapterRAM / 1024 ** 3),
          estimated: true,
        };
    }
    if (process.platform === "darwin") {
      const { stdout } = await run(
        "system_profiler",
        ["SPDisplaysDataType", "-json"],
        opts,
      );
      for (const gpu of JSON.parse(stdout).SPDisplaysDataType) {
        const name = gpu.sppci_model || gpu._name;
        if (/^Apple M/i.test(name))
          return { detected: true, name, unified: true, systemMemoryGb };
        const m = /([\d.]+)\s*(GB|MB)/i.exec(
          gpu.spdisplays_vram || gpu.spdisplays_vram_shared || "",
        );
        if (name && m)
          return {
            detected: true,
            name,
            vramGb: nominal(+m[1] / (m[2].toUpperCase() === "GB" ? 1 : 1024)),
            systemMemoryGb,
          };
      }
    }
  } catch {
    /* 无法确定时让用户选择，不能把系统总内存当成独显显存 */
  }
  return { detected: false, systemMemoryGb };
}

// 仅允许浏览器指定回环服务或管理员预设的地址，禁止携带凭据或任意代理路径。
export function ollamaBase(raw?: string) {
  const configured = process.env.OLLAMA_BASE_URL || providers.ollama.baseUrl;
  const invalid = new Failure(
    "请填写本机 Ollama 地址，例如 http://127.0.0.1:11434",
  );
  function normalize(input: string) {
    let url: URL;
    try {
      url = new URL(input);
    } catch {
      throw invalid;
    }
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw invalid;
    return {
      host: url.hostname,
      path: url.pathname.replace(/\/+$/, "").replace(/\/v1$/, ""),
      origin: url.origin,
    };
  }
  const u = normalize(raw?.trim() || configured);
  const base = u.origin + u.path + "/v1";
  if (u.path || !["127.0.0.1", "localhost", "[::1]"].includes(u.host)) {
    const trusted = normalize(configured);
    if (base !== trusted.origin + trusted.path + "/v1") throw invalid;
  }
  return base;
}
export async function ollamaStatus(base?: string, signal?: AbortSignal) {
  const endpoint = ollamaBase(base).slice(0, -3) + "/api/tags";
  try {
    const timeout = AbortSignal.timeout(4000);
    const res = await fetch(endpoint, {
      cache: "no-store",
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (res.ok) {
      const { models } = await res.json();
      if (Array.isArray(models))
        return {
          online: true,
          models: models
            .map((m) => m.name || m.model)
            .filter((s): s is string => typeof s === "string"),
        };
    }
  } catch {
    /* 未启动和未安装都显示本地引导 */
  }
  return { online: false, models: [] as string[] };
}

export function stripThinking(text: string) {
  return text
    .replace(/<think\b[^>]*>[\s\S]*?(?:<\/think\s*>|$)/gi, "")
    .replace(/^[\s\S]*<\/think\s*>/i, "")
    .trim();
}
// 只提取完整对象，跳过引号内部的花括号，保留原始 LaTeX 转义。
export function extractObject(raw: string) {
  let start = -1,
    depth = 0,
    quoted = false,
    escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') quoted = false;
    } else if (c === '"' && depth) quoted = true;
    else if (c === "{") {
      if (!depth) start = i;
      depth++;
    } else if (c === "}" && depth && --depth === 0) {
      const part = raw.slice(start, i + 1);
      try {
        JSON.parse(part);
        return part;
      } catch {
        /* 继续查找下一个对象 */
      }
    }
  }
  return raw;
}
