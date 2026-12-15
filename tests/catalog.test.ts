import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { POST as configure } from "../app/api/settings/route";
import { POST as indexPDF } from "../app/api/index/route";
import { discover, FindBook } from "../lib/books";
import { rank, portalURL, type SourcePlan } from "../lib/catalog";
import { sourcePlan, connectionFor, publicSettings } from "../lib/session";
import { pdfBytes } from "../lib/limits";
process.env.AI_PROVIDER = "demo";
process.env.SEARCH_PROVIDER = "off";
const plan: SourcePlan = {
  keys: {},
  token: "",
  enabled: [],
  campus: "",
  zlibrary: "",
};
const book = FindBook.parse({
  title: "Calculus Volume 1",
  author: "Alice",
  edition: "2e",
  isbn: "978-0-13-110362-7",
});
// 模拟包含下载地址的上游记录，验证站外书目信息与公开下载列表隔离。
test("Z-Library 只查询本机书目，ISBN 优先，站外检索模板编码", async (t) => {
  const token = "a".repeat(32);
  let count = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    count++;
    assert.equal(new URL(url).hostname, "127.0.0.1");
    assert.equal(new URL(url).pathname, "/v1/search");
    assert.equal(new URL(url).searchParams.get("q"), "9780131103627");
    assert.equal(
      new Headers(init.headers).get("authorization"),
      "Bearer " + token,
    );
    assert.equal(init.redirect, "error");
    return Response.json({
      books: [
        {
          title: book.title,
          authors: ["Alice"],
          edition: "2e",
          url: "https://bad.test/file.pdf",
        },
        { title: "Exact", isbn13: "9780131103627", book_hash: "omit" },
      ],
    });
  });
  const result = await discover(book, {
    ...plan,
    token,
    enabled: ["campus", "zlibrary"],
    campus: "https://catalog.example.org/?q={q}",
  });
  assert.equal(count, 1);
  assert.equal(result.records[0].match, "ISBN 一致");
  assert.match(result.records[1].match, /版本相符/);
  assert.equal(result.candidates.length, 0);
  assert.equal(
    result.portals[0].url,
    "https://catalog.example.org/?q=9780131103627",
  );
  assert.doesNotMatch(JSON.stringify(result), /bad.test|book_hash/);
  assert.equal(portalURL("javascript:alert({q})", "a"), undefined);
  assert.equal(portalURL("https://{q}.example.com", "a"), undefined);
  assert.equal(
    portalURL("https://lib.example.com/?q={q}", "a & b"),
    "https://lib.example.com/?q=a%20%26%20b",
  );
  assert.equal(
    rank(book, { ...result.records[1], isbn: "9780000000000" }).match,
    "ISBN 不同",
  );
});
test("来源独立启停，失败隔离，两个搜索引擎去重，OpenStax 限定官方文件", async (t) => {
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    urls.push(url);
    if (url.includes("127.0.0.1")) throw Error("offline");
    if (url.includes("openlibrary.org"))
      return Response.json({
        docs: [
          { key: "/works/OL5W", title: book.title, isbn: ["9780131103627"] },
        ],
      });
    if (url.includes("openstax.org"))
      return Response.json({
        books: [
          "https://assets.openstax.org/c.pdf",
          "https://other.example/a.pdf",
        ].map((pdf_url) => ({
          title: book.title,
          book_state: "live",
          pdf_url,
        })),
      });
    const link = "https://openstax.org/sample.pdf";
    return Response.json({ organic: [{ link }], results: [{ url: link }] });
  });
  assert.deepEqual((await discover(book, plan)).candidates, []);
  assert.equal(urls.length, 0);
  const r = await discover(book, {
    ...plan,
    enabled: ["serper", "tavily", "openlibrary", "openstax", "zlibrary"],
    keys: { serper: "test1", tavily: "test2" },
    token: "b".repeat(32),
  });
  assert.equal(urls.length, 5);
  assert.equal(r.candidates.length, 2);
  assert.equal(r.warnings.length, 1);
  assert.equal(r.records[0].match, "ISBN 一致");
});
test("配置加密落盘，清空内存后恢复，移除长期副本后不再恢复", async () => {
  let cookie = "",
    revision = "default";
  async function save(data: object) {
    const body = JSON.stringify(data);
    const response = await configure(
      new Request("http://localhost/api/settings", {
        method: "POST",
        body,
        headers: {
          "content-type": "application/json",
          "content-length": String(Buffer.byteLength(body)),
          cookie,
          "x-study-profile": revision,
        },
      }),
    );
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.doesNotMatch(JSON.stringify(result), /private-test-secret/);
    const header = response.headers.get("set-cookie")!;
    assert.equal(header.includes("Max-Age="), result.persistent);
    cookie = header.split(";")[0];
    revision = result.revision;
    return result;
  }
  const credential = {
    action: "save",
    service: "glm",
    model: "glm-4.6v-flash",
    key: "private-test-secret",
  };
  await save({ ...credential, persist: true });
  for (const engine of ["serper", "tavily"])
    await save({
      action: "search",
      engine,
      key: "private-test-secret-" + engine,
      persist: true,
    });
  await save({
    action: "sources",
    enabled: ["serper", "tavily"],
    campus: "",
    zlibrary: "",
    persist: true,
  });
  const id = cookie.split("=")[1],
    file =
      ".data/profiles/" +
      createHash("sha256").update(id).digest("hex") +
      ".bin";
  assert.equal(readFileSync(file).includes("private-test-secret"), false);
  (
    globalThis as typeof globalThis & { uniSessions: Map<string, unknown> }
  ).uniSessions.delete(id);
  const req = new Request("http://localhost/api", {
    headers: { cookie, "x-study-profile": revision },
  });
  assert.equal(connectionFor(req).key, credential.key);
  assert.equal(sourcePlan(req).keys.serper, "private-test-secret-serper");
  assert.equal(publicSettings(id).persistent, true);
  await save({ ...credential, persist: false, key: "" });
  assert.equal(existsSync(file), false);
  assert.equal(publicSettings(id).service, "demo");
});
test("PDF 二进制上传、页码换算与超限保护", async () => {
  const data = readFileSync("public/calculus.pdf");
  const send = (size: number) =>
    indexPDF(
      new Request("http://localhost/api/index?printed=1&physical=3", {
        method: "POST",
        body: data,
        headers: {
          "content-type": "application/pdf",
          "content-length": String(size),
        },
      }),
    );
  const result = await (await send(data.length)).json();
  assert.equal(result.offset, 2);
  assert.equal(result.count, 160);
  assert.equal((await send(pdfBytes + 1)).status, 413);
  assert.equal((await send(data.length + 1)).status, 400);
});
