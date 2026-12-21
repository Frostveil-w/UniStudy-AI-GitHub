import { chapterSections } from "./chapters";
import {
  createHash,
  createDecipheriv,
  createCipheriv,
  randomBytes,
} from "node:crypto";
import { readFile, mkdir, writeFile, rename, unlink } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import path from "node:path";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { Index } from "./retrieval";
import type { ScanStatus } from "./schema";
type PageText = { n: number; text: string; numbers: number[] };
// 以原文件字节派生缓存密钥，缓存只含识别文字和页码。没有原文件无法凭文件名读取。
export function scanKey(data: Uint8Array) {
  return createHash("sha256").update("UniStudy scan v1").update(data).digest();
}
const cacheFile = (key: Buffer) =>
  path.resolve(
    ".data/ocr",
    createHash("sha256").update(key).digest("hex") + ".bin",
  );
async function readCache(key: Buffer): Promise<PageText[] | undefined> {
  try {
    const bytes = await readFile(cacheFile(key));
    const d = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12));
    d.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([d.update(bytes.subarray(28)), d.final()]).toString("utf8"),
    );
  } catch {
    return;
  }
}
async function saveCache(key: Buffer, pages: PageText[]) {
  const file = cacheFile(key),
    tmp = file + "." + crypto.randomUUID() + ".tmp";
  try {
    await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const iv = randomBytes(12),
      c = createCipheriv("aes-256-gcm", key, iv);
    const body = Buffer.concat([
      c.update(JSON.stringify(pages), "utf8"),
      c.final(),
    ]);
    await writeFile(tmp, Buffer.concat([iv, c.getAuthTag(), body]), {
      mode: 0o600,
      flag: "wx",
    });
    await rename(tmp, file);
  } catch {
    await unlink(tmp).catch(() => {});
  }
}
// 保留扫描教材自带的 PDF 书签。仅解析 PDF 内部目标，不打开 URL。
async function outlines(
  doc: PDFDocumentProxy,
  index: Index,
  headers: Index["sections"],
) {
  const titles = new Map<number, string>();
  const walk = async (
    items: Awaited<ReturnType<PDFDocumentProxy["getOutline"]>>,
    depth: number,
  ) => {
    if (depth > 10) return;
    for (const item of items ?? []) {
      if (titles.size >= 500) return;
      try {
        const dest =
          typeof item.dest === "string"
            ? await doc.getDestination(item.dest)
            : item.dest;
        if (dest?.length && item.title) {
          const n =
            (typeof dest[0] === "number"
              ? dest[0]
              : await doc.getPageIndex(dest[0])) + 1;
          if (n >= 1 && n <= doc.numPages && !titles.has(n))
            titles.set(n, item.title.trim().slice(0, 90));
        }
      } catch {
        /* 损坏的书签不影响正文 */
      }
      if (item.items?.length) await walk(item.items, depth + 1);
    }
  };
  await walk(await doc.getOutline().catch(() => []), 0);
  const bookmarks = [...titles].map(([page, name]) => ({ name, page }));
  const sections = headers.length
    ? chapterSections(bookmarks, headers, index.sections)
    : bookmarks.sort((a, b) => a.page - b.page);
  if (!sections.length || sections === index.sections) return;
  index.sections = sections;
  titles.clear();
  for (const s of sections) titles.set(s.page, s.name);
  let title = "";
  for (const row of index.rows) {
    title = titles.get(row.pageNumber) ?? title;
    if (title) row.chapter = title;
  }
}
// 重复出现的物理页与印刷页差值才作为建议，避免误把年份、公式编号当作页码。
export function inferOffset(pages: PageText[]) {
  const votes = new Map<number, number>();
  for (const p of pages)
    for (const n of new Set(p.numbers)) {
      const delta = p.n - n;
      if (n > 0 && delta >= -500 && delta <= 500)
        votes.set(delta, (votes.get(delta) ?? 0) + 1);
    }
  const [best, second] = [...votes].sort((a, b) => b[1] - a[1]);
  return best &&
    best[1] >= Math.max(5, pages.length * 0.12, 2 * (second?.[1] ?? 0))
    ? best[0]
    : undefined;
}
// 一次启动 OCR 引擎，页图逐张在管道传输，不保留扫描图片，也不发送给模型。
async function recognize(
  doc: PDFDocumentProxy,
  numbers: number[],
  accept: (p: PageText) => void,
  status: ScanStatus,
) {
  const { createCanvas } = await import("@napi-rs/canvas");
  const script = await readFile(
    path.join(process.cwd(), "scripts", "ocr.ps1"),
    "utf8",
  );
  const worker = spawn(
    "powershell.exe",
    ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script],
    { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] },
  );
  const lines = createInterface({ input: worker.stdout })[
    Symbol.asyncIterator
  ]();
  worker.on("error", () => worker.stdout.destroy());
  worker.stdin.on("error", () => worker.kill());
  async function next() {
    const timer = setTimeout(() => worker.kill(), 30000);
    try {
      const r = await lines.next();
      if (r.done) throw Error("OCR exit");
      return r.value;
    } finally {
      clearTimeout(timer);
    }
  }
  try {
    if ((await next()) !== "READY") throw Error("OCR init");
    for (const n of numbers) {
      const page = await doc.getPage(n);
      try {
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({
          scale: 1800 / Math.max(base.width, base.height),
        });
        const canvas = createCanvas(
          Math.ceil(viewport.width),
          Math.ceil(viewport.height),
        );
        try {
          await page.render({
            canvas: canvas as unknown as HTMLCanvasElement,
            canvasContext: canvas.getContext(
              "2d",
            ) as unknown as CanvasRenderingContext2D,
            viewport,
          }).promise;
          worker.stdin.write(
            canvas.toBuffer("image/png").toString("base64") + "\n",
          );
        } catch {
          status.failed++;
          continue;
        } finally {
          canvas.width = 1;
          canvas.height = 1;
        }
        const [result, nums, raw] = (await next()).split(":");
        if (result !== "OK") {
          status.failed++;
          continue;
        }
        const text = Buffer.from(raw, "base64")
          .toString("utf8")
          .normalize("NFKC")
          .replace(/(?<=\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu, "")
          .replace(/(?<=\d)\s*([.])\s*(?=\d)/g, "$1")
          .trim()
          .slice(0, 10000);
        accept({ n, text, numbers: nums ? nums.split(",").map(Number) : [] });
      } finally {
        page.cleanup();
        status.done++;
      }
    }
  } finally {
    worker.stdin.end();
    worker.kill();
  }
}
export async function prepareScan(
  doc: PDFDocumentProxy,
  index: Index,
  key: Buffer | undefined,
  add: (n: number, text: string) => void,
  forceOCR = false,
  headers: Index["sections"] = [],
) {
  const numbers = index.rows
    .filter((r) => r.text.replace(/[^\p{L}]/gu, "").length < 8)
    .map((r) => r.pageNumber);
  const needsScan =
    numbers.length > 0 && numbers.length >= Math.min(3, doc.numPages * 0.2);
  if (key || needsScan) await outlines(doc, index, headers).catch(() => {});
  if (!needsScan) return;
  const status: ScanStatus = {
    phase: "running",
    done: 0,
    total: numbers.length,
    failed: 0,
  };
  index.scan = status;
  // 只有显式重新识别才绕过已完成的磁盘缓存，成功后原子替换缓存。
  // 临时整理的资料不读取或写入教材 OCR 缓存。
  const cached = forceOCR || !key ? undefined : await readCache(key);
  if (cached?.length === numbers.length) {
    for (const p of cached) add(p.n, p.text);
    status.suggested = inferOffset(cached);
    status.done = numbers.length;
    status.phase = "done";
    return;
  }
  if (process.platform !== "win32" || process.env.LOCAL_OCR === "false") {
    status.phase = "unavailable";
    return;
  }
  return async () => {
    const pages: PageText[] = [];
    try {
      await recognize(
        doc,
        numbers,
        (p) => {
          add(p.n, p.text);
          pages.push(p);
          index.at = Date.now();
        },
        status,
      );
      status.suggested = inferOffset(pages);
      if (key && !status.failed && pages.some((p) => p.text))
        await saveCache(key, pages);
      status.phase = status.failed === numbers.length ? "failed" : "done";
    } catch {
      status.phase = "failed";
    }
  };
}
