import { pdfBytes } from "./limits";
import {
  labels,
  portalURL,
  rank,
  keyword,
  type CatalogEntry,
  type PortalLink,
  type SourcePlan,
} from "./catalog";
import { libraryRecords, openstax, zRecords } from "./catalog-search";
import type { Candidate } from "./study";
import type { SearchConfig } from "./session";
import { searchWeb } from "./search";
import { Failure } from "./http";
import { z } from "zod";
export const FindBook = z.object({
  title: z.string().trim().min(1).max(180),
  author: z.string().trim().max(150).default(""),
  edition: z.string().trim().max(120).default(""),
  isbn: z.string().max(48).default(""),
});
type BookInfo = z.infer<typeof FindBook>;
type Entry = Omit<Candidate, "id">;
// 只接受公开 HTTPS 文件。来源域名和许可证线索用于初筛，用户仍需核实授权及版本。
export function publicURL(input: string, pdf = true) {
  const url = new URL(input);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.hostname.endsWith(".") ||
    !url.hostname.includes(".") ||
    url.hostname.endsWith(".local") ||
    url.hostname.endsWith(".localhost") ||
    url.href.length > 3000 ||
    (pdf && !/\.pdf$/i.test(url.pathname))
  )
    throw new Failure("不是可用的公开 PDF 直链");
  url.hash = "";
  return url;
}
const openLicense =
  /creativecommons\.org\/(?:publicdomain|licenses)|creative commons|public domain|开放授权|公有领域|\bCC[- ](?:BY|0)\b/i;
function approved(host: string, excerpt: string) {
  const trusted = [
    "openstax.org",
    "open.umn.edu",
    "ocw.mit.edu",
    "libretexts.org",
    "open.edu",
    "openintro.org",
    "aimath.org",
    "opentextbc.ca",
    "openlibrary-repo.ecampusontario.ca",
    "gutenberg.org",
    ...(process.env.PDF_ALLOWED_HOSTS || "").split(","),
  ]
    .map((n) => n.trim().toLowerCase())
    .filter(Boolean);
  return (
    trusted.some((s) => host === s || host.endsWith("." + s)) ||
    openLicense.test(excerpt)
  );
}
async function engineResults(
  b: BookInfo,
  config: SearchConfig,
): Promise<Entry[]> {
  const author =
    b.author && b.author !== "待核对"
      ? ' "' + b.author.replaceAll('"', "") + '"'
      : "";
  const query =
    '"' + b.title.replaceAll('"', "") + '"' + author + " filetype:pdf";
  const hits = await searchWeb(query, config);
  return hits.flatMap((hit) => {
    try {
      const url = publicURL(hit.url);
      if (
        !approved(url.hostname, hit.snippet + " " + hit.title) ||
        /(^|\.)archive\.org$/.test(url.hostname)
      )
        return [];
      return [
        {
          title: hit.title,
          url: url.href,
          domain: url.hostname,
          source: config.engine === "serper" ? "Serper" : "Tavily",
        },
      ];
    } catch {
      return [];
    }
  });
}
async function archiveJSON(url: string) {
  const r = await fetch(url, {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(9000),
  });
  if (!r.ok) throw new Failure("Internet Archive 暂时无法访问", 502);
  return r.json();
}
type Item = { identifier: string; title: string };
type ArchiveFile = {
  name: string;
  private?: boolean | string;
  size?: string;
  format?: string;
};
// 先查书目，再核对授权元数据与真实文件名，不构造猜测性的 PDF 地址。
async function lookup(item: Item): Promise<Entry[]> {
  if (
    !/^[\w.-]{2,100}$/.test(item.identifier) ||
    item.identifier.includes("..")
  )
    return [];
  const data = await archiveJSON(
    "https://archive.org/metadata/" + item.identifier,
  );
  const meta = data.metadata || {};
  if (
    data.is_dark ||
    /^(true|1)$/i.test(String(meta["access-restricted-item"])) ||
    !openLicense.test(
      [meta.licenseurl, meta.rights, meta.possible_copyright_status].join(" "),
    )
  )
    return [];
  const files = (data.files || []) as ArchiveFile[];
  const file = files.find(
    (f) =>
      /\.pdf$/i.test(f.name) &&
      !/[/\\]|_encrypted|_bw\.pdf|_lcp/i.test(f.name) &&
      !/encrypted/i.test(f.format || "") &&
      !f.private &&
      Number(f.size || 0) <= pdfBytes,
  );
  if (!file) return [];
  return [
    {
      title: String(item.title || meta.title).slice(0, 220),
      source: "Internet Archive",
      domain: "archive.org",
      url:
        "https://archive.org/download/" +
        item.identifier +
        "/" +
        encodeURIComponent(file.name),
    },
  ];
}
async function archiveResults(b: BookInfo): Promise<Entry[]> {
  const clean = (s: string) => s.replace(/["\\\r\n]/g, " ").trim();
  const isbn = b.isbn.replace(/[- ]/g, "");
  const title = 'title:"' + clean(b.title) + '"';
  const term = /^(?:\d{9}[\dX]|\d{13})$/i.test(isbn)
    ? "(" + title + ' OR isbn:"' + isbn + '")'
    : title;
  const params = new URLSearchParams({
    q:
      term +
      ' AND mediatype:texts AND format:PDF AND NOT access-restricted-item:true AND (licenseurl:* OR rights:"public domain")',
    "fl[]": "identifier,title",
    rows: "5",
    output: "json",
  });
  const data = await archiveJSON(
    "https://archive.org/advancedsearch.php?" + params,
  );
  if (!Array.isArray(data.response?.docs))
    throw new Failure("Internet Archive 未返回有效书目", 502);
  const items: Item[] = data.response.docs;
  const settled = await Promise.allSettled(items.slice(0, 5).map(lookup));
  if (items.length && settled.every((x) => x.status === "rejected"))
    throw new Failure("无法核实 Internet Archive 的文件权限", 502);
  return settled
    .flatMap((x) => (x.status === "fulfilled" ? x.value : []))
    .sort(
      (a, c) =>
        Number(!a.title.toLowerCase().includes(b.title.toLowerCase())) -
        Number(!c.title.toLowerCase().includes(b.title.toLowerCase())),
    );
}
// 下载接口只认可十分钟内服务器签发的候选编号，不接受客户端任意目标 URL。
const memory = globalThis as typeof globalThis & {
  studyLinks?: Map<string, { entry: Entry; until: number }>;
};
const links = (memory.studyLinks ??= new Map());
export function getCandidate(id: string) {
  const value = links.get(id);
  if (!value || value.until < Date.now())
    throw new Failure("候选链接失效，请重新搜索", 410);
  return value.entry;
}
// 书目结果和下载候选分开保存，只有公开 PDF 能获得短期下载编号。
export async function discover(book: BookInfo, plan: SourcePlan) {
  const { keys, enabled, token } = plan;
  const warnings: string[] = [],
    portals: PortalLink[] = [];
  type Batch = { pdf?: Entry[]; records?: CatalogEntry[] };
  const jobs: { name: string; run: () => Promise<Batch> }[] = [];
  for (const id of enabled) {
    const name = labels[id];
    if (id === "zlibrary" || id === "campus") {
      const query = keyword(book),
        template = plan[id],
        url = portalURL(template, query);
      if (url)
        portals.push({
          source: name,
          url,
          query,
          prefilled: template.includes("{q}"),
        });
      if (id === "zlibrary" && token)
        jobs.push({
          name,
          run: async () => ({ records: await zRecords(book, token) }),
        });
    } else if (id === "openlibrary")
      jobs.push({
        name,
        run: async () => ({ records: await libraryRecords(book) }),
      });
    else if (id === "archive")
      jobs.push({
        name,
        run: async () => ({ pdf: await archiveResults(book) }),
      });
    else if (id === "openstax")
      jobs.push({ name, run: async () => ({ pdf: await openstax(book) }) });
    else {
      const key = keys[id];
      if (!key) {
        warnings.push(name + " 缺少密钥");
        continue;
      }
      jobs.push({
        name,
        run: async () => ({
          pdf: await engineResults(book, { engine: id, key }),
        }),
      });
    }
  }
  const results = await Promise.allSettled(jobs.map((job) => job.run()));
  const seen = new Set<string>(),
    candidates: Candidate[] = [],
    records: CatalogEntry[] = [];
  results.forEach((r, i) => {
    if (r.status === "rejected") {
      const name = jobs[i].name;
      warnings.push(
        name +
          " · " +
          (r.reason instanceof Failure
            ? r.reason.message
            : name === "Z-Library"
              ? "本机书目服务未连接，请检查服务和端口"
              : "暂时无法访问"),
      );
      return;
    }
    for (const row of r.value.records ?? []) {
      const key = JSON.stringify(row);
      if (!seen.has(key)) {
        records.push(row);
        seen.add(key);
      }
    }
    for (const entry of r.value.pdf ?? []) {
      if (seen.has(entry.url)) continue;
      seen.add(entry.url);
      if (links.size >= 512) links.delete(links.keys().next().value!);
      const id = crypto.randomUUID();
      links.set(id, { entry, until: Date.now() + 600000 });
      candidates.push({ ...entry, id });
    }
  });
  candidates.sort(
    (a, b) => Number(b.title === book.title) - Number(a.title === book.title),
  );
  const sorted = records
    .map((item) => ({ item, ...rank(book, item) }))
    .sort((a, b) => b.score - a.score)
    .map(({ item, match }) => ({ ...item, match }));
  return { candidates, records: sorted, portals, warnings };
}
