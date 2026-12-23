"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Circle,
  Download,
  LoaderCircle,
  NotebookPen,
  Sparkles,
  Trash2,
} from "lucide-react";
import { ankiCsv } from "@/lib/anki";
import type { Mistake, MistakeDraft } from "@/lib/mistakes";
import type { Book, Mode } from "@/lib/schema";
import { calibratedAnswer, type HomeworkResult } from "@/lib/study";
import { MathText } from "./Common";
import { Knowledge, References } from "./AnswerDetails";
import Markdown from "./Markdown";

// 收藏、删除、掌握状态由同一份列表驱动，切换教材时 Chat 按 book.id 重新挂载。
async function call<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch("/api/mistakes" + url, {
    ...options,
    cache: "no-store",
    redirect: "error",
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "暂时无法访问错题本");
  return data;
}
export function useMistakes(
  bookId: string,
  revision: string,
  linked: boolean,
  active: boolean,
) {
  const [rows, update] = useState<Mistake[]>([]);
  const [busy, wait] = useState(""),
    [loading, load] = useState(true),
    [error, warn] = useState("");
  const serial = useRef(0),
    writing = useRef(false);
  const refresh = useCallback(async () => {
    if (writing.current) return;
    const seq = ++serial.current;
    try {
      const list = await call<Mistake[]>(
        "?bookId=" + encodeURIComponent(bookId),
      );
      if (seq === serial.current) {
        update(list);
        warn("");
      }
    } catch (e) {
      if (seq === serial.current) warn((e as Error).message);
    } finally {
      if (seq === serial.current) load(false);
    }
  }, [bookId]);
  useEffect(() => {
    void refresh();
    const read = () => {
      if (!document.hidden) void refresh();
    };
    window.addEventListener("focus", read);
    // 联机时只刷新错题列表，不在高频阅读进度请求中传递整份答案。
    const timer = linked ? setInterval(read, active ? 5000 : 15000) : undefined;
    return () => {
      serial.current++;
      clearInterval(timer);
      window.removeEventListener("focus", read);
    };
  }, [refresh, linked, active]);
  async function write(
    method: "POST" | "PATCH" | "DELETE",
    id: string,
    body: object,
  ) {
    if (writing.current) return;
    writing.current = true;
    serial.current++;
    wait(id);
    warn("");
    try {
      const item = await call<Mistake | { id: string }>("", {
        method,
        headers: {
          "Content-Type": "application/json",
          "x-study-profile": revision,
        },
        body: JSON.stringify({ bookId, ...body }),
      });
      update((old) => {
        if (!("bookId" in item)) return old.filter((row) => row.id !== item.id);
        return old.some((row) => row.id === item.id)
          ? old.map((row) => (row.id === item.id ? item : row))
          : [item, ...old];
      });
    } catch (e) {
      warn((e as Error).message);
    } finally {
      writing.current = false;
      wait("");
      load(false);
    }
  }
  function add(questionSummary: string, result: HomeworkResult, mode: Mode) {
    const data: MistakeDraft = {
      bookId,
      questionSummary,
      mode: result.retrievalOnly ? "lookup" : mode,
      matchedSections: result.matched_sections,
      missingKnowledge: result.missing_knowledge,
      solutionContent: result.solution_content,
    };
    return write("POST", "new", data);
  }
  return {
    rows,
    loading,
    error,
    busy,
    refresh,
    add,
    mark: (row: Mistake) =>
      write("PATCH", row.id, { id: row.id, mastered: !row.mastered }),
    complete: (id: string) => write("PATCH", id, { id, complete: true }),
    remove: (id: string) => write("DELETE", id, { id }),
  };
}

type Notebook = ReturnType<typeof useMistakes>;
type Locate = (n: number) => void;
function Card({
  row,
  notebook,
  offset,
  locate,
}: {
  row: Mistake;
  notebook: Notebook;
  offset: number;
  locate: Locate;
}) {
  const [open, reveal] = useState(false),
    [confirm, ask] = useState(false);
  const pending = notebook.busy === row.id;
  return (
    <article className={"mistake-card" + (row.mastered ? " learned" : "")}>
      <div className="mistake-meta">
        <button
          className="mastery"
          disabled={!!notebook.busy}
          aria-pressed={row.mastered}
          onClick={() => notebook.mark(row)}
        >
          {row.mastered ? <Check /> : <Circle />}
          {row.mastered ? "已掌握" : "标为已掌握"}
        </button>
        {row.mode === "hint" && <span className="hint-label">仅提示</span>}
        {row.mode === "lookup" && <span className="hint-label">待解析</span>}
        <time dateTime={row.createdAt}>
          {new Date(row.createdAt).toLocaleDateString("zh-CN")}
        </time>
        {pending && <LoaderCircle className="animate-spin" />}
        <button
          className="icon"
          aria-label="删除错题"
          title="删除错题"
          disabled={!!notebook.busy}
          onClick={() => ask(true)}
        >
          <Trash2 />
        </button>
      </div>
      {confirm && (
        <div className="mistake-confirm">
          确定删除这道题？
          <button onClick={() => ask(false)}>取消</button>
          <button
            disabled={!!notebook.busy}
            onClick={() => notebook.remove(row.id)}
          >
            确认删除
          </button>
        </div>
      )}
      <div className="mistake-question">
        <MathText text={row.questionSummary} />
      </div>
      <References
        sections={row.matchedSections}
        offset={offset}
        locate={locate}
      />
      <button
        className="reveal-answer"
        aria-expanded={open}
        onClick={() => reveal(!open)}
      >
        {open ? "收起解析" : "查看解析与补充公式"}
        <ChevronDown />
      </button>
      {open && (
        <div className="mistake-answer">
          {row.mode !== "full" && (
            <div className="hint-upgrade">
              <span>
                {row.mode === "lookup"
                  ? "仅有检索结果，请配置模型后补全"
                  : "已收藏引导提示"}
              </span>
              <button
                disabled={!!notebook.busy}
                onClick={() => notebook.complete(row.id)}
              >
                <Sparkles />
                生成完整解析
              </button>
            </div>
          )}
          <Markdown
            text={calibratedAnswer(
              row.solutionContent,
              row.matchedSections,
              offset,
            )}
          />
          <Knowledge items={row.missingKnowledge} />
        </div>
      )}
    </article>
  );
}
const filters = ["全部", "未掌握", "已掌握"] as const;
export default function MistakeBook({
  notebook,
  book,
  locate,
  back,
}: {
  notebook: Notebook;
  book: Book;
  locate: Locate;
  back: () => void;
}) {
  const [filter, select] = useState<(typeof filters)[number]>("全部");
  const { rows, loading } = notebook;
  const mastered = rows.filter((row) => row.mastered).length;
  const shown = rows.filter(
    (row) => filter === "全部" || row.mastered === (filter === "已掌握"),
  );
  const counts = [rows.length, rows.length - mastered, mastered];
  const hints = shown.filter((row) => row.mode === "hint").length;
  const pending = shown.filter((row) => row.mode === "lookup").length;
  const exportCount = shown.length - pending;
  function download() {
    const data = new Blob([ankiCsv(shown, book.offset)], {
      type: "text/csv;charset=utf-8",
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(data);
    link.download =
      "UniStudy-" +
      book.title.replace(/[\\/:*?"<>|]/g, "_").slice(0, 72) +
      "-" +
      filter +
      ".csv";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  return (
    <section className="study-pane notebook" aria-label="当前教材错题本">
      <div className="mistake-head">
        <div className="mistake-top">
          <div>
            <h2>错题复习</h2>
            <p>
              已掌握 {mastered} / {rows.length} 题
            </p>
          </div>
          <button
            className="secondary anki"
            title={"导出当前筛选的 " + exportCount + " 道题"}
            disabled={!exportCount || !!notebook.busy}
            onClick={download}
          >
            <Download />
            导出 Anki 卡片 (.csv)
          </button>
        </div>
        <div className="review-progress">
          <i
            style={{
              width: (rows.length ? (100 * mastered) / rows.length : 0) + "%",
            }}
          />
        </div>
        <div className="mistake-filters" role="group" aria-label="掌握情况">
          {filters.map((name, i) => (
            <button
              key={name}
              aria-pressed={filter === name}
              onClick={() => select(name)}
            >
              {name}
              <span>{counts[i]}</span>
            </button>
          ))}
        </div>
        {pending > 0 && (
          <p className="anki-note">
            {pending} 道待解析题暂不导出。展开后可选择「生成完整解析」。
          </p>
        )}
        {hints > 0 && (
          <p className="anki-note">
            当前有 {hints}{" "}
            道题仅含提示。导出完整答案前，请展开这些题并选择「生成完整解析」。
          </p>
        )}
      </div>
      <div className="flow mistake-list" key={filter}>
        {loading ? (
          <p role="status">正在读取错题…</p>
        ) : shown.length ? (
          shown.map((row) => (
            <Card
              key={row.id}
              row={row}
              notebook={notebook}
              offset={book.offset}
              locate={locate}
            />
          ))
        ) : (
          !notebook.error && (
            <div className="empty">
              <NotebookPen size={36} />
              <h3>
                {rows.length
                  ? "暂无" + filter + "的题目"
                  : "这本教材还没有错题"}
              </h3>
              <p>
                {rows.length
                  ? "可以切换筛选条件查看其他题目。"
                  : "在题解下方点击「收藏到错题本」，就能在这里自测。"}
              </p>
              <button
                className="secondary"
                onClick={() => (rows.length ? select("全部") : back())}
              >
                {rows.length ? "查看全部" : "去拍照搜题"}
              </button>
            </div>
          )
        )}
      </div>
    </section>
  );
}
