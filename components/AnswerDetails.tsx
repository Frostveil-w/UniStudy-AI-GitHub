import { ArrowUpRight, BookOpen, ChevronDown, Lightbulb } from "lucide-react";
import { pageLabel, type HomeworkResult } from "@/lib/study";
import { MathText } from "./Common";

// 题解与错题自测共用引用和公式渲染。显示印刷页时始终使用当前的偏移。
export function References({
  sections,
  offset,
  locate,
}: {
  sections: HomeworkResult["matched_sections"];
  offset: number;
  locate: (n: number) => void;
}) {
  return (
    <>
      {sections.length > 0 && (
        <div className="refs">
          {sections.map((x) => (
            <div className="ref" key={x.pdf_page}>
              <button className="jump" onClick={() => locate(x.pdf_page)}>
                <BookOpen />
                {offset === 0 || x.pdf_page <= offset
                  ? "PDF 第 " + x.pdf_page + " 页"
                  : "课本 " + pageLabel(x.pdf_page, offset)}
                <i />
                {x.chapter_title}
                <ArrowUpRight />
              </button>
              <details>
                <summary title="展开原文摘要">
                  <ChevronDown />
                  <span className="sr-only">展开原文摘要</span>
                </summary>
                <div>
                  <MathText text={x.quote_summary} />
                </div>
              </details>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
export function Knowledge({
  items,
}: {
  items: HomeworkResult["missing_knowledge"];
}) {
  return (
    <>
      {items.length > 0 && (
        <div className="gaps">
          <Lightbulb />
          <div>
            <b>知识补充</b>　
            {items.map((x, i) => (
              <span key={i}>
                {!x.explanation.startsWith(x.concept_name) && (
                  <b>{x.concept_name}　</b>
                )}
                <MathText text={x.explanation} />
                {x.formula_latex && (
                  <MathText
                    text={"$" + x.formula_latex.replace(/^\$+|\$+$/g, "") + "$"}
                  />
                )}
                <br />
              </span>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
