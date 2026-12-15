import { Failure } from "./http";
import type { SearchConfig } from "./session";
import type { Source } from "./schema";
type Hit = Source & { snippet: string };
// 两家服务的请求参数和返回结果统一到标题、URL 与片段。
export async function searchWeb(
  query: string,
  config: SearchConfig,
): Promise<Hit[]> {
  const { engine, key } = config;
  if (engine === "off" || !key)
    throw new Failure(
      "未配置搜索服务。可在 API 设置中添加 Serper 或 Tavily。",
      503,
    );
  const serper = engine === "serper";
  const res = await fetch(
    serper
      ? "https://google.serper.dev/search"
      : "https://api.tavily.com/search",
    {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
      headers: {
        "Content-Type": "application/json",
        ...(serper ? { "X-API-KEY": key } : { Authorization: "Bearer " + key }),
      },
      body: JSON.stringify(
        serper
          ? { q: query, hl: "zh-cn", num: 10 }
          : {
              query: query.slice(0, 400),
              max_results: 10,
              search_depth: "basic",
              include_answer: false,
            },
      ),
    },
  );
  if (!res.ok)
    throw new Failure(
      engine + " 搜索返回 " + res.status + "，请检查密钥和配额。",
      502,
    );
  const json = await res.json();
  const items = (serper ? json.organic : json.results) as
    Record<string, unknown>[] | undefined;
  if (!Array.isArray(items)) return [];
  return items
    .flatMap((item) => {
      const url = String(item.link || item.url || "");
      if (!/^https?:\/\//i.test(url)) return [];
      return [
        {
          url,
          title: String(item.title || url).slice(0, 240),
          snippet: String(item.snippet || item.content || "").slice(0, 900),
        },
      ];
    })
    .slice(0, 10);
}
export async function evidence(query: string, config: SearchConfig) {
  const hits = await searchWeb(query, config);
  return {
    text: JSON.stringify(hits),
    sources: hits.map(({ url, title }) => ({ url, title })),
  };
}
