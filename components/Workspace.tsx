"use client";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Smartphone,
  KeyRound,
  Search,
  SlidersHorizontal,
  ChevronDown,
  History,
  Settings,
  Upload,
  RefreshCw,
  BookMarked,
  GraduationCap,
} from "lucide-react";
import { Modal, request } from "./Common";
import { display, type Settings as ApiState } from "@/lib/providers";
import ApiSettings from "./ApiSettings";
import SourceSettings from "./SourceSettings";
import Matcher from "./Matcher";
import Bookshelf, { shelf, lastPage } from "./Bookshelf";
import Chat from "./Chat";
import { MaterialsProvider } from "./Materials";
import PhoneLink, { useInstall } from "./PhoneLink";
import { useStudySync, type Incoming } from "./StudySync";
import { sample } from "@/lib/sample";
import type { Book } from "@/lib/schema";
// pdf.js 不参与服务端渲染。
const Reader = dynamic(() => import("./Reader"), {
  ssr: false,
  loading: () => <div className="reader" />,
});
export default function Workspace({
  initial,
  phone,
}: {
  initial: ApiState;
  phone: boolean;
}) {
  useInstall();
  const [settings, change] = useState(initial);
  const service = settings.service;
  // 访问工作台时延长本浏览器的长期配置有效期。
  useEffect(() => {
    if (initial.persistent)
      fetch("/api/settings", { cache: "no-store" }).catch(() => {});
  }, [initial.persistent]);
  // 切换标签页之后重新读取公开状态，避免沿用过期配置。
  async function configure() {
    if (phone) {
      open("phone");
      return;
    }
    try {
      const response = await fetch("/api/settings", { cache: "no-store" });
      if (response.ok) change(await response.json());
    } catch {
      /* 断网时保留现有状态，提交时显示错误 */
    }
    open("api");
  }
  const [book, setBook] = useState(sample),
    [target, jump] = useState<{ page: number; remote?: boolean }>({
      page: 144,
    });
  const [restoring, setRestoring] = useState(true),
    [notice, warn] = useState("");
  // 先恢复最近一本教材，避免示例 PDF 先渲染，也避免首次挂载写回默认偏移。
  useEffect(() => {
    let alive = true;
    shelf({ action: "restore" })
      .then((data) => {
        if (!alive) return;
        if (data.book) {
          setBook(data.book);
          jump({ page: lastPage(data.book) });
        }
        if (data.warning) warn(data.warning);
      })
      .catch(() => {
        if (alive) warn("暂时无法恢复本机教材，请点击顶部书名检查书架。");
      })
      .finally(() => {
        if (alive) setRestoring(false);
      });
    return () => {
      alive = false;
    };
  }, []);
  function calibrate(offset: number) {
    if (offset === book.offset) return;
    setBook((b) => ({ ...b, offset }));
    if (book.saved || (connected && book.id === "sample")) {
      warn("");
      shelf({ action: "offset", id: book.id, offset }).catch(() =>
        warn("偏移量未保存，请检查本机服务并重新调整。"),
      );
    }
  }
  const [rescanning, retryScan] = useState(false),
    [scanError, scanWarning] = useState("");
  // 重试只更新扫描状态，不切书、不重置阅读位置或对话。
  async function rescan() {
    if (!book.saved || rescanning || book.scan?.phase === "running") return;
    retryScan(true);
    scanWarning("");
    try {
      const result = await shelf({ action: "rescan", id: book.id });
      const fresh = result.book;
      if (fresh)
        setBook((b) =>
          b.id === fresh.id ? { ...fresh, offset: b.offset } : b,
        );
    } catch (e) {
      scanWarning((e as Error).message);
    } finally {
      retryScan(false);
    }
  }
  async function sampleBook() {
    try {
      await shelf({ action: "select", id: "sample" });
      load(sample);
    } catch (e) {
      close();
      warn((e as Error).message);
    }
  }
  // 扫描教材先显示阅读器，再增量更新识别进度。切换教材时停止轮询旧任务。
  useEffect(() => {
    if (book.scan?.phase !== "running") return;
    let stopped = false,
      timer: ReturnType<typeof setTimeout>;
    const id = book.id;
    async function poll() {
      try {
        const data = await request<Pick<Book, "empty" | "textPages" | "scan">>(
          "index-status",
          JSON.stringify({ book: id }),
        );
        if (stopped) return;
        setBook((b) => (b.id === id ? { ...b, ...data } : b));
        if (data.scan?.phase !== "running") return;
      } catch {
        if (stopped) return;
      }
      timer = setTimeout(poll, 1800);
    }
    timer = setTimeout(poll, 900);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [book.id, book.scan?.phase]);
  const [dialog, open] = useState(""),
    [focus, expand] = useState(false),
    [mobile, show] = useState(false);
  const [large, bigger] = useState(false);
  // 小屏重新打开时回到刷新前所在的一侧，不改变切书和页码联动行为。
  useEffect(() => {
    try {
      if (sessionStorage.getItem("unistudy:mobile") === "chat") show(true);
    } catch {
      /* 浏览器禁止存储时沿用默认布局 */
    }
  }, []);
  useEffect(() => {
    if (restoring) return;
    try {
      sessionStorage.setItem("unistudy:mobile", mobile ? "chat" : "reader");
    } catch {
      /* 不影响阅读 */
    }
  }, [restoring, mobile]);
  useEffect(
    () => () => {
      if (book.url.startsWith("blob:")) URL.revokeObjectURL(book.url);
    },
    [book.url],
  );
  function close() {
    open("");
  }
  // 学校名只保留在当前工作台，便于再次打开书源设置时查找图书馆。
  const [school, rememberSchool] = useState("");
  function load(b: Book, imported = false) {
    warn(
      imported
        ? "PDF 已导入。请核对印刷页码，在阅读器顶部「偏移」中校准 Offset（当前 " +
            b.offset +
            " 页）。"
        : "",
    );
    scanWarning("");
    deliver(undefined);
    setBook(b);
    jump({ page: lastPage(b) });
    close();
    show(false);
    expand(false);
  }
  const [incoming, deliver] = useState<Incoming>();
  const observed = useRef({ id: "", page: 0, offset: 0 });
  const { connected, online, refresh } = useStudySync(
    book,
    restoring,
    phone,
    (data, other) => {
      const current = data.current;
      if (phone && data.revision !== settings.revision) {
        fetch("/api/settings", { cache: "no-store" })
          .then(async (res) => {
            if (res.ok) change(await res.json());
          })
          .catch(() => {});
      }
      if (
        current &&
        current.id !== book.id &&
        (book.saved || book.id === "sample")
      ) {
        if (other || current.id === "sample") {
          const selected = other || sample;
          setBook(selected);
          jump({ page: lastPage(selected), remote: true });
          observed.current = { id: "", page: 0, offset: 0 };
          deliver(undefined);
        }
        return;
      }
      if (
        current &&
        current.id === book.id &&
        (book.saved || book.id === "sample")
      ) {
        if (current.title && current.title !== book.title && phone)
          setBook((b) =>
            b.id === current.id ? { ...b, title: current.title! } : b,
          );
        const old = observed.current;
        // 仅在远端进度确有变化时跳转，避免轮询打断本地滚动。
        if (
          current.page &&
          (old.id !== book.id
            ? book.page !== current.page
            : old.page !== current.page)
        )
          jump({ page: current.page, remote: true });
        if (
          current.offset !== undefined &&
          (old.id !== book.id || old.offset !== current.offset) &&
          current.offset !== book.offset
        )
          setBook((b) =>
            b.id === book.id ? { ...b, offset: current.offset! } : b,
          );
        observed.current = {
          id: book.id,
          page: current.page || 0,
          offset: current.offset || 0,
        };
      }
      if (data.turns?.length) {
        deliver({ book: book.id, turns: data.turns });
        expand(false);
      }
    },
  );
  function locate(n: number) {
    show(false);
    jump({ page: n });
  }
  if (restoring)
    return (
      <main className="shelf-loading" role="status">
        <BookOpen />
        正在打开本机书架…
      </main>
    );
  return (
    <main
      className={
        (focus ? "focus " : "") +
        (mobile ? "chatOnly " : "") +
        (large ? "large" : "")
      }
    >
      <header>
        <div className="brand">
          <svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true">
            <defs>
              <linearGradient id="logo" x2="1" y2="1">
                <stop stopColor="#9072ff" />
                <stop offset="1" stopColor="#5135dd" />
              </linearGradient>
            </defs>
            <rect
              x="1"
              y="1"
              width="38"
              height="38"
              rx="11"
              fill="url(#logo)"
            />
            <path
              d="M7 12Q13 11 19 16V31Q13 27 7 27ZM21 16Q24 13 27 13V17L33 15V27Q26 27 21 31Z"
              fill="white"
            />
            <path
              d="M29 5Q30 10 35 11Q30 12 29 17Q28 12 23 11Q28 10 29 5"
              fill="white"
            />
          </svg>
          <strong>
            UniStudy <em>AI</em>
          </strong>
        </div>
        <i className="sep" />
        <button
          className="course"
          onClick={() => open("books")}
          title="更换教材"
        >
          <BookOpen />
          <b>{book.title}</b>
          <ChevronDown size={16} />
        </button>
        {book.id === "sample" && <span className="example">示例教材</span>}
        <div className="ml-auto flex items-center gap-3">
          <button
            className={"phone-link" + (connected ? " connected" : "")}
            aria-label={phone ? "设备连接" : "手机连接"}
            title={phone ? "设备连接" : "手机连接"}
            onClick={() => open("phone")}
          >
            <Smartphone />
            <span>
              {phone
                ? connected
                  ? "已连接"
                  : "重连中"
                : connected
                  ? online
                    ? online + " 台在线"
                    : "等待连接"
                  : "手机连接"}
            </span>
          </button>
          {!phone && (
            <button
              className="api-open"
              onClick={configure}
              title="API 设置"
              aria-label="API 设置"
            >
              <KeyRound />
              <span>{service === "demo" ? "API 设置" : display(service)}</span>
            </button>
          )}
          <button
            className="secondary upload"
            aria-label="上传教材"
            onClick={() => open("upload")}
          >
            <Upload />
            <span>上传教材</span>
          </button>
          <button
            className="icon"
            title="历史记录"
            onClick={() => {
              expand(false);
              show(true);
              open("history");
            }}
          >
            <History />
          </button>
          <button
            className="icon"
            title="学习设置"
            onClick={() => open("settings")}
          >
            <Settings />
          </button>
          <i className="sep" />
          <img
            className="avatar"
            width="36"
            height="36"
            alt="学生头像"
            src="/avatar.svg"
          />
        </div>
      </header>
      <nav>
        <button className={!mobile ? "on" : ""} onClick={() => show(false)}>
          教材阅读
        </button>
        <button
          className={mobile ? "on" : ""}
          onClick={() => {
            // 专注阅读会隐藏对话面板，切到助手前先退出，避免移动端两栏都隐藏。
            expand(false);
            show(true);
          }}
        >
          AI 学习助手
        </button>
      </nav>
      {notice && (
        <div role="alert" className="shelf-notice">
          {notice}
          <button onClick={() => warn("")}>知道了</button>
        </div>
      )}
      <div className="panels">
        <Reader
          settings={settings}
          configure={configure}
          phone={phone}
          visible={!mobile}
          linked={connected}
          key={book.id}
          book={book}
          target={target}
          focus={focus}
          expand={() => expand(!focus)}
          changeOffset={calibrate}
        />
        <MaterialsProvider settings={settings}>
          <Chat
            linked={connected}
            key={"chat-" + book.id}
            book={book}
            locate={locate}
            setOffset={calibrate}
            incoming={incoming}
            history={dialog === "history"}
            close={close}
            settings={settings}
            configure={configure}
          />
        </MaterialsProvider>
      </div>
      {["upload", "match", "lookup"].includes(dialog) && (
        <Matcher
          school={school}
          rememberSchool={rememberSchool}
          phone={phone}
          settings={settings}
          close={close}
          load={load}
          direct={dialog === "upload"}
          lookup={dialog === "lookup"}
          changeSettings={change}
        />
      )}
      {dialog === "phone" && (
        <PhoneLink phone={phone} close={close} refresh={refresh} />
      )}
      {dialog === "api" && (
        <ApiSettings settings={settings} change={change} close={close} />
      )}
      {dialog === "origins" && (
        <SourceSettings
          school={school}
          settings={settings}
          change={change}
          close={() => open("books")}
        />
      )}
      {dialog === "books" && (
        <Modal title="教材管理" close={close}>
          <Bookshelf
            phone={phone}
            current={book}
            load={load}
            renamed={(id, title) =>
              setBook((b) => (b.id === id ? { ...b, title } : b))
            }
          />
          {!book.saved && (
            <p>
              正在阅读《{book.title}》 · {book.count} 页 · 偏移 {book.offset}
            </p>
          )}
          {book.textPages !== undefined && (
            <p>
              已提取文字 {book.textPages} / {book.count} 页。
              {book.scan?.phase === "running" ? "正在识别扫描页。" : ""}
            </p>
          )}
          {!phone && book.saved && book.scan && (
            <>
              <button
                className="secondary my-2"
                disabled={rescanning || book.scan.phase === "running"}
                onClick={rescan}
              >
                <RefreshCw
                  className={
                    rescanning || book.scan.phase === "running"
                      ? "animate-spin"
                      : ""
                  }
                />
                {rescanning
                  ? "正在准备识别…"
                  : book.scan.phase === "running"
                    ? "本机识别中 " + book.scan.done + " / " + book.scan.total
                    : "重新识别教材"}
              </button>
              {scanError && (
                <p className="error" role="alert">
                  {scanError}
                </p>
              )}
            </>
          )}
          <p>切换教材会清空当前对话和书签。</p>
          <div className="menu">
            <button onClick={() => open("match")}>
              <GraduationCap />
              更换教材 · 智能匹配
            </button>
            <button onClick={() => open("lookup")}>
              <Search />
              按书名或 ISBN 找书
            </button>
            <button hidden={phone} onClick={() => open("origins")}>
              <SlidersHorizontal />
              教材来源
              <span className="ml-auto text-xs text-gray-500">
                {settings.sourceState.enabled.length} 个已启用
              </span>
            </button>
            <button onClick={() => open("upload")}>
              <Upload />
              上传本地 PDF 教材
            </button>
            {book.id !== "sample" && (
              <button onClick={sampleBook}>
                <BookMarked />
                打开高等数学示例
              </button>
            )}
          </div>
        </Modal>
      )}
      {dialog === "settings" && (
        <Modal title="学习设置" close={close}>
          <h3>问答字号</h3>
          <div className="flex gap-3 my-4">
            <button
              className={!large ? "primary" : "secondary"}
              onClick={() => bigger(false)}
            >
              标准
            </button>
            <button
              className={large ? "primary" : "secondary"}
              onClick={() => bigger(true)}
            >
              大字
            </button>
          </div>
          <h3>AI 服务 · {display(service)}</h3>
          <p>
            {service === "demo"
              ? "选择智谱 GLM、DeepSeek、OpenAI、Gemini 或兼容接口并添加密钥，即可解答新题。"
              : "当前模型为 " +
                settings.model +
                "。题目、题图、部分对话和命中的教材片段将发送给所选服务。"}
          </p>
          <button className="primary my-3" onClick={configure}>
            <KeyRound />
            API 设置
          </button>
          <p>
            本机书架会自动保存上传的 PDF
            和偏移量。点击顶部书名可管理教材。手机连接期间，阅读位置和新问答会在设备之间同步。
          </p>
          <button className="secondary mt-4" onClick={() => open("match")}>
            <RefreshCw />
            更换教材
          </button>
        </Modal>
      )}
    </main>
  );
}
