import { pageHeading, isContentsEntry, isContentsPage } from "./chapters";
import { prepareScan, scanKey } from "./scan";
import type { ScanStatus } from "./schema";
import { pdfPages } from "./limits";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Failure } from "./http";
import type { Answer } from "./schema";
export type Row = {
  pageNumber: number;
  chapter: string;
  // 无目录时用首行作为显示标题，不能拿它判断相邻两页是否换章。
  chapterFallback?: boolean;
  page_number: number;
  text: string;
};
export type Index = {
  saved?: boolean;
  rows: Row[];
  offset: number;
  sections: { name: string; page: number }[];
  df: Map<string, number>;
  at: number;
  scan?: ScanStatus;
};
// 中文相邻双字与英文单词并用，避免依赖固定分词词典。
function terms(text: string) {
  const result = new Set<string>();
  for (const word of text
    .normalize("NFKC")
    .toLowerCase()
    .match(/[\p{Script=Han}]+|[a-z]{2,}|\d{2,}/gu) ?? []) {
    if (/^[a-z0-9]/.test(word)) result.add(word);
    else
      for (let j = 1; j < word.length; j++)
        result.add(word.slice(j - 1, j + 1));
  }
  return result;
}
// 文件仅在解析期间存在，页码按 PDF 物理顺序索引。
export async function extract(
  bytes: Uint8Array,
  offset: number,
  textbook: boolean | "material" = false,
  forceOCR = false,
): Promise<Index> {
  if (Buffer.from(bytes.subarray(0, 1024)).indexOf("%PDF-") < 0)
    throw new Failure("请选择有效的 PDF 文件");
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const assets = path.resolve("public/pdfjs") + path.sep;
  const key = textbook === true ? scanKey(bytes) : undefined;
  let background = false;
  const task = pdf.getDocument({
    wasmUrl: assets + "wasm/",
    data: bytes,
    cMapUrl: assets + "cmaps/",
    cMapPacked: true,
    standardFontDataUrl: assets + "standard_fonts/",
    useSystemFonts: false,
  });
  const rows: Row[] = [],
    sections: Index["sections"] = [],
    headers: Index["sections"] = [],
    df = new Map<string, number>();
  let chapter = "",
    size = 0;
  try {
    const doc = await task.promise;
    if (doc.numPages > pdfPages || offset >= doc.numPages)
      throw new Failure("请检查页码偏移，教材最多支持 " + pdfPages + " 页");
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const raw = content.items
        .map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : ""))
        .join("")
        .replace(/(?<=\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu, "")
        .trim();
      const text = textbook === "material" ? raw : raw.slice(0, 10000);
      size += text.length;
      if (size > 3500000) throw new Failure("文字量过大，请按章节拆分后上传");
      // 在截取标题前先看完整行，长目录项不能因截断页码而被当作章名。
      const contents = isContentsPage(text);
      if (key && !contents) {
        const name = pageHeading(content.items);
        if (name) headers.push({ name, page: n });
      }
      const title = contents
        ? undefined
        : text
            .split("\n")
            .filter((l) => !isContentsEntry(l))
            .join("\n")
            .slice(0, 500)
            .match(
              /第[一二三四五六七八九十百零\d]+[章节][^\n·。]{1,34}|Chapter\s+\d+[^\n]{0,35}/i,
            )?.[0]
            .trim();
      if (title && title !== chapter) {
        chapter = title;
        sections.push({ name: title, page: n });
      }
      rows.push({
        pageNumber: n,
        chapter: chapter || text.split("\n")[0].slice(0, 26) || "教材正文",
        chapterFallback: !chapter,
        page_number: n - offset,
        text,
      });
      for (const t of terms(text)) df.set(t, (df.get(t) ?? 0) + 1);
      page.cleanup();
    }
    const index: Index = { rows, sections, df, offset, at: Date.now() };
    if (key || textbook === "material") {
      const run = await prepareScan(
        doc,
        index,
        key,
        (n, text) => {
          const row = rows[n - 1];
          if (!text || !row || text.length <= row.text.length) return;
          size += text.length - row.text.length;
          if (size > 3500000) throw new Failure("识别文字过多，请拆分教材");
          for (const t of terms(row.text)) {
            const k = (df.get(t) ?? 1) - 1;
            if (k) df.set(t, k);
            else df.delete(t);
          }
          row.text = text;
          if (row.chapter === "教材正文")
            row.chapter =
              text
                .split("\n")
                .find((x) => x.length >= 4)
                ?.slice(0, 32) || "教材正文";
          for (const t of terms(text)) df.set(t, (df.get(t) ?? 0) + 1);
        },
        forceOCR,
        headers,
      );
      // 临时资料等本机 OCR 结束再返回，避免拿到仍为空的文本页。
      if (run && textbook === "material") await run();
      else if (run) {
        background = true;
        void run()
          .finally(() => task.destroy())
          .catch(() => {
            if (index.scan) index.scan.phase = "failed";
          });
      }
    }
    return index;
  } catch (e) {
    if (e instanceof Failure) throw e;
    throw new Failure("PDF 解析失败，请上传未加密且未损坏的文件");
  } finally {
    if (!background) await task.destroy();
  }
}
// 仅返回页数和进度，不将正文发给进度轮询接口。
export function progress(book: Index) {
  const textPages = book.rows.filter((r) => r.text.trim()).length;
  return { textPages, empty: textPages === 0, scan: book.scan };
}
// 单进程演示版，路由间共享有限容量缓存，随机凭证按书隔离。
const root = globalThis as typeof globalThis & {
  studyCache?: Map<string, Index>;
};
const cache = (root.studyCache ??= new Map<string, Index>());
function scheduleExpiry(id: string, delay: number) {
  setTimeout(() => {
    const current = cache.get(id);
    if (!current) return;
    const remaining = 3600000 - (Date.now() - current.at);
    if (remaining <= 0) cache.delete(id);
    else scheduleExpiry(id, remaining);
  }, delay).unref();
}
function purge() {
  for (const [key, index] of cache)
    if (Date.now() - index.at > 3600000) cache.delete(key);
}
export function keep(index: Index, id: string = crypto.randomUUID()) {
  purge();
  // 原书重试 OCR 会替换同一条缓存，沿用已有的过期计时器。
  const replacing = cache.has(id);
  if (!replacing && cache.size >= 6) cache.delete(cache.keys().next().value!);
  cache.set(id, index);
  // 无后续请求时同样回收过期教材。定时器只捕获随机 ID。
  if (!replacing) scheduleExpiry(id, 3600000);
  return id;
}
// 仅在书架落盘成功后同步默认偏移。原地更新页号，后台 OCR 仍可继续填充这些行。
export function syncSavedOffset(id: string, offset: number) {
  const current = cache.get(id);
  if (!current?.saved || current.offset === offset) return;
  current.offset = offset;
  for (const row of current.rows) row.page_number = row.pageNumber - offset;
}
export function forget(id: string) {
  cache.delete(id);
}
export async function getBook(id: string) {
  purge();
  if (id === "sample" && !cache.has(id))
    keep(
      await extract(
        new Uint8Array(await readFile(path.resolve("public/calculus.pdf"))),
        2,
      ),
      id,
    );
  const book = cache.get(id);
  if (!book) throw new Failure("索引已失效，请重新上传教材", 410);
  book.at = Date.now();
  return book;
}
// 物理页永不变。每次请求独立校准，不能修改共享索引或其他用户的示例页码。
export function calibrate(book: Index, offset = book.offset): Index {
  if (!Number.isInteger(offset) || offset >= book.rows.length || offset < -7999)
    throw new Failure("偏移量超出教材范围");
  return {
    ...book,
    offset,
    rows: book.rows.map((r) => ({ ...r, page_number: r.pageNumber - offset })),
  };
}
// 逆文档频率降低重复页眉的权重，长页截取最相关词附近的片段。
export function retrieve(book: Index, query: string): Row[] {
  const keys = [...terms(query)].filter((k) => book.df.has(k)).slice(0, 80);
  return book.rows
    .flatMap((row) => {
      if (row.page_number < 1) return [];
      let score = 0,
        center = 0,
        best = 0;
      const text = row.text.normalize("NFKC").toLowerCase();
      for (const key of keys) {
        const pos = text.indexOf(key);
        if (pos < 0) continue;
        const weight =
          Math.log(1 + book.rows.length / book.df.get(key)!) *
          (text.indexOf(key, pos + key.length) >= 0 ? 1.45 : 1);
        score += weight;
        if (weight > best) {
          center = pos;
          best = weight;
        }
      }
      const start = Math.max(0, center - 450);
      return score
        ? [
            {
              score,
              row: { ...row, text: row.text.slice(start, start + 1400) },
            },
          ]
        : [];
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((x) => x.row);
}
// 禁止引用不存在、未命中或重复的页，章节由服务端索引提供。
export function grounded(
  answer: Answer,
  rows: Omit<Row, "pageNumber">[],
): Answer {
  const found = new Map(rows.map((row) => [row.page_number, row.chapter]));
  return {
    ...answer,
    matched_chapters: answer.matched_chapters.flatMap((ref) => {
      const chapter = found.get(ref.page_number);
      found.delete(ref.page_number);
      return chapter ? [{ ...ref, chapter }] : [];
    }),
  };
}

// 选区已给出物理页，直接取相邻页。未完成 OCR 的空行也占一页，不能过滤后再取下标。
export function selectionContext(book: Index, page: number) {
  if (!Number.isInteger(page) || page < 1 || page > book.rows.length)
    throw new Failure("选区页码超出教材范围，请重新选择");
  return book.rows.slice(Math.max(0, page - 2), page + 1).flatMap((row) => {
    const text = row.text.trim();
    if (!text) return [];
    // 前页取结尾，后页取开头。当前页保留完整的已索引正文。
    return [
      {
        pageNumber: row.pageNumber,
        chapter: row.chapter,
        text:
          row.pageNumber < page
            ? text.slice(-1500)
            : row.pageNumber > page
              ? text.slice(0, 1500)
              : text,
      },
    ];
  });
}
