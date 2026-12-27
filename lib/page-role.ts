import type { Index } from "./retrieval";
import { isPracticeHeading } from "./topic-evidence";

export type PageRole = "正文" | "提要" | "习题" | "非正文" | "拓展";

// OCR 常把页码、章名和页眉分成几行。仅将独立标题当作结构标记，避免误判“参见习题 2.3”。
export function pageRoles(index: Index) {
  const pages = index.rows.map((row) => {
    const source = row.text
      .normalize("NFKC")
      .split(/\r?\n/)
      .filter((line) => /[^ \t\u200b]/.test(line));
    const lines = source.map((line) => line.replace(/[ \t\u200b]/g, ""));
    const head = lines.slice(0, 8).join("").slice(0, 100);
    // 正文下方的“思考与练习”仅是页内栏目。只检查页首短行和章标题。
    const headers: string[] = [];
    let used = 0;
    for (const line of lines.slice(0, 8)) {
      if (used > 42) break;
      headers.push(line);
      used += line.length;
    }
    const labels = [row.chapter.replace(/\s/g, ""), ...headers].map((l) =>
      l.replace(/^(?:第[一二三四五六七八九十百零\d]+[章节])[:、]?/, ""),
    );
    const skip =
      row.page_number <= 0 ||
      !lines.length ||
      labels.some((l) =>
        /^(?:\d{1,4})?(?:目录|索引|部分习题答案|习题答案|参考文献|contents|index)(?:\d+|$)/i.test(
          l,
        ),
      ) ||
      (row.text.match(/[.·…]{4,}/g)?.length ?? 0) >= 4;
    const review = labels.some((l) =>
      /^(?:\d{1,4})?(?:本章|章末|内容|本节)?(?:提要|小结|总结|要点归纳|知识总结|知识回顾|复习要点|summary)(?:[:：]|\d+|$)/i.test(
        l,
      ),
    );
    // 随堂练习在讲解之后出现时，由 pageBody 只截掉练习部分。
    const practice = headers.findIndex((_, i) => isPracticeHeading(source[i]));
    const practicePage = practice >= 0 && headers.slice(0, practice).every(
      (line) => /^\d+$/.test(line) || /^第.{1,8}[章节]/.test(line),
    );
    const exercise = practicePage || labels.some((l) =>
      /^(?:\d{1,4})?(?:本章|章末|课后|复习)?(?:习题|思考题|练习题?|复习题|复习思考题|自测题|思考与练习|exercises?)(?:[:：]|\d|$)/i.test(
        l.replaceAll("題", "题"),
      ),
    );
    const reading =
      /^(?:今日.{0,6}趣闻|课外阅读|拓展阅读|延伸阅读|选读材料)/.test(
        row.chapter,
      );
    const questions = (row.text.match(/[?？]/g) ?? []).length;
    // 统计独立条目，不把小节号 3.2、公式编号或小数算作列表。
    const items = lines.filter((l) =>
      /^\d{1,2}[.,·、:]\p{Script=Han}/u.test(l),
    ).length;
    const section = /§?\d{1,2}[.,]\d{1,2}\p{Script=Han}/u.test(head);
    return { row, skip, review, reading, exercise, questions, items, section };
  });
  const result = new Map<number, PageRole>();
  for (const [i, p] of pages.entries()) {
    const prev = pages[i - 1],
      next = pages[i + 1];
    const before =
      prev?.row.chapter === p.row.chapter &&
      prev.row.pageNumber + 1 === p.row.pageNumber
        ? result.get(prev.row.pageNumber)
        : undefined;
    const closing =
      next?.row.chapter === p.row.chapter &&
      (next.exercise || next.review || next.questions >= 5);
    let role: PageRole = "正文";
    if (p.skip) role = "非正文";
    else if (p.exercise || p.questions >= 5) role = "习题";
    else if (
      p.review ||
      (p.items >= 2 && closing) ||
      (p.items > 0 && next?.review && next.row.chapter === p.row.chapter)
    )
      role = "提要";
    // 无页眉的续页仍需结构证据；新章或新节不能继承上一页的类型。
    else if (
      before === "习题" &&
      (p.questions >= 2 ||
        (closing && (!p.section || next.exercise)) ||
        (p.section && /[·•]\s*\d+\.\d+/.test(p.row.text)))
    )
      role = "习题";
    else if (before === "提要" && !p.section && (p.items > 0 || closing))
      role = "提要";
    else if (p.reading) role = "拓展";
    result.set(p.row.pageNumber, role);
  }
  return result;
}
