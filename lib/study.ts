import { pdfPages } from "./limits";
import type { CatalogEntry, PortalLink } from "./catalog";
import { z } from "zod";
import { schemaFor } from "./schema";
// 外部路由与模型共同使用这些契约。两种页码都从 1 开始。
export const Textbook = z.strictObject({
  title: z.string().min(1),
  author: z.string(),
  publisher: z.string(),
  edition: z.string(),
  isbn: z.string(),
  reason: z.string(),
});
export const PageNumber = z.int().min(1).max(10000);
export const Offset = z
  .int()
  .min(-7999)
  .max(pdfPages - 1);
export const Homework = z.strictObject({
  matched_sections: z
    .array(
      z.strictObject({
        chapter_title: z.string().min(1),
        book_page: PageNumber,
        pdf_page: PageNumber,
        quote_summary: z.string().min(1),
      }),
    )
    .max(5),
  missing_knowledge: z
    .array(
      z.strictObject({
        concept_name: z.string().min(1),
        formula_latex: z.string(),
        explanation: z.string().min(1),
      }),
    )
    .max(6),
  solution_content: z.string().min(1),
});
export const HomeworkResult = Homework.extend({
  // 检索可能发生在任何模型下。仅返回原文位置时，不能按用户请求的模式认定为答案。
  retrievalOnly: z.literal(true).optional(),
  // 识图结果随解析一同复用，收藏题图时无需保存原图或再次识别。
  recognized_question: z.string().optional(),
  sources: z.array(z.strictObject({ url: z.string(), title: z.string() })),
  demo: z.boolean(),
});
export type HomeworkResult = z.infer<typeof HomeworkResult>;
export const homeworkSchema = schemaFor(HomeworkResult);
export const Importance = z.enum([
  "高频核心",
  "重点掌握",
  "了解即可",
  "未标注",
]);
export const ReviewPoint = z.strictObject({
  topic_name: z.string().min(1),
  importance: Importance,
  book_page: PageNumber.nullable(),
  pdf_page: PageNumber.nullable(),
  core_summary: z.string().min(1),
  external_tips: z.string(),
  // 老地图没有覆盖标记，刷新时仍能从原会话恢复。
  coverage: z.enum(["full", "partial", "unverified"]).optional(),
  adjacent_pdf_page: PageNumber.optional(),
});
export const ReviewMap = z.strictObject({
  topics: z.array(ReviewPoint).min(1).max(60),
  demo: z.boolean(),
  batches: z.int().nonnegative(),
  // 只传递处理状态，不传模型原文或错误载荷。
  notice: z.string().max(500).optional(),
});
export type ReviewMap = z.infer<typeof ReviewMap>;
export type Candidate = {
  id: string;
  title: string;
  domain: string;
  url: string;
  source: string;
};
export type Discovery = {
  candidates: Candidate[];
  records: CatalogEntry[];
  portals: PortalLink[];
  warnings: string[];
};
// 已有引用随校准即时更新。前言没有正数印刷页码时显示物理页。
export function pageLabel(pdf: number, offset: number) {
  return pdf > offset ? "P." + (pdf - offset) : "PDF " + pdf;
}

// 页码标识始终从物理页换算，前言和未校准的教材只显示 PDF 页。
export function locationText(pdf: number, offset: number) {
  const physical = "PDF 第 " + pdf + " 页";
  return offset && pdf > offset
    ? "课本第 " + (pdf - offset) + " 页（" + physical + "）"
    : physical;
}

// 兼容已保存的检索结果。仅重算系统生成的定位句，保留普通题解、原文及扫描提示。
export function calibratedAnswer(
  text: string,
  sections: HomeworkResult["matched_sections"],
  offset: number,
) {
  const pdf = sections[0]?.pdf_page;
  if (!pdf) return text;
  return text.replace(
    /^在 \*\*(?:课本第 \d+ 页（PDF 第 (\d+) 页）|PDF 第 (\d+) 页)\*\*(?= 找到了匹配内容。点击下方页码对照原文。)/,
    (match, a, b) =>
      Number(a ?? b) === pdf
        ? "在 **" + locationText(pdf, offset) + "**"
        : match,
  );
}
