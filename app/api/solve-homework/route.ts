import { room, shareAnswer } from "@/lib/lan-state";
import type { z } from "zod";
import { requestBook } from "@/lib/library";
import { asksLocation, locate, locationAnswer } from "@/lib/locator";
import { api, Failure } from "@/lib/http";
import { connectionFor, searchFor } from "@/lib/session";
import { textOnly } from "@/lib/providers";
import { readQuestion, research, structured } from "@/lib/ai";
import { evidence } from "@/lib/search";
import { calibrate, retrieve } from "@/lib/retrieval";
import { Keywords, RequestData } from "@/lib/schema";
import { Homework, HomeworkResult, homeworkSchema } from "@/lib/study";
import { solvePrompt } from "@/lib/prompts";
import { sampleSolution, example } from "@/lib/sample";
export const runtime = "nodejs";
export function GET() {
  return Response.json(homeworkSchema);
}
export async function POST(req: Request) {
  return api(req, 7 * 1024 ** 2, async () => {
    // 只同步已校验的成功结果，不让另一端再次发起模型调用。
    const linked = room();
    const form = req.headers
      .get("content-type")
      ?.includes("multipart/form-data")
      ? await req.formData()
      : null;
    const picture = form?.get("image");
    const q = RequestData.parse(
      form ? JSON.parse(String(form.get("data"))) : await req.json(),
    );

    const result = HomeworkResult.parse(await solve(req, q, picture));
    await shareAnswer(
      linked,
      req,
      q,
      picture instanceof File ? picture : undefined,
      result,
    );
    return result;
  });
}
async function solve(
  req: Request,
  q: z.infer<typeof RequestData>,
  picture: FormDataEntryValue | null | undefined,
) {
  if (!q.question && !(picture instanceof File))
    throw new Failure("请上传题图或输入题目");
  const conn = connectionFor(req),
    demo = conn.service === "demo";
  if (textOnly(conn.service, conn.model) && (picture instanceof File || q.web))
    throw new Failure("请切换到 DeepSeek Flash 或智谱 GLM 使用图片与联网。");
  if (demo && (picture instanceof File || q.web))
    throw new Failure(
      "请在 API 设置中启用模型。离线可输入关键词检索教材。",
      503,
    );
  // 先检查联网条件，避免在无法联网时已发送用户图片或消耗识别额度。
  const search = searchFor(req);
  if (
    q.web &&
    search.engine === "off" &&
    ["glm", "compatible", "ollama"].includes(conn.service)
  )
    throw new Failure("请在 API 设置中添加搜索密钥，或关闭联网搜索。");
  const book = calibrate(await requestBook(req, q.book), q.offset);
  const looking = asksLocation(q.question);
  // 索引尚未就绪时不让模型猜页码，不消耗空检索的推理额度。
  const scanning = book.scan?.phase === "running";
  const waitText =
    "正在本机识别扫描页（" +
    book.scan?.done +
    "/" +
    book.scan?.total +
    "）。识别完成后请重新提问。";
  if (looking && scanning) return locationAnswer(book, [], demo, waitText);
  if (looking && !book.rows.some((p) => p.page_number > 0 && p.text.trim()))
    return locationAnswer(
      book,
      [],
      demo,
      "当前教材没有可检索的正文。请重新上传原文件以启动本机 OCR，或使用带文字层的 PDF，并核对页码偏移。",
    );
  const photo =
    picture instanceof File ? await readQuestion(picture, conn) : null;
  const question = [q.question, photo?.text].filter(Boolean).join("\n");
  // 图片题的文字也随跨端解析传递，保持用户原始提问不变。
  const recognized = photo
    ? { recognized_question: photo.text.trim().slice(0, 12000) }
    : {};
  const local = looking ? locate(book, question, q.context) : null;
  if (local?.hits.length)
    return { ...locationAnswer(book, local.hits, demo), ...recognized };
  if (local && !local.term && !photo)
    return locationAnswer(
      book,
      [],
      demo,
      "请告诉我公式名称、编号或算式，我会在当前教材中查找。",
    );
  if (looking && demo) return locationAnswer(book, [], demo);
  const query = [photo?.keywords, local?.term || question].join(" ");
  let pages = retrieve(book, query);
  if (
    !demo &&
    !photo &&
    (looking || !pages.length || /[=∫∑√]/.test(question))
  ) {
    const terms = await structured(
      "仅列出下列问题涉及的三个教材术语，不求解。题目数据：" + question,
      Keywords,
      undefined,
      conn,
    );
    pages = retrieve(book, terms.keywords + " " + query);
  }
  if (
    !pages.length &&
    q.context &&
    question.length <= 16 &&
    /这|上面|刚才|继续|为什么/.test(question)
  )
    pages = retrieve(book, q.context.slice(0, 220));
  if (looking && !pages.length)
    return { ...locationAnswer(book, [], demo), ...recognized };
  const candidates = pages.map((p) => ({
    chapter_title: p.chapter,
    book_page: p.page_number,
    pdf_page: p.pageNumber,
    text: p.text,
  }));
  if (demo) {
    if (q.book === "sample" && question === example)
      return sampleSolution(q.mode, book.offset);
    return {
      retrievalOnly: true,
      solution_content: pages.length
        ? "离线检索已找到相关教材片段。点击页码查看原文，配置模型后可生成个性化讲解。"
        : "没有找到相关内容。请换一个关键词，或检查 PDF 是否含文字层。",
      missing_knowledge: [],
      matched_sections: candidates.slice(0, 3).map(({ text, ...pos }) => ({
        ...pos,
        quote_summary: text.slice(0, 120),
      })),
      demo,
      sources: [],
    };
  }
  const web = q.web
    ? await (search.engine === "off"
        ? research(question, conn)
        : evidence(question, search))
    : null;
  const model = await structured(
    solvePrompt(q.mode, {
      question,
      looking,
      context: q.context,
      pages: candidates,
      web: web?.text.slice(0, 6000),
    }),
    Homework,
    undefined,
    conn,
  );
  // 服务端重新绑定物理页，纠正模型的印刷页和章节，去掉凭空生成的引用。
  const found = new Map(candidates.map((p) => [p.pdf_page, p]));
  const matched_sections = model.matched_sections.flatMap((x) => {
    const row = found.get(x.pdf_page);
    if (!row) return [];
    found.delete(x.pdf_page);
    return [
      { ...x, chapter_title: row.chapter_title, book_page: row.book_page },
    ];
  });
  return {
    ...model,
    ...recognized,
    matched_sections,
    demo,
    sources: web?.sources ?? [],
  };
}
