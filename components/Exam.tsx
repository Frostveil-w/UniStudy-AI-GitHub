import { useEffect, useRef, useState } from "react";
import { ExamSession, readSession, writeSession } from "@/lib/study-session";
import {
  ArrowUpRight,
  Check,
  ClipboardList,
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
import { FilePicker, MaterialsPanel, useMaterials } from "./Materials";
import { topicLabel } from "@/lib/sheet-layout";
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
  const sessionKey = "unistudy:exam:1:" + book.id;
  const [cached] = useState(() => readSession(sessionKey, ExamSession));
  const [text, type] = useState(cached?.text ?? ""),
    [files, choose] = useState<File[]>([]),
    [result, show] = useState<ReviewMap | undefined>(cached?.result);
  const [checked, check] = useState<number[]>(cached?.checked ?? []),
    [editing, edit] = useState(cached?.editing ?? true);
  const [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [active, setActive] = useState(-1);
  const { independent, switchMode } = useMaterials();
  const view = useRef<HTMLDivElement>(null);
  const demo = settings.service === "demo";
  // 预览与删减仅针对速查表，关闭后保留本次调整，不改变原始地图和已复习状态。
  const [sheet, saveSheet] = useState<CheatSheet>();
  const [preview, open] = useState(false),
    [generating, setGenerating] = useState(false);
  const [sheetError, report] = useState("");
  const [removed, remove] = useState<number[]>([]);
  const [pageCount, setPageCount] = useState(0);
  const [small, resize] = useState(false);
  const physics = mechanicsAndHeat(book);
  const suggested = physics
    ? physicsCards.map((c) => c.title)
    : bookTopics(book.sections);
  const provided = !!(text.trim() || files.length);
  const [localPlan, setLocalPlan] = useState(cached?.localPlan ?? false);
  const [saveFailed, setSaveFailed] = useState(false);
  // 文件型提纲仅在恢复时用识别出的考点替代附件，不影响本次编辑和重新生成。
  const [fromFiles, setFromFiles] = useState(false);
  useEffect(() => {
    const restoredText =
      fromFiles && result
        ? result.topics
            .map(
              (t) =>
                (t.importance === "未标注" ? "" : "【" + t.importance + "】") +
                t.topic_name,
            )
            .join("\n")
        : text;
    setSaveFailed(
      !writeSession(sessionKey, ExamSession, {
        text: restoredText,
        result,
        checked,
        editing,
        localPlan,
      }),
    );
  }, [sessionKey, text, result, checked, editing, localPlan, fromFiles]);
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
      setPageCount(0);
      remove([]);
      // 默认按中号字分页，不因条目多而强制压缩阅读字号。
      resize(false);
      open(true);
    } catch (e) {
      report((e as Error).message);
    } finally {
      setGenerating(false);
    }
  }
  // 老版本地图也能就地补查，按原始索引合并，保留已定位的摘要和复习勾选。
  async function recheckMissing() {
    if (!result || busy || generating) return;
    const missing = result.topics.filter((t) => !t.pdf_page);
    if (!missing.length) return;
    wait(true);
    report("");
    try {
      const updated = await request<ReviewMap>(
        "map-outline",
        JSON.stringify({
          book: book.id,
          offset: book.offset,
          local: true,
          text: missing.map((t, i) => i + 1 + "、" + t.topic_name).join("\n"),
        }),
        settings.revision,
        { "Content-Type": "application/json" },
      );
      if (
        updated.topics.length !== missing.length ||
        updated.topics.some((t, i) => t.topic_name !== missing[i].topic_name)
      )
        throw new Error(
          "题目顺序未通过核对，已保留原地图。请在编辑提纲中核对分段。",
        );
      let cursor = 0,
        added = 0;
      const topics = result.topics.map((t) => {
        if (t.pdf_page) return t;
        const hit = updated.topics[cursor++];
        if (!hit.pdf_page) return { ...t, coverage: "unverified" as const };
        added++;
        return { ...hit, importance: t.importance };
      });
      show({
        ...result,
        topics,
        notice:
          "本地复核 " +
          missing.length +
          " 项，补回 " +
          added +
          " 项。" +
          (updated.notice ?? ""),
      });
      if (added) saveSheet(undefined);
    } catch (e) {
      report((e as Error).message);
    } finally {
      wait(false);
    }
  }
  async function generate(direct = false, localOnly = false) {
    if (busy || generating) return;
    wait(true);
    warn("");
    try {
      const data = new FormData();
      // 未指定考纲时用本地建议提纲，不调用外部模型。
      const local = localOnly || (direct && !provided);
      const outline = local && !provided ? suggested.join("\n") : text;
      data.set("text", outline);
      if (local) data.set("local", "true");
      data.set("book", book.id);
      data.set("offset", String(book.offset));
      for (const f of files) data.append("file", f);
      const map = await request<ReviewMap>(
        "map-outline",
        data,
        settings.revision,
      );
      show(map);
      setLocalPlan(local);
      setFromFiles(files.length > 0);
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
      {saveFailed && (
        <p className="error" role="alert">
          浏览器存储不可用或空间不足，刷新前请导出复习结果。
        </p>
      )}
      <div className="exam-switch" role="group" aria-label="复习方式">
        <button aria-pressed={!independent} onClick={() => switchMode(false)}>
          教材映射
        </button>
        <button aria-pressed={independent} onClick={() => switchMode(true)}>
          资料整理
        </button>
      </div>
      {independent ? (
        <MaterialsPanel />
      ) : editing ? (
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
                  choose([]);
                  setFromFiles(false);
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
            onChange={(e) => {
              setFromFiles(false);
              type(e.target.value);
            }}
          />
          <FilePicker
            outline
            files={files}
            change={choose}
            busy={busy}
            warn={warn}
          />
          <p className="exam-note">
            {demo
              ? "离线模式核对正文关键词和同义词，匹配的物理考点附通用公式与适用条件。"
              : "生成时会将提纲和教材全文分批发送给所选模型，可能产生多次调用费用。请仅使用有权处理的材料。"}
            最多 60 个考点，合计不超过 16000 字。
          </p>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button
            className="primary generate"
            disabled={busy || (!text.trim() && !files.length)}
            onClick={() => void generate()}
          >
            {busy ? <LoaderCircle className="animate-spin" /> : <Sparkles />}
            {busy ? "正在逐页匹配考点…" : "生成复习地图"}
          </button>
          {!demo && provided && (
            <button
              className="try mx-auto mt-3"
              disabled={busy}
              onClick={() => void generate(false, true)}
            >
              仅用本地教材生成地图（不调用 API）
            </button>
          )}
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
                disabled={generating || busy}
                onClick={() => edit(true)}
              >
                <PenLine />
                编辑提纲
              </button>
            </div>
            <div className="sheet-entry">
              <button
                className="secondary"
                disabled={generating || busy}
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
                  disabled={generating || busy}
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
                pageCount={pageCount}
                setPageCount={setPageCount}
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
                : "全文处理 · " + result.batches + " 批"}
              　·　已定位 {result.topics.filter((t) => t.pdf_page).length} /{" "}
              {result.topics.length} 项
              {result.demo && physics ? "　·　公式为复习提示，请对照原书" : ""}
            </p>
            {result.topics.some((t) => !t.pdf_page) && (
              <button
                className="try mb-3"
                disabled={busy || generating}
                onClick={() => void recheckMissing()}
              >
                {busy ? "正在核对原文…" : "本地复核未定位项"}
              </button>
            )}
            {result.notice && (
              <p role="status" className="exam-note">
                {result.notice}
              </p>
            )}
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
                      <strong>
                        <span className="topic-index">{i + 1}.</span>{" "}
                        {topicLabel(t.topic_name)}
                      </strong>
                      {t.importance !== "未标注" && (
                        <small>{t.importance}</small>
                      )}
                    </div>
                    <span
                      className={
                        "topic-coverage " +
                        (!page ? "unverified" : (t.coverage ?? ""))
                      }
                    >
                      {!page
                        ? "暂未找到可靠依据"
                        : t.coverage === "partial"
                          ? "教材部分覆盖"
                          : t.coverage === "full"
                            ? "教材明确覆盖"
                            : "已定位教材"}
                    </span>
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
                        <b>
                          {t.coverage === "partial"
                            ? "核对提示"
                            : page
                              ? "补充提示"
                              : "检索提示"}
                        </b>
                        <MathText text={t.external_tips} />
                      </div>
                    )}
                  </button>
                  {page && t.adjacent_pdf_page && (
                    <button
                      className="try adjacent-page"
                      onClick={() => {
                        setActive(i);
                        locate(t.adjacent_pdf_page!);
                      }}
                    >
                      {t.adjacent_pdf_page > page ? "续读" : "上文"}{" "}
                      {pageLabel(t.adjacent_pdf_page, book.offset)} · PDF{" "}
                      {t.adjacent_pdf_page}
                    </button>
                  )}
                </div>
              );
            })}
          </>
        )
      )}
    </div>
  );
}
