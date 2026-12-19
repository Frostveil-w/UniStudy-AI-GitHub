import { api } from "@/lib/http";
import { Course } from "@/lib/schema";
import { Textbook } from "@/lib/study";
import { connectionFor, searchFor } from "@/lib/session";
import { textOnly } from "@/lib/providers";
import { research, structured } from "@/lib/ai";
import { evidence } from "@/lib/search";
import { matchPrompt } from "@/lib/prompts";
export const runtime = "nodejs";
// 优先独立搜索，失败时保留推测能力和明确的证据状态。
export async function POST(req: Request) {
  return api(req, 12000, async () => {
    const c = Course.parse(await req.json()),
      conn = connectionFor(req);
    const cover = "/cover.svg",
      engine = searchFor(req);
    if (conn.service === "demo") {
      const math = /高数|高等数学|微积分/.test(c.course);
      const first = math && !c.direct && !c.rejected;
      const input = c.direct.trim(),
        isbn = /^(?:97[89])?\d{9}[\dX]$/i.test(input.replace(/[ -]/g, ""))
          ? input
          : "";
      return {
        title:
          input ||
          (first
            ? "高等数学（上册）"
            : math
              ? "微积分"
              : c.course + " 课程教材"),
        author: first ? "同济大学数学系" : "待核对",
        publisher: first ? "高等教育出版社" : "待核对",
        edition: first ? "第七版" : "待核对",
        isbn: isbn || "待核对",
        reason:
          "离线示例，仅根据输入展示候选。确认后将按书名和作者查找公开 PDF。",
        cover,
        demo: true,
        sources: [],
      };
    }
    const query = [
      c.school,
      c.major,
      c.course,
      c.teacher,
      c.direct,
      c.feature,
      "指定教材 出版社 ISBN 课程大纲",
    ]
      .filter(Boolean)
      .join(" ");
    let result: { text: string; sources: { title: string; url: string }[] } = {
      text: "未联网核实",
      sources: [],
    };
    let note = "";
    try {
      if (engine.engine !== "off") result = await evidence(query, engine);
      else if (
        !textOnly(conn.service, conn.model) &&
        !["compatible", "glm", "ollama"].includes(conn.service)
      )
        result = await research(query, conn);
    } catch {
      note = "搜索服务不可用。";
    }
    const book = await structured(
      matchPrompt +
        JSON.stringify({ course: c, evidence: result.text.slice(0, 8500) }),
      Textbook,
      undefined,
      conn,
    );
    if (!result.sources.length)
      book.reason = note + "未联网核实书目。" + book.reason;
    return { ...book, cover, demo: false, sources: result.sources };
  });
}
