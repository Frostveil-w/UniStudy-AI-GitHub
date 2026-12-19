import { api, Failure } from "@/lib/http";
import { readPages } from "@/lib/outline-file";
import { materialBytes, materialError } from "@/lib/limits";
import { Material, validateSources } from "@/lib/materials";
export const runtime = "nodejs";
// 文件逐份上传，单次请求只解析一份，不进入教材书架。
export async function POST(req: Request) {
  return api(req, materialBytes + 1024 ** 2, async () => {
    const files = (await req.formData()).getAll("file");
    const f = files[0];
    if (files.length !== 1 || !(f instanceof File))
      throw new Failure("请上传一份 PDF 或 PPTX");
    const error = materialError([f]);
    if (error) throw new Failure(error, f.size > materialBytes ? 413 : 400);
    const source = Material.parse({
      name: f.name,
      size: f.size,
      pages: await readPages(f),
    });
    validateSources([source]);
    return source;
  });
}
