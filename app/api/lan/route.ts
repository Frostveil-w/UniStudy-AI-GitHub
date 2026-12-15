import { z } from "zod";
import { api, Failure } from "@/lib/http";
import { localOnly } from "@/lib/library";
import { info, enable, disable } from "@/lib/lan-gateway";
import { sessionId } from "@/lib/session";
export const runtime = "nodejs";
const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("info") }),
  z.strictObject({ action: z.literal("disable") }),
  z.strictObject({
    action: z.literal("enable"),
    ip: z.ipv4(),
    password: z
      .string()
      .min(8)
      .max(128)
      .refine((s) => s.trim().length >= 8),
  }),
]);
// 必须由回环地址上的桌面页面显式开启。移动网关不会转发此接口。
export function POST(req: Request) {
  return api(req, 2048, async () => {
    localOnly(req);
    if (
      req.headers.has("x-study-peer") ||
      req.headers.get("x-study-desktop") !== "1"
    )
      throw new Failure("请在电脑端设置手机连接", 403);
    const input = command.parse(await req.json());
    if (input.action === "disable") disable();
    if (input.action === "enable") {
      const port = Number(
        new URL("http://" + req.headers.get("host")).port || 80,
      );
      await enable(input.ip, port, input.password, sessionId(req));
    }
    return info();
  });
}
