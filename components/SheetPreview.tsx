"use client";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Printer, Undo2, RotateCcw, X } from "lucide-react";
import type { CheatSheet } from "@/lib/outline";
import type { Book } from "@/lib/schema";
import { pageLabel } from "@/lib/study";
import { mechanicsAndHeat } from "@/lib/review-plan";
import { downloadSheet } from "./sheet-pdf";
import Markdown from "./Markdown";
import { Modal, MathText } from "./Common";

type Props = {
  book: Book;
  sheet: CheatSheet;
  small: boolean;
  resize: (value: boolean) => void;
  removed: number[];
  remove: (ids: number[]) => void;
  close: () => void;
};
type Problem = "waiting" | "height" | "width" | "math" | "empty" | "ready";
const messages: Record<Problem, string> = {
  waiting: "正在检查排版…",
  ready: "A4 · 1 页",
  empty: "已移除全部考点，请恢复条目。",
  height: "内容超出一页，请调小字号或删减条目。",
  width: "有公式超出栏宽，请调小字号或移除标记条目。",
  math: "有公式无法正确显示，请移除标记条目或重新生成。",
};
// 书名取自当前教材。去掉文件扩展名、重复下载编号及末尾域名，保留作者和版本。
function sheetMeta(book: Book) {
  const clean = book.title
    .replace(/\.pdf$/i, "")
    .replace(/\s*[（(]\d+[)）]$/, "")
    .replace(/\s*\([^()]*\.[a-z]{2,}[^()]*\)$/i, "")
    .trim();
  const subject = clean.split(/[（(·：:《\s]/)[0];
  return {
    subject: subject.length <= 10 ? subject : "",
    title: clean,
    physics: mechanicsAndHeat(book),
  };
}
function chapterLabel(chapter: string) {
  const m = chapter.match(
    /^(?:第([一二三四五六七八九十百零\d]+)章|chapter\s+(\d+))[\s:：.、-]*(.+)$/i,
  );
  return m ? (
    <>
      <i>{(m[1] || m[2]).padStart(/^\d$/.test(m[1] || m[2]) ? 2 : 1, "0")}</i>
      {m[3]}
    </>
  ) : (
    chapter
  );
}
// 根据真实公式高度确定断点，整条移动，保证标题和正文不跨栏。
function splitRows(rows: HTMLElement[]) {
  const heights = rows.map((row) => row.offsetHeight);
  let delta = heights.reduce((sum, h) => sum + h, 0),
    best = Math.abs(delta),
    split = rows.length;
  for (let i = 0; i < rows.length; i++) {
    delta -= heights[i] * 2;
    const cost = Math.abs(delta) + (rows[i + 1]?.querySelector("h3") ? 0 : 36);
    if (cost < best) {
      best = cost;
      split = i + 1;
    }
  }
  return split;
}
// 纸张尺寸始终按毫米排版，手机端仅缩放预览视图，保证换行和打印时一致。
export default function SheetPreview({
  book,
  sheet,
  small,
  resize,
  removed,
  remove,
  close,
}: Props) {
  const paper = useRef<HTMLDivElement>(null),
    stage = useRef<HTMLDivElement>(null);
  const [problem, report] = useState<Problem>("waiting");
  const [scale, setScale] = useState(1),
    [height, setHeight] = useState(0);
  const [printError, warn] = useState("");
  const [downloading, setDownloading] = useState(false);
  const meta = sheetMeta(book);
  async function savePdf() {
    if (problem !== "ready" || downloading || !paper.current) return;
    setDownloading(true);
    warn("");
    try {
      await downloadSheet(paper.current, meta.title);
    } catch {
      warn("当前浏览器无法直接下载，请用打印另存为 PDF。");
    } finally {
      setDownloading(false);
    }
  }
  const [split, divide] = useState(Math.ceil(sheet.items.length / 2));
  const items = sheet.items.filter((item) => !removed.includes(item.id));
  useLayoutEffect(() => {
    const page = paper.current!,
      frame = stage.current!;
    let active = true;
    // 输出副本只含纸面。原生对话框和双栏工作台的 fixed / overflow 样式不会参与分页。
    const output = document.createElement("div");
    output.className = "sheet-output";
    output.setAttribute("aria-hidden", "true");
    document.body.append(output);
    const fit = () => {
      if (!active || !page.offsetWidth) return;
      setScale(
        Math.min(1, Math.max(0.1, (frame.clientWidth - 24) / page.offsetWidth)),
      );
    };
    function measure() {
      // 打印或后台标签隐藏预览时，零宽测量不能覆盖已排好的双栏副本。
      if (!active || !page.offsetWidth) return;
      fit();
      let issue: Problem = items.length ? "ready" : "empty";
      for (const row of page.querySelectorAll<HTMLElement>(".sheet-row")) {
        row.removeAttribute("data-issue");
        // 长数学表达式独立适配栏宽，仍过宽时阻止静默裁切。
        for (const math of row.querySelectorAll<HTMLElement>(".katex")) {
          math.style.fontSize = "";
          const limit =
            math.closest<HTMLElement>(".markdown,.sheet-name")?.clientWidth ||
            row.clientWidth;
          if (math.scrollWidth > limit - 2)
            math.style.fontSize =
              Math.max(
                0.8,
                ((parseFloat(getComputedStyle(math).fontSize) /
                  parseFloat(getComputedStyle(math.parentElement!).fontSize)) *
                  (limit - 4)) /
                  math.scrollWidth,
              ) + "em";
        }
        if (row.querySelector(".katex-error")) {
          issue = "math";
          row.dataset.issue = "公式有误";
        } else if (
          Array.from(
            row.querySelectorAll<HTMLElement>(
              ".markdown,.sheet-name,.katex-display,h3",
            ),
          ).some((el) => el.scrollWidth > el.clientWidth + 1)
        ) {
          issue = "width";
          row.dataset.issue = "超出栏宽";
        }
      }
      const next = splitRows(
        Array.from(page.querySelectorAll<HTMLElement>(".sheet-row")),
      );
      if (next !== split) {
        divide(next);
        return;
      }
      const paperHeight = page.offsetHeight;
      setHeight(paperHeight);
      if (issue === "ready" && paperHeight > (page.offsetWidth * 296) / 210 + 2)
        issue = "height";
      report(issue);
      // 使用已经完成 KaTeX 渲染与字体测量的 DOM，保留字形与公式缩放。移除全部操作控件。
      const copy = page.cloneNode(true) as HTMLElement;
      copy.querySelectorAll("button").forEach((el) => el.remove());
      output.replaceChildren(copy);
      document.body.classList.add("previewing-sheet");
    }
    report("waiting");
    fit();
    const observer = new ResizeObserver(() => {
      fit();
      if (!output.firstChild && document.fonts.status === "loaded") measure();
    });
    observer.observe(frame);
    void document.fonts.ready.then(measure);
    document.fonts.addEventListener("loadingdone", measure);
    return () => {
      active = false;
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", measure);
      output.remove();
      document.body.classList.remove("previewing-sheet");
    };
  }, [sheet, small, removed, book.title, book.offset, split]);
  // 仅在用户明确选择精简时，用独立纸面试排。从低优先级开始删减，高频项始终保留。
  function trimToPage() {
    const page = paper.current!;
    const trial = page.cloneNode(true) as HTMLElement;
    trial.setAttribute("aria-hidden", "true");
    trial.classList.add("sheet-small");
    trial.style.cssText =
      "position:absolute;visibility:hidden;pointer-events:none;left:0;top:0";
    page.parentElement!.append(trial);
    const omitted: number[] = [];
    try {
      const entries = Array.from(
        trial.querySelectorAll<HTMLElement>(".sheet-row"),
      );
      const limit = (trial.offsetWidth * 296) / 210 + 2;
      const order = ["了解即可", "未标注", "重点掌握"];
      const candidates = items
        .map((item, i) => ({
          item,
          row: entries[i],
          priority: order.indexOf(item.importance),
        }))
        .reverse()
        .filter((x) => x.priority >= 0)
        .sort((a, b) => a.priority - b.priority);
      const columns = trial.querySelectorAll<HTMLElement>(".sheet-col");
      for (const { item, row } of candidates) {
        const current = entries.filter((entry) => trial.contains(entry));
        const cut = splitRows(current);
        columns[0].replaceChildren(...current.slice(0, cut));
        columns[1].replaceChildren(...current.slice(cut));
        if (trial.offsetHeight <= limit || omitted.length >= items.length - 1)
          break;
        const heading = row.querySelector("h3"),
          next = current[current.indexOf(row) + 1];
        if (heading && next && !next.querySelector("h3")) next.prepend(heading);
        row.remove();
        omitted.push(item.id);
      }
    } finally {
      trial.remove();
    }
    resize(true);
    if (omitted.length) remove([...removed, ...omitted]);
  }
  function print() {
    if (problem !== "ready") return;
    try {
      warn("");
      window.print();
    } catch {
      warn("此浏览器无法打印，请在电脑浏览器中打开。");
    }
  }
  return createPortal(
    <Modal title="考前 A4 速查表" className="sheet-dialog" close={close}>
      <div className="sheet-controls">
        <div className="sheet-options" role="group" aria-label="打印字号">
          <span>字号</span>
          <button aria-pressed={small} onClick={() => resize(true)}>
            小
          </button>
          <button aria-pressed={!small} onClick={() => resize(false)}>
            中
          </button>
        </div>
        <button
          className="try"
          disabled={!removed.length}
          onClick={() => remove(removed.slice(0, -1))}
        >
          <Undo2 />
          撤销
        </button>
        <button
          className="try"
          disabled={!removed.length}
          onClick={() => remove([])}
        >
          <RotateCcw />
          全部恢复
        </button>
        <button
          className="try print-action"
          disabled={problem !== "ready"}
          onClick={print}
        >
          <Printer />
          打印 / 另存为 PDF
        </button>
        <button
          className="primary"
          disabled={problem !== "ready" || downloading}
          onClick={() => void savePdf()}
        >
          <Download />
          {downloading ? "正在导出…" : "下载 PDF"}
        </button>
      </div>
      <div className="sheet-info" role="status">
        <span className={problem === "ready" ? "" : "sheet-warning"}>
          {messages[problem]}
        </span>
        <span>
          已选 {items.length} / {sheet.items.length} 项
        </span>
        <span>
          {sheet.demo
            ? "离线整理"
            : sheet.restored
              ? sheet.restored + " 项沿用考点原文"
              : "AI 整理"}
        </span>
        <span>点 × 删减，原复习地图不变</span>
        {problem === "height" &&
          items.length > 1 &&
          items.some((it) => it.importance !== "高频核心") && (
            <button
              className="try"
              onClick={trimToPage}
              title="切换小号字，从低优先级起删减，可全部恢复"
            >
              精简至一页，保留高频
            </button>
          )}
        {printError && <span className="sheet-warning">{printError}</span>}
      </div>
      <div className="sheet-stage" ref={stage}>
        <div
          className="sheet-frame"
          style={{
            width: "calc(210mm * " + scale + ")",
            height: height ? height * scale : "auto",
          }}
        >
          <div
            style={{
              transform: "scale(" + scale + ")",
              transformOrigin: "top left",
              width: "210mm",
            }}
          >
            <div
              className={
                "study-paper" +
                (small ? " sheet-small" : "") +
                (items.length > 16 ? " sheet-dense" : "")
              }
              ref={paper}
            >
              <div className="sheet-heading">
                <div>
                  <span>
                    <b>UniStudy</b> AI　│　期末复习
                  </span>
                  <h1>
                    {meta.subject} <em>考前速查表</em>
                  </h1>
                </div>
                <strong>
                  {meta.title}
                  <small>
                    标注为教材印刷页码　 /　 PDF 页码 = 印刷页码{" "}
                    {book.offset < 0 ? "−" : "+"} {Math.abs(book.offset)}
                  </small>
                </strong>
              </div>
              <div className="sheet-columns">
                {[0, 1].map((col) => (
                  <div className="sheet-col" key={col}>
                    {items.map(
                      (item, i) =>
                        (i < split ? 0 : 1) === col && (
                          <div
                            className="sheet-row"
                            key={item.id}
                            data-heat={
                              meta.physics &&
                              /热学|热力学|温度|气体动理论|熵/.test(
                                item.chapter,
                              )
                            }
                          >
                            {items[i - 1]?.chapter !== item.chapter && (
                              <h3>{chapterLabel(item.chapter)}</h3>
                            )}
                            <div className="sheet-topic">
                              <div className="sheet-name">
                                <MathText text={item.title} />
                              </div>
                              {item.importance === "高频核心" && <b>高频</b>}
                              {item.pdf_page && (
                                <span>
                                  {pageLabel(item.pdf_page, book.offset)}
                                </span>
                              )}
                              <button
                                type="button"
                                title={"移除 " + item.title}
                                aria-label={"移除 " + item.title}
                                onClick={() => remove([...removed, item.id])}
                              >
                                <X />
                              </button>
                            </div>
                            <Markdown text={item.content} />
                          </div>
                        ),
                    )}
                  </div>
                ))}
              </div>
              <div className="sheet-bottom">
                {meta.physics ? (
                  <>
                    <b>常用量</b>
                    {[
                      "$g\\approx 9.80\\,\\mathrm{m/s^2}$",
                      "$c\\approx 3.00\\times10^8\\,\\mathrm{m/s}$",
                      "$R\\approx8.31\\,\\mathrm{J/(mol\\cdot K)}$",
                      "$k\\approx1.38\\times10^{-23}\\,\\mathrm{J/K}$",
                    ].map((text) => (
                      <MathText key={text} text={text} />
                    ))}
                  </>
                ) : (
                  <>
                    <span>UniStudy AI</span>
                    <span>
                      {items.length} 项考点　·　
                      {
                        items.filter((it) => it.importance === "高频核心")
                          .length
                      }{" "}
                      项高频
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </Modal>,
    document.body,
  );
}
