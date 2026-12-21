import { localOnly, storeUpload } from "@/lib/library";
import { api, Failure } from "@/lib/http";
import { extract, keep, progress } from "@/lib/retrieval";
import { pdfBytes, pdfMB } from "@/lib/limits";
export const runtime = "nodejs";

// 浏览器直接发送 PDF 二进制流，按声明长度一次分配，避免大文件经 multipart 多次复制。
async function binary(req: Request) {
  const size = Number(req.headers.get("content-length"));
  if (!req.body || !Number.isSafeInteger(size) || size < 5 || size > pdfBytes)
    throw new Failure("请上传不超过 " + pdfMB + " MB 的 PDF", 413);
  const bytes = new Uint8Array(size);
  const reader = req.body.getReader();
  let n = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (n + value.length > size) throw new Failure("上传长度异常", 413);
      bytes.set(value, n);
      n += value.length;
    }
  } finally {
    reader.releaseLock();
  }
  if (n !== size) throw new Failure("文件上传不完整，请重试");
  return bytes;
}
export async function POST(req: Request) {
  return api(req, pdfBytes + 1024 ** 2, async () => {
    const raw =
      req.headers.get("content-type")?.split(";")[0] === "application/pdf";
    const form = raw ? null : await req.formData();
    const params = form ?? new URL(req.url).searchParams;
    const printed = Number(params.get("printed")),
      physical = Number(params.get("physical"));
    if (
      ![printed, physical].every(
        (n) => Number.isInteger(n) && n >= 1 && n <= 8000,
      )
    )
      throw new Failure("页码应为正整数");
    const file = form?.get("pdf");
    if (!raw && (!(file instanceof File) || file.size > pdfBytes))
      throw new Failure("请上传不超过 " + pdfMB + " MB 的 PDF", 413);
    const bytes = raw
      ? await binary(req)
      : new Uint8Array(await (file as File).arrayBuffer());
    // 旧版 API 保持临时上传行为，工作台明确请求加入本机书架。
    const encoded = req.headers.get("x-study-title");
    if (encoded !== null) {
      localOnly(req);
      let title: string;
      try {
        title = decodeURIComponent(encoded);
      } catch {
        throw new Failure("教材名称无效");
      }
      return storeUpload(
        bytes,
        title,
        physical - printed,
        physical !== 1 || printed !== 1,
        physical,
        !req.headers.has("x-study-peer") && params.get("customTitle") === "1",
      );
    }
    const data = await extract(bytes, physical - printed, true);
    if (physical > data.rows.length) throw new Failure("定位页超过实际页数");
    return {
      id: keep(data),
      count: data.rows.length,
      offset: data.offset,
      sections: data.sections,
      ...progress(data),
    };
  });
}
