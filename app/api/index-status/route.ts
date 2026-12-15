import { requestBook } from "@/lib/library";
import { z } from "zod";
import { api } from "@/lib/http";
import { progress } from "@/lib/retrieval";
export const runtime = "nodejs";
// 教材 ID 只通过请求体发送。无需把原文或扫描图片交给前端轮询。
export async function POST(req: Request) {
  return api(req, 1024, async () => {
    const { book } = z.strictObject({ book: z.uuid() }).parse(await req.json());
    return progress(await requestBook(req, book));
  });
}
