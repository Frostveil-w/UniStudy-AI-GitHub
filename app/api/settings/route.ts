import { room } from "@/lib/lan-state";
import { durable } from "@/lib/profile";
import { api, Failure } from "@/lib/http";
import {
  candidate,
  changeSettings,
  Command,
  connectionFor,
  cookieName,
  publicSettings,
  sessionId,
} from "@/lib/session";
import { testConnection } from "@/lib/ai";
export const runtime = "nodejs";
// 只返回启用状态和模型名。连接测试既不保存凭据，也不携带教材或题目。
// 使用设置时续期。Cookie 仅包含随机凭据，密钥和服务配置不写入 Cookie。
function issue(response: Response, req: Request, token: string) {
  response.headers.append(
    "Set-Cookie",
    cookieName +
      "=" +
      token +
      "; Path=/; HttpOnly; SameSite=Strict" +
      (durable(token) ? "; Max-Age=34560000" : "") +
      (new URL(req.url).protocol === "https:" ? "; Secure" : ""),
  );
}
export function GET(req: Request) {
  const id = sessionId(req),
    settings = publicSettings(id);
  const res = Response.json(settings, {
    headers: { "Cache-Control": "private, no-store" },
  });
  if (id && settings.persistent) issue(res, req, id);
  return res;
}
export async function POST(req: Request) {
  let token: string | undefined;
  const response = await api(req, 4096, async () => {
    if (
      !req.headers.get("content-type")?.startsWith("application/json") ||
      !req.headers.has("x-study-profile")
    )
      throw new Failure("请在本站 API 设置中提交", 403);
    connectionFor(req);
    const id = sessionId(req);
    const input = Command.parse(await req.json());
    if (input.action === "test") {
      await testConnection(candidate(id, input));
      return { ok: true };
    }
    token = changeSettings(id, input);
    // 已开启共享时，跟随同一电脑浏览器切换的模型配置。
    const linked = room();
    if (linked && linked.profile === id) linked.profile = token;
    return publicSettings(token);
  });
  if (token && response.ok) issue(response, req, token);
  return response;
}
