import {
  BookPlus,
  Copy,
  Download,
  ExternalLink,
  FileUp,
  Library,
  BookMarked,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";
import { useRef, useState, useEffect, useEffectEvent } from "react";
import {
  isbnValue,
  portalLink,
  type CatalogEntry,
  type PortalId,
  type SourceState,
} from "@/lib/catalog";
import type { Book, Match } from "@/lib/schema";
import type { Discovery, Candidate } from "@/lib/study";
import { request } from "./Common";
// 查询只读候选，必须点击下载才写文件。手动上传不依赖网络结果。
export default function BookSearch({
  book,
  sources,
  configure,
  revealUpload,
  onSelect,
  revision,
  load,
  busy,
  wait,
}: {
  book: Match;
  sources: SourceState;
  configure?: (id: PortalId) => void;
  revealUpload: () => void;
  onSelect: (entry: CatalogEntry) => void;
  revision: string;
  load: (b: Book) => void;
  busy: boolean;
  wait: (v: boolean) => void;
}) {
  const [found, set] = useState<Discovery>(),
    [retry, again] = useState(0);
  const [error, warn] = useState(""),
    [loading, start] = useState("");
  const [copied, feedback] = useState("");
  const stale = useRef<string | null>(null);
  const isbn = isbnValue(book.isbn) || isbnValue(book.title);
  const link = (id: PortalId) =>
    sources.enabled.includes(id)
      ? portalLink(id, sources[id], book)
      : undefined;
  const z = link("zlibrary"),
    campus = link("campus");
  async function copy(value: string, forCampus = false) {
    try {
      await navigator.clipboard.writeText(value);
      feedback(
        forCampus
          ? "已复制 " + value + "，可在图书馆搜索框按 Ctrl+V 粘贴。"
          : "已复制 " + value,
      );
    } catch {
      feedback("浏览器未允许复制，请手动复制 " + value);
    }
  }
  // 站外快捷配置不重复触发付费搜索。重试时始终使用最新的设置版本。
  const currentRevision = useEffectEvent(() => revision);
  useEffect(() => {
    let alive = true;
    stale.current = null;
    // 延迟到当前提交结束，避开开发模式重挂载引起的重复计费。
    const timer = setTimeout(() => {
      function search() {
        const sent = currentRevision();
        request<Discovery>(
          "search-pdf",
          JSON.stringify({
            title: book.title,
            author: book.author,
            isbn: book.isbn,
            edition: book.edition,
          }),
          sent,
        )
          .then((result) => {
            if (alive) set(result);
          })
          .catch((e) => {
            if (!alive) return;
            const message = e instanceof Error ? e.message : "";
            // 站外快捷配置可能在查询进行中更新设置。旧版本请求会在服务端
            // 校验阶段被拒绝，尚未触发任何搜索，因此用最新版本重试一次。
            if (message.includes("API 设置已变更或过期")) {
              if (currentRevision() !== sent) {
                search();
                return;
              }
              // 设置保存响应可能比过期提示更晚到达，等新版本传入后再重试。
              stale.current = sent;
            }
            set({
              candidates: [],
              records: [],
              portals: [],
              warnings: [message || "查询失败，请重试或上传本地 PDF。"],
            });
          });
      }
      search();
    }, 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [book, retry]);
  useEffect(() => {
    if (stale.current !== null && stale.current !== revision) {
      stale.current = null;
      set(undefined);
      again((v) => v + 1);
    }
  }, [revision]);
  async function download(item: Candidate) {
    if (busy) return;
    wait(true);
    start(item.id);
    warn("");
    try {
      const data = await request<Omit<Book, "title">>(
        "download-pdf",
        JSON.stringify({ id: item.id }),
        revision,
      );
      load({ ...data, title: book.title });
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
      start("");
    }
  }
  return (
    <div className="search-area">
      <div className="flex justify-between items-center">
        <b>公开 PDF 来源</b>
        {found && (
          <button
            className="try"
            type="button"
            disabled={busy}
            onClick={() => {
              warn("");
              stale.current = null;
              set(undefined);
              again(retry + 1);
            }}
          >
            <RefreshCw />
            重新搜索
          </button>
        )}
      </div>
      {!found ? (
        <p className="flex items-center gap-2">
          <LoaderCircle size={16} className="animate-spin" />
          正在查询教材来源…
        </p>
      ) : (
        <>
          {found.candidates.length ? (
            <>
              <p>
                下载前请核对版权许可与教材版本。文件会保存在本机
                public/downloads 目录。
              </p>
              <div className="candidate-list">
                {found.candidates.map((item) => (
                  <div key={item.id}>
                    <div>
                      <a
                        target="_blank"
                        rel="noopener noreferrer"
                        href={item.url}
                      >
                        {item.title} <ExternalLink size={13} />
                      </a>
                      <small>
                        {item.domain} · {item.source}
                      </small>
                    </div>
                    <button
                      className="try"
                      type="button"
                      disabled={busy}
                      onClick={() => download(item)}
                    >
                      {loading === item.id ? (
                        <>
                          <LoaderCircle className="animate-spin" />
                          下载并索引中
                        </>
                      ) : (
                        <>
                          <Download />
                          下载并打开
                        </>
                      )}
                    </button>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p>没有找到符合公开来源条件的直链，可直接上传本地文件。</p>
          )}
          {found.records.length > 0 && (
            <section className="catalog-items">
              <b>核对书目</b>
              <p>请核对作者和版次。选择书目后，从本机导入有权使用的 PDF。</p>
              <div className="candidate-list">
                {found.records.map((row, i) => (
                  <div key={i}>
                    <div>
                      {row.url ? (
                        <a
                          target="_blank"
                          rel="noopener noreferrer"
                          href={row.url}
                        >
                          {row.title} <ExternalLink size={13} />
                        </a>
                      ) : (
                        <strong>{row.title}</strong>
                      )}
                      <small className="block">
                        {[row.author, row.year, row.edition, row.isbn]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                      <small>
                        {row.source} ·{" "}
                        <span style={{ color: "var(--violet)" }}>
                          {row.match}
                        </span>
                      </small>
                    </div>
                    <button
                      type="button"
                      className="try"
                      disabled={busy}
                      onClick={() => onSelect(row)}
                    >
                      <BookPlus />
                      导入 PDF
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
          {found.warnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </>
      )}
      <section className="source-fallback">
        <h3>没找到满意的公开 PDF？换这两个渠道</h3>
        <div className="source-choices">
          <div>
            {z ? (
              <a href={z.url} target="_blank" rel="noopener noreferrer">
                <BookMarked />
                <span>
                  去 Z-Library 搜索《{book.title}》
                  <small>{new URL(z.url).hostname}</small>
                </span>
                <ExternalLink />
              </a>
            ) : (
              <button
                type="button"
                disabled={busy || !configure}
                onClick={() => configure?.("zlibrary")}
              >
                <BookMarked />
                <span>
                  去 Z-Library 搜索《{book.title}》
                  <small>{configure ? "配置检索域名" : "请在电脑端配置"}</small>
                </span>
              </button>
            )}
          </div>
          <div>
            {campus ? (
              <a
                href={campus.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void copy(campus.query, true)}
              >
                <Library />
                <span>
                  去本校图书馆查找
                  <small>
                    {new URL(campus.url).hostname} ·{" "}
                    {campus.prefilled ? "带入并复制关键词" : "自动复制关键词"}
                  </small>
                </span>
                <ExternalLink />
              </a>
            ) : (
              <button
                type="button"
                disabled={busy || !configure}
                onClick={() => configure?.("campus")}
              >
                <Library />
                <span>
                  去本校图书馆查找
                  <small>
                    {configure ? "配置图书馆入口" : "请在电脑端配置"}
                  </small>
                </span>
              </button>
            )}
          </div>
        </div>
        <div className="source-tools">
          <button
            type="button"
            className="try"
            onClick={() => void copy(isbn || book.title)}
          >
            <Copy />
            {isbn ? "复制 ISBN" : "复制书名"}
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={revealUpload}
          >
            <FileUp />
            拖入已下载的 PDF
          </button>
        </div>
        {copied && (
          <p role="status" className="copy-feedback">
            {copied}
          </p>
        )}
      </section>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
