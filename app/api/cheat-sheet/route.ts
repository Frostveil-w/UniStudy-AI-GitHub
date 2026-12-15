import { api, Failure } from "@/lib/http";
import { localOnly } from "@/lib/library";
import { connectionFor } from "@/lib/session";
import { buildCheatSheet, SheetRequest } from "@/lib/outline";
export const runtime = "nodejs";

// 只接受本机或已登录的局域网网关请求。复用模型配置和配置版本检查。
export function POST(req: Request) {
  return api(req, 768 * 1024, async () => {
    localOnly(req);
    if (
      req.headers.get("content-type")?.split(";")[0].trim() !==
      "application/json"
    )
      throw new Failure("请提交 JSON 格式的复习地图", 415);
    const input = SheetRequest.parse(await req.json());
    return buildCheatSheet(input, connectionFor(req));
  });
}
