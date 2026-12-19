import {
  clearProfile,
  durable,
  newToken,
  readProfile,
  storeProfile,
} from "./profile";
import {
  Portal,
  SourceList,
  type SourcePlan,
  type SourcePrefs,
  type SourceId,
  type Engine,
} from "./catalog";
import { z } from "zod";
import { Failure } from "./http";
import {
  providers,
  type Vendor,
  type Service,
  type Settings,
} from "./providers";
// 用户可选择将整个浏览器配置加密保存。请求始终选用本次会话的快照，不改写全局环境变量。
import { ollamaBase } from "./ollama";
import { choices } from "./ollama-models";
export type Connection = {
  service: Service;
  model: string;
  key: string;
  baseUrl?: string;
};
export function defaultConnection(): Connection {
  const name = process.env.AI_PROVIDER || "demo";
  if (name === "demo") return { service: "demo", model: "", key: "" };
  if (!Object.hasOwn(providers, name))
    throw new Failure("AI_PROVIDER 配置无效", 500);
  const service = name as Vendor;
  if (service === "ollama")
    return {
      service,
      model: process.env.OLLAMA_MODEL || providers.ollama.model,
      key: providers.ollama.apiKey,
      baseUrl: ollamaBase(),
    };
  return {
    service,
    key:
      process.env[name.toUpperCase() + "_API_KEY"] ||
      (name === "glm" ? process.env.ZHIPU_API_KEY : "") ||
      "",
    model:
      process.env[name.toUpperCase() + "_MODEL"] || providers[service].model,
  };
}
const vendor = z.enum(["deepseek", "openai", "gemini", "compatible", "glm"]);
export type SearchConfig = { engine: "serper" | "tavily" | "off"; key: string };
// 模型地址仅可由本机环境变量指定，页面在提交前显示完整目的地址。
export function compatibleBase() {
  const u = new URL(
    process.env.COMPATIBLE_BASE_URL || "https://open.bigmodel.cn/api/paas/v4",
  );
  if (u.protocol !== "https:" || u.username || u.password || u.search || u.hash)
    throw new Failure("请核对兼容服务的 HTTPS 地址", 500);
  return u.href.replace(/\/+$/, "");
}
function searchConfig(s?: State): SearchConfig {
  if (s?.search && s.keys[s.search])
    return { engine: s.search, key: s.keys[s.search]! };
  const mode = process.env.SEARCH_PROVIDER || "auto";
  const a = process.env.SERPER_API_KEY,
    b = process.env.TAVILY_API_KEY;
  if (a && ["serper", "auto"].includes(mode))
    return { engine: "serper", key: a };
  if (b && ["tavily", "auto"].includes(mode))
    return { engine: "tavily", key: b };
  return { engine: "off", key: "" };
}
export function searchFor(req: Request) {
  connectionFor(req);
  return searchConfig(find(sessionId(req)));
}
// 搜题只用当前搜索服务。找书可以独立选择多个服务，同时保留各自密钥。
function plan(s?: State): SourcePlan {
  const active = searchConfig(s).engine;
  const enabled: SourceId[] = active === "off" ? [] : [active];
  if (process.env.ARCHIVE_SEARCH !== "false") enabled.push("archive");
  if (process.env.OPENSTAX_SEARCH !== "false") enabled.push("openstax");
  if (process.env.OPENLIBRARY_SEARCH !== "false") enabled.push("openlibrary");
  const parse = (raw?: string) => Portal.safeParse(raw).data || "";
  const campus = parse(process.env.CAMPUS_SEARCH_URL),
    zlibrary = parse(process.env.ZLIBRARY_SEARCH_URL);
  const token = s?.zToken || process.env.ZLIBRARY_LOCAL_TOKEN || "";
  if (campus) enabled.push("campus");
  if (zlibrary || token) enabled.push("zlibrary");
  const keys: SourcePlan["keys"] = { ...s?.keys };
  for (const e of ["serper", "tavily"] as const) {
    const key = process.env[e.toUpperCase() + "_API_KEY"];
    if (!keys[e] && key) keys[e] = key;
  }
  return { ...(s?.prefs ?? { enabled, campus, zlibrary }), keys, token };
}
export function sourcePlan(req: Request) {
  connectionFor(req);
  return plan(find(sessionId(req)));
}
const cloudCredentials = z.strictObject({
  persist: z.boolean().optional(),
  action: z.enum(["save", "test"]),
  service: vendor,
  model: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/),
  key: z
    .string()
    .trim()
    .max(1024)
    .regex(/^[!-~]*$/),
});
// 本地模型标签包含冒号，与云端的模型名、密钥校验分开。
const credentials = z.union([
  cloudCredentials,
  z.strictObject({
    persist: z.boolean().optional(),
    action: z.enum(["save", "test"]),
    service: z.literal("ollama"),
    model: z
      .string()
      .trim()
      .refine((tag) => choices.some((c) => c.modelTag === tag)),
    baseUrl: z.string().trim().max(512).optional(),
    key: z.string().optional(),
  }),
]);
export const Command = z.union([
  credentials,
  z.strictObject({
    action: z.literal("sources"),
    persist: z.boolean().optional(),
    enabled: SourceList,
    campus: Portal,
    zlibrary: Portal,
    token: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{32,256}$/)
      .optional(),
    forget: z.boolean().optional(),
  }),
  z.strictObject({
    action: z.literal("search"),
    persist: z.boolean().optional(),
    engine: z.enum(["serper", "tavily"]),
    key: z
      .string()
      .trim()
      .min(8)
      .max(512)
      .regex(/^[!-~]+$/),
  }),
  z.strictObject({ action: z.literal("reset-search") }),
  z.strictObject({
    action: z.literal("remove"),
    service: z.union([vendor, z.literal("ollama")]),
  }),
  z.strictObject({ action: z.enum(["demo", "default"]) }),
]);
type State = {
  search?: Engine;
  keys: Partial<Record<Engine, string>>;
  prefs?: SourcePrefs;
  zToken?: string;
  revision: string;
  active: Service | "default";
  entries: Partial<Record<Vendor, Connection>>;
  expires: number;
  persistent?: boolean;
};
export const cookieName = "unistudy_ai_session";
const root = globalThis as typeof globalThis & {
  uniSessions?: Map<string, State>;
};
const sessions = (root.uniSessions ??= new Map<string, State>());
const lifetime = 8 * 3600 * 1000;
function find(id?: string) {
  if (!id) return;
  const state = sessions.get(id);
  if (state && Date.now() < state.expires) return state;
  if (state) sessions.delete(id);
  // 长期配置按需恢复，缓存失效不会使用户重新输入密钥。
  const restored = readProfile<State>(id);
  if (!restored) return;
  restored.expires = Date.now() + lifetime;
  if (sessions.size < 256) {
    sessions.set(id, restored);
    setTimeout(() => sessions.delete(id), lifetime).unref();
  }
  return restored;
}
function active(s?: State): Connection {
  if (!s || s.active === "default") return defaultConnection();
  if (s.active === "demo") return { service: "demo", model: "", key: "" };
  const conn = s.entries[s.active];
  if (!conn) throw new Failure("请重新打开 API 设置", 409);
  return conn;
}
export function publicSettings(id?: string): Settings {
  const s = find(id);
  const { service, model } = active(s);
  const { keys, token, ...prefs } = plan(s);
  const saved: Settings["saved"] = {};
  for (const v of Object.keys(providers) as Vendor[]) {
    const entry = s?.entries[v];
    if (entry) saved[v] = entry.model;
  }
  return {
    service,
    model,
    saved,
    search: searchConfig(s).engine,
    persistent: s?.persistent ?? false,
    customSearch: !!s?.search,
    compatibleBase: compatibleBase(),
    ollamaBase: s?.entries.ollama?.baseUrl || providers.ollama.baseUrl,
    archive: prefs.enabled.includes("archive"),
    savedSearch: Object.keys(s?.keys ?? {}) as Engine[],
    sourceState: {
      ...prefs,
      available: Object.keys(keys) as Engine[],
      hasZToken: !!token,
      localToken: !!s?.zToken,
    },
    revision: s?.revision ?? "default",
    defaultService: defaultConnection().service,
    usingDefault: !s || s.active === "default",
  };
}
export function sessionId(req: Request) {
  const pair = req.headers
    .get("cookie")
    ?.split(";")
    .map((v) => v.trim())
    .find((v) => v.startsWith(cookieName + "="));
  return pair?.slice(cookieName.length + 1);
}
// 避免过期后静默使用另一份密钥，也避免另一个标签页切换供应商导致误发。
export function connectionFor(req: Request) {
  const id = sessionId(req),
    state = find(id);
  const expected = req.headers.get("x-study-profile");
  if (expected !== null && expected !== (state?.revision ?? "default"))
    throw new Failure(
      "API 设置已变更或过期，请重新打开 API 设置确认服务。",
      409,
    );
  return active(state);
}
export function candidate(
  id: string | undefined,
  input: z.infer<typeof credentials>,
): Connection {
  const { service, model } = input;
  if (input.service === "ollama")
    return {
      service,
      model,
      key: providers.ollama.apiKey,
      baseUrl: ollamaBase(input.baseUrl),
    };
  if (
    service === "deepseek" &&
    !["deepseek-flash", "deepseek-v4-pro"].includes(model)
  )
    throw new Failure("请选择支持的 DeepSeek 模型");
  const key = input.key || find(id)?.entries[service]?.key;
  if (!key) throw new Failure("请填写所选服务的 API Key");
  if (key.length < 8) throw new Failure("API Key 长度不足，请粘贴完整密钥");
  return { service, model, key };
}
export function changeSettings(
  id: string | undefined,
  input: z.infer<typeof Command>,
) {
  const old = find(id);
  const state: State = {
    persistent:
      ("persist" in input ? input.persist : undefined) ??
      old?.persistent ??
      false,
    entries: { ...old?.entries },
    search: old?.search,
    keys: { ...old?.keys },
    prefs: old?.prefs,
    zToken: old?.zToken,
    active: old?.active ?? "default",
    revision: crypto.randomUUID(),
    expires: old?.expires ?? Date.now() + lifetime,
  };
  if (input.action === "sources") {
    const { enabled, campus, zlibrary, token, forget } = input;
    state.prefs = { enabled, campus, zlibrary };
    if (forget) delete state.zToken;
    if (token) state.zToken = token;
    const cfg = plan(state);
    if (enabled.includes("campus") && !campus)
      throw new Failure("请填写学校图书馆检索地址");
    if (enabled.includes("zlibrary") && !zlibrary && !cfg.token)
      throw new Failure("请填写 Z-Library 检索地址或本机书目令牌");
    for (const e of ["serper", "tavily"] as const)
      if (enabled.includes(e) && !cfg.keys[e])
        throw new Failure("请先配置搜索密钥");
  } else if (input.action === "search") {
    state.keys[input.engine] = input.key;
    state.search = input.engine;
  } else if (input.action === "reset-search") {
    delete state.search;
    state.keys = {};
    if (state.prefs)
      state.prefs = {
        ...state.prefs,
        enabled: state.prefs.enabled.filter(
          (e) => e !== "serper" && e !== "tavily",
        ),
      };
  } else if (input.action === "save") {
    state.entries[input.service] = candidate(id, input);
    state.active = input.service;
  } else if (input.action === "remove") {
    delete state.entries[input.service];
    if (state.active === input.service) state.active = "demo";
  } else if (input.action === "default" || input.action === "demo")
    state.active = input.action;
  else throw new Failure("连接测试不能修改配置");
  if (!old && sessions.size >= 256)
    throw new Failure("临时会话已满，请稍后再试", 503);
  const same = old && id && !!old.persistent === !!state.persistent;
  const token = same
    ? id!
    : state.persistent
      ? newToken()
      : crypto.randomUUID();
  if (state.persistent) storeProfile(token, state);
  if (!same && old && id) {
    if (old.persistent) clearProfile(id);
    sessions.delete(id);
  }
  sessions.set(token, state);
  if (!same) setTimeout(() => sessions.delete(token), lifetime).unref();
  return token;
}
