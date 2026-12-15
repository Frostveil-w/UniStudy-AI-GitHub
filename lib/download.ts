import { room } from "./lan-state";
import { storeUpload } from "./library";
import { pdfBytes as limit, pdfMB } from "./limits";
import { get } from "node:https";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rename, unlink } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import type { IncomingMessage } from "node:http";
import path from "node:path";
import ipaddr from "ipaddr.js";
import { Failure } from "./http";
import { publicURL, getCandidate } from "./books";
import { extract, keep, progress } from "./retrieval";

const agent =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
// 只连已校验的公网 DNS 结果。每一跳重新检查，保留原主机名供 TLS 验证。
export function checkAddress(ip: string) {
  if (ipaddr.process(ip).range() !== "unicast")
    throw new Failure("该下载地址不可用", 403);
}
async function open(url: URL, signal: AbortSignal): Promise<IncomingMessage> {
  if (isIP(url.hostname)) throw new Failure("候选必须使用域名");
  const records = await lookup(url.hostname, { all: true });
  if (!records.length) throw new Failure("找不到文件来源", 502);
  // 部分网络代理对可信站点返回基准测试网段的合成地址。只对固定 Archive 和 OpenStax 官方域名且 TLS 正常的连接接受该映射。
  for (const { address } of records) {
    const official =
      ["assets.openstax.org", "openstax.org"].includes(url.hostname) ||
      /^(?:[a-z0-9-]+\.)*archive\.org$/.test(url.hostname);
    if (official && /^(198\.(18|19)\.|2001:2:)/.test(address)) continue;
    checkAddress(address);
  }
  const addr = records.find((i) => i.family === 4) ?? records[0];
  return new Promise((resolve, reject) => {
    const req = get(
      url,
      {
        signal,
        agent: false,
        family: addr.family,
        lookup: (_name, _opts, done) => done(null, addr.address, addr.family),
        headers: {
          "User-Agent": agent,
          Accept: "application/pdf",
          "Accept-Encoding": "identity",
        },
      },
      resolve,
    );
    req.on("error", reject);
  });
}
async function follow(address: string, signal: AbortSignal) {
  let url = publicURL(address);
  for (let n = 0; n <= 4; n++) {
    const res = await open(url, signal);
    if (
      [301, 302, 303, 307, 308].includes(res.statusCode ?? 0) &&
      res.headers.location
    ) {
      res.destroy();
      url = publicURL(new URL(res.headers.location, url).href, false);
      continue;
    }
    if (res.statusCode !== 200) {
      res.destroy();
      throw new Failure(
        "来源返回 " + res.statusCode + "，请换一个公开来源或上传本地 PDF",
        502,
      );
    }
    return res;
  }
  throw new Failure("来源重定向次数过多", 502);
}
// 流式计数，头部声明和实际字节均不能超过上限。解析成功前不公开文件。
export async function savePDF(
  stream: Readable,
  headers: IncomingMessage["headers"],
  root = process.cwd(),
  sharedTitle?: string,
) {
  const dir = path.join(root, "public/downloads"),
    stage = path.join(root, ".data");
  const name = crypto.randomUUID() + ".pdf",
    part = path.join(stage, name + ".part");
  let written = 0;
  try {
    if (
      headers["content-type"]?.split(";")[0].trim().toLowerCase() !==
      "application/pdf"
    )
      throw new Failure("来源没有返回 application/pdf，请选择其他来源", 415);
    if (Number(headers["content-length"]) > limit)
      throw new Failure("文件超过 " + pdfMB + " MB", 413);
    await Promise.all([
      mkdir(dir, { recursive: true }),
      mkdir(stage, { recursive: true }),
    ]);
    await pipeline(
      stream,
      async function* (chunks) {
        for await (const chunk of chunks) {
          written += chunk.length;
          if (written > limit)
            throw new Failure("文件超过 " + pdfMB + " MB", 413);
          yield chunk;
        }
      },
      createWriteStream(part, { flags: "wx" }),
    );
    if (
      headers["content-length"] &&
      written !== Number(headers["content-length"])
    )
      throw new Failure("文件下载不完整", 502);
    const bytes = await readFile(part);
    if (bytes.subarray(0, 5).toString() !== "%PDF-")
      throw new Failure("文件签名不是 PDF", 415);
    // 联机下载直接进入本机书架，让另一端通过同一条目按需读取，避免保存两份文件。
    if (sharedTitle)
      return await storeUpload(
        new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
        sharedTitle.slice(0, 300),
        0,
        false,
      );
    const index = await extract(
      new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      0,
      true,
    );
    await rename(part, path.join(dir, name));
    return {
      url: "/downloads/" + name,
      id: keep(index),
      count: index.rows.length,
      offset: 0,
      sections: index.sections,
      ...progress(index),
    };
  } finally {
    stream.destroy();
    await unlink(part).catch(() => {});
  }
}
export async function download(id: string, client: AbortSignal, root?: string) {
  const entry = getCandidate(id);
  const signal = AbortSignal.any([client, AbortSignal.timeout(60000)]);
  try {
    const stream = await follow(entry.url, signal);
    return await savePDF(
      stream,
      stream.headers,
      root,
      room() ? entry.title : undefined,
    );
  } catch (e) {
    if (e instanceof Failure) throw e;
    throw new Failure(
      signal.aborted
        ? "下载已取消或超时"
        : "下载或写入失败，请换一个来源或使用本地 PDF",
      502,
    );
  }
}
