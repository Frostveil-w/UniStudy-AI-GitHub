import { readFile } from "node:fs/promises";
import path from "node:path";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// 生产版启动后新增的 public 文件可能不在静态清单中，由动态路由兜底。
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}\.pdf$/.test(name))
    return new Response(null, { status: 404 });
  try {
    const bytes = await readFile(path.resolve("public/downloads", name));
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(bytes.length),
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
