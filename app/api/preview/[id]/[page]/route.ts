import { z } from "zod";
import { localOnly } from "@/lib/library";
import { Failure } from "@/lib/http";
import { preview } from "@/lib/page-preview";
import { pdfPages } from "@/lib/limits";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// 只接受书架编号和正整数物理页码。局域网请求必须先经过已登录的手机网关。
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string; page: string }> },
) {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  try {
    localOnly(req);
    const { id, page } = await params;
    if (
      (id !== "sample" && !z.uuid().safeParse(id).success) ||
      !/^\d{1,4}$/.test(page) ||
      Number(page) < 1 ||
      Number(page) > pdfPages
    )
      throw new Failure("无效的教材或页码", 404);
    const bytes = await preview(id, Number(page), req.signal);
    headers.set("Content-Type", "image/jpeg");
    headers.set("Content-Length", String(bytes.length));
    return new Response(new Uint8Array(bytes), { headers });
  } catch (error) {
    const failure =
      error instanceof Failure
        ? error
        : new Failure("此页暂时无法渲染，请重试", 502);
    return Response.json(
      { error: failure.message },
      { status: failure.status, headers },
    );
  }
}
