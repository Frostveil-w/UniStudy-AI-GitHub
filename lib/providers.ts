import type { SourceState } from "./catalog";
// 可交给浏览器的公开信息。服务端 API Key 永远不属于 Settings。
export const providers = {
  ollama: {
    name: "Ollama",
    model: "qwen3.5:9b",
    link: "https://ollama.com/download",
    baseUrl: process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434/v1",
    apiKey: "ollama",
  },
  deepseek: {
    name: "DeepSeek",
    model: "deepseek-flash",
    link: "https://platform.deepseek.com/api_keys",
  },
  openai: {
    name: "OpenAI",
    model: "gpt-5-mini",
    link: "https://platform.openai.com/api-keys",
  },
  glm: {
    name: "智谱 GLM",
    model: "glm-4.6v-flash",
    link: "https://open.bigmodel.cn/usercenter/proj-mgmt/apikeys",
  },
  compatible: {
    name: "兼容接口",
    model: "glm-4v-flash",
    link: "https://open.bigmodel.cn/usercenter/proj-mgmt/apikeys",
  },
  gemini: {
    name: "Gemini",
    model: "gemini-3.1-flash-lite",
    link: "https://aistudio.google.com/apikey",
  },
} as const;
export type Vendor = keyof typeof providers;
export type Service = Vendor | "demo";
export type Settings = {
  service: Service;
  model: string;
  saved: Partial<Record<Vendor, string>>;
  revision: string;
  defaultService: Service;
  usingDefault: boolean;
  compatibleBase: string;
  ollamaBase?: string;
  search: "serper" | "tavily" | "off";
  customSearch: boolean;
  persistent: boolean;
  sourceState: SourceState;
  savedSearch: ("serper" | "tavily")[];
  archive: boolean;
};
export function display(name: Service) {
  return name === "demo" ? "离线演示" : providers[name].name;
}
export function textOnly(service: Service, model: string) {
  return service === "deepseek" && model === "deepseek-v4-pro";
}
