import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { Failure } from "@/lib/http";
import { localOnly, storedPdf } from "@/lib/library";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// 支持 PDF.js 的单段 Range 请求。副本不暴露在 public 下，关闭响应缓存。
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    localOnly(req);
    const { file, size } = await storedPdf((await params).id);
    const range = req.headers.get("range");
    let start = 0,
      end = size - 1;
    const headers = new Headers({
      "Content-Type": "application/pdf",
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
    });
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (m) {
        start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
        if (m[1] && m[2]) end = Math.min(end, Number(m[2]));
      }
      if (!m || start > end || start >= size)
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": "bytes */" + size },
        });
      headers.set("Content-Range", "bytes " + start + "-" + end + "/" + size);
    }
    headers.set("Content-Length", String(end - start + 1));
    const stream = createReadStream(file, { start, end });
    return new Response(Readable.toWeb(stream) as ReadableStream, {
      status: range ? 206 : 200,
      headers,
    });
  } catch (e) {
    return new Response(null, {
      status: e instanceof Failure ? e.status : 404,
    });
  }
}
