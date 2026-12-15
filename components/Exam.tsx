import { useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  ClipboardList,
  FileUp,
  FileText,
  LoaderCircle,
  MapPin,
  PenLine,
  Sparkles,
  X,
} from "lucide-react";
import type { Book } from "@/lib/schema";
import type { Settings } from "@/lib/providers";
import { pageLabel, type ReviewMap } from "@/lib/study";
import { MathText, request } from "./Common";
import type { CheatSheet } from "@/lib/outline";
import { physicsCards } from "@/lib/physics";
import { mechanicsAndHeat, bookTopics } from "@/lib/review-plan";
import SheetPreview from "./SheetPreview";
// 始终挂载此面板，切回问答时保留提纲、结果和勾选进度。
export default function Exam({
  book,
  settings,
  locate,
}: {
  book: Book;
  settings: Settings;
  locate: (p: number) => void;
}) {
  const [text, type] = useState(""),
    [file, choose] = useState<File>(),
    [result, show] = useState<ReviewMap>();
  const [checked, check] = useState<number[]>([]),
    [editing, edit] = useState(true);
  const [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null),
    view = useRef<HTMLDivElement>(null);
  const demo = settings.service === "demo";
  // 预览与删减仅针对速查表，关闭后保留本次调整，不改变原始地图和已复习状态。
  const [sheet, saveSheet] = useState<CheatSheet>();
  const [preview, open] = useState(false),
    [generating, setGenerating] = useState(false);
  const [sheetError, report] = useState("");
  const [removed, remove] = useState<number[]>([]);
  const [small, resize] = useState(false);
  const physics = mechanicsAndHeat(book);
  const suggested = physics
    ? physicsCards.map((c) => c.title)
    : bookTopics(book.sections);
  const provided = !!(text.trim() || file);
  const [localPlan, setLocalPlan] = useState(false);
  async function makeSheet(refresh = false, map = result, local = localPlan) {
    if (!map || generating) return;
    if (sheet && !refresh) {
      open(true);
      return;
    }
    setGenerating(true);
    report("");
    try {
      const data = await request<CheatSheet>(
        "cheat-sheet",
        JSON.stringify({ topics: map.topics, sections: book.sections, local }),
        settings.revision,
        { "Content-Type": "application/json" },
      );
      saveSheet(data);
      remove([]);
      resize(data.items.length > 24);
      open(true);
    } catch (e) {
      report((e as Error).message);
    } finally {
      setGenerating(false);
    }
  }
  function pick(f?: File) {
    if (!f) return;
    if (!/\.(txt|md|pdf|docx)$/i.test(f.name) || f.size > 10 * 1024 ** 2) {
      warn("请选择 10 MB 以内的 TXT、MD、PDF 或 DOCX 文件");
      return;
    }
    choose(f);
    warn("");
  }
  async function generate(direct = false) {
    if (busy || generating) return;
    wait(true);
    warn("");
    try {
      const data = new FormData();
      // 未指定考纲时用本地建议提纲，不调用外部模型。
      const local = direct && !provided;
      const outline = local ? suggested.join("\n") : text;
      data.set("text", outline);
      if (local) data.set("local", "true");
      data.set("book", book.id);
      data.set("offset", String(book.offset));
      if (file) data.set("file", file);
      const map = await request<ReviewMap>(
        "map-outline",
        data,
        settings.revision,
      );
      show(map);
      setLocalPlan(local);
      if (local) type(outline);
      saveSheet(undefined);
      report("");
      open(false);
      check([]);
      setActive(-1);
      edit(false);
      view.current?.scrollTo(0, 0);
      if (direct) await makeSheet(true, map, local);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="exam" ref={view}>
      {editing ? (
        <>
          <div className="exam-title">
            <span>
              <ClipboardList />
            </span>
            <div>
              <h2>期末复习页码导航</h2>
              <p>把老师的复习提纲对应到每一页教材</p>
            </div>
          </div>
          <div className="flex items-center justify-between mb-2">
            <b>复习提纲</b>
            {book.id === "sample" && (
              <button
                className="try"
                disabled={busy}
                onClick={() => {
                  type(
                    "【高频核心】拉格朗日中值定理\n【重点掌握】罗尔定理\n对数不等式\n【了解即可】傅里叶变换",
                  );
                  choose(undefined);
                  warn("");
                }}
              >
                填入示例考纲
              </button>
            )}
          </div>
          <textarea
            disabled={busy}
            value={text}
            placeholder={"粘贴考点，建议每行一个…\n例如，拉格朗日中值定理"}
            aria-label="复习提纲"
            maxLength={16000}
            onChange={(e) => type(e.target.value)}
          />
          <input
            hidden
            ref={input}
            type="file"
            accept=".txt,.md,.docx,.pdf"
            onChange={(e) => {
              pick(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {file ? (
            <div className="outline-file">
              <FileUp />
              {file.name}
              <button aria-label="移除提纲" onClick={() => choose(undefined)}>
                <X />
              </button>
            </div>
          ) : (
            <button
              className="drop"
              disabled={busy}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                pick(e.dataTransfer.files[0]);
              }}
              onClick={() => input.current?.click()}
            >
              <FileUp />
              上传或拖入复习文件<small>TXT · MD · PDF · DOCX　最多 10 MB</small>
            </button>
          )}
          <p className="exam-note">
            {demo
              ? "离线模式核对正文关键词和同义词，匹配的物理考点附通用公式与适用条件。"
              : "生成时会将提纲和教材全文分批发送给所选模型，可能产生多次调用费用。请仅使用有权处理的材料。"}
            最多 60 个考点。
          </p>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button
            className="primary generate"
            disabled={busy || (!text.trim() && !file)}
            onClick={() => void generate()}
          >
            {busy ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
            {busy ? "正在逐页匹配考点…" : "生成复习地图"}
          </button>
          {(provided || suggested.length > 0) && (
            <div className="sheet-entry quick-review">
              <button
                className="secondary"
                disabled={busy}
                onClick={() => void generate(true)}
              >
                <FileText />
                {provided
                  ? "按提纲一键生成 A4 速查表"
                  : physics
                    ? "一键生成力学与热学 A4 速查表"
                    : "按章节一键生成 A4 速查表"}
              </button>
              {!provided && (
                <p>
                  {physics
                    ? "本地核对 24 个常用考点，附公式和易错提示"
                    : "本地匹配前 " + suggested.length + " 个章节标题"}
                  ，不调用外部模型。
                </p>
              )}
            </div>
          )}
          {result && (
            <button
              className="try mx-auto mt-4"
              disabled={busy}
              onClick={() => edit(false)}
            >
              返回已有地图
            </button>
          )}
        </>
      ) : (
        result && (
          <>
            <div className="flex justify-between items-center">
              <h2>期末复习地图</h2>
              <button
                className="try"
                disabled={generating}
                onClick={() => edit(true)}
              >
                <PenLine />
                编辑提纲
              </button>
            </div>
            <div className="sheet-entry">
              <button
                className="secondary"
                disabled={generating}
                onClick={() => void makeSheet()}
              >
                {generating ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <FileText />
                )}
                {generating
                  ? "正在整理考点…"
                  : sheet
                    ? "查看考前 A4 速查表"
                    : "生成考前 A4 速查表"}
              </button>
              {sheet && (
                <button
                  className="try"
                  disabled={generating}
                  onClick={() => void makeSheet(true)}
                >
                  重新生成
                </button>
              )}
            </div>
            {sheetError && (
              <p className="error" role="alert">
                {sheetError}
              </p>
            )}
            {sheet && preview && (
              <SheetPreview
                book={book}
                sheet={sheet}
                small={small}
                resize={resize}
                removed={removed}
                remove={remove}
                close={() => open(false)}
              />
            )}
            <div className="progress-box">
              <div className="flex justify-between">
                <b>
                  已复习 {checked.length} / {result.topics.length}
                </b>
                <span>
                  {Math.round((100 * checked.length) / result.topics.length)}%
                </span>
              </div>
              <progress
                aria-label="复习进度"
                max={result.topics.length}
                value={checked.length}
              />
            </div>
            <p className="map-caption">
              {result.demo
                ? "本地正文匹配"
                : "全文语义匹配 · " + result.batches + " 批"}
              　·　已定位 {result.topics.filter((t) => t.pdf_page).length} /{" "}
              {result.topics.length} 项
              {result.demo && physics ? "　·　公式为复习提示，请对照原书" : ""}
            </p>
            {result.topics.map((t, i) => {
              const done = checked.includes(i),
                page = t.pdf_page;
              return (
                <div
                  key={i}
                  className={
                    "exam-card " +
                    (active === i ? "chosen " : "") +
                    (done ? "done " : "") +
                    (!page ? "extra" : "")
                  }
                >
                  <label>
                    <input
                      type="checkbox"
                      aria-label={"已复习 " + t.topic_name}
                      checked={done}
                      onChange={() =>
                        check(
                          done
                            ? checked.filter((n) => n !== i)
                            : [...checked, i],
                        )
                      }
                    />
                    <Check />
                  </label>
                  <button
                    className="topic"
                    disabled={!page}
                    onClick={() => {
                      if (page) {
                        setActive(i);
                        locate(page);
                      }
                    }}
                  >
                    <div className="topic-heading">
                      <strong>{t.topic_name}</strong>
                      {t.importance !== "未标注" && (
                        <small>{t.importance}</small>
                      )}
                    </div>
                    <div className="topic-summary">
                      <MathText text={t.core_summary} />
                    </div>
                    {page && (
                      <div className="topic-page">
                        <MapPin />
                        课本 {pageLabel(page, book.offset)}
                        <span>PDF 第 {page} 页</span>
                        <ArrowUpRight />
                      </div>
                    )}
                    {t.external_tips && (
                      <div className="extra-tip">
                        <b>课外补充提示</b>
                        <MathText text={t.external_tips} />
                      </div>
                    )}
                  </button>
                </div>
              );
            })}
          </>
        )
      )}
    </div>
  );
}
