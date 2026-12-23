import { useState, useRef, useEffect } from "react";
import {
  ListChecks,
  Sparkles,
  Lightbulb,
  NotebookPen,
  ArrowUp,
  Copy,
  Check,
  Camera,
  ImagePlus,
  Globe,
  FileText,
  X,
  RotateCw,
  LoaderCircle,
  Plus,
} from "lucide-react";
import type { Book, Mode } from "@/lib/schema";
import { deviceId, type Incoming } from "./StudySync";
import Exam from "./Exam";
import MistakeBook, { useMistakes } from "./MistakeBook";
import { References, Knowledge } from "./AnswerDetails";
import Markdown from "./Markdown";
import {
  calibratedAnswer,
  type HomeworkResult as Result,
  pageLabel,
} from "@/lib/study";
import { example, sampleSolution } from "@/lib/sample";
import { ChatSession, readSession, writeSession } from "@/lib/study-session";
import { MathText, Modal, Sources, request } from "./Common";
import { display, textOnly, type Settings } from "@/lib/providers";
type Turn = {
  revision?: string;
  q: string;
  img?: string;
  mode: Mode;
  result: Result;
};
type Props = {
  linked: boolean;
  incoming?: Incoming;
  book: Book;
  locate: (p: number) => void;
  setOffset: (n: number) => void;
  history: boolean;
  close: () => void;
  settings: Settings;
  configure: () => void;
};
// 回答保存物理页，展示时实时换算印刷页。
function Reply({
  turn,
  notebook,
  offset,
  locate,
  again,
}: {
  turn: Turn;
  notebook: ReturnType<typeof useMistakes>;
  offset: number;
  locate: Props["locate"];
  again: () => void;
}) {
  const [copy, set] = useState(""),
    r = turn.result;
  const answer = calibratedAnswer(
    r.solution_content,
    r.matched_sections,
    offset,
  );
  // 题图和文字可同时提交。只持久化识别后的题干，不将原始图片写入错题本。
  const summary = [turn.q.trim(), r.recognized_question]
    .filter(Boolean)
    .join("\n")
    .slice(0, 16000)
    .trim();
  const previous = notebook.rows.find((row) => row.questionSummary === summary);
  const upgrade =
    !!previous &&
    previous.mode !== "full" &&
    !r.retrievalOnly &&
    turn.mode === "full";
  const saved = !!previous && !upgrade;
  async function save() {
    try {
      await navigator.clipboard.writeText(
        [
          answer,
          ...r.matched_sections.map(
            (x) =>
              pageLabel(x.pdf_page, offset) +
              " " +
              x.chapter_title +
              " " +
              x.quote_summary,
          ),
          ...r.missing_knowledge.map((x) =>
            [x.concept_name, x.formula_latex, x.explanation].join(" "),
          ),
        ].join("\n"),
      );
      set("已复制");
    } catch {
      set("请手动复制");
    }
    setTimeout(() => set(""), 2000);
  }
  return (
    <article>
      <div className="question">
        {turn.img && <img alt="习题图片" src={turn.img} />}
        <MathText text={turn.q || (!turn.img && r.recognized_question) || ""} />
      </div>
      <div className="assistant">
        <span className="spark">
          <Sparkles size={17} fill="white" />
        </span>
        <strong>UniStudy AI</strong>
        <small>
          {r.retrievalOnly
            ? "教材检索"
            : turn.mode === "hint"
              ? "引导模式"
              : "完整解析"}
        </small>
      </div>
      <Markdown text={answer} />
      <References
        sections={r.matched_sections}
        offset={offset}
        locate={locate}
      />
      <Knowledge items={r.missing_knowledge} />
      <Sources items={r.sources} />
      <div className="feedback">
        <button
          onClick={save}
          title={r.retrievalOnly ? "复制检索结果" : "复制解析"}
        >
          {copy ? <Check /> : <Copy />}
          {copy}
        </button>
        <button title="重新提问" onClick={again}>
          <RotateCw />
        </button>
        <button
          className="save-mistake"
          disabled={saved || !!notebook.busy || !summary}
          title={
            summary
              ? undefined
              : "当前图片未识别出题干，请补充题目文字后重新提问"
          }
          onClick={() => notebook.add(summary, r, turn.mode)}
        >
          {saved ? <Check /> : <NotebookPen />}
          {saved ? "已入错题本" : upgrade ? "更新为完整解析" : "收藏到错题本"}
        </button>
      </div>
    </article>
  );
}
export default function Chat({
  linked,
  incoming,
  book,
  locate,
  history,
  setOffset,
  close,
  settings,
  configure,
}: Props) {
  // Workspace 完成书架恢复后才挂载 Chat，切书时按 book.id 重新初始化。
  const sessionKey = "unistudy:chat:1:" + book.id;
  const [cached] = useState(() => readSession(sessionKey, ChatSession));
  const [panel, tab] = useState<"chat" | "exam" | "mistakes">(
    cached?.panel ?? "chat",
  );
  const notebook = useMistakes(
    book.id,
    settings.revision,
    linked,
    panel === "mistakes",
  );
  useEffect(() => {
    if (history) tab("chat");
  }, [history]);
  const demo = settings.service === "demo";
  const limited = textOnly(settings.service, settings.model);
  const [turns, update] = useState<Turn[]>(
    () =>
      cached?.turns ??
      (book.id === "sample"
        ? [
            {
              q: example,
              mode: "hint",
              revision: settings.revision,
              result: sampleSolution("hint", book.offset),
            },
          ]
        : []),
  );
  const [past, archive] = useState<Turn[][]>(cached?.past ?? []),
    [mode, select] = useState<Mode>(cached?.mode ?? "hint");
  const [saveFailed, setSaveFailed] = useState(false);
  useEffect(() => {
    setSaveFailed(
      !writeSession(sessionKey, ChatSession, { panel, mode, turns, past }),
    );
  }, [sessionKey, panel, mode, turns, past]);
  const [q, type] = useState(""),
    [img, attach] = useState(""),
    [web, toggle] = useState(false);
  const [busy, wait] = useState(false),
    [error, warn] = useState("");
  const flow = useRef<HTMLDivElement>(null),
    camera = useRef<HTMLInputElement>(null),
    image = useRef<HTMLInputElement>(null),
    input = useRef<HTMLTextAreaElement>(null);
  const end = useRef(!!cached?.turns.length);
  useEffect(() => {
    if (end.current) {
      flow.current?.lastElementChild?.scrollIntoView({
        block: "start",
        behavior: "smooth",
      });
      end.current = false;
    }
  }, [turns]);
  useEffect(() => {
    toggle(false);
    warn("");
  }, [settings.revision]);
  // 接收另一台设备已生成的解析，保留本机尚未发送的草稿。
  const received = useRef<Incoming>(undefined);
  useEffect(() => {
    if (!incoming || incoming.book !== book.id || received.current === incoming)
      return;
    received.current = incoming;
    // 另一端的新题保留在聊天里，避免打断错题自测。
    tab((current) => (current === "mistakes" ? current : "chat"));
    end.current = true;
    update((previous) => [...previous, ...incoming.turns]);
  }, [incoming, book.id]);
  function pick(file?: File) {
    if (!file) return;
    if (limited) {
      warn("请切换到 DeepSeek Flash 识别题图。");
      return;
    }
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
      file.size > 6 * 1024 ** 2
    ) {
      warn("请使用 6 MB 内的 JPG、PNG 或 WebP 图片");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => attach(String(reader.result));
    reader.readAsDataURL(file);
    warn("");
  }
  function replace(next: Turn[] = []) {
    if (busy) return;
    if (turns.length)
      archive([turns, ...past.filter((t) => t !== next)].slice(0, 10));
    update(next);
    warn("");
    type("");
    attach("");
    close();
  }
  // 初始例题可直接切换两种讲解。真实题目只在主动发送时请求模型。
  function chooseMode(next: Mode) {
    select(next);
    if (
      turns.length === 1 &&
      turns[0].q === example &&
      turns[0].result.demo &&
      book.id === "sample" &&
      !q &&
      !img
    ) {
      update([
        {
          q: example,
          mode: next,
          revision: settings.revision,
          result: sampleSolution(next, book.offset),
        },
      ]);
      flow.current?.scrollTo({ top: 0 });
    }
  }
  async function send() {
    if (busy) return;
    if (!q.trim() && !img) {
      input.current?.focus();
      return;
    }
    wait(true);
    warn("");
    try {
      const form = new FormData();
      const last = turns.at(-1);
      const context =
        last && last.revision === settings.revision
          ? [
              last.q,
              // 传入已核验的标题供指代追问使用，页码仍由后端按当前偏移重查。
              last.result.matched_sections.length === 1
                ? "教材引用：" + last.result.matched_sections[0].chapter_title
                : "",
              mode === "hint" && last.mode === "full"
                ? ""
                : calibratedAnswer(
                    last.result.solution_content,
                    last.result.matched_sections,
                    book.offset,
                  ),
            ]
              .join("\n")
              .slice(0, 1400)
          : "";
      form.set(
        "data",
        JSON.stringify({
          question: q,
          mode,
          web,
          book: book.id,
          offset: book.offset,
          context,
        }),
      );
      if (img) form.set("image", await (await fetch(img)).blob(), "exercise");
      const result = await request<Result>(
        "solve-homework",
        form,
        settings.revision,
        { "x-study-device": deviceId() },
      );
      end.current = true;
      update((previous) => [
        ...previous,
        { q, img, mode, result, revision: settings.revision },
      ]);
      type("");
      attach("");
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <section className="chat">
      <div className="bar chatbar">
        <div className="study-tabs" role="tablist" aria-label="学习工作台">
          <button
            role="tab"
            aria-selected={panel === "chat"}
            onClick={() => tab("chat")}
          >
            <Camera />
            拍照搜题
          </button>
          <button
            role="tab"
            aria-selected={panel === "exam"}
            onClick={() => tab("exam")}
          >
            <ListChecks />
            期末划重点
          </button>
          <button
            role="tab"
            aria-selected={panel === "mistakes"}
            onClick={() => tab("mistakes")}
          >
            <NotebookPen />
            错题本
          </button>
        </div>
        <button
          className="new-chat"
          hidden={panel !== "chat"}
          aria-label="新对话"
          disabled={busy}
          onClick={() => replace()}
        >
          <Plus />
          <span>新对话</span>
        </button>
      </div>
      {book.scan && (
        <div className="scan-info" role="status">
          {book.scan.phase === "running" ? (
            <>
              <LoaderCircle size={15} className="animate-spin" />
              <span>
                正在本机识别扫描页 {book.scan.done} / {book.scan.total} ·
                可先阅读
              </span>
            </>
          ) : book.scan.phase === "unavailable" ||
            book.scan.phase === "failed" ? (
            <span>
              本机 OCR 未能完成。请检查 Windows 中文 OCR 语言包。
              {book.saved
                ? "点击顶部书名可重新识别。"
                : "请导入带文字层的 PDF。"}
              已读到 {book.textPages} 页文字。
            </span>
          ) : (
            <>
              <span>
                本机 OCR 完成 · {book.textPages} / {book.count} 页有文字
                {book.scan.failed
                  ? " · " + book.scan.failed + " 页识别失败"
                  : ""}
              </span>
              {book.offset === 0 && !!book.scan.suggested && (
                <button
                  type="button"
                  className="try"
                  onClick={() => setOffset(book.scan!.suggested!)}
                >
                  校准偏移 {book.scan.suggested > 0 ? "+" : ""}
                  {book.scan.suggested}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {saveFailed && panel === "chat" && (
        <p role="alert" className="error">
          浏览器存储不可用或空间不足，刷新前请复制需要保留的对话。
        </p>
      )}
      {notebook.error && panel !== "exam" && (
        <div className="mistake-error" role="alert">
          {notebook.error}
          <button onClick={notebook.refresh}>重新加载</button>
        </div>
      )}
      {panel === "mistakes" && (
        <MistakeBook
          notebook={notebook}
          book={book}
          locate={locate}
          back={() => tab("chat")}
        />
      )}
      <div className="study-pane" hidden={panel !== "exam"}>
        <Exam book={book} settings={settings} locate={locate} />
      </div>
      <div className="study-pane" hidden={panel !== "chat"}>
        <div className="flow" ref={flow}>
          {book.empty && book.scan?.phase !== "running" && (
            <p className="error">
              未提取到正文。
              {book.saved && book.scan
                ? "请点击顶部书名，选择「重新识别教材」。"
                : "请导入带文字层的 PDF。"}
            </p>
          )}
          {!turns.length && (
            <div className="empty">
              <Sparkles size={36} />
              <h2>想弄懂哪道题？</h2>
              <p>
                {demo
                  ? "输入关键词查找教材原文，配置模型后可拍照解题。"
                  : limited
                    ? "输入题目，结合当前教材逐步分析。"
                    : "上传一道习题，或直接输入你遇到的问题。"}
              </p>
              {book.id === "sample" && (
                <button className="secondary" onClick={() => type(example)}>
                  试试对数不等式例题
                </button>
              )}
            </div>
          )}
          {turns.map((t, i) => (
            <Reply
              key={i}
              turn={t}
              notebook={notebook}
              offset={book.offset}
              locate={locate}
              again={() => {
                type(t.q || (!t.img && t.result.recognized_question) || "");
                attach(t.img || "");
                input.current?.focus();
              }}
            />
          ))}
        </div>
        <div className="compose">
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="modes" role="group" aria-label="解题模式">
            <button
              aria-pressed={mode === "hint"}
              title="仅提示重难点，不给最终答案"
              onClick={() => chooseMode("hint")}
            >
              <Lightbulb />
              仅列出重难点
            </button>
            <button
              aria-pressed={mode === "full"}
              title="完整解析与答案"
              onClick={() => chooseMode("full")}
            >
              <FileText />
              直接给出答案
            </button>
          </div>
          <div
            className="box"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              pick(e.dataTransfer.files[0]);
            }}
          >
            {img && (
              <div className="preview">
                <img src={img} alt="待发送的题图" />
                <button onClick={() => attach("")} title="移除图片">
                  <X />
                </button>
              </div>
            )}
            <textarea
              ref={input}
              disabled={busy}
              maxLength={4000}
              placeholder={
                busy
                  ? "正在检索教材并分析题目…"
                  : limited
                    ? "输入文字题目…"
                    : "输入问题，或粘贴、上传题目图片…"
              }
              value={q}
              onChange={(e) => type(e.target.value)}
              onPaste={(e) => {
                if (e.clipboardData.files.length) {
                  e.preventDefault();
                  pick(e.clipboardData.files[0]);
                }
              }}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <div className="bottom">
              <input
                type="file"
                hidden
                ref={image}
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  pick(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <input
                type="file"
                hidden
                capture="environment"
                ref={camera}
                accept="image/*"
                onChange={(e) => {
                  pick(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <button
                className="icon"
                disabled={limited}
                title={limited ? "使用图片请切换到 Flash" : "上传图片"}
                onClick={() => image.current?.click()}
              >
                <ImagePlus />
              </button>
              <button
                className="icon"
                disabled={limited}
                title={limited ? "使用图片请切换到 Flash" : "拍照搜题"}
                onClick={() => camera.current?.click()}
              >
                <Camera />
              </button>
              <i className="sep" />
              <button
                className={"web " + (web ? "on" : "")}
                onClick={() => toggle(!web)}
                aria-pressed={web}
                disabled={limited}
                title={
                  limited
                    ? "联网请切换到 Flash"
                    : "开启后将题目发给模型联网查询"
                }
              >
                <Globe />
                联网搜索
              </button>
              <button
                className="send"
                disabled={busy}
                title="发送问题"
                onClick={send}
              >
                {busy ? <LoaderCircle className="animate-spin" /> : <ArrowUp />}
              </button>
            </div>
          </div>
          <footer>
            <button onClick={configure} title="管理 API 设置">
              {demo
                ? "离线演示 · 添加 API Key 解答新题"
                : display(settings.service) +
                  " · " +
                  settings.model +
                  " · API 设置"}
            </button>
          </footer>
        </div>
      </div>
      {history && (
        <Modal title="对话历史" close={close}>
          <p>
            当前标签页按教材保留最近 10
            组历史对话，刷新后可恢复文字，原始题图不保存。
          </p>
          {!turns.length && !past.length && <p>暂无历史记录</p>}
          <div className="menu">
            {turns.length > 0 && (
              <button onClick={close}>
                当前 · {turns[0].q.slice(0, 32) || "图片题"}
              </button>
            )}
            {past.map((t, i) => (
              <button key={i} onClick={() => replace(t)}>
                {t[0].q.slice(0, 32) || "图片题"}
              </button>
            ))}
          </div>
        </Modal>
      )}
    </section>
  );
}
