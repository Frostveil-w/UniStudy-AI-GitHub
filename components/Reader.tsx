"use client";
import { useEffect, useState, useRef, useLayoutEffect } from "react";
type PdfEngine = typeof import("react-pdf");
import {
  List,
  ScanText,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Maximize,
  Minimize,
  X,
} from "lucide-react";
import SelectionAssistant from "./SelectionAssistant";
import type { Settings } from "@/lib/providers";
import { shelf } from "./Bookshelf";
import OffsetControl from "./OffsetControl";
import type { Book } from "@/lib/schema";
// 电脑端按需加载 PDF.js。手机端独立使用图片阅读器，避免解析不兼容的脚本。
const options = {
  cMapUrl: "/pdfjs/cmaps/",
  cMapPacked: true,
  standardFontDataUrl: "/pdfjs/standard_fonts/",
  wasmUrl: "/pdfjs/wasm/",
};
// 本机书架支持分段读取，跳到上百页时无需先传完整本教材。
const shelfOptions = {
  ...options,
  rangeChunkSize: 1024 * 1024,
  disableStream: true,
  disableAutoFetch: true,
};
function fittedWidth(el: HTMLDivElement) {
  const width = el.clientWidth;
  return Math.min(850, width - (width < 540 ? 24 : Math.round(width * 0.115)));
}
export default function Reader({
  book,
  settings,
  configure,
  phone,
  visible,
  linked,
  target,
  focus,
  expand,
  changeOffset,
}: {
  book: Book;
  settings: Settings;
  configure: () => void;
  phone: boolean;
  visible: boolean;
  linked: boolean;
  target: { page: number; remote?: boolean };
  focus: boolean;
  expand: () => void;
  changeOffset: (n: number) => void;
}) {
  const [page, setPage] = useState(target.page),
    [zoom, setZoom] = useState(100),
    [width, setWidth] = useState(0);
  const [marks, setMarks] = useState<number[]>([]),
    [list, setList] = useState(false);
  const [assistant, setAssistant] = useState(false);
  const canPreview = book.saved || book.id === "sample";
  const [compat, switchReader] = useState(
    !!canPreview &&
      (phone ||
        new URLSearchParams(location.search).get("reader") === "compat"),
  );
  const [engine, setEngine] = useState<PdfEngine>();
  const [failed, fail] = useState(false);
  const [ready, setReady] = useState(compat),
    [ratio, setRatio] = useState(820 / 600);
  const [draft, setDraft] = useState<string | null>(null),
    [flash, setFlash] = useState(0);
  const measured = useRef(false);
  function fallback() {
    if (canPreview) {
      switchReader(true);
      setReady(true);
    } else fail(true);
  }
  useEffect(() => {
    if (compat) return;
    let alive = true;
    import("react-pdf")
      .then((module) => {
        if (!alive) return;
        module.pdfjs.GlobalWorkerOptions.workerSrc =
          "/pdfjs/build/pdf.worker.min.mjs";
        setEngine(module);
      })
      .catch(() => {
        if (alive) fallback();
      });
    return () => {
      alive = false;
    };
  }, [compat]);
  function measure(image: HTMLImageElement) {
    if (measured.current || !image.naturalWidth) return;
    measured.current = true;
    setRatio(image.naturalHeight / image.naturalWidth);
  }
  const stored = useRef(book.id === "sample" ? 144 : book.page);
  const syncPage = book.saved || (linked && book.id === "sample");
  const view = useRef<HTMLDivElement>(null),
    last = useRef(target);
  const w = Math.round((width * zoom) / 100),
    h = Math.round(w * ratio),
    stride = h + 20;
  const printed = page - book.offset;
  const label = (n: number) =>
    n > book.offset ? "P." + (n - book.offset) : "PDF " + n;
  useLayoutEffect(() => {
    const el = view.current!;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth > 0) setWidth(fittedWidth(el));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // 重排时浏览器会先压缩滚动范围，再更新画布。稳定两帧后再接收滚动页码。
  const resizing = useRef(false);
  useLayoutEffect(() => {
    if (!ready || !w) return;
    resizing.current = true;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        resizing.current = false;
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      resizing.current = false;
    };
  }, [ready, stride, visible]);
  // 每页占固定的滚动槽，只挂载视口附近的画布。混合页幅时等比缩小。
  function go(n: number, smooth = true) {
    const value = Math.max(1, Math.min(book.count, n));
    setList(false);
    setPage(value);
    const el = view.current;
    if (!el) return;
    const top = (value - 1) * stride;
    // 长距离跳转只平滑滚动最后一小段，避免沿途解码数百张扫描图。
    if (smooth && Math.abs(top - el.scrollTop) > stride * 4) {
      el.scrollTo({
        top: top - Math.sign(top - el.scrollTop) * Math.min(180, stride / 3),
        behavior: "instant",
      });
    }
    el.scrollTo({ top, behavior: smooth ? "smooth" : "instant" });
  }
  useLayoutEffect(() => {
    // 手机聊天面板隐藏阅读器期间，远端跳页可能只更新了页码，重新显示时校正滚动位置。
    if (ready && w && view.current?.clientHeight) go(page, false);
  }, [ready, stride, visible]);
  useEffect(() => {
    if (last.current !== target) {
      if (target.remote) stored.current = target.page;
      go(target.page, !target.remote);
      setFlash(Date.now());
    }
    last.current = target;
  }, [target]);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(0), 1300);
    return () => clearTimeout(t);
  }, [flash]);
  // 记住的是 PDF 物理页，避免偏移变更让阅读位置错位。
  useEffect(() => {
    if (!ready || !book.saved) return;
    try {
      localStorage.setItem("study.page." + book.id, String(page));
    } catch {
      /* 站点存储不可用时忽略阅读位置 */
    }
  }, [ready, book.id, book.saved, page]);
  // 滚动停止后才落盘，远端推送的物理页无需重复写回。
  useEffect(() => {
    if (!ready || !syncPage || page === stored.current) return;
    let sent = false;
    function save() {
      if (sent) return;
      sent = true;
      stored.current = page;
      void shelf({ action: "page", id: book.id, page }).catch(() => {
        if (stored.current === page) stored.current = undefined;
      });
    }
    const timer = setTimeout(save, 350);
    window.addEventListener("pagehide", save);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", save);
    };
  }, [page, ready, book.id, syncPage]);
  const marked = marks.includes(page);
  const pages = ready && w > 0 && (
    <div
      style={{
        height:
          stride * book.count +
          Math.max(0, (view.current?.clientHeight || 0) - stride),
        width: w,
        position: "relative",
        margin: "auto",
      }}
    >
      {[page, page + 1, page - 1, page + 2, page - 2]
        .filter((n) => n >= 1 && n <= book.count)
        .map((n) => (
          <div
            className={"sheet " + (flash && target.page === n ? "flash" : "")}
            key={n}
            data-pdf-page={n}
            style={{ width: w, height: h, top: (n - 1) * stride }}
          >
            {compat ? (
              <PhonePage
                book={book.id}
                n={n}
                active={n === page}
                measure={measure}
              />
            ) : (
              engine && (
                <FitPage
                  Page={engine.Page}
                  n={n}
                  w={w}
                  h={h}
                  fallback={fallback}
                />
              )
            )}
          </div>
        ))}
    </div>
  );
  const Document = engine?.Document;
  return (
    <section className="reader">
      <div className="bar tools">
        <div className="flex items-center gap-2">
          <button
            className={"tool " + (list ? "on" : "")}
            title="目录与书签"
            onClick={() => {
              setAssistant(false);
              setList(!list);
            }}
          >
            <List />
            <span className="toolLabel">目录</span>
          </button>
          <button
            className={"icon " + (marked ? "on" : "")}
            title={marked ? "取消书签" : "添加书签"}
            onClick={() =>
              setMarks(
                marked ? marks.filter((x) => x !== page) : [...marks, page],
              )
            }
          >
            <Bookmark fill={marked ? "currentColor" : "none"} />
          </button>
          <button
            className={"tool explain-toggle " + (assistant ? "on" : "")}
            title="框选/划词解释"
            aria-label="框选/划词解释"
            aria-pressed={assistant}
            onClick={() => {
              setList(false);
              setAssistant(!assistant);
            }}
          >
            <ScanText />
            <span>公式助手</span>
          </button>
        </div>
        <div className="flex items-center gap-1">
          <button
            className="icon"
            title="上一页"
            disabled={page === 1}
            onClick={() => go(page - 1)}
          >
            <ChevronLeft />
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (draft) go(Number(draft) + (printed > 0 ? book.offset : 0));
              setDraft(null);
              (document.activeElement as HTMLElement)?.blur();
            }}
          >
            <input
              aria-label="页码"
              className="pageNo"
              inputMode="numeric"
              value={draft ?? (printed > 0 ? printed : page)}
              onFocus={(e) => e.target.select()}
              onChange={(e) =>
                setDraft(e.target.value.replace(/\D/g, "").slice(0, 4))
              }
              onBlur={() => setDraft(null)}
              title={
                "PDF 第 " +
                page +
                " 页，当前按" +
                (printed > 0 ? "印刷" : "PDF") +
                "页码跳转"
              }
            />
          </form>
          <span className="total">
            /　{printed > 0 ? book.count - book.offset : book.count}
          </span>
          <button
            className="icon"
            title="下一页"
            disabled={page === book.count}
            onClick={() => go(page + 1)}
          >
            <ChevronRight />
          </button>
          <i className="sep" />
          <button
            className="icon"
            title="缩小"
            disabled={zoom <= 60}
            onClick={() => setZoom(zoom - 10)}
          >
            <Minus />
          </button>
          <button
            className="zoom"
            title="恢复适宽"
            onClick={() => setZoom(100)}
          >
            {zoom}%
          </button>
          <button
            className="icon"
            title="放大"
            disabled={zoom >= 200}
            onClick={() => setZoom(zoom + 10)}
          >
            <Plus />
          </button>
        </div>
        <div className="flex items-center gap-2">
          <OffsetControl
            offset={book.offset}
            page={page}
            count={book.count}
            change={changeOffset}
          />
          <button
            className="icon expand"
            onClick={expand}
            title={focus ? "退出专注阅读" : "专注阅读"}
          >
            {focus ? <Minimize /> : <Maximize />}
          </button>
        </div>
      </div>
      {assistant && (
        <SelectionAssistant
          key={String(compat)}
          view={view}
          book={book}
          settings={settings}
          configure={configure}
          compat={compat}
          phone={phone}
          close={() => setAssistant(false)}
        />
      )}
      {list && (
        <aside className="outline">
          <div className="flex justify-between items-center">
            <b>教材目录</b>
            <button className="icon" onClick={() => setList(false)}>
              <X />
            </button>
          </div>
          {book.sections.length === 0 && <p>没有识别到章节标题</p>}
          {book.sections.map((s) => (
            <button key={s.page} onClick={() => go(s.page)}>
              {s.name}
              <small>{label(s.page)}</small>
            </button>
          ))}
          <b>书签</b>
          {marks.length ? (
            marks.map((n) => (
              <button key={n} onClick={() => go(n)}>
                {label(n)}
              </button>
            ))
          ) : (
            <p>点击工具栏的书签图标保存当前页</p>
          )}
        </aside>
      )}
      <div
        className="viewport"
        ref={view}
        onScroll={(e) => {
          // 隐藏面板或 PDF 重新挂载时，浏览器可能临时将滚动位置归零。
          const el = e.currentTarget;
          if (
            !ready ||
            !w ||
            !el.clientHeight ||
            resizing.current ||
            fittedWidth(el) !== width ||
            el.scrollHeight + 1 < stride * book.count
          )
            return;
          const n = Math.min(
            book.count,
            1 +
              Math.floor(
                (e.currentTarget.scrollTop +
                  Math.min(h * 0.45, e.currentTarget.clientHeight * 0.5)) /
                  stride,
              ),
          );
          setPage(Math.max(1, n));
        }}
      >
        {compat ? (
          pages
        ) : failed ? (
          <p role="alert">
            暂时无法打开此文件，请在电脑端将 PDF 加入书架后重试。
          </p>
        ) : Document ? (
          <Document
            suspense={false}
            file={book.url}
            options={book.saved ? shelfOptions : options}
            loading="正在打开教材…"
            onLoadError={fallback}
            onSourceError={fallback}
            error="正在切换兼容阅读…"
            onLoadSuccess={async (pdf) => {
              try {
                const first = await pdf.getPage(target.page);
                const v = first.getViewport({ scale: 1 });
                setRatio(v.height / v.width);
                setReady(true);
              } catch {
                fallback();
              }
            }}
          >
            {pages}
          </Document>
        ) : (
          "正在打开教材…"
        )}
      </div>
    </section>
  );
}
// 相邻页延迟一点加载，连续翻页时优先显示当前页。失败后可以单独重试。
function PhonePage({
  book,
  n,
  active,
  measure,
}: {
  book: string;
  n: number;
  active: boolean;
  measure: (img: HTMLImageElement) => void;
}) {
  const [attempt, retry] = useState(0);
  const [status, set] = useState<"loading" | "ready" | "error">("loading");
  const [start, load] = useState(active);
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (start) return;
    if (active) {
      load(true);
      return;
    }
    const timer = setTimeout(() => load(true), 260);
    return () => clearTimeout(timer);
  }, [active, start]);
  useEffect(() => {
    if (active && status === "ready" && image.current) measure(image.current);
  }, [active, status, measure]);
  return (
    <>
      {status !== "ready" && (
        <div className="page-state" role="status">
          {status === "error" ? (
            <>
              <span>第 {n} 页加载失败，请确认电脑仍在线。</span>
              <button
                className="secondary"
                onClick={() => {
                  set("loading");
                  retry((x) => x + 1);
                }}
              >
                重新加载此页
              </button>
              <a href="/">重新连接工作台</a>
            </>
          ) : (
            <span>正在加载第 {n} 页…</span>
          )}
        </div>
      )}
      {start && status !== "error" && (
        <img
          key={attempt}
          ref={image}
          alt={"教材 PDF 第 " + n + " 页"}
          className="page-preview"
          draggable={false}
          src={
            "/api/preview/" +
            book +
            "/" +
            n +
            (attempt ? "?retry=" + attempt : "")
          }
          onLoad={() => set("ready")}
          onError={() => set("error")}
        />
      )}
    </>
  );
}
function FitPage({
  n,
  w,
  h,
  Page,
  fallback,
}: {
  n: number;
  w: number;
  h: number;
  Page: PdfEngine["Page"];
  fallback: () => void;
}) {
  const [aspect, set] = useState(0);
  return (
    <Page
      suspense={false}
      pageNumber={n}
      onLoadError={fallback}
      onRenderError={fallback}
      width={aspect ? Math.min(w, h / aspect) : w}
      onLoadSuccess={(page) => {
        const v = page.getViewport({ scale: 1 });
        set(v.height / v.width);
      }}
      renderAnnotationLayer={false}
      devicePixelRatio={Math.min(2, window.devicePixelRatio || 1)}
      loading=""
      error="该页无法显示"
    />
  );
}
