import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  Download,
  FileText,
  FileUp,
  Files,
  LoaderCircle,
  Printer,
  Sparkles,
  X,
} from "lucide-react";
import { modes, noteMarkdown, type Mode } from "@/lib/note-modes";
import type { Digest, Material } from "@/lib/materials";
import type { Settings } from "@/lib/providers";
import {
  materialMB,
  materialTotalMB,
  materialCount,
  materialError,
  materialChars,
} from "@/lib/limits";
import { request } from "./Common";
import Markdown from "./Markdown";

// 两种复习方式各自保留文件，切换模式不会把提纲或教材带入独立请求。
export function FilePicker({
  files,
  change,
  busy,
  warn,
  outline = false,
}: {
  files: File[];
  change: (files: File[]) => void;
  busy: boolean;
  warn: (s: string) => void;
  outline?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [hover, setHover] = useState(false);
  function add(list: FileList | null) {
    if (!list?.length || busy) return;
    const all = [...files];
    for (const f of Array.from(list)) {
      if (
        !all.some(
          (x) =>
            x.name === f.name &&
            x.size === f.size &&
            x.lastModified === f.lastModified,
        )
      )
        all.push(f);
    }
    const problem = materialError(all, outline);
    if (problem) {
      warn(problem);
      return;
    }
    if (all.length === files.length) {
      warn("这些文件已在列表中");
      return;
    }
    change(all);
    warn("");
  }
  const size = (bytes: number) =>
    bytes < 1024 ** 2
      ? Math.ceil(bytes / 1024) + " KB"
      : (bytes / 1024 ** 2).toFixed(1) + " MB";
  return (
    <>
      <input
        hidden
        ref={input}
        multiple
        disabled={busy}
        type="file"
        accept={outline ? ".txt,.md,.docx,.pdf,.pptx" : ".pdf,.pptx"}
        onChange={(e) => {
          add(e.target.files);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        className={"drop material-drop" + (hover ? " hover" : "")}
        disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setHover(true);
        }}
        onDragLeave={() => setHover(false)}
        onDrop={(e) => {
          e.preventDefault();
          setHover(false);
          add(e.dataTransfer.files);
        }}
      >
        <FileUp />
        {files.length
          ? "继续添加文件"
          : outline
            ? "上传或拖入复习文件"
            : "选择或拖入多份资料"}
        <small>
          {outline ? "TXT · MD · DOCX · " : ""}PDF · PPTX　单份 ≤ {materialMB}{" "}
          MB
        </small>
        <small>
          最多 {materialCount} 份，合计 ≤ {materialTotalMB} MB
        </small>
      </button>
      {files.length > 0 && (
        <div className="material-list">
          <div>
            <span>
              已选择 {files.length} 份 ·{" "}
              {size(files.reduce((a, x) => a + x.size, 0))}
            </span>
            <button
              disabled={busy}
              onClick={() => {
                change([]);
                warn("");
              }}
            >
              清空
            </button>
          </div>
          {files.map((f, i) => (
            <div key={i}>
              <FileText size={16} />
              <span title={f.name}>{f.name}</span>
              <small>{size(f.size)}</small>
              <button
                disabled={busy}
                aria-label={"移除 " + f.name}
                onClick={() => {
                  change(files.filter((_, j) => j !== i));
                  warn("");
                }}
              >
                <X />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// 工作台级状态独立于教材 ID。更换教材时保留本次资料，刷新页面后释放。
function useDraft(settings: Settings) {
  const [independent, switchMode] = useState(false);
  const [files, select] = useState<File[]>([]),
    [error, warn] = useState(""),
    [progress, status] = useState("");
  const [mode, selectMode] = useState<Mode>("focus");
  const [withSources, setSources] = useState(false);
  const [result, show] = useState<Digest>(),
    [editing, edit] = useState(true);
  const active = useRef<AbortController | null>(null);
  const parsed = useRef(new WeakMap<File, Material>());
  useEffect(() => () => active.current?.abort(), []);
  function change(next: File[]) {
    select(next);
    show(undefined);
  }
  async function generate(local: boolean) {
    if (!files.length || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    warn("");
    let current = "";
    try {
      const sources: Material[] = [];
      let chars = 0;
      for (const [i, file] of files.entries()) {
        current = file.name;
        status("正在读取 " + (i + 1) + " / " + files.length + " · " + current);
        let source = parsed.current.get(file);
        if (!source) {
          const data = new FormData();
          data.set("file", file);
          source = await request<Material>(
            "materials/extract",
            data,
            settings.revision,
            undefined,
            signal,
          );
          parsed.current.set(file, source);
        }
        for (const page of source.pages) chars += page.length;
        if (chars > materialChars)
          throw Error(
            "正文合计超过 " + materialChars / 10000 + " 万字，请分次整理",
          );
        sources.push(source);
      }
      current = "";
      status(
        local
          ? "正在提取本地要点…"
          : "正在合并整理 " + files.length + " 份资料，长文件会分批处理…",
      );
      const value = await request<Digest>(
        "materials",
        JSON.stringify({ sources, local }),
        settings.revision,
        { "Content-Type": "application/json" },
        signal,
      );
      if (!signal.aborted) {
        show(value);
        edit(false);
      }
    } catch (e) {
      if (!signal.aborted)
        warn((current ? current + " · " : "") + (e as Error).message);
    } finally {
      active.current = null;
      status("");
    }
  }
  return {
    mode,
    selectMode,
    withSources,
    setSources,
    independent,
    switchMode,
    files,
    change,
    error,
    warn,
    progress,
    result,
    editing,
    edit,
    generate,
    cancel: () => active.current?.abort(),
    settings,
  };
}
const Context = createContext<ReturnType<typeof useDraft> | null>(null);
export function MaterialsProvider({
  settings,
  children,
}: {
  settings: Settings;
  children: ReactNode;
}) {
  const draft = useDraft(settings);
  return <Context.Provider value={draft}>{children}</Context.Provider>;
}
export function useMaterials() {
  const draft = useContext(Context);
  if (!draft) throw Error("资料整理面板未加载");
  return draft;
}
function save(text: string, mode: string) {
  const url = URL.createObjectURL(
    new Blob([text], { type: "text/markdown;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "复习资料-" + mode + ".md";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
// 仅在打印时将排版副本放在 body 下，避开分栏的滚动容器和固定高度。
export function MaterialsPanel() {
  const {
    mode,
    selectMode,
    withSources,
    setSources,
    files,
    change,
    error,
    warn,
    progress,
    result,
    editing,
    edit,
    generate,
    cancel,
    settings,
  } = useMaterials();
  const demo = settings.service === "demo";
  const busy = !!progress;
  const markdown = result ? noteMarkdown(result, mode, withSources) : "";
  const current = modes.find((m) => m.id === mode)!;
  const stats = result?.versions[mode];
  const ratio =
    result && stats
      ? Math.round((1 - stats.chars / result.inputChars) * 100)
      : 0;
  const panel = useRef<HTMLDivElement>(null);
  const [printing, print] = useState(false);
  useEffect(() => {
    panel.current?.parentElement?.scrollTo(0, 0);
  }, [editing, mode]);
  useEffect(() => {
    if (!printing) return;
    const done = () => print(false);
    document.body.classList.add("printing-notes");
    window.addEventListener("afterprint", done);
    const id = requestAnimationFrame(() => window.print());
    return () => {
      cancelAnimationFrame(id);
      document.body.classList.remove("printing-notes");
      window.removeEventListener("afterprint", done);
    };
  }, [printing]);
  const picker = (
    <div className="digest-options">
      <div className="digest-modes" role="group" aria-label="浓缩模式">
        {modes.map((m) => (
          <button
            key={m.id}
            type="button"
            aria-pressed={mode === m.id}
            onClick={() => selectMode(m.id)}
            title={m.hint}
          >
            <strong>{m.name}</strong>
            <small>
              精简 {m.min}–{m.max}%
            </small>
          </button>
        ))}
      </div>
      <div className="digest-controls">
        <span>
          {editing ? "目标比例，按完整要点取舍" : "切换版本不再调用模型"}
        </span>
        <button
          role="switch"
          type="button"
          aria-checked={withSources}
          onClick={() => setSources(!withSources)}
        >
          显示来源
          <i />
        </button>
      </div>
    </div>
  );
  return (
    <div ref={panel} className="material-panel">
      {editing || !result ? (
        <>
          <div className="exam-title">
            <span>
              <Files />
            </span>
            <div>
              <h2>合并整理复习资料</h2>
              <p>仅使用本次上传的文件，无需选择教材</p>
            </div>
          </div>
          {picker}
          <FilePicker {...{ files, change, busy, warn }} />
          <p className="exam-note">
            {demo
              ? "本地摘录会对原句去重、分类。配置模型后可合并近义考点，提炼公式和易错点。"
              : "仅将所选资料的文字发送给 " +
                settings.model +
                "，长文件会分批调用。不会读取教材或联网搜索。"}
            <br />
            支持 PDF 文字及本机 OCR、PPTX 文字层。图片课件可先转成 PDF。合计最多{" "}
            {materialChars / 10000} 万字。
          </p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {busy ? (
            <div className="material-busy" role="status">
              <LoaderCircle size={18} className="animate-spin" />
              <span>{progress}</span>
              <button className="try" onClick={cancel}>
                取消
              </button>
            </div>
          ) : (
            <>
              <button
                className="primary generate"
                disabled={!files.length}
                onClick={() => void generate(demo)}
              >
                <Sparkles />
                生成复习资料{demo ? "（本地摘录）" : ""}
              </button>
              {!demo && (
                <button
                  className="try mx-auto mt-3"
                  disabled={!files.length}
                  onClick={() => void generate(true)}
                >
                  本地摘录，不调用 API
                </button>
              )}
              {result && (
                <button
                  className="try mx-auto mt-3"
                  onClick={() => edit(false)}
                >
                  返回整理结果
                </button>
              )}
            </>
          )}
        </>
      ) : (
        <>
          {picker}
          <div className="material-actions">
            <button className="try" onClick={() => edit(true)}>
              调整资料
            </button>
            <button
              className="secondary"
              onClick={() => save(markdown, current.name)}
            >
              <Download />
              下载 Markdown
            </button>
            <button className="secondary" onClick={() => print(true)}>
              <Printer />
              打印 / PDF
            </button>
          </div>
          <p className="exam-note">
            {result.inputChars} → {stats?.chars} 字符 ·{" "}
            {ratio > 0 ? "精简 " + ratio + "%" : "已保留原文要点"} ·{" "}
            {files.length} 份资料 ·{" "}
            {result.local
              ? "本地原文摘录"
              : "AI 合并整理 · " + result.calls + " 次调用"}{" "}
            · 仅保留在当前页面，请及时下载
          </p>
          <Markdown text={markdown} />
          {printing &&
            createPortal(
              <article className="notes-output">
                <Markdown text={markdown} />
              </article>,
              document.body,
            )}
        </>
      )}
    </div>
  );
}
