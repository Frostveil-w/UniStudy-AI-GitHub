import type { Book, Answer, Mode } from "./schema";
// 首页演示使用随项目提供的原创 PDF。前两页为封面和目录。
export const sample: Book = {
  id: "sample",
  title: "高等数学（上）",
  url: "/calculus.pdf",
  count: 160,
  offset: 2,
  empty: false,
  sections: [
    { name: "第一章　函数与极限", page: 3 },
    { name: "第二章　导数与微分", page: 73 },
    { name: "第三章　微分中值定理与导数的应用", page: 143 },
    { name: "拉格朗日中值定理", page: 144 },
    { name: "应用举例 · 对数不等式", page: 146 },
  ],
};
export const example =
  "如何用拉格朗日中值定理证明下面的不等式？\n$$\\frac{x}{1+x} < \\ln(1+x) < x,\\quad x>0$$";
// 演示与在线请求采用相同的物理页标识和返回字段。
export function sampleSolution(
  mode: Mode,
  offset = 2,
): import("./study").HomeworkResult {
  const a = illustration(mode),
    ref = a.matched_chapters[0];
  return {
    demo: true,
    sources: [],
    matched_sections:
      offset < 144
        ? [
            {
              chapter_title: ref.chapter,
              book_page: 144 - offset,
              pdf_page: 144,
              quote_summary: ref.summary,
            },
          ]
        : [],
    missing_knowledge: [
      {
        concept_name: "正数取倒数",
        formula_latex: "",
        explanation: a.knowledge_gaps[0],
      },
    ],
    solution_content: a.analysis.replace(/^(\d+\. )([^｜]+)｜/gm, "$1**$2**　"),
  };
}
export function illustration(mode: Mode): Answer {
  return {
    matched_chapters: [
      {
        page_number: 142,
        chapter: "第三章 · 拉格朗日中值定理",
        summary:
          "连续且在区间内部可导的函数，其平均变化率等于某个内点处的导数。",
      },
    ],
    knowledge_gaps: ["正数取倒数时，不等号的方向会改变。"],
    analysis:
      mode === "hint"
        ? "关键是把对数写成函数在两个端点处的差。试着分三步来想。\n1. 构造函数｜取 $f(t)=\\ln(1+t)$，为什么可以选区间 $[0,x]$？\n2. 应用中值定理｜检查连续、可导条件。能否用某个 $\\xi\\in(0,x)$ 处的导数，表示 $f(x)-f(0)$？\n3. 放缩估计｜已知 $0<\\xi<x$，那么 $\\frac{1}{1+\\xi}$ 的取值范围是什么？"
        : "1. 检查条件｜设 $f(t)=\\ln(1+t)$，它在 $[0,x]$ 上连续，在 $(0,x)$ 内可导。\n2. 使用定理｜存在 $\\xi\\in(0,x)$ 使得 $\\ln(1+x)=x f\\prime(\\xi)=\\frac{x}{1+\\xi}$。\n3. 比较大小｜由 $1<1+\\xi<1+x$，取倒数再乘以正数 $x$，得到\n$$\\frac{x}{1+x}<\\ln(1+x)<x.$$",
  };
}
