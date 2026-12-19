import { api, Failure } from "@/lib/http";
import { localOnly } from "@/lib/library";
import { detectHardware, ollamaStatus, recommendModel } from "@/lib/ollama";
import { publicSettings, sessionId } from "@/lib/session";

export const runtime = "nodejs";
// 管理接口仅在运行 UniStudy 的电脑上开放，手机沿用已启用的推理配置。
export function GET(req: Request) {
  return api(req, 0, async () => {
    localOnly(req);
    const query = new URL(req.url).searchParams;
    switch (query.get("action")) {
      case "detect": {
        const result = await detectHardware();
        return {
          ...result,
          recommendation: result.vramGb
            ? recommendModel(result.vramGb)
            : undefined,
        };
      }
      case "status":
        return ollamaStatus(
          query.get("baseUrl") || publicSettings(sessionId(req)).ollamaBase,
          req.signal,
        );
      default:
        throw new Failure("请选择硬件检测或连接检测");
    }
  });
}
