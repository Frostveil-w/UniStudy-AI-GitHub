import { pdfMB, pdfBytes } from "@/lib/limits";
import SourceSettings from "./SourceSettings";
import {
  isbnValue,
  labels,
  type PortalId,
  type CatalogEntry,
} from "@/lib/catalog";
import { SlidersHorizontal } from "lucide-react";
import BookSearch from "./BookSearch";
import { textOnly, type Settings } from "@/lib/providers";
import { useState, useRef } from "react";
import { UploadCloud, ArrowRight, LoaderCircle } from "lucide-react";
import type { Book, Match } from "@/lib/schema";
import { Modal, Sources, request } from "./Common";
// 每一步保留输入，切换教材成功后才替换当前工作区。
export default function Matcher({
  phone,
  school,
  rememberSchool,
  close,
  load,
  direct,
  lookup,
  changeSettings,
  settings,
}: {
  phone: boolean;
  school: string;
  rememberSchool: (name: string) => void;
  close: () => void;
  load: (b: Book, imported?: boolean) => void;
  direct: boolean;
  lookup: boolean;
  changeSettings: (s: Settings) => void;
  settings: Settings;
}) {
  const [step, set] = useState(lookup ? 4 : direct ? 3 : 0),
    [candidate, save] = useState<Match>();
  const [config, configure] = useState<PortalId | "all" | null>(null);
  const [searchVersion, refresh] = useState(0);
  const drop = useRef<HTMLButtonElement>(null);
  function revealUpload() {
    drop.current?.focus({ preventScroll: true });
    drop.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  const [selected, select] = useState<CatalogEntry>();
  const [fields, change] = useState({
    school,
    major: "",
    course: "",
    teacher: "",
    feature: "",
    direct: "",
    rejected: "",
  });
  const [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [file, setFile] = useState<File>(),
    [customTitle, setCustomTitle] = useState<string>();
  function choose(next?: File) {
    setFile(next);
    setCustomTitle(undefined);
  }
  const suggestedTitle = (
    selected?.title ||
    candidate?.title ||
    file?.name.replace(/\.pdf$/i, "") ||
    "未命名教材"
  ).slice(0, 300);
  const [printed, p] = useState("1"),
    [physical, f] = useState("1");
  const picker = useRef<HTMLInputElement>(null);
  const sourceButton = phone ? null : (
    <button
      className="try"
      type="button"
      disabled={busy}
      onClick={() => configure("all")}
    >
      <SlidersHorizontal />
      教材来源 · {settings.sourceState.enabled.length}
    </button>
  );

  function field(
    key: keyof typeof fields,
    label: string,
    placeholder: string,
    required = false,
  ) {
    return (
      <label>
        {label}
        <input
          required={required}
          placeholder={placeholder}
          value={fields[key]}
          onChange={(e) => change({ ...fields, [key]: e.target.value })}
        />
      </label>
    );
  }
  function next(n: number) {
    warn("");
    set(n);
  }
  async function submit() {
    if (busy) return;
    wait(true);
    warn("");
    try {
      if (step === 4) {
        const title = fields.direct.trim();
        if (!title || title.length > 160)
          throw Error("请输入 1–160 个字符的书名或 ISBN");
        save({
          title,
          author: "",
          isbn: isbnValue(title),
          edition: "",
          publisher: "",
          reason: "",
          demo: false,
          cover: "/cover.svg",
          sources: [],
        });
        next(3);
      } else if (step === 3) {
        if (!file) throw Error("请先选择文件");
        if (file.size > pdfBytes)
          throw Error("教材超过 " + pdfMB + " MB，请按章拆分文件");
        const query = new URLSearchParams({ printed, physical });
        const title = (customTitle ?? suggestedTitle).trim();
        if (!title) throw Error("请填写教材名称");
        // 默认重传保留已保存书名，用户明确编辑时才替换。
        if (!phone && customTitle !== undefined) query.set("customTitle", "1");
        const book = await request<Book>(
          "index?" + query,
          file.slice(0, file.size, "application/pdf"),
          undefined,
          { "x-study-title": encodeURIComponent(title) },
        );
        load(book, true);
      } else {
        if (
          step === 2 &&
          ![fields.direct, fields.feature, fields.teacher].some((x) => x.trim())
        )
          throw Error("请至少补充一条线索");
        const result = await request<Match>(
          "match-book",
          JSON.stringify(fields),
          settings.revision,
        );
        rememberSchool(fields.school.trim());
        save(result);
        next(1);
      }
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <Modal
        close={() => {
          if (!busy) close();
        }}
        title={
          [
            "智能匹配教材",
            "核对教材",
            "补充教材信息",
            candidate ? "查找与加载教材" : "上传本地 PDF 教材",
            "按书名或 ISBN 找书",
          ][step]
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {step === 4 && (
            <>
              {field("direct", "书名或 ISBN", "例如，Calculus Volume 1", true)}
              {sourceButton}
              <p>
                {settings.sourceState.enabled
                  .map((id) => labels[id])
                  .join(" · ") || "仅本地上传"}
              </p>
            </>
          )}
          {step === 0 && (
            <>
              {field("school", "学校名称", "例如，同济大学", true)}
              {field("major", "院系 / 专业", "例如，计算机科学与技术", true)}
              {field(
                "course",
                "当前学期 / 课程名称",
                "例如，大一上学期 · 高等数学",
                true,
              )}
              <p>
                {settings.service === "demo"
                  ? "当前为离线演示，仅展示候选流程。"
                  : settings.search === "off" &&
                      (textOnly(settings.service, settings.model) ||
                        ["glm", "compatible", "ollama"].includes(
                          settings.service,
                        ))
                    ? "当前模型仅根据线索推测，不联网。"
                    : "将使用所填课程信息联网查询教材。"}
              </p>
            </>
          )}
          {step === 1 && candidate && (
            <>
              <div className="bookcard">
                <img width="90" alt="教材封面占位图" src={candidate.cover} />
                <div>
                  <h3>{candidate.title}</h3>
                  <p>主编　{candidate.author}</p>
                  <p>{candidate.publisher}</p>
                  <p>{candidate.edition}</p>
                  <p>ISBN　{candidate.isbn || "待核对"}</p>
                </div>
              </div>
              <b>推测依据</b>
              <p>{candidate.reason}</p>
              <Sources items={candidate.sources} />
              {sourceButton}
              <p>确认后查询已启用的来源，站外检索链接需手动打开。</p>
              <div className="actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    change({
                      ...fields,
                      rejected: candidate.title + " " + candidate.edition,
                    });
                    next(2);
                  }}
                >
                  不是这本
                </button>
                <button
                  type="button"
                  className="primary"
                  onClick={() => next(3)}
                >
                  确认是这本 <ArrowRight />
                </button>
              </div>
            </>
          )}
          {step === 2 && (
            <>
              {field("teacher", "任课老师", "可选")}
              {field("feature", "教材封面特征", "例如，蓝色封面，有几何曲线")}
              {field(
                "direct",
                "或直接输入完整书名 / ISBN",
                "完整书名或 ISBN 编号",
              )}
            </>
          )}
          {step === 3 && (
            <>
              {candidate && (
                <>
                  <div className="flex justify-between items-center gap-2">
                    <h3>{candidate.title}</h3>
                    <div className="shrink-0">{sourceButton}</div>
                  </div>
                  <BookSearch
                    key={searchVersion}
                    sources={settings.sourceState}
                    configure={phone ? undefined : configure}
                    revealUpload={revealUpload}
                    book={candidate}
                    onSelect={(entry) => {
                      select(entry);
                      choose(undefined);
                      if (picker.current) {
                        picker.current.value = "";
                        picker.current.click();
                      }
                    }}
                    revision={settings.revision}
                    load={load}
                    busy={busy}
                    wait={wait}
                  />
                  <b className="block mb-2">上传本地 PDF</b>
                  {selected && (
                    <p>
                      导入为《{selected.title}》
                      <button
                        type="button"
                        className="try"
                        onClick={() => {
                          select(undefined);
                          setCustomTitle(undefined);
                        }}
                      >
                        取消选择
                      </button>
                    </p>
                  )}
                </>
              )}
              <input
                hidden
                type="file"
                ref={picker}
                accept="application/pdf,.pdf"
                onChange={(e) => choose(e.target.files?.[0])}
              />
              <button
                ref={drop}
                disabled={busy}
                className="drop"
                type="button"
                onClick={() => picker.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (busy) return;
                  warn("");
                  choose(e.dataTransfer.files[0]);
                }}
              >
                <UploadCloud size={30} />
                {file
                  ? file.name +
                    " · " +
                    (file.size < 1024 ** 2
                        ? Math.ceil(file.size / 1024) + " KB"
                        : (file.size / 1024 ** 2).toFixed(1) + " MB")
                  : "拖拽 PDF 到这里，或点击选择"}
                <small>仅上传有权使用的教材，最大 {pdfMB} MB</small>
                <small>扫描页在 Windows 本机识别，识别文字加密缓存</small>
              </button>
              {file && !phone && (
                <label>
                  教材名称
                  <input
                    required
                    maxLength={300}
                    value={customTitle ?? suggestedTitle}
                    placeholder="在书架中显示的名称"
                    disabled={busy}
                    onChange={(e) => setCustomTitle(e.target.value)}
                  />
                  <small>可自行修改，不会改变原 PDF 文件名。</small>
                </label>
              )}
              <h3 className="mt-5">校准页码</h3>
              <p>选同一页，填写书上印的页码与它在 PDF 中的位置。</p>
              <div className="flex gap-4">
                <label>
                  印刷页码
                  <input
                    type="number"
                    required
                    min="1"
                    value={printed}
                    onChange={(e) => p(e.target.value)}
                  />
                </label>
                <label>
                  对应 PDF 页码
                  <input
                    type="number"
                    required
                    min="1"
                    value={physical}
                    onChange={(e) => f(e.target.value)}
                  />
                </label>
              </div>
              <p>
                偏移量为 {Number(physical) - Number(printed)} 页。PDF
                和偏移量会保存在本机书架，下次打开自动恢复。已登录的局域网设备也能查看。
              </p>
            </>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {step !== 1 && (
            <div className="actions">
              <button
                type="button"
                disabled={busy}
                className="secondary"
                onClick={() => {
                  select(undefined);
                  choose(undefined);
                  if (step === 0 || step === 4) {
                    save(undefined);
                    next(3);
                  } else if (step === 3 && candidate)
                    next(lookup && !candidate.reason ? 4 : 1);
                  else next(0);
                }}
              >
                {step === 0 || step === 4
                  ? "直接上传 PDF"
                  : step === 3 && !candidate
                    ? "智能匹配"
                    : "上一步"}
              </button>
              <button className="primary" disabled={busy}>
                {busy ? (
                  <>
                    <LoaderCircle className="animate-spin" />
                    {step === 3 ? "正在加载教材" : "正在匹配"}
                  </>
                ) : step === 3 ? (
                  "加载教材"
                ) : step === 4 ? (
                  "查找教材"
                ) : step === 2 ? (
                  "重新检索"
                ) : (
                  "匹配教材"
                )}
              </button>
            </div>
          )}
        </form>
      </Modal>
      {config && (
        <SourceSettings
          settings={settings}
          school={fields.school}
          focus={config === "all" ? undefined : config}
          close={() => configure(null)}
          change={(s) => {
            if (config === "all") {
              select(undefined);
              refresh((v) => v + 1);
            }
            changeSettings(s);
          }}
        />
      )}
    </>
  );
}
