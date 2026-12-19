import { z } from "zod";
import { api, Failure } from "@/lib/http";
import { localOnly } from "@/lib/library";
import { ollamaBase } from "@/lib/ollama";
import { choices } from "@/lib/ollama-models";
import { connectionFor, publicSettings, sessionId } from "@/lib/session";
export const runtime = "nodejs";
const input = z.strictObject({
  model: z.string(),
  baseUrl: z.string().max(512).optional(),
});
export function POST(req: Request) {
  return api(req, 2048, async () => {
    localOnly(req);
    if (!req.headers.get("content-type")?.startsWith("application/json"))
      throw new Failure("请使用 JSON 提交下载请求", 403);
    connectionFor(req);
    const { model, baseUrl } = input.parse(await req.json());
    if (!choices.some((c) => c.modelTag === model))
      throw new Failure("不支持该模型版本");
    const root = ollamaBase(
      baseUrl || publicSettings(sessionId(req)).ollamaBase,
    ).slice(0, -3);
    // Ollama 逐行返回进度和错误。浏览器取消读取时同步停止上游请求。
    const result = await fetch(root + "/api/pull", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, stream: true }),
      redirect: "error",
      cache: "no-store",
      signal: req.signal,
    }).catch(() => {
      throw new Failure("无法连接 Ollama，请确认服务已启动", 503);
    });
    if (!result.ok || !result.body)
      throw new Failure(
        "Ollama 下载失败，请核对模型版本、网络和可用磁盘空间",
        502,
      );
    return new Response(result.body, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}
