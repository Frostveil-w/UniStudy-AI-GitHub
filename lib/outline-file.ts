import { fromBuffer, type Entry } from "yauzl";
import { SaxesParser } from "saxes";
import { pptxPages } from "./pptx";
import { materialBytes, materialMB } from "./limits";
import { extract } from "./retrieval";
import { Failure } from "./http";
// 仅解压 document.xml，不打开嵌入对象、链接、宏或外部关系。
async function docx(data: Buffer) {
  const xml = await new Promise<string>((resolve, reject) => {
    fromBuffer(
      data,
      { lazyEntries: true, validateEntrySizes: true },
      (error, zip) => {
        if (error || !zip) return reject(error);
        const fail = () => {
          zip.close();
          reject(new Failure("DOCX 文件损坏、已加密或正文过大"));
        };
        zip.on("error", fail);
        zip.on("end", fail);
        zip.on("entry", (item: Entry) => {
          if (item.fileName !== "word/document.xml") {
            zip.readEntry();
            return;
          }
          const max = 4 * 1024 ** 2;
          if (item.uncompressedSize > max || item.isEncrypted()) return fail();
          zip.openReadStream(item, (err, stream) => {
            if (err || !stream) return fail();
            const chunks: Buffer[] = [];
            let total = 0;
            stream
              .on("error", fail)
              .on("data", (c: Buffer) => {
                total += c.length;
                if (total > max) {
                  stream.destroy();
                  fail();
                  return;
                }
                chunks.push(c);
              })
              .on("end", () => {
                resolve(Buffer.concat(chunks).toString("utf8"));
                zip.close();
              });
          });
        });
        zip.readEntry();
      },
    );
  });
  let body = "",
    inside = false;
  const parser = new SaxesParser();
  parser.on("doctype", () => {
    throw new Failure("不支持带外部声明的文档");
  });
  parser.on("opentag", (node) => {
    const name = node.name.split(":").at(-1);
    inside = name === "t";
    if (name === "br" || name === "tab") body += "\n";
  });
  parser.on("text", (text) => {
    if (inside) body += text;
  });
  parser.on("closetag", (node) => {
    inside = false;
    if (node.name.split(":").at(-1) === "p") body += "\n";
  });
  parser.write(xml).close();
  return body;
}
export async function readPages(file: File) {
  if (file.size > materialBytes)
    throw new Failure("请将单份文件控制在 " + materialMB + " MB 内", 413);
  const data = new Uint8Array(await file.arrayBuffer());
  try {
    switch (file.name.split(".").pop()?.toLowerCase()) {
      case "docx":
        return [await docx(Buffer.from(data.buffer))];
      case "pptx":
        return await pptxPages(Buffer.from(data.buffer));
      case "pdf":
        return (await extract(data, 0, "material")).rows.map((p) => p.text);
      case "md":
      case "txt":
        try {
          return [new TextDecoder("utf-8", { fatal: true }).decode(data)];
        } catch {
          return [new TextDecoder("gb18030", { fatal: true }).decode(data)];
        }
      default:
        throw new Failure("仅支持 TXT、MD、PDF、PPTX 和 DOCX 提纲");
    }
  } catch (err) {
    if (err instanceof Failure) throw err;
    throw new Failure("无法提取文件正文，请检查格式或直接粘贴提纲");
  }
}

export async function outlineFile(file: File) {
  return (await readPages(file)).join("\n");
}
