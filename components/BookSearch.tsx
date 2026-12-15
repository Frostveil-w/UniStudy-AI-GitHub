import { Copy, BookPlus } from "lucide-react";
import type { CatalogEntry, PortalLink } from "@/lib/catalog";
// 站外链接需要用户主动点击，查询词只来自书目。
function Portal({ link }: { link: PortalLink }) {
  const [status, set] = useState("");
  return (
    <div className="portal-row">
      <a target="_blank" rel="noopener noreferrer" href={link.url}>
        {link.source} <ExternalLink size={13} />
        <small>
          {new URL(link.url).hostname} ·{" "}
          {link.prefilled ? "带入关键词" : "打开首页"}
        </small>
      </a>
      <button
        type="button"
        className="try"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(link.query);
            set("已复制");
          } catch {
            set("请手动复制");
          }
        }}
      >
        <Copy />
        {status || "复制关键词"}
      </button>
      {status === "请手动复制" && <code>{link.query}</code>}
    </div>
  );
}
import { useState, useEffect } from "react";
import { Download, ExternalLink, LoaderCircle, RefreshCw } from "lucide-react";
import type { Book, Match } from "@/lib/schema";
import type { Discovery, Candidate } from "@/lib/study";
import { request } from "./Common";
// 查询只读候选，必须点击下载才写文件。手动上传不依赖网络结果。
export default function BookSearch({
  book,
  onSelect,
  revision,
  load,
  busy,
  wait,
}: {
  book: Match;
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
  useEffect(() => {
    let alive = true;
    // 延迟到当前提交结束，避开开发模式重挂载引起的重复计费。
    const timer = setTimeout(() => {
      request<Discovery>(
        "search-pdf",
        JSON.stringify({
          title: book.title,
          author: book.author,
          isbn: book.isbn,
          edition: book.edition,
        }),
        revision,
      )
        .then((result) => {
          if (alive) set(result);
        })
        .catch((e) => {
          if (alive)
            set({
              candidates: [],
              records: [],
              portals: [],
              warnings: [e.message || "查询失败，请重试或上传本地 PDF。"],
            });
        });
    }, 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [book, revision, retry]);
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
          {(found.portals.length > 0 || found.records.length > 0) && (
            <section className="catalog-items">
              <b>核对书目</b>
              <p>请核对作者和版次。选择书目后，从本机导入有权使用的 PDF。</p>
              {found.portals.map((link) => (
                <Portal key={link.source} link={link} />
              ))}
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
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
