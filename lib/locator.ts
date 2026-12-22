import { pageRoles } from "./page-role";
import type { Index, Row } from "./retrieval";
import type { HomeworkResult } from "./study";

// 优先识别明确的页码请求。物理量“位置”和“哪里算错了”都不表示查书。
export function asksLocation(input: string) {
  const s = input.normalize("NFKC").trim();
  if (
    /详细解释|怎么用|如何使用|求解|(?:并|再|顺便|同时)(?:解释|分析|计算|证明|推导)|(?:如何|怎样|怎么)(?:推导|证明|计算)/.test(
      s,
    )
  )
    return false;
  if (
    /哪(?:一|个)?[页章节]|第?几[页章节]|页码|出处|which page|where (?:is|can).*(?:book|chapter|page)/i.test(
      s,
    )
  )
    return true;
  // 书中位置、公式出处和追问“在哪”是不同的信号，单独的“哪里”不触发查书。
  if (/算错|做错|错在|错误|哪[里儿](?:错|不对|有问题)|问题出在/.test(s))
    return false;
  if (
    /(?:课本|教材|书本?|PDF)(?:中|上|里|内)?(?:的)?(?:具体)?(?:哪|位置)|(?:查找|定位|帮我找|找一下).*(?:课本|教材|书中|公式|定理|方程|定律)|(?:公式|定理|方程|定律|式子|推论)(?:的)?位置/i.test(
      s,
    )
  )
    return true;
  if (
    /(?:运动到|到达|位于|停在|移动到|出发|物体|质点|小球|平衡位置|位置矢量)/.test(
      s,
    ) &&
    !/公式|方程|定律|定理/.test(s)
  )
    return false;
  return /在哪(?:里|儿)?(?:可以找到|能找到|有讲|有提到|讲过|出现)?[呢啊呀吗?？!！。.\s]*$/.test(
    s,
  );
}
function clean(s: string) {
  return s
    .normalize("NFKC")
    .replace(/^什么是/, "")
    .replace(
      /(?:麻烦|请问|请你|能否|帮我|给我|帮忙|查找|寻找|找一下|找出|告诉我|定位|一下|请|能不能|我想知道|给出|指出|标出|列出|提供)/g,
      "",
    )
    .replace(
      /(?:在|从|于)?(?:这本|当前|上传的|我的|这份|该)?(?:教材|课本|书本|书|文档|PDF)(?:上|中|里|内)?/gi,
      "",
    )
    .replace(
      /(?:具体|出现|哪里|哪儿|哪(?:一|个)?[页章节]|哪|第?几[页章节]|页码|出处|位于|是在|对应|所在|在|^找|哪个|什么地方|什么|有没有|可以找到|能找到|有讲|有提到|讲过)/g,
      "",
    )
    .replace(/[?？!！。，,、:：‘’“”「」《》\s]/g, "")
    .replace(
      /^(?:这(?:个|道)题用到?的|这个|上面这个|这条|上述|那个|刚才的|上面的|上一个)/,
      "",
    )
    .replace(/(?:公式|的|吗|呢|呀|啊|有|是|位置)+$/g, "")
    .replace(/^公式(?=.)/, "")
    .replace(/的/g, "");
}
// 将 LaTeX 输入、PDF 拆字、希腊字母、全半角标点映射到同一种可比较形式。
function fold(s: string) {
  return s
    .normalize("NFKC")
    .replace(/\\(?:left|right|mathrm|mathbf|displaystyle|text|quad)\b/g, "")
    .replace(
      /\\(xi|nu|pi|alpha|beta|gamma|omega|theta|lambda|mu|rho|sigma|delta|epsilon|cdot|times|prime)\b/gi,
      (_, k: string) =>
        (
          ({
            xi: "ξ",
            nu: "ν",
            pi: "π",
            alpha: "α",
            beta: "β",
            gamma: "γ",
            omega: "ω",
            theta: "θ",
            lambda: "λ",
            mu: "μ",
            rho: "ρ",
            sigma: "σ",
            delta: "δ",
            epsilon: "ε",
            cdot: "",
            times: "",
            prime: "'",
          }) as Record<string, string>
        )[k.toLowerCase()],
    )
    .replace(/[′’´]/g, "'")
    .replace(/[−‐–—]/g, "-")
    .replace(/[\s$\\{}_^·×*的\u0000]/g, "");
}
// 指代追问只从前一轮题干、引文标题及答案提取少量候选，再用教材原文核验。
function indirect(s: string) {
  return (
    !s ||
    /^(?:这个|公式|上面|这|该|它|方程|定理|刚才|那个|前面|这条|上个|式子|这个式子|结论|推论|定律|知识点)$/.test(
      s,
    )
  );
}
function priorTerms(context: string) {
  const terms = new Set<string>();
  function add(s: string) {
    const t = clean(s)
      .replace(
        /^(?:如何用|怎么用|怎样用|如何利用|利用|使用|根据|应用|解释|讲解|怎么理解|什么是|写出|用|由|据|这里用到|这里用|这是|这是用|涉及|运用|依据)+/,
        "",
      )
      .replace(/(?:怎么用|怎么推导|是什么|怎么理解|怎么证明|有何用途)$/, "");
    if (!indirect(t) && t.length >= 2 && t.length <= 120) terms.add(t);
  }
  const [first = "", ...rest] = context.split("\n");
  function concepts(line: string) {
    for (const part of line.matchAll(
      /[\p{Script=Han}A-Za-z]{1,32}?(?:中值定理|定理|公式|方程|定律|法则|不等式|恒等式|推论)/gu,
    ))
      add(part[0]);
  }
  concepts(first);
  add(first);
  for (const line of rest) {
    if (line.startsWith("教材引用：")) {
      const heading = line
        .slice(5)
        .split(/[·｜]/)
        .at(-1)!
        .replace(
          /^\s*(?:第[一二三四五六七八九十百零\d]+[章节]|\d+(?:\.\d+)+)\s*/,
          "",
        );
      if (!/^(教材正文|目录|索引)$/.test(heading)) {
        concepts(heading);
        add(heading);
      }
    }
    for (const formula of line.matchAll(/\$+([^$\n]{1,100}=[^$\n]{1,100})\$+/g))
      add(formula[1]);
    concepts(line);
    if (terms.size >= 6) break;
  }
  return [...terms].slice(0, 6);
}
export function locate(book: Index, q: string, context = "") {
  const term = clean(q);
  const roles = pageRoles(book);
  if (!indirect(term)) return matchTerm(book, term, roles);
  const candidates = priorTerms(context);
  for (const candidate of candidates) {
    const result = matchTerm(book, candidate, roles);
    if (result.hits.length) return result;
  }
  return { term: candidates[0] ?? "", hits: [] as Row[] };
}
function matchTerm(
  book: Index,
  term: string,
  roles: ReturnType<typeof pageRoles>,
) {
  const label = term.match(
    /^(?:(?:公式|式子|式|方程|编号))?\(?(\d{1,3})[.-](\d{1,3})\)?$/,
  );
  const number = label
    ? new RegExp("\\(" + label[1] + "[.,-]" + label[2] + "\\)")
    : null;
  const needle = fold(term);
  const equation = /[=<>+∑∫√^′'π]/.test(needle);
  // 同一摩尔数在不同教材里可写成 n 或 ν。只在量纲明确的气体方程中兼容 OCR 常见字形。
  const gas = /^pV=[nν]RT$/i.test(needle);
  const match = (line: string) => {
    if (number) return number.test(line);
    if (gas && /pV[=亠][nvν]RT/i.test(line)) return true;
    if (equation) return line.includes(needle);
    return line.toLowerCase().includes(needle.toLowerCase());
  };
  if (needle.length < 2 || needle.length > 200)
    return { term, hits: [] as Row[] };
  const ranked = book.rows
    .flatMap((row) => {
      if (row.page_number < 1 || !row.text) return [];
      const compact = fold(row.text);
      if (!match(compact)) return [];
      let best = -1,
        pos = 0,
        found = 0,
        at = 0;
      const lines = row.text.split("\n");
      for (const raw of lines) {
        const line = fold(raw);
        if (match(line)) {
          found++;
          const title = line.replace(
            /^(?:第[一二三四五六七八九十百\d]+[章节]|§?\d+(?:\.\d+){0,2})[、.:]?/,
            "",
          );
          const score = number
            ? line.startsWith("(") || /[=∫∑]/.test(line)
              ? 8
              : 1
            : title.toLowerCase() === needle.toLowerCase()
              ? 10
              : line.length < needle.length + 8
                ? 5
                : 2;
          if (score > best) {
            best = score;
            pos = at;
          }
        }
        at += raw.length + 1;
      }
      // 内容跨行时在原页上找到第一段，摘要围绕命中区域截取。
      if (!found) {
        let prefix = "",
          i = 0;
        for (const line of lines) {
          prefix += fold(line);
          if (match(prefix)) {
            pos = Math.max(0, i - 90);
            break;
          }
          prefix = prefix.slice(-Math.max(20, needle.length));
          i += line.length + 1;
        }
      }
      // 明确查找习题时保留原有匹配；一般知识点查询先比较页面类型，再比较原文相关度。
      const role = roles.get(row.pageNumber);
      const tier =
        role === "非正文"
          ? 3
          : /习题|思考题|复习题|提要|小结/.test(term)
            ? 0
            : role === "习题"
              ? 2
              : role === "提要" || role === "拓展"
                ? 1
                : 0;
      const score =
        Math.max(1, best) +
        Math.min(4, found) +
        (row.text.includes("=") ? 1 : 0);
      const text = row.text.slice(Math.max(0, pos - 35), pos + 145).trim();
      const heading = lines
        .map((l) => l.trim())
        .find(
          (l) =>
            /^§?\d+(?:\.\d+)+\s*[\p{L}]/u.test(l) &&
            l.length < 55 &&
            match(fold(l)),
        );
      return [
        { tier, score, row: { ...row, text, chapter: heading || row.chapter } },
      ];
    })
    .sort(
      (a, b) =>
        a.tier - b.tier ||
        b.score - a.score ||
        a.row.pageNumber - b.row.pageNumber,
    );
  const top = ranked[0]?.score ?? 0;
  return {
    term,
    hits: ranked
      .filter((r) => r.tier === ranked[0].tier && r.score >= top - 4)
      .slice(0, 3)
      .map((r) => r.row),
  };
}
export function locationAnswer(
  book: Index,
  hits: Row[],
  demo: boolean,
  notice?: string,
): HomeworkResult {
  const primary = hits[0];
  const where = primary
    ? book.offset
      ? "课本第 " +
        primary.page_number +
        " 页（PDF 第 " +
        primary.pageNumber +
        " 页）"
      : "PDF 第 " + primary.pageNumber + " 页"
    : "";
  const message = primary
    ? "在 **" +
      where +
      "** 找到了匹配内容。点击下方页码对照原文。" +
      (book.scan ? " 扫描件中的数学符号请以原图为准。" : "")
    : notice ||
      "在可检索的正文中未找到可靠匹配。可尝试公式全名、编号或书中的原词。";
  return {
    demo,
    retrievalOnly: true,
    sources: [],
    solution_content: message,
    missing_knowledge: [],
    matched_sections: hits.map((p) => ({
      chapter_title: p.chapter,
      book_page: p.page_number,
      pdf_page: p.pageNumber,
      quote_summary: p.text,
    })),
  };
}
