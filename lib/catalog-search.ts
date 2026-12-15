import { Failure } from "./http";
import {
  isbnValue,
  keyword,
  norm,
  type BookQuery,
  type CatalogEntry,
} from "./catalog";
import type { Candidate } from "./study";
// 只向固定目标发送书目请求。严禁把本机令牌转发给第三方或跟随重定向。
async function json(url: string, token?: string) {
  const res = await fetch(url, {
    headers: token
      ? { Authorization: "Bearer " + token }
      : { "User-Agent": "UniStudyAI/1.0" },
    redirect: token ? "error" : "follow",
    signal: AbortSignal.timeout(9000),
    cache: "no-store",
  });
  if (!res.ok)
    throw new Failure(
      (token ? "Z-Library 本机书目服务" : "书目服务") + " 返回 " + res.status,
      502,
    );
  return res.json();
}
const field = (s: unknown) =>
  typeof s === "string" || typeof s === "number"
    ? String(s).trim().slice(0, 240)
    : "";
const names = (a: unknown) =>
  Array.isArray(a)
    ? a.slice(0, 4).map(field).filter(Boolean).join("、")
    : field(a);
type Row = Record<string, unknown>;
function rows(items: unknown) {
  if (!Array.isArray(items)) throw new Failure("书目格式异常", 502);
  return items.filter(
    (x): x is Row => !!x && typeof x === "object" && !!field(x.title),
  );
}
// 匿名兼容接口仅查询元数据。拒绝接收上游下载地址、登录信息、书籍哈希等字段。
export async function zRecords(
  b: BookQuery,
  token: string,
): Promise<CatalogEntry[]> {
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(token))
    throw new Failure("请检查本机书目令牌");
  const port = Number(process.env.ZLIBRARY_LOCAL_PORT || 8000);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Failure("请检查本机书目服务端口");
  const params = new URLSearchParams({
    q: keyword(b),
    limit: "6",
    format: "pdf",
  });
  const data = await json(
    "http://127.0.0.1:" + port + "/v1/search?" + params,
    token,
  );
  return rows(data.books)
    .slice(0, 6)
    .map((item) => ({
      source: "Z-Library",
      title: field(item.title),
      author: names(item.authors),
      year: field(item.year),
      edition: field(item.edition),
      isbn:
        isbnValue(field(item.isbn13)) ||
        isbnValue(field(item.isbn10)) ||
        isbnValue(field(item.isbn)),
    }));
}
// Open Library 按作品返回聚合记录。仅当该记录包含所查 ISBN 时标注号码。
let lastLibrary = 0;
const recent = new Map<string, { at: number; items: CatalogEntry[] }>();
export async function libraryRecords(b: BookQuery): Promise<CatalogEntry[]> {
  const isbn = isbnValue(keyword(b));
  const query = new URLSearchParams({
    ...(isbn ? { isbn } : { title: b.title }),
    fields: "key,title,author_name,first_publish_year,isbn",
    limit: "6",
  });
  const key = query.toString(),
    cached = recent.get(key);
  if (cached && Date.now() - cached.at < 300000) return cached.items;
  if (Date.now() - lastLibrary < 1000)
    throw new Failure("Open Library 请求频繁，请稍后重试");
  lastLibrary = Date.now();
  const data = await json("https://openlibrary.org/search.json?" + key);
  const items = rows(data.docs)
    .slice(0, 6)
    .flatMap((item) => {
      const path = field(item.key);
      if (!/^\/works\/OL\d+W$/.test(path)) return [];
      const codes = Array.isArray(item.isbn)
        ? item.isbn.map((x) => isbnValue(field(x)))
        : [];
      return [
        {
          source: "Open Library",
          title: field(item.title),
          author: names(item.author_name),
          year: field(item.first_publish_year),
          edition: "",
          isbn: codes.includes(isbn) ? isbn : "",
          url: "https://openlibrary.org" + path,
        },
      ];
    });
  if (recent.size >= 32) recent.delete(recent.keys().next().value!);
  recent.set(key, { at: Date.now(), items });
  return items;
}
// OpenStax 目录不含完整 ISBN。按书名查找，只采用目录提供的官方 PDF，不猜测下载地址。
let catalog: { at: number; books: Row[] } | undefined;
export async function openstax(b: BookQuery): Promise<Omit<Candidate, "id">[]> {
  const title = norm(b.title);
  if (!title || isbnValue(b.title)) return [];
  if (!catalog || Date.now() - catalog.at > 3600000) {
    const data = await json("https://openstax.org/apps/cms/api/books");
    catalog = { at: Date.now(), books: rows(data.books) };
  }
  return catalog.books
    .flatMap((book) => {
      if (book.book_state !== "live" || !field(book.pdf_url)) return [];
      const t = norm(field(book.title));
      if (
        !t ||
        !(
          title === t ||
          (title.length >= 4 && (t.startsWith(title) || title.startsWith(t)))
        )
      )
        return [];
      try {
        const u = new URL(field(book.pdf_url));
        if (
          u.protocol !== "https:" ||
          !["assets.openstax.org", "openstax.org"].includes(u.host) ||
          u.username ||
          u.password ||
          !/\.pdf$/i.test(u.pathname)
        )
          return [];
        return [
          {
            title: field(book.title),
            domain: u.hostname,
            source: "OpenStax",
            url: u.href,
          },
        ];
      } catch {
        return [];
      }
    })
    .sort(
      (a, c) =>
        Number(norm(c.title) === title) - Number(norm(a.title) === title),
    )
    .slice(0, 6);
}
