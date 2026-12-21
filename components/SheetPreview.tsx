"use client";
import { sheetLayout, topicLabel, type SheetPage } from "@/lib/sheet-layout";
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
  pageCount: number;
  setPageCount: (n: number) => void;
  small: boolean;
  resize: (value: boolean) => void;
  removed: number[];
  remove: (ids: number[]) => void;
  close: () => void;
};

type Problem = "waiting" | "height" | "width" | "math" | "empty" | "ready";
const messages: Record<Problem, string> = {
  waiting: "正在检查排版…",
  ready: "",
  empty: "已移除全部考点，请恢复条目。",
  height: "单个考点超过一整栏，请调小字号或缩短该条内容。",
  width: "有公式超出栏宽，请调小字号或检查标记条目。",
  math: "有公式无法正确显示，请检查标记条目。",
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

// 保留教材原章节号并明确标注为“章”，与从 1 开始的考点序号区分。
function chapterLabel(chapter: string) {
  const m = chapter
    .trim()
    .match(
      /^(?:第\s*([一二三四五六七八九十百零〇\d]+)\s*章|chapter\s+(\d+))\s*[:：.、-]?\s*(.*)$/i,
    );
  return m ? (
    <>
      <i>第{m[1] || m[2]}章</i>
      {m[3]}
    </>
  ) : (
    chapter
  );
}
function checkedRows(page: HTMLElement) {
  return Array.from(page.querySelectorAll<HTMLElement>(".sheet-row"));
}
// 对齐 CSS 毫米单位和预览缩放，避免多行高度四舍五入后累积误差。
function dimensions(paper: HTMLElement, rows: HTMLElement[]) {
  const ratio =
    paper.getBoundingClientRect().width /
    parseFloat(getComputedStyle(paper).width);
  const height = (element: HTMLElement) =>
    Math.round((element.getBoundingClientRect().height / ratio) * 64) / 64;
  return {
    heights: rows.map(height),
    capacity: height(paper.querySelector<HTMLElement>(".sheet-columns")!) - 3,
  };
}

export default function SheetPreview({
  book,
  sheet,
  small,
  resize,
  removed,
  remove,
  close,
  pageCount,
  setPageCount,
}: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const [problem, report] = useState<Problem>("waiting");
  const [scale, setScale] = useState(1);
  const [printError, warn] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [layout, arrange] = useState<SheetPage[]>([]);
  const [minimum, setMinimum] = useState(1);
  const meta = sheetMeta(book);
  const items = sheet.items.filter((item) => !removed.includes(item.id));
  // 修改选择后先用临时双栏渲染全部考点，再按实际高度确定页数。
  const pages =
    layout.at(-1)?.end === items.length
      ? layout
      : [{ start: 0, split: Math.ceil(items.length / 2), end: items.length }];
  const papers = () =>
    Array.from(stage.current!.querySelectorAll<HTMLElement>(".study-paper"));
  async function savePdf() {
    if (problem !== "ready" || downloading) return;
    setDownloading(true);
    warn("");
    try {
      await downloadSheet(papers(), meta.title);
    } catch {
      warn("当前浏览器无法直接下载，请用打印另存为 PDF。");
    } finally {
      setDownloading(false);
    }
  }
  useLayoutEffect(() => {
    const frame = stage.current!;
    let active = true;
    const output = document.createElement("div");
    output.className = "sheet-output";
    output.setAttribute("aria-hidden", "true");
    document.body.append(output);
    function measure() {
      if (!active) return;
      const all = papers(),
        page = all[0];
      if (!page?.offsetWidth) return;
      setScale(
        Math.min(1, Math.max(0.1, (frame.clientWidth - 24) / page.offsetWidth)),
      );
      let issue: Problem = items.length ? "ready" : "empty";
      const rows = checkedRows(frame);
      for (const row of rows) {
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

      const { heights, capacity } = dimensions(page, rows);
      if (items.length) {
        const next = sheetLayout(heights, capacity, pageCount);
        setMinimum(next.minimum);
        if (next.oversized && issue === "ready") issue = "height";
        if (JSON.stringify(next.pages) !== JSON.stringify(pages)) {
          arrange(next.pages);
          return;
        }
      }
      report(issue);
      // 从同一组纸张构建浏览器打印副本，隐藏按钮且保留公式缩放。
      output.replaceChildren(...all.map((p) => p.cloneNode(true)));
      output.querySelectorAll("button").forEach((el) => el.remove());
      document.body.classList.add("previewing-sheet");
    }
    report("waiting");
    const observer = new ResizeObserver(() => {
      if (active && document.fonts.status === "loaded") measure();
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
  }, [sheet, small, removed, book.title, book.offset, pageCount, layout]);

  // 精简始终由用户主动发起，采用独立纸张试排，保留所有高频项。
  function trimToPage() {
    const trial = papers()[0].cloneNode(true) as HTMLElement;
    trial.setAttribute("aria-hidden", "true");
    trial.classList.add("sheet-small");
    trial.style.cssText =
      "position:absolute;visibility:hidden;pointer-events:none;left:0;top:0";
    const cols = trial.querySelectorAll<HTMLElement>(".sheet-col");
    const rows = checkedRows(stage.current!).map(
      (row) => row.cloneNode(true) as HTMLElement,
    );
    cols[0].replaceChildren(...rows);
    cols[1].replaceChildren();
    stage.current!.append(trial);
    const omitted: number[] = [];
    try {
      const order = ["了解即可", "未标注", "重点掌握"];
      const candidates = items
        .map((item, i) => ({
          item,
          row: rows[i],
          priority: order.indexOf(item.importance),
        }))
        .reverse()
        .filter((x) => x.priority >= 0)
        .sort((a, b) => a.priority - b.priority);
      for (const { item, row } of candidates) {
        const current = checkedRows(trial);
        if (current.length <= 1) break;
        const { heights, capacity } = dimensions(trial, current);
        const fit = sheetLayout(heights, capacity);
        if (fit.minimum === 1 && !fit.oversized) break;
        const heading = row.querySelector("h3"),
          next = current[current.indexOf(row) + 1];
        if (heading && next && !next.querySelector("h3")) next.prepend(heading);
        row.remove();
        omitted.push(item.id);
      }
    } finally {
      trial.remove();
    }
    setPageCount(0);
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
    <Modal
      title="考前 A4 速查表"
      className="sheet-dialog"
      close={() => {
        if (!downloading) close();
      }}
    >
      <div className="sheet-controls">
        <label className="sheet-count">
          页数
          <select
            disabled={downloading || !items.length}
            value={
              pageCount
                ? Math.min(items.length, Math.max(minimum, pageCount))
                : 0
            }
            onChange={(e) => setPageCount(Number(e.target.value))}
          >
            <option value={0}>自动分页</option>
            {items.map((item, i) => (
              <option key={item.id} value={i + 1} disabled={i + 1 < minimum}>
                {i + 1} 页{i + 1 < minimum ? "（放不下）" : ""}
              </option>
            ))}
          </select>
        </label>
        <div className="sheet-options" role="group" aria-label="打印字号">
          <span>字号</span>
          <button
            disabled={downloading}
            aria-pressed={small}
            onClick={() => resize(true)}
          >
            小
          </button>
          <button
            disabled={downloading}
            aria-pressed={!small}
            onClick={() => resize(false)}
          >
            中
          </button>
        </div>
        <button
          className="try"
          disabled={downloading || !removed.length}
          onClick={() => remove(removed.slice(0, -1))}
        >
          <Undo2 />
          撤销
        </button>
        <button
          className="try"
          disabled={downloading || !removed.length}
          onClick={() => remove([])}
        >
          <RotateCcw />
          全部恢复
        </button>
        <button
          className="try print-action"
          disabled={downloading || problem !== "ready"}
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
          {problem === "ready"
            ? "A4 · 共 " + pages.length + " 页"
            : messages[problem]}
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

        <span>按左栏、右栏顺序阅读，点 × 可移除</span>
        {minimum > 1 &&
          items.length > 1 &&
          items.some((it) => it.importance !== "高频核心") && (
            <button
              className="try"
              disabled={downloading}
              onClick={trimToPage}
              title="使用小号字，按优先级删减，保留高频项"
            >
              精简至一页，保留高频
            </button>
          )}
        {printError && <span className="sheet-warning">{printError}</span>}
      </div>
      <div className="sheet-stage" ref={stage}>
        {pages.map(({ start, split, end }, pageIndex) => (
          <div
            className="sheet-frame"
            key={pageIndex}
            style={{
              width: "calc(210mm * " + scale + ")",
              height: "calc(296mm * " + scale + ")",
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
                  {[
                    [start, split],
                    [split, end],
                  ].map(([from, to], col) => (
                    <div className="sheet-col" key={col}>
                      {items.slice(from, to).map((item, localIndex) => {
                        const i = from + localIndex;
                        return (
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
                            {items[i - 1]?.chapter !== item.chapter &&
                              topicLabel(item.title) !== item.chapter && (
                                <h3>{chapterLabel(item.chapter)}</h3>
                              )}
                            <div className="sheet-topic">
                              <div className="sheet-name">
                                <span className="sheet-index">{i + 1}.</span>{" "}
                                <MathText text={topicLabel(item.title)} />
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
                                disabled={downloading}
                                onClick={() => remove([...removed, item.id])}
                              >
                                <X />
                              </button>
                            </div>
                            <Markdown text={item.content} />
                          </div>
                        );
                      })}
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

                  <span className="sheet-folio">
                    第 {pageIndex + 1} / {pages.length} 页
                  </span>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </Modal>,
    document.body,
  );
}
