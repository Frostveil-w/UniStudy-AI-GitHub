import katex from "katex";
import type { Source } from "@/lib/schema";
import { X } from "lucide-react";
import { useEffect, useRef } from "react";
// 只让 KaTeX 生成 HTML，普通回答始终作为 React 文本节点渲染。
export function MathText({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$)/g).map((s, i) => {
        if (i % 2 === 0) return <span key={i}>{s}</span>;
        const block = s.startsWith("$$"),
          k = block ? 2 : 1;
        return (
          <span
            key={i}
            className={block ? "formula" : ""}
            dangerouslySetInnerHTML={{
              __html: katex.renderToString(s.slice(k, -k), {
                displayMode: block,
                throwOnError: false,
                trust: false,
                maxSize: 12,
                maxExpand: 400,
              }),
            }}
          />
        );
      })}
    </>
  );
}
export function Sources({ items }: { items: Source[] }) {
  return items.length ? (
    <div className="sources">
      联网来源{" "}
      {items.map((x, i) => (
        <a href={x.url} target="_blank" rel="noopener noreferrer" key={i}>
          {x.title}
        </a>
      ))}
    </div>
  ) : null;
}
export async function request<T>(
  url: string,
  body: BodyInit,
  revision?: string,
  extra?: Record<string, string>,
  signal?: AbortSignal,
) {
  const r = await fetch("/api/" + url, {
    method: "POST",
    signal,
    body,
    headers: revision
      ? {
          ...extra,
          "x-study-profile": revision,
          ...(url === "settings" ? { "Content-Type": "application/json" } : {}),
        }
      : extra,
    redirect: "error",
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "请求失败");
  return data as T;
}
// 原生对话框提供键盘焦点管理与 Esc 关闭。
export function Modal({
  className,
  title,
  close,
  children,
}: {
  className?: string;
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      className={className}
      ref={ref}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      aria-label={title}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="modal">
        <div className="flex items-center justify-between mb-5">
          <h2>{title}</h2>
          <button onClick={close} aria-label="关闭" className="icon">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
