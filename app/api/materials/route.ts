import { api } from "@/lib/http";
import { digestMaterials, DigestRequest } from "@/lib/materials";
import { connectionFor } from "@/lib/session";
export const runtime = "nodejs";
// 只接收本次用户选取的文件正文，复用现有会话，不加载任何书架信息。
export async function POST(req: Request) {
  return api(req, 10 * 1024 ** 2, async () => {
    const data = DigestRequest.parse(await req.json());
    return digestMaterials(data, connectionFor(req), req.signal);
  });
}
