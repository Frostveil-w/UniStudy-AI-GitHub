import { useEffect, useState } from "react";
import { BookOpen, Pencil, Trash2, LoaderCircle } from "lucide-react";
import type { Book, ShelfItem, ShelfState } from "@/lib/schema";
import { sample } from "@/lib/sample";

// 小型校准请求允许在页面关闭后完成。按用户操作顺序提交，避免旧偏移覆盖新值。
let writes = Promise.resolve();
export function shelf(
  command:
    | { action: "restore" | "list" }
    | { action: "remove" | "select" | "rescan"; id: string }
    | { action: "rename"; id: string; title: string }
    | { action: "page"; id: string; page: number }
    | { action: "offset"; id: string; offset: number },
) {
  const perform = async () => {
    const r = await fetch("/api/library", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(command),
      keepalive: command.action === "offset" || command.action === "page",
    });
    const data = await r.json();
    if (!r.ok) throw Error(data.error || "无法访问本机书架");
    return data as ShelfState;
  };
  const result = writes.then(perform);
  if (command.action !== "list" && command.action !== "restore")
    writes = result.then(
      () => {},
      () => {},
    );
  return result;
}
// 阅读位置按浏览器保存物理页，调偏移后仍留在原文位置。
export function lastPage(b: Book) {
  if (b.id === "sample") return 144;
  if (b.saved) {
    if (b.page && b.page <= b.count) return b.page;
    try {
      const page = Number(localStorage.getItem("study.page." + b.id));
      if (Number.isInteger(page) && page >= 1 && page <= b.count) return page;
    } catch {
      /* 禁用站点存储时仍能从本机恢复原书和偏移 */
    }
  }
  return Math.max(1, b.offset + 1);
}

export default function Bookshelf({
  current,
  phone,
  load,
  renamed,
}: {
  current: Book;
  phone: boolean;
  load: (book: Book) => void;
  renamed: (id: string, title: string) => void;
}) {
  const [items, setItems] = useState<ShelfItem[]>(),
    [editing, edit] = useState(""),
    [title, type] = useState(""),
    [confirm, choose] = useState(""),
    [pending, setPending] = useState(""),
    [error, warn] = useState("");
  useEffect(() => {
    let alive = true;
    shelf({ action: "list" })
      .then((s) => {
        if (alive) setItems(s.items);
      })
      .catch((e) => {
        if (alive) warn(e.message);
      });
    return () => {
      alive = false;
    };
  }, []);
  // 改名不触发切书，保留阅读位置、对话与当前复习地图。
  async function renameBook(id: string) {
    if (pending || !title.trim()) return;
    setPending(id);
    warn("");
    try {
      const result = await shelf({ action: "rename", id, title: title.trim() });
      setItems(result.items);
      renamed(id, title.trim());
      edit("");
    } catch (e) {
      warn((e as Error).message);
    } finally {
      setPending("");
    }
  }
  async function perform(action: "select" | "remove", id: string) {
    setPending(id);
    warn("");
    try {
      const result = await shelf({ action, id });
      if (action === "select" && result.book) {
        load(result.book);
        return;
      }
      if (action === "remove") {
        try {
          localStorage.removeItem("study.page." + id);
        } catch {}
        if (id === current.id) {
          load(sample);
          return;
        }
      }
      setItems(result.items);
      choose("");
    } catch (e) {
      warn((e as Error).message);
    } finally {
      setPending("");
    }
  }
  return (
    <section className="shelf">
      <div className="flex items-center justify-between">
        <h3>本机书架{items ? " · " + items.length : ""}</h3>
        <small>自动保存教材与页码偏移</small>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!items && !error ? (
        <p>正在读取书架…</p>
      ) : items?.length === 0 ? (
        <p>上传本地 PDF 后，下次打开会自动恢复上次的教材。</p>
      ) : null}
      <div className="shelf-list">
        {items?.map((item) => {
          const currentBook = item.id === current.id;
          const offset = currentBook ? current.offset : item.offset;
          return (
            <div
              key={item.id}
              className={"shelf-row" + (currentBook ? " reading" : "")}
            >
              <div className="flex items-center">
                <button
                  className="shelf-open"
                  title={item.title}
                  aria-label={"打开 " + item.title}
                  aria-current={currentBook ? "true" : undefined}
                  disabled={!!pending || currentBook}
                  onClick={() => perform("select", item.id)}
                >
                  {pending === item.id ? (
                    <LoaderCircle className="animate-spin" />
                  ) : (
                    <BookOpen />
                  )}
                  <span className="min-w-0">
                    <b className="block truncate">{item.title}</b>
                    <small>
                      {item.count} 页 · 偏移 {offset > 0 ? "+" : ""}
                      {offset}
                      {currentBook ? " · 正在阅读" : ""}
                    </small>
                  </span>
                </button>
                {!phone && (
                  <button
                    type="button"
                    className="icon"
                    title="重命名教材"
                    aria-label={"重命名 " + item.title}
                    disabled={!!pending}
                    onClick={() => {
                      warn("");
                      choose("");
                      type(item.title);
                      edit(item.id);
                    }}
                  >
                    <Pencil />
                  </button>
                )}
                <button
                  className="icon"
                  hidden={phone}
                  title="从书架移除"
                  disabled={!!pending}
                  aria-label={"移除 " + item.title}
                  onClick={() => {
                    edit("");
                    choose(confirm === item.id ? "" : item.id);
                  }}
                >
                  <Trash2 />
                </button>
              </div>
              {editing === item.id && (
                <form
                  className="shelf-rename"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void renameBook(item.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      edit("");
                    }
                  }}
                >
                  <input
                    aria-label="新教材名称"
                    autoFocus
                    required
                    maxLength={300}
                    value={title}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => type(e.target.value)}
                    disabled={!!pending}
                  />
                  <button
                    type="button"
                    className="try"
                    disabled={!!pending}
                    onClick={() => {
                      warn("");
                      edit("");
                    }}
                  >
                    取消
                  </button>
                  <button
                    className="primary"
                    disabled={!title.trim() || !!pending}
                  >
                    保存
                  </button>
                </form>
              )}
              {confirm === item.id && (
                <div className="shelf-confirm">
                  <p>
                    确定移除这本教材及其偏移量？只删除本机书架副本，原文件不受影响。
                  </p>
                  <div className="flex gap-2 justify-end">
                    <button
                      className="secondary"
                      disabled={!!pending}
                      onClick={() => choose("")}
                    >
                      取消
                    </button>
                    <button
                      className="secondary text-red-700"
                      disabled={!!pending}
                      onClick={() => perform("remove", item.id)}
                    >
                      确认移除
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
