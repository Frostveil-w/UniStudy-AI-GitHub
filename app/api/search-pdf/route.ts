import { api } from "@/lib/http";
import { discover, FindBook } from "@/lib/books";
import { sourcePlan } from "@/lib/session";
export const runtime = "nodejs";
// 各个来源独立查询，任一可用即返回候选；均无结果时仍可以上传本地教材。
export async function POST(req: Request) {
  return api(req, 12000, async () =>
    discover(FindBook.parse(await req.json()), sourcePlan(req)),
  );
}
