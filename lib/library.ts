import { room } from "./lan-state";
import { sample } from "./sample";
import { createHash, randomUUID } from "node:crypto";
import {
  mkdir,
  readFile,
  rename,
  unlink,
  writeFile,
  stat,
} from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { Book, ShelfItem, ShelfState } from "./schema";
import {
  extract,
  forget,
  getBook,
  keep,
  progress,
  syncSavedOffset,
  type Index,
} from "./retrieval";
import { Failure } from "./http";
import { pdfBytes, pdfPages } from "./limits";

// 仅供个人版回环地址使用。书架与 API 凭据相互独立，不向公网或跨站页面提供文件。
export function localOnly(req: Request) {
  const h = req.headers,
    host = h.get("host") || "",
    origin = h.get("origin"),
    site = h.get("sec-fetch-site");
  if (
    !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host) ||
    (origin && !["http://" + host, "https://" + host].includes(origin)) ||
    (site && site !== "same-origin") ||
    (h.has("x-forwarded-for") &&
      !/^(::1|(::ffff:)?127\.0\.0\.1)$/.test(h.get("x-forwarded-for")!))
  )
    throw new Failure("个人书架仅在本机使用，请通过 127.0.0.1 打开工作台", 403);
}
const Entry = z.object({
  page: z.int().min(1).max(pdfPages).optional(),
  id: z.uuid(),
  title: z.string().min(1).max(300),
  offset: z
    .int()
    .min(-7999)
    .max(pdfPages - 1),
  count: z.int().min(1).max(pdfPages),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
});
const Catalog = z.object({
  active: z.uuid().nullable(),
  books: z.array(Entry),
});
type Data = z.infer<typeof Catalog>;
const folder = () => path.resolve(".data", "library");
const catalog = () => path.join(folder(), "shelf.json");
function pdfPath(id: string) {
  return path.join(folder(), z.uuid().parse(id) + ".pdf");
}
function missing(e: unknown) {
  return (e as NodeJS.ErrnoException)?.code === "ENOENT";
}
async function read(): Promise<Data> {
  try {
    return Catalog.parse(JSON.parse(await readFile(catalog(), "utf8")));
  } catch (e) {
    if (missing(e)) return { active: null, books: [] };
    throw new Failure("读取书架失败，请检查 .data/library 中的书架文件", 500);
  }
}
// 单进程中串行更新书架。先写临时文件再原子替换，避免半份 JSON 或并发校准覆盖其他书。
const root = globalThis as typeof globalThis & {
  studyShelfQueue?: Promise<void>;
};
function serial<T>(job: () => Promise<T>): Promise<T> {
  const result = (root.studyShelfQueue ?? Promise.resolve()).then(job);
  root.studyShelfQueue = result.then(
    () => {},
    () => {},
  );
  return result;
}
async function atomic(file: string, data: string | Uint8Array) {
  const tmp = file + "." + randomUUID() + ".tmp";
  try {
    await mkdir(folder(), { recursive: true, mode: 0o700 });
    await writeFile(tmp, data, { flag: "wx", mode: 0o600 });
    await rename(tmp, file);
  } catch {
    await unlink(tmp).catch(() => {});
    throw new Failure(
      "保存教材失败，请检查本机磁盘空间及项目目录写入权限",
      507,
    );
  }
}
function save(data: Data) {
  return atomic(catalog(), JSON.stringify(Catalog.parse(data)));
}
function items(data: Data): ShelfItem[] {
  return data.books.map(({ id, title, offset, count }) => ({
    id,
    title,
    offset,
    count,
  }));
}
function find(data: Data, id: string) {
  const row = data.books.find((b) => b.id === id);
  if (!row) throw new Failure("教材已移出书架，请切换教材", 404);
  return row;
}
export async function storedPdf(id: string) {
  const file = pdfPath(id);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile() || info.size > pdfBytes)
    throw new Failure("书架中的 PDF 缺失或损坏，请重新上传原文件", 404);
  return { file, size: info.size };
}
// 延用现有内存索引和 OCR 进度。服务重启或索引淘汰后可直接从本机副本重建。
async function indexed(
  row: ShelfItem,
  mode: "open" | "upload" | "rescan" = "open",
) {
  const { file } = await storedPdf(row.id);
  try {
    const cached = await getBook(row.id);
    const scan = cached.scan;
    // 普通打开沿用索引。重新上传只重试不可用、失败或未识别出正文的扫描件。
    if (mode === "open" || scan?.phase === "running") return cached;
    if (
      mode === "upload" &&
      (!scan ||
        (scan.phase === "done" && !scan.failed && !progress(cached).empty))
    )
      return cached;
    if (mode === "rescan" && !scan) throw new Failure("当前教材无需扫描识别");
  } catch (e) {
    if (!(e instanceof Failure && e.status === 410)) throw e;
  }
  const bytes = await readFile(file);
  const index = await extract(
    new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    row.offset,
    true,
    mode === "rescan",
  );
  if (mode === "rescan" && index.scan?.phase === "unavailable")
    throw new Failure(
      "本机 OCR 不可用，请检查 Windows 中文 OCR 语言包和 LOCAL_OCR 配置",
    );
  index.saved = true;
  keep(index, row.id);
  return index;
}
export async function requestBook(req: Request, id: string) {
  try {
    const index = await getBook(id);
    if (index.saved) localOnly(req);
    return index;
  } catch (e) {
    if (
      !(e instanceof Failure && e.status === 410) ||
      !z.uuid().safeParse(id).success
    )
      throw e;
    localOnly(req);
    return serial(async () => {
      const row = (await read()).books.find((b) => b.id === id);
      if (!row) throw e;
      return indexed(row);
    });
  }
}
function describe(row: ShelfItem, index: Index): Book {
  return {
    id: row.id,
    title: row.title,
    count: row.count,
    offset: row.offset,
    page: row.page,
    saved: true,
    url: "/api/library/" + row.id,
    sections: index.sections,
    ...progress(index),
  };
}
// 仅更新书架展示名称，不改 PDF 文件、索引键、页码和错题关联。
export const ShelfTitle = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .regex(/^[^\u0000-\u001f\u007f]+$/);

// 用文件内容去重。默认重新上传沿用已有偏移，显式校准时允许覆盖。
export function storeUpload(
  bytes: Uint8Array,
  title: string,
  offset: number,
  explicit: boolean,
  physical = 1,
  useCustomTitle = false,
) {
  return serial(async () => {
    const digest = createHash("sha256").update(bytes).digest("hex");
    const data = await read(),
      old = data.books.find((b) => b.digest === digest);
    const id = old?.id ?? randomUUID(),
      file = pdfPath(id);
    const selected = old && !explicit ? old.offset : offset;
    // PDF.js 会接管字节缓冲区，先写入私有目录。解析失败时移除未入库文件。
    const existing =
      old && (await storedPdf(id).catch(() => null))?.size === bytes.byteLength;
    if (!existing) await atomic(file, bytes);
    try {
      const index = existing
        ? await indexed(old, "upload")
        : await extract(bytes, selected, true);
      if (
        physical > index.rows.length ||
        selected >= index.rows.length ||
        selected < -7999
      )
        throw new Failure("页码偏移超出教材范围");
      const row = Entry.parse({
        id,
        digest,
        page: old?.page,
        title: useCustomTitle
          ? ShelfTitle.parse(title)
          : old?.title || title.trim().slice(0, 300) || "未命名教材",
        offset: selected,
        count: index.rows.length,
      });
      data.books = [row, ...data.books.filter((b) => b.id !== id)];
      data.active = id;
      await save(data);
      index.saved = true;
      if (!existing) keep(index, id);
      syncSavedOffset(id, row.offset);
      return describe(row, index);
    } catch (e) {
      if (!existing) await unlink(file).catch(() => {});
      throw e;
    }
  });
}
export const LibraryCommand = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("page"),
    id: z.union([z.uuid(), z.literal("sample")]),
    page: z.int().min(1).max(pdfPages),
  }),
  z.strictObject({ action: z.literal("restore") }),
  z.strictObject({ action: z.literal("list") }),
  z.strictObject({
    action: z.literal("select"),
    id: z.union([z.uuid(), z.literal("sample")]),
  }),
  z.strictObject({
    action: z.literal("offset"),
    id: z.union([z.uuid(), z.literal("sample")]),
    offset: z
      .int()
      .min(-7999)
      .max(pdfPages - 1),
  }),
  z.strictObject({
    action: z.literal("rename"),
    id: z.uuid(),
    title: ShelfTitle,
  }),
  z.strictObject({ action: z.literal("rescan"), id: z.uuid() }),
  z.strictObject({ action: z.literal("remove"), id: z.uuid() }),
]);
export function library(
  cmd: z.infer<typeof LibraryCommand>,
): Promise<ShelfState> {
  return serial(async () => {
    const data = await read();
    // 示例教材不入库，只在本次连接期间共享阅读进度。
    if (
      (cmd.action === "page" || cmd.action === "offset") &&
      cmd.id === "sample"
    ) {
      const shared = room()?.sample;
      if (!shared) throw new Failure("请先开启手机连接", 409);
      if (cmd.action === "page") {
        if (cmd.page > sample.count) throw new Failure("阅读位置超出教材范围");
        shared.page = cmd.page;
      } else {
        if (cmd.offset >= sample.count) throw new Failure("偏移量超出教材范围");
        shared.offset = cmd.offset;
      }
      return { items: items(data) };
    }
    if (cmd.action === "page") {
      const row = find(data, cmd.id);
      if (cmd.page > row.count) throw new Failure("阅读位置超出教材范围");
      if (row.page !== cmd.page) {
        row.page = cmd.page;
        await save(data);
      }
      return { items: [] };
    }
    if (cmd.action === "rename") {
      const row = find(data, cmd.id);
      row.title = cmd.title;
      await save(data);
      return { items: items(data) };
    }
    if (cmd.action === "rescan") {
      const row = find(data, cmd.id);
      const index = await indexed(row, "rescan");
      return { items: items(data), book: describe(row, index) };
    }
    if (cmd.action === "offset") {
      const row = find(data, cmd.id);
      if (cmd.offset >= row.count) throw new Failure("偏移量超出教材范围");
      row.offset = cmd.offset;
      await save(data);
      syncSavedOffset(cmd.id, cmd.offset);
    } else if (cmd.action === "remove") {
      find(data, cmd.id);
      const file = pdfPath(cmd.id);
      // 先移走副本再修改清单，写入失败则还原。不会触及用户最初选中的文件。
      const trash = file + "." + randomUUID() + ".tmp";
      const moved = await rename(file, trash)
        .then(() => true)
        .catch((e) => {
          if (missing(e)) return false;
          throw new Failure("移除失败，请稍后重试", 500);
        });
      data.books = data.books.filter((b) => b.id !== cmd.id);
      if (data.active === cmd.id) data.active = null;
      try {
        await save(data);
      } catch (e) {
        if (moved) await rename(trash, file);
        throw e;
      }
      forget(cmd.id);
      if (moved) await unlink(trash);
    } else if (cmd.action === "select" || cmd.action === "restore") {
      const id = cmd.action === "select" ? cmd.id : data.active;
      if (id && id !== "sample") {
        try {
          const row = find(data, id),
            index = await indexed(row);
          if (cmd.action === "select") {
            data.active = id;
            data.books = [row, ...data.books.filter((b) => b.id !== id)];
            await save(data);
          }
          return { items: items(data), book: describe(row, index) };
        } catch (e) {
          if (cmd.action === "select") throw e;
          return {
            items: items(data),
            warning: "未能恢复上次教材，请点击顶部书名检查本机书架。",
          };
        }
      } else if (cmd.action === "select") {
        data.active = null;
        await save(data);
      }
    }
    return { items: items(data) };
  });
}

// 只同步当前书及物理页，不把原文和整份书架放入轮询响应。
export async function currentReading() {
  const data = await read();
  const row = data.books.find((x) => x.id === data.active);
  return row
    ? { id: row.id, page: row.page, offset: row.offset, title: row.title }
    : { id: "sample", ...room()?.sample };
}
