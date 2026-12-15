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
export function portalURL(template: string, query: string) {
  // 替换前后要求域名一致，禁止在域名、账号或协议中插值。
  if (
    !/^https:\/\/[a-z0-9.-]+(?:[/?#]|$)/i.test(template) ||
    /[\s\\]/.test(template)
  )
    return;
  try {
    const u = new URL(template.replaceAll("{q}", encodeURIComponent(query)));
    if (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      u.hostname.includes(".") &&
      !/[?&](?:token|api_key|access_token|password|session)=/i.test(template)
    )
      return u.href;
  } catch {}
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
