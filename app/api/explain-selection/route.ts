import { z } from "zod";
import { explainSelection } from "@/lib/ai";
import { api, Failure } from "@/lib/http";
import { requestBook } from "@/lib/library";
import { pdfPages } from "@/lib/limits";
import { selectionContext } from "@/lib/retrieval";
import { connectionFor } from "@/lib/session";

export const runtime = "nodejs";
const maxBytes = 3 * 1024 ** 2;
const Input = z.strictObject({
  bookId: z.string().trim().min(1).max(64),
  pageNumber: z.int().min(1).max(pdfPages),
  selectedText: z.string().trim().max(4000).optional(),
  imageBase64: z
    .string()
    .max((4 * maxBytes) / 3 + 64)
    .optional(),
});

// 兼容浏览器 data URL 和纯 Base64。用文件头核对类型，拒绝伪装的非图片输入。
function photo(raw: string) {
  const header = /^data:(image\/(?:jpeg|png|webp));base64,/i.exec(raw);
  const data = raw.slice(header?.[0].length ?? 0);
  if (!data || data.length % 4 !== 0 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(data))
    throw new Failure("选区图片编码无效，请重新框选");
  const buf = Buffer.from(data, "base64");
  if (buf.length > maxBytes)
    throw new Failure("选区图片不能超过 3 MB，请缩小范围", 413);
  const mime =
    buf.toString("hex", 0, 8) === "89504e470d0a1a0a"
      ? "image/png"
      : buf.toString("hex", 0, 3) === "ffd8ff"
        ? "image/jpeg"
        : buf.toString("ascii", 0, 4) === "RIFF" &&
            buf.toString("ascii", 8, 12) === "WEBP"
          ? "image/webp"
          : "";
  if (!mime || buf.length < 24 || (header && header[1].toLowerCase() !== mime))
    throw new Failure("请提供有效的 PNG、JPEG 或 WebP 选区图片");
  return { mime, data };
}

export async function POST(req: Request) {
  return api(req, (4 * maxBytes) / 3 + 1024, async () => {
    const { bookId, pageNumber, selectedText, imageBase64 } = Input.parse(
      await req.json(),
    );
    if (Boolean(selectedText) === Boolean(imageBase64))
      throw new Failure("请提交一段文字或一张选区截图");
    const conn = connectionFor(req);
    const image = imageBase64 ? photo(imageBase64) : undefined;
    // 沿用书架的本地访问限制与缓存恢复机制，绝不接收客户端指定的上下文。
    const context = selectionContext(
      await requestBook(req, bookId),
      pageNumber,
    );
    return explainSelection(
      { pageNumber, selectedText, context },
      image,
      conn,
      req.signal,
    );
  });
}
