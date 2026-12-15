import { readFile } from "node:fs/promises";
import path from "node:path";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";
import { Failure } from "./http";
import { storedPdf } from "./library";

// 手机仅接收单页 JPEG。服务器复用一本已打开的教材，避免翻页时反复加载整本扫描件。
type OpenBook = {
  file: string;
  task: PDFDocumentLoadingTask;
  doc: PDFDocumentProxy;
  images: Map<number, Buffer>;
};
let current: OpenBook | undefined;
let idle: ReturnType<typeof setTimeout> | undefined;
let queue = Promise.resolve();
let pending = 0;
async function release() {
  const previous = current;
  current = undefined;
  if (previous) await previous.task.destroy();
}
async function open(file: string) {
  if (current?.file === file) return current;
  await release();
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const assets = path.resolve("public/pdfjs") + path.sep;
  const bytes = await readFile(file);
  const task = pdf.getDocument({
    data: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    wasmUrl: assets + "wasm/",
    cMapUrl: assets + "cmaps/",
    cMapPacked: true,
    standardFontDataUrl: assets + "standard_fonts/",
    useSystemFonts: false,
  });
  try {
    const doc = await task.promise;
    current = { file, task, doc, images: new Map<number, Buffer>() };
    return current;
  } catch (e) {
    await task.destroy();
    throw e;
  }
}
async function render(id: string, n: number, signal: AbortSignal) {
  signal.throwIfAborted();
  // 每次先确认书架文件仍存在。移除教材后，即使内存里还有图也不能再取。
  const file =
    id === "sample"
      ? path.resolve("public/calculus.pdf")
      : (await storedPdf(id)).file;
  const book = await open(file);
  if (n > book.doc.numPages) throw new Failure("页码超出教材范围", 404);
  const cached = book.images.get(n);
  if (cached) return cached;
  signal.throwIfAborted();
  const { createCanvas } = await import("@napi-rs/canvas");
  const page = await book.doc.getPage(n);
  try {
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: 1920 / Math.max(base.width, base.height),
    });
    const canvas = createCanvas(
      Math.ceil(viewport.width),
      Math.ceil(viewport.height),
    );
    try {
      const job = page.render({
        canvas: canvas as unknown as HTMLCanvasElement,
        canvasContext: canvas.getContext(
          "2d",
        ) as unknown as CanvasRenderingContext2D,
        viewport,
      });
      const stop = () => job.cancel();
      signal.addEventListener("abort", stop, { once: true });
      try {
        await job.promise;
      } finally {
        signal.removeEventListener("abort", stop);
      }
      const bytes = await canvas.encode("jpeg", 89);
      if (book.images.size >= 8)
        book.images.delete(book.images.keys().next().value!);
      book.images.set(n, bytes);
      return bytes;
    } finally {
      canvas.width = canvas.height = 1;
    }
  } finally {
    page.cleanup();
  }
}
// 限制并发和等待队列，快速滑动时跳过已取消的页，空闲后释放文档和缩略图。
export function preview(id: string, n: number, signal: AbortSignal) {
  if (pending >= 16) throw new Failure("渲染繁忙，请稍后重试", 503);
  pending++;
  clearTimeout(idle);
  const work = queue
    .then(() => render(id, n, signal))
    .finally(() => {
      if (--pending === 0) {
        idle = setTimeout(() => {
          queue = queue.then(release).catch(() => {});
        }, 60000);
        idle.unref();
      }
    });
  queue = work.then(
    () => {},
    () => {},
  );
  return work;
}
