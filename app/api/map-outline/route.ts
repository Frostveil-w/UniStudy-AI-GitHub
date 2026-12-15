import { requestBook } from "@/lib/library";
import { z } from "zod";
import { api, Failure } from "@/lib/http";
import { Offset, ReviewMap } from "@/lib/study";
import { schemaFor } from "@/lib/schema";
import { connectionFor } from "@/lib/session";
import { calibrate } from "@/lib/retrieval";
import { outlineFile } from "@/lib/outline-file";
import { buildMap } from "@/lib/outline";
export const runtime = "nodejs";
export function GET() {
  return Response.json(schemaFor(ReviewMap));
}
// 文本输入和文件上传可同时使用，按粘贴文本、文件正文的顺序合并。
export async function POST(req: Request) {
  return api(req, 11 * 1024 ** 2, async () => {
    const form = req.headers
      .get("content-type")
      ?.includes("multipart/form-data")
      ? await req.formData()
      : null;
    const data = z
      .object({
        book: z.string().min(1).max(64),
        offset: Offset.optional(),
        local: z.boolean().optional(),
        text: z.string().max(16000).default(""),
      })
      .parse(
        form
          ? {
              book: form.get("book"),
              local: form.get("local") === "true",
              offset: form.has("offset")
                ? Number(form.get("offset"))
                : undefined,
              text: form.get("text") ?? "",
            }
          : await req.json(),
      );
    const conn = connectionFor(req);
    const book = calibrate(await requestBook(req, data.book), data.offset);
    if (book.scan?.phase === "running")
      throw new Failure(
        "正在本机识别扫描页（" +
          book.scan.done +
          "/" +
          book.scan.total +
          "），完成后再生成全书地图。",
        409,
      );
    const file = form?.get("file");
    const content = file instanceof File ? await outlineFile(file) : "";
    if (file instanceof File && !content.trim())
      throw new Failure("文件没有文字层，请先做 OCR 或直接粘贴提纲");
    return ReviewMap.parse(
      await buildMap(
        [data.text, content].join("\n").trim(),
        book,
        data.local ? { service: "demo", model: "", key: "" } : conn,
        req.signal,
      ),
    );
  });
}
