import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { Homework } from "./study";
import { Failure } from "./http";
import { pdfPages } from "./limits";

// 与书架共用教材编号，不依赖会因用户更换模型而变化的会话凭据。
export const BookId = z.union([z.literal("sample"), z.uuid()]);
export const Draft = z.strictObject({
  bookId: BookId,
  questionSummary: z.string().trim().min(1).max(16000),
  matchedSections: Homework.shape.matched_sections.refine((rows) =>
    rows.every((x) => x.pdf_page <= pdfPages),
  ),
  missingKnowledge: Homework.shape.missing_knowledge,
  solutionContent: Homework.shape.solution_content.trim().min(1),
  mode: z.enum(["full", "hint", "lookup"]).default("full"),
});
// 兼容旧版误存的固定检索文案，不靠关键词猜测真实解析，不改原文件或掌握状态。
function normalizeMode<T extends z.output<typeof Draft>>(row: T): T {
  const s = row.solutionContent;
  if (
    s ===
      "离线检索已找到相关教材片段。点击页码查看原文，配置模型后可生成个性化讲解。" ||
    s === "没有找到相关内容。请换一个关键词，或检查 PDF 是否含文字层。" ||
    s ===
      "在可检索的正文中未找到可靠匹配。可尝试公式全名、编号或书中的原词。" ||
    /^在 \*\*(?:课本第 \d+ 页（PDF 第 \d+ 页）|PDF 第 \d+ 页)\*\* 找到了匹配内容。点击下方页码对照原文。(?: 扫描件中的数学符号请以原图为准。)?$/.test(
      s,
    )
  )
    row.mode = "lookup";
  return row;
}
const RecordSchema = Draft.extend({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  mastered: z.boolean(),
});
export type Mistake = z.infer<typeof RecordSchema>;
export type MistakeDraft = z.input<typeof Draft>;
const directory = () => path.resolve(".data", "mistakes");
const file = (book: string) =>
  path.join(directory(), BookId.parse(book) + ".json");
export async function listMistakes(book: string): Promise<Mistake[]> {
  const name = file(book);
  try {
    const rows = z
      .array(RecordSchema)
      .parse(JSON.parse(await readFile(name, "utf8")));
    if (rows.some((row) => row.bookId !== book)) throw Error();
    return rows.map(normalizeMode);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Failure(
      "无法读取错题本，请检查本机错题文件。原文件已保留。",
      500,
    );
  }
}

// 同一进程的写入排队。临时文件写好后原子替换，防止电脑和手机同时收藏时相互覆盖。
const state = globalThis as typeof globalThis & {
  studyMistakeWrites?: Promise<void>;
};
function edit<T>(book: string, fn: (rows: Mistake[]) => T) {
  const result = (state.studyMistakeWrites ?? Promise.resolve()).then(
    async () => {
      const rows = await listMistakes(book);
      const value = fn(rows);
      const dest = file(book),
        temp = dest + "." + randomUUID() + ".tmp";
      try {
        await mkdir(directory(), { recursive: true, mode: 0o700 });
        await writeFile(temp, JSON.stringify(rows), {
          flag: "wx",
          mode: 0o600,
        });
        await rename(temp, dest);
      } catch {
        await unlink(temp).catch(() => {});
        throw new Failure("未能保存错题，请检查磁盘空间和目录权限。", 500);
      }
      return value;
    },
  );
  state.studyMistakeWrites = result.then(
    () => {},
    () => {},
  );
  return result;
}
export function requiredMistake(rows: Mistake[], id: string) {
  const row = rows.find((item) => item.id === id);
  if (!row) throw new Failure("该错题已移除或不属于当前教材", 404);
  return row;
}
export function addMistake(input: MistakeDraft) {
  const data = normalizeMode(Draft.parse(input));
  return edit(data.bookId, (rows) => {
    // 同一教材、同一题干只保留一条。收到完整答案时允许升级已保存的提示。
    const old = rows.find(
      (row) => row.questionSummary === data.questionSummary,
    );
    if (old) {
      if (old.mode !== "full" && data.mode === "full") Object.assign(old, data);
      return old;
    }
    const row = {
      ...data,
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      mastered: false,
    };
    rows.unshift(row);
    return row;
  });
}
export function markMistake(book: string, id: string, mastered?: boolean) {
  return edit(book, (rows) => {
    const row = requiredMistake(rows, id);
    row.mastered = mastered ?? !row.mastered;
    return row;
  });
}
export function deleteMistake(book: string, id: string) {
  return edit(book, (rows) => {
    const row = requiredMistake(rows, id);
    rows.splice(rows.indexOf(row), 1);
    return { id };
  });
}
// 模型请求期间不阻塞书架写入，返回后重新查找，避免意外恢复已删除的题或覆盖新状态。
export function saveExplanation(
  book: string,
  id: string,
  solutionContent: string,
  missingKnowledge: Mistake["missingKnowledge"],
) {
  return edit(book, (rows) => {
    const row = requiredMistake(rows, id);
    if (row.mode !== "full") {
      Object.assign(
        row,
        Draft.parse({
          bookId: book,
          questionSummary: row.questionSummary,
          matchedSections: row.matchedSections,
          solutionContent,
          missingKnowledge,
          mode: "full",
        }),
      );
    }
    return row;
  });
}
