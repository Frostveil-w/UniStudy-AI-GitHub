// 纯数据和计算同时用于设置面板和服务端校验，客户端不引入 Node 硬件接口。
function option(
  tag: string,
  estimatedSizeGb: number,
  recommendedContext: number,
  reason: string,
) {
  const modelTag = "qwen3.5:" + tag;
  return {
    modelTag,
    estimatedSizeGb,
    recommendedContext,
    reason,
    pullCommand: "ollama pull " + modelTag,
  };
}
const tiny = option("0.8b", 1.2, 2048, "优先减少显存占用，适合短句解释。");
const small = option("2b", 2.7, 4096, "适合短题解析，为系统预留显存。");
const quant = option("2b-q4_K_M", 1.9, 4096, "四位量化，适合显存紧张的设备。");
const light = option(
  "4b",
  3.3,
  8192,
  "占用较低，优先保证长上下文和交互流畅度。",
);
const short = option("9b", 6.6, 4096, "建议使用短上下文，长文档可选 4B。");
const regular = option(
  "9b",
  6.6,
  16384,
  "兼顾推理质量和速度，适合长上下文复习。",
);
const accurate = option("9b-q8_0", 11, 16384, "八位量化，优先保留推理精度。");
const dense = option("27b", 17, 16384, "稠密模型，适合复杂推导和高精度整理。");
const moe = option(
  "35b-a3b",
  22,
  4096,
  "MoE 按需激活部分参数，生成较快，注意预留显存。",
);
const large = option("35b", 22, 32768, "为多材料分析和长上下文预留空间。");
const max = option("122b", 81, 32768, "适合大显存设备上的复杂多步任务。");
export const choices = [
  tiny,
  small,
  quant,
  light,
  regular,
  accurate,
  dense,
  moe,
  large,
  max,
];
export type ModelOption = typeof tiny;
export function recommendModel(gb: number) {
  const pick = (main: ModelOption, ...alternatives: ModelOption[]) => ({
    ...main,
    alternatives,
  });
  if (gb >= 96) return pick(max, large);
  if (gb >= 32) return pick(large, dense);
  if (gb >= 24) return pick(dense, moe);
  if (gb >= 16) return pick(accurate, regular);
  if (gb >= 12) return pick(regular, light);
  if (gb >= 8) return pick(short, light);
  if (gb >= 6) return pick(light);
  if (gb >= 4) return pick(small, quant);
  return pick(tiny);
}
export type Hardware = {
  detected: boolean;
  systemMemoryGb: number;
  name?: string;
  vramGb?: number;
  unified?: boolean;
  estimated?: boolean;
};
export type PullEvent = {
  status: string;
  completed?: number;
  total?: number;
  error?: string;
};
// 一个网络分块可能含多行，也可能只含一个 UTF-8 字符的一部分。
export async function readPull(
  stream: ReadableStream<Uint8Array>,
  update: (event: PullEvent) => void,
) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done }) + (done ? "\n" : "");
      const lines = buffer.split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        if (!line.trim()) continue;
        const event: PullEvent = JSON.parse(line);
        if (event.error) throw Error(event.error);
        if (typeof event.status !== "string")
          throw Error("无法读取 Ollama 下载进度");
        update(event);
        if (event.status === "success") return;
      }
      if (done) throw Error("下载中断，请重新检测连接后重试");
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}
