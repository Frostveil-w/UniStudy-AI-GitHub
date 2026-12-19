import { pdfPages } from "./limits";
import { z } from "zod";
// 结构化输出与运行时校验共用同一份契约。页码统一表示印刷页。
export const Answer = z.strictObject({
  matched_chapters: z
    .array(
      z.strictObject({
        chapter: z.string().min(1),
        page_number: z.int().positive().max(10000),
        summary: z.string().min(1),
      }),
    )
    .max(5),
  knowledge_gaps: z.array(z.string().min(1)).max(6),
  analysis: z.string().min(1),
});
export type Answer = z.infer<typeof Answer>;
export const Match = z.strictObject({
  title: z.string().min(1),
  author: z.string(),
  isbn: z.string(),
  publisher: z.string(),
  edition: z.string(),
  reason: z.string(),
});
export type Match = z.infer<typeof Match> & {
  cover: string;
  sources: Source[];
  demo: boolean;
};
export interface Source {
  title: string;
  url: string;
}
export const Course = z.strictObject({
  school: z.string().trim().min(1).max(100),
  major: z.string().trim().min(1).max(100),
  course: z.string().trim().min(1).max(100),
  teacher: z.string().max(60).default(""),
  feature: z.string().max(250).default(""),
  direct: z.string().max(160).default(""),
  rejected: z.string().max(300).default(""),
});
export const Keywords = z.strictObject({ keywords: z.string() });
export const RequestData = z.strictObject({
  book: z.string().max(64),
  mode: z.enum(["hint", "full"]),
  question: z.string().trim().max(4000),
  offset: z
    .int()
    .min(-7999)
    .max(pdfPages - 1)
    .optional(),
  web: z.boolean().default(false),
  context: z.string().max(1400).default(""),
});
export type Mode = "hint" | "full";
export type ScanStatus = {
  phase: "running" | "done" | "unavailable" | "failed";
  done: number;
  total: number;
  failed: number;
  suggested?: number;
};
// 书架只向客户端返回展示信息，文件路径和内容摘要留在服务端。
export type ShelfItem = {
  page?: number;
  id: string;
  title: string;
  count: number;
  offset: number;
};
export type ShelfState = { items: ShelfItem[]; book?: Book; warning?: string };
export type Book = {
  page?: number;
  saved?: boolean;
  scan?: ScanStatus;
  textPages?: number;
  id: string;
  title: string;
  offset: number;
  count: number;
  url: string;
  sections: { name: string; page: number }[];
  empty: boolean;
};
// 路由额外返回来源与演示标识，单独校验完整响应。
export const Result = Answer.extend({
  sources: z.array(z.strictObject({ url: z.string(), title: z.string() })),
  demo: z.boolean(),
});
export type Result = z.infer<typeof Result>;
// 移除顶层草案标识，兼容两家接口的 JSON Schema 子集。
export function schemaFor(model: z.ZodType) {
  const { $schema, ...schema } = z.toJSONSchema(model, { target: "draft-7" });
  return schema;
}
export const answerSchema = schemaFor(Result);

// 公式助手的返回契约。没有独立符号的段落允许空表，禁止缺字段或空解释。
const explanationText = z.string().trim().min(1);
export const Explanation = z.strictObject({
  plain_translation: explanationText.max(3000),
  symbol_breakdown: z
    .array(
      z.strictObject({
        symbol: explanationText.max(240),
        meaning: explanationText.max(800),
        unit_or_domain: explanationText.max(240),
      }),
    )
    .max(48),
  intuition_tip: explanationText.max(600),
});
export type Explanation = z.infer<typeof Explanation>;
