import { z } from "zod";
import { api } from "@/lib/http";
import { download } from "@/lib/download";
export const runtime = "nodejs";
// 只使用服务器产生的候选标识，不传任意下载链接。
export async function POST(req: Request) {
  return api(req, 1024, async () =>
    download(
      z.strictObject({ id: z.uuid() }).parse(await req.json()).id,
      req.signal,
    ),
  );
}
