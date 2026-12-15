import { POST as homework } from "../solve-homework/route";
import { Result, answerSchema } from "@/lib/schema";
import type { HomeworkResult } from "@/lib/study";
// 兼容旧版客户端，复用新版识图、检索和页码核验。
export function GET() {
  return Response.json(answerSchema);
}
export async function POST(req: Request) {
  const res = await homework(req);
  if (!res.ok) return res;
  const data: HomeworkResult = await res.json();
  return Response.json(
    Result.parse({
      analysis: data.solution_content,
      matched_chapters: data.matched_sections.map((x) => ({
        chapter: x.chapter_title,
        page_number: x.book_page,
        summary: x.quote_summary,
      })),
      knowledge_gaps: data.missing_knowledge.map((x) =>
        [x.concept_name, x.formula_latex, x.explanation]
          .filter(Boolean)
          .join(" "),
      ),
      demo: data.demo,
      sources: data.sources,
    }),
    { headers: { "Cache-Control": "no-store" } },
  );
}
