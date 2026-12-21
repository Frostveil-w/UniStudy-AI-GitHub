import { api, Failure } from "@/lib/http";
import { library, LibraryCommand, localOnly } from "@/lib/library";
export const runtime = "nodejs";
// 所有书架操作统一使用同源 JSON 请求，避免在地址栏传递书名。
export function POST(req: Request) {
  return api(req, 4096, async () => {
    localOnly(req);
    const cmd = LibraryCommand.parse(await req.json());
    if (
      req.headers.has("x-study-peer") &&
      (cmd.action === "rename" ||
        cmd.action === "remove" ||
        cmd.action === "rescan")
    )
      throw new Failure("请在电脑上管理本机副本", 403);
    return library(cmd);
  });
}
