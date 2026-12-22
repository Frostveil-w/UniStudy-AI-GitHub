import { z } from "zod";
import { HomeworkResult, ReviewMap } from "./study";

// 仅恢复同一标签页和教材的学习状态。校验本地数据，不持久化原图、附件或模型密钥。
const Mode = z.enum(["hint", "full"]);
const Turn = z.object({
  q: z.string(),
  mode: Mode,
  revision: z.string().optional(),
  result: HomeworkResult,
});
export const ChatSession = z.object({
  panel: z.enum(["chat", "exam", "mistakes"]),
  mode: Mode,
  turns: z.array(Turn),
  past: z.array(z.array(Turn)).max(10),
});
export const ExamSession = z
  .object({
    text: z.string().max(16000),
    result: ReviewMap.optional(),
    editing: z.boolean(),
    checked: z.array(z.int().nonnegative()).max(60),
    localPlan: z.boolean(),
  })
  .refine(
    ({ result, checked }) =>
      checked.every((n) => n < (result?.topics.length ?? 0)) &&
      new Set(checked).size === checked.length,
  );

export function readSession<T>(
  key: string,
  schema: z.ZodType<T>,
): T | undefined {
  try {
    const raw = sessionStorage.getItem(key);
    if (raw) return schema.parse(JSON.parse(raw));
  } catch {
    // 禁用存储、损坏的 JSON 或版本不匹配都不阻塞工作台。
  }
}

export function writeSession<T>(key: string, schema: z.ZodType<T>, data: T) {
  try {
    // 用 schema 白名单剔除题图及跨设备传来的额外字段。
    sessionStorage.setItem(key, JSON.stringify(schema.parse(data)));
    return true;
  } catch {
    return false;
  }
}
