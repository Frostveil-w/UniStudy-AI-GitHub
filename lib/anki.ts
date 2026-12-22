import type { Mistake } from "./mistakes";
import { pageLabel } from "./study";

// Anki 使用 MathJax 定界符。保留多行内容，双引号、逗号和换行遵循 CSV 转义规则。
function cell(text: string) {
  const content = text.replace(
    /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g,
    (_, block, inline) =>
      block !== undefined ? "\\[" + block + "\\]" : "\\(" + inline + "\\)",
  );
  // 避免用表格软件预览时把用户输入当作公式求值。
  const safe = /^\s*[=+\-@]/.test(content) ? "'" + content : content;
  return '"' + safe.replace(/"/g, '""') + '"';
}
export function ankiCsv(rows: Mistake[], offset: number) {
  // 没有解答的检索记录仍留在错题本，不能把引导配置模型的文案当作卡片背面。
  const data = rows
    .filter((row) => row.mode !== "lookup")
    .map((row) => {
      const clues = [
        ...row.matchedSections.map(
          (x) => x.chapter_title + " · " + pageLabel(x.pdf_page, offset),
        ),
        ...row.missingKnowledge.map((x) => x.concept_name),
      ];
      const front = [
        row.questionSummary,
        clues.length ? "考点提示　" + [...new Set(clues)].join("、") : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      const back = [
        ...row.missingKnowledge.map((x) =>
          [
            x.concept_name,
            x.formula_latex
              ? "$" + x.formula_latex.replace(/^\$+|\$+$/g, "") + "$"
              : "",
            x.explanation,
          ]
            .filter(Boolean)
            .join("　"),
        ),
        row.mode === "hint"
          ? "引导提示\n" + row.solutionContent
          : row.solutionContent,
      ].join("\n\n");
      return cell(front) + "," + cell(back);
    });
  return "\uFEFFFront,Back\r\n" + data.join("\r\n") + "\r\n";
}
