import { z } from "zod";
// 所有来源共用一套设置。站外模板只在用户点击时打开，服务器不访问自定义站点。
export const labels = {
  serper: "Serper",
  tavily: "Tavily",
  archive: "Internet Archive",
  openstax: "OpenStax",
  openlibrary: "Open Library",
  zlibrary: "Z-Library",
  campus: "学校图书馆",
} as const;
export type SourceId = keyof typeof labels;
export const sourceIds = Object.keys(labels) as SourceId[];
export const SourceList = z
  .array(z.enum(sourceIds))
  .max(sourceIds.length)
  .transform((xs) => [...new Set(xs)]);
export type Engine = "serper" | "tavily";
export type PortalId = "zlibrary" | "campus";

// 兼容旧模板和浏览器地址栏中已编码的占位符。省略协议时只补 HTTPS。
export function normalizePortal(input: string) {
  const value = input
    .trim()
    .replace(
      /%7b(query|q)%7d/gi,
      (_, key: string) => "{" + key.toLowerCase() + "}",
    );
  return /^[a-z0-9.-]+\.[a-z0-9-]+(?::\d+)?(?:[/?#]|$)/i.test(value)
    ? "https://" + value
    : value;
}
const placeholder = /\{(?:query|q)\}/g;
export function portalURL(input: string, query: string, kind?: PortalId) {
  const template = normalizePortal(input);
  if (
    !/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:[/?#]|$)/i.test(template) ||
    /[\s\\\x00-\x1F\x7F]/.test(template) ||
    /[{}]/.test(template.replace(placeholder, ""))
  )
    return;
  try {
    const root = new URL(template.replace(placeholder, "test"));
    if (
      root.username ||
      root.password ||
      !root.hostname.includes(".") ||
      root.hostname
        .split(".")
        .some((part) => !part || part.startsWith("-") || part.endsWith("-")) ||
      Array.from(root.searchParams.keys()).some((key) =>
        /^(token|api_key|access_token|password|session|cookie|authorization)$/i.test(
          key,
        ),
      ) ||
      /[#?&](?:token|api_key|access_token|password|session|cookie|authorization)=/i.test(
        template,
      )
    )
      return;
    const term = query.trim();
    const encoded = encodeURIComponent(term);
    // 域名模式走 /s/，原有自定义检索路径仍按模板生成。学校首页不附加关键词。
    if (
      kind === "zlibrary" &&
      /^\/+$/u.test(root.pathname) &&
      !root.search &&
      !root.hash
    ) {
      if (!term || term === "." || term === "..") return;
      return root.origin + "/s/" + encoded;
    }
    if (!term && template.includes("{")) return;
    const result = new URL(template.replace(placeholder, () => encoded));
    if (result.origin === root.origin) return result.href;
  } catch {
    /* 无效端口、非法字符等由设置面板提示用户修正 */
  }
}

export function schoolSearch(school: string, engine: "baidu" | "google") {
  if (!school.trim()) return;
  const base =
    engine === "baidu"
      ? "https://www.baidu.com/s?wd="
      : "https://www.google.com/search?q=";
  return base + encodeURIComponent(school.trim() + " 图书馆 电子资源");
}

export const Portal = z
  .string()
  .trim()
  .max(600)
  .refine((x) => !x || !!portalURL(x, "test"));
export type SourcePrefs = {
  enabled: SourceId[];
  zlibrary: string;
  campus: string;
};
export type SourceState = SourcePrefs & {
  available: Engine[];
  hasZToken: boolean;
  localToken: boolean;
};
export type SourcePlan = SourcePrefs & {
  keys: Partial<Record<Engine, string>>;
  token: string;
};
export type BookQuery = {
  title: string;
  author: string;
  isbn: string;
  edition: string;
};
export type CatalogEntry = {
  source: string;
  title: string;
  author: string;
  year: string;
  isbn: string;
  edition: string;
  url?: string;
  match?: string;
};
export type PortalLink = {
  source: string;
  url: string;
  query: string;
  prefilled: boolean;
};
export function isbnValue(s: string) {
  const code = s
    .replace(/^ISBN(?:-1[03])?\s*[:：]?\s*/i, "")
    .replace(/[\s-]/g, "")
    .toUpperCase();
  return /^(?:\d{9}[\dX]|97[89]\d{10})$/.test(code) ? code : "";
}
export function keyword(book: BookQuery) {
  return isbnValue(book.isbn) || isbnValue(book.title) || book.title;
}
// 别名和子串仅用于召回，ISBN 以记录实际包含的号码为准，避免把相近版本标为精确匹配。
export function norm(s: string) {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}
export function rank(book: BookQuery, item: CatalogEntry) {
  const isbn = isbnValue(book.isbn) || isbnValue(book.title);
  if (isbn && isbnValue(item.isbn) === isbn)
    return { score: 100, match: "ISBN 一致" };
  const t = norm(book.title),
    title = norm(item.title);
  const author = norm(book.author),
    edition = norm(book.edition);
  const tags: string[] = [];
  let score = 0;
  if (t && t === title) {
    tags.push("书名一致");
    score += 40;
  } else if (t && title && (t.includes(title) || title.includes(t))) {
    tags.push("书名相近");
    score += 10;
  }
  if (author && norm(item.author).includes(author)) {
    tags.push("作者相符");
    score += 15;
  }
  if (edition && edition === norm(item.edition)) {
    tags.push("版本相符");
    score += 20;
  }
  if (isbn && isbnValue(item.isbn)) return { score: 0, match: "ISBN 不同" };
  return { score, match: tags.join(" · ") || "待核对" };
}

// 设置面板、前端快捷入口和 API 使用同一规则。旧模板保留 ISBN 优先的约定。
export function portalLink(
  id: PortalId,
  input: string,
  book: BookQuery,
): PortalLink | undefined {
  const template = normalizePortal(input);
  const domain = id === "zlibrary" && /^https:\/\/[^/?#]+\/*$/i.test(template);
  const query = domain ? book.title.trim() : keyword(book).trim();
  const url = portalURL(template, query, id);
  if (url)
    return {
      source: labels[id],
      url,
      query,
      prefilled: domain || template.includes("{"),
    };
}
