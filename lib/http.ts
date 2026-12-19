// 统一处理请求异常，避免向客户端泄露第三方的错误正文。
import { ZodError } from "zod";
export class Failure extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export async function api(
  req: Request,
  limit: number,
  run: () => Promise<unknown>,
) {
  try {
    const origin = req.headers.get("origin");
    if (origin && new URL(origin).host !== req.headers.get("host"))
      throw new Failure("仅允许本站请求", 403);
    const length =
      req.method === "GET"
        ? 0
        : Number(req.headers.get("content-length") ?? -1);
    if (length < 0 || length > limit)
      throw new Failure("请检查文件大小或请求长度", 413);
    // 透传流式响应，下载进度无需等待整个模型拉取结束。
    const result = await run();
    if (result instanceof Response) return result;
    return Response.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    const error =
      err instanceof Failure
        ? err
        : err instanceof ZodError || err instanceof SyntaxError
          ? new Failure("请核对必填项和输入长度")
          : new Failure("请求失败，请检查网络与服务配置后重试", 502);
    return Response.json({ error: error.message }, { status: error.status });
  }
}
