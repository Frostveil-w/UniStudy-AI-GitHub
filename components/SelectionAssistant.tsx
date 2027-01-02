"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  Lightbulb,
  LoaderCircle,
  Scan,
  Sparkles,
  TextSelect,
  X,
} from "lucide-react";
import { request } from "./Common";
import Markdown from "./Markdown";
import { alignSelectionText } from "@/lib/selection-text";
import {
  clipSelection,
  fitPreview,
  pixelSelection,
  type Box,
} from "@/lib/selection-crop";
import { display, textOnly, type Settings } from "@/lib/providers";
import type { Book, Explanation } from "@/lib/schema";

type Picked = {
  pageNumber: number;
  selectedText?: string;
  imageBase64?: string;
  upper: boolean;
  space: number;
};
type Surface = HTMLCanvasElement | HTMLImageElement;

// 浮卡优先放在选区对面，空间不足时让卡片内部滚动。
function placement(rect: Box, view: DOMRect) {
  const above = rect.top - view.top,
    below = view.bottom - rect.top - rect.height;
  return {
    upper: above > below,
    space: Math.max(205, Math.max(above, below) - 24),
  };
}

// 只从目标页的原生像素裁图，边框、浮卡等界面元素不会进入截图。
function crop(surface: Surface, bounds: Box, rect: Box) {
  const w =
    surface instanceof HTMLImageElement ? surface.naturalWidth : surface.width;
  const h =
    surface instanceof HTMLImageElement
      ? surface.naturalHeight
      : surface.height;
  const part = pixelSelection(bounds, rect, w, h);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1800 / Math.max(part.width, part.height));
  canvas.width = Math.max(1, Math.round(part.width * scale));
  canvas.height = Math.max(1, Math.round(part.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error();
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(
    surface,
    part.left,
    part.top,
    part.width,
    part.height,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  const data = canvas.toDataURL("image/jpeg", 0.94);
  if (!data.startsWith("data:image/jpeg;") || data.length > 4 * 1024 ** 2)
    throw Error();
  return data;
}

function sheet(node: Node | null) {
  const el = node instanceof Element ? node : node?.parentElement;
  return el
    ?.closest<HTMLElement>(".textLayer")
    ?.closest<HTMLElement>("[data-pdf-page]");
}

export default function SelectionAssistant({
  view,
  book,
  settings,
  configure,
  compat,
  phone,
  close,
}: {
  view: RefObject<HTMLDivElement | null>;
  book: Book;
  settings: Settings;
  configure: () => void;
  compat: boolean;
  phone: boolean;
  close: () => void;
}) {
  const [box, setBox] = useState(compat || book.empty || !!book.scan);
  const [picked, select] = useState<Picked>();
  const [frame, draw] = useState<Box>();
  const [notice, warn] = useState("");
  const [answer, show] = useState<Explanation>();
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  const replace = useCallback((next?: Picked, message = "") => {
    active.current?.abort();
    active.current = null;
    setBusy(false);
    show(undefined);
    warn(message);
    select(next);
  }, []);
  useEffect(
    () => () => {
      active.current?.abort();
    },
    [],
  );
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
        if (picked) replace();
        else close();
      }
    }
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [picked, close, replace]);

  // 只接收本阅读器同一页内的文字，避免右栏问答或跨页选择带入错误上下文。
  useEffect(() => {
    const area = view.current!;
    if (box) return;
    const restoreText = alignSelectionText(area);
    function read() {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return;
      const range = sel.getRangeAt(0);
      const start = sheet(range.startContainer),
        end = sheet(range.endContainer);
      if (!start || !area.contains(start)) return;
      if (start !== end) return replace(undefined, "请在同一页内划选文字");
      const text = sel.toString().trim();
      if (!text) return;
      if (text.length > 4000)
        return replace(undefined, "请将选区缩短至 4000 字以内");
      const r = range.getBoundingClientRect(),
        v = area.getBoundingClientRect();
      replace({
        pageNumber: Number(start.dataset.pdfPage),
        selectedText: text,
        ...placement(r, v),
      });
    }
    // 兼容鼠标、键盘和触屏调整选区，预览不会自动调用模型。
    document.addEventListener("selectionchange", read);
    return () => {
      document.removeEventListener("selectionchange", read);
      restoreText();
    };
  }, [box, view, replace]);

  // 指针捕获保证移出画布仍能结束拖动，完成一次截图后恢复手机滚动。
  const drawing = box && !picked;
  useEffect(() => {
    if (!drawing) return;
    const area = view.current!;
    const reader = area.parentElement!;
    let drag:
      | {
          id: number;
          page: number;
          surface: Surface;
          bounds: Box;
          start: { x: number; y: number };
        }
      | undefined;
    const point = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY });
    function cancel() {
      if (drag && area.hasPointerCapture(drag.id))
        area.releasePointerCapture(drag.id);
      drag = undefined;
      draw(undefined);
    }
    function begin(e: PointerEvent) {
      if (!e.isPrimary || e.button !== 0 || !(e.target instanceof Element))
        return;
      const page = e.target.closest<HTMLElement>("[data-pdf-page]");
      const surface = page?.querySelector<Surface>("canvas, img.page-preview");
      if (
        !page ||
        !surface ||
        !surface.width ||
        (surface instanceof HTMLImageElement && !surface.naturalWidth)
      )
        return;
      const rect = surface.getBoundingClientRect();
      const bounds =
        surface instanceof HTMLImageElement
          ? fitPreview(rect, surface.naturalWidth, surface.naturalHeight)
          : rect;
      if (
        e.clientX < bounds.left ||
        e.clientX > bounds.left + bounds.width ||
        e.clientY < bounds.top ||
        e.clientY > bounds.top + bounds.height
      )
        return;
      e.preventDefault();
      warn("");
      area.setPointerCapture(e.pointerId);
      drag = {
        id: e.pointerId,
        page: Number(page.dataset.pdfPage),
        surface,
        bounds,
        start: point(e),
      };
    }
    function move(e: PointerEvent) {
      if (!drag || e.pointerId !== drag.id) return;
      const rect = clipSelection(drag.bounds, drag.start, point(e));
      const origin = reader.getBoundingClientRect();
      draw({
        ...rect,
        left: rect.left - origin.left,
        top: rect.top - origin.top,
      });
    }
    function finish(e: PointerEvent) {
      if (!drag || drag.id !== e.pointerId) return;
      const { start, surface, bounds, page } = drag;
      cancel();
      const rect = clipSelection(bounds, start, point(e));
      if (rect.width < 10 || rect.height < 8)
        return warn("选区太小，请拖动框选完整公式");
      const v = area.getBoundingClientRect();
      try {
        replace({
          pageNumber: page,
          imageBase64: crop(surface, bounds, rect),
          ...placement(rect, v),
        });
      } catch {
        warn("截取失败，请等页面加载完成后缩小选区重试");
      }
    }
    area.classList.add("formula-drawing");
    area.addEventListener("pointerdown", begin);
    area.addEventListener("pointermove", move);
    area.addEventListener("pointerup", finish);
    area.addEventListener("pointercancel", cancel);
    area.addEventListener("lostpointercapture", cancel);
    area.addEventListener("scroll", cancel);
    window.addEventListener("resize", cancel);
    return () => {
      area.classList.remove("formula-drawing");
      area.removeEventListener("pointerdown", begin);
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerup", finish);
      area.removeEventListener("pointercancel", cancel);
      area.removeEventListener("lostpointercapture", cancel);
      area.removeEventListener("scroll", cancel);
      window.removeEventListener("resize", cancel);
      cancel();
    };
  }, [drawing, view, replace]);

  async function explain() {
    if (!picked || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    warn("");
    const { pageNumber, selectedText, imageBase64 } = picked;
    try {
      const data = await request<Explanation>(
        "explain-selection",
        JSON.stringify({
          bookId: book.id,
          pageNumber,
          selectedText,
          imageBase64,
        }),
        settings.revision,
        { "Content-Type": "application/json" },
        controller.signal,
      );
      if (!controller.signal.aborted) show(data);
    } catch (error) {
      if (!controller.signal.aborted)
        warn(error instanceof Error ? error.message : "解释失败，请重试");
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }
  function mode(value: boolean) {
    window.getSelection()?.removeAllRanges();
    replace();
    setBox(value);
  }
  const unavailable =
    settings.service === "demo" ||
    (box && textOnly(settings.service, settings.model));
  const hint = box ? "拖动框选公式或段落" : "划选同一页文字，扫描页请用框选";
  return (
    <>
      <div className="formula-bar">
        {!compat && (
          <button aria-pressed={!box} onClick={() => mode(false)}>
            <TextSelect />
            划词
          </button>
        )}
        <button aria-pressed={box} onClick={() => mode(true)}>
          <Scan />
          {compat ? "框选解释" : "框选"}
        </button>
        <span role="status">
          {picked ? "PDF 第 " + picked.pageNumber + " 页" : notice || hint}
        </span>
        <button className="icon" aria-label="退出公式助手" onClick={close}>
          <X />
        </button>
      </div>
      {frame && <div className="formula-frame" style={frame} />}
      {picked && (
        <aside
          className={"formula-card" + (picked.upper ? " above" : "")}
          style={{
            maxHeight:
              "min(54%, calc(100% - var(--bar) - 72px), " +
              picked.space +
              "px)",
          }}
          aria-label="公式与符号助手"
        >
          <div className="formula-title">
            <Sparkles />
            <b>公式与符号助手</b>
            <small>PDF {picked.pageNumber}</small>
            <button
              className="icon"
              aria-label="关闭解释卡片"
              onClick={() => mode(box)}
            >
              <X />
            </button>
          </div>
          <div className="formula-body" aria-live="polite">
            {!answer && (
              <>
                {picked.imageBase64 ? (
                  <img src={picked.imageBase64} alt="当前框选截图" />
                ) : (
                  <blockquote>{picked.selectedText}</blockquote>
                )}
                {unavailable ? (
                  <p>
                    {settings.service === "demo"
                      ? "请先启用 AI 模型。"
                      : "框选需要视觉模型。"}
                    {phone && "请在电脑端配置。"}
                  </p>
                ) : (
                  <p>
                    {display(settings.service)}{" "}
                    将收到选区和本页、前后页的可用文本。
                  </p>
                )}
                {notice && <p role="alert">{notice}</p>}
                <div className="formula-actions">
                  <button className="secondary" onClick={() => mode(box)}>
                    {busy ? "取消" : "重新选择"}
                  </button>
                  {unavailable ? (
                    !phone && (
                      <button className="primary" onClick={configure}>
                        API 设置
                      </button>
                    )
                  ) : (
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={explain}
                    >
                      {busy ? (
                        <LoaderCircle className="animate-spin" />
                      ) : (
                        <Sparkles />
                      )}
                      {busy ? "正在解释…" : notice ? "重试" : "AI 解释"}
                    </button>
                  )}
                </div>
              </>
            )}
            {answer && (
              <>
                <h3>白话解读</h3>
                <Markdown text={answer.plain_translation} />
                {answer.symbol_breakdown.length > 0 && (
                  <div className="formula-table">
                    <table aria-label="符号含义">
                      <thead>
                        <tr>
                          <th>符号</th>
                          <th>含义</th>
                          <th>单位或领域</th>
                        </tr>
                      </thead>
                      <tbody>
                        {answer.symbol_breakdown.map((item, i) => (
                          <tr key={i}>
                            <td>
                              <Markdown text={item.symbol} />
                            </td>
                            <td>
                              <Markdown text={item.meaning} />
                            </td>
                            <td>
                              <Markdown text={item.unit_or_domain} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="formula-tip">
                  <Lightbulb />
                  <Markdown text={answer.intuition_tip} />
                </div>
                <div className="formula-actions">
                  <button className="secondary" onClick={() => mode(box)}>
                    继续选择
                  </button>
                  <button className="primary" onClick={close}>
                    返回阅读
                  </button>
                </div>
              </>
            )}
          </div>
        </aside>
      )}
    </>
  );
}
