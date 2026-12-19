import { fromBufferPromise } from "yauzl";
import { SaxesParser } from "saxes";
import { Failure } from "./http";
import { pdfPages } from "./limits";

// 只读取排序关系和幻灯片文字，不打开外链、嵌入程序、讲者备注和隐藏的压缩包。
function parser() {
  const xml = new SaxesParser();
  xml.on("doctype", () => {
    throw new Failure("不支持含外部声明的 PPTX");
  });
  return xml;
}
function slideText(xml: string) {
  let result = "",
    inside = false;
  const p = parser();
  p.on("opentag", (node) => {
    const name = node.name.split(":").at(-1);
    inside = name === "t";
    if (name === "br" || name === "tab") result += "\n";
  });
  p.on("text", (s) => {
    if (inside) result += s;
  });
  p.on("closetag", (node) => {
    inside = false;
    if (node.name.split(":").at(-1) === "p") result += "\n";
  });
  p.write(xml).close();
  return result.trim().replace(/\n{3,}/g, "\n\n");
}
export async function pptxPages(data: Buffer) {
  const zip = await fromBufferPromise(data, { validateEntrySizes: true });
  const slides = new Map<string, string>();
  const order: string[] = [],
    links = new Map<string, string>();
  let size = 0;
  try {
    if (zip.entryCount > 30000) throw new Failure("PPTX 内嵌文件过多，请拆分");
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      if (
        !/^ppt\/(?:slides\/slide\d+\.xml|presentation\.xml|_rels\/presentation\.xml\.rels)$/.test(
          name,
        )
      )
        continue;
      if (
        entry.isEncrypted() ||
        entry.uncompressedSize > 8 * 1024 ** 2 ||
        (size += entry.uncompressedSize) > 64 * 1024 ** 2
      )
        throw new Failure("PPTX 已加密或解压后的正文过大，请拆分");
      const stream = await zip.openReadStreamPromise(entry);
      const chunks: Buffer[] = [];
      for await (const chunk of stream) chunks.push(chunk);
      const xml = Buffer.concat(chunks).toString("utf8");
      if (name.startsWith("ppt/slides/")) {
        if (slides.size >= pdfPages || slides.has(name))
          throw new Failure("幻灯片数量过多或存在重复编号");
        slides.set(name, slideText(xml));
        continue;
      }
      const p = parser();
      p.on("opentag", (node) => {
        const a = node.attributes;
        const tag = node.name.split(":").at(-1);
        if (tag === "sldId" && a["r:id"]) order.push(a["r:id"]);
        if (
          tag === "Relationship" &&
          a.TargetMode !== "External" &&
          a.Id &&
          a.Target
        ) {
          const path = a.Target.replace(/^\/?ppt\//, "").replace(/^\.\//, "");
          if (/^slides\/slide\d+\.xml$/.test(path))
            links.set(a.Id, "ppt/" + path);
        }
      });
      p.write(xml).close();
    }
  } finally {
    zip.close();
  }
  // 幻灯片可能已拖动排序，优先采用 presentation.xml 的播放顺序。
  const names = order.length
    ? order.map((id) => links.get(id))
    : [...slides.keys()].sort((a, b) =>
        a.localeCompare(b, "en", { numeric: true }),
      );
  if (
    !names.length ||
    names.length > pdfPages ||
    new Set(names).size !== names.length
  )
    throw new Failure("无法读取 PPTX 幻灯片列表");
  return names.map((n) => {
    if (!n || !slides.has(n))
      throw new Failure("PPTX 幻灯片关系不完整，请另存后重试");
    return slides.get(n)!;
  });
}
