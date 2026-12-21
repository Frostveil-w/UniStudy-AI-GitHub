import { GET as preview } from "../app/api/preview/[id]/[page]/route";
import { loadImage } from "@napi-rs/canvas";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, readdir, unlink, rmdir } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { POST as upload } from "../app/api/index/route";
import { POST as manage } from "../app/api/library/route";
import { GET as pdf } from "../app/api/library/[id]/route";
import { forget, getBook } from "../lib/retrieval";
import { currentReading, requestBook } from "../lib/library";
const host = "127.0.0.1:3217";
const root = "http://" + host;
function post(
  body: BodyInit,
  length: number,
  headers: Record<string, string> = {},
) {
  return new Request(root + "/api/library", {
    method: "POST",
    body,
    headers: { host, "content-length": String(length), ...headers },
  });
}
function command(data: object, headers?: Record<string, string>) {
  const body = JSON.stringify(data);
  return manage(post(body, Buffer.byteLength(body), headers));
}
async function add(bytes: Uint8Array<ArrayBuffer>, physical = 1) {
  const r = await upload(
    new Request(root + "/api/index?printed=1&physical=" + physical, {
      method: "POST",
      headers: {
        host,
        "content-type": "application/pdf",
        "content-length": String(bytes.length),
        "x-study-title": encodeURIComponent("测试教材"),
      },
      body: bytes,
    }),
  );
  assert.equal(r.status, 200);
  return r.json();
}
function range(id: string, value: string) {
  return pdf(
    new Request(root + "/api/library/" + id, {
      headers: { host, range: value },
    }),
    { params: Promise.resolve({ id }) },
  );
}
function getPage(id: string, page: string, origin = root) {
  return preview(
    new Request(root + "/api/preview/" + id + "/" + page, {
      headers: { host, origin },
    }),
    { params: Promise.resolve({ id, page }) },
  );
}
test("手机兼容阅读按物理页生成可解码的 JPEG，拒绝越界和跨站请求", async () => {
  const res = await getPage("sample", "144");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "image/jpeg");
  assert.match(res.headers.get("cache-control") || "", /no-store/);
  const data = Buffer.from(await res.arrayBuffer());
  const img = await loadImage(data);
  assert.equal(Math.max(img.width, img.height), 1920);
  const next = await getPage("sample", "143");
  assert.equal(next.status, 200);
  assert.ok(!data.equals(Buffer.from(await next.arrayBuffer())));
  assert.equal((await getPage("sample", "161")).status, 404);
  assert.equal((await getPage("sample", "0")).status, 404);
  assert.equal((await getPage("../shelf", "1")).status, 404);
  assert.equal(
    (await getPage("sample", "1", "https://example.org")).status,
    403,
  );
});
test("书架拒绝站外读取、非本机请求和非法路径", async () => {
  assert.equal(
    (await command({ action: "list" }, { origin: "https://example.org" }))
      .status,
    403,
  );
  assert.equal(
    (await command({ action: "list" }, { host: "example.org" })).status,
    403,
  );
  assert.equal(
    (await command({ action: "list" }, { "sec-fetch-site": "cross-site" }))
      .status,
    403,
  );
  assert.equal((await range("../shelf.json", "bytes=0-3")).status, 404);
});
test("独立书架支持去重、切书、校准、索引重建、分段读取和移除", async (t) => {
  // 每个测试文件由 node:test 启动独立进程，所有书架写入限于新建的临时目录。
  const base = process.cwd(),
    source = await readFile("public/calculus.pdf");
  const dir = await mkdtemp(path.join(tmpdir(), "study-shelf-"));
  process.chdir(dir);
  t.after(() => process.chdir(base));
  const a = await add(new Uint8Array(source), 3);
  assert.equal(a.offset, 2);
  const body = { action: "offset", id: a.id, offset: 16 };
  assert.equal((await command(body)).status, 200);
  assert.equal(
    (await command({ action: "page", id: a.id, page: 144 })).status,
    200,
  );
  assert.equal(
    (await command({ action: "page", id: a.id, page: a.count + 1 })).status,
    400,
  );
  const rename = { action: "rename", id: a.id, title: "  新书名  " };
  assert.equal((await command({ ...rename, title: "  " })).status, 400);
  assert.equal(
    (await command({ ...rename, title: "x".repeat(301) })).status,
    400,
  );
  assert.equal(
    (await command(rename, { "x-study-peer": "phone" })).status,
    403,
  );
  assert.equal((await command(rename)).status, 200);
  assert.deepEqual(await currentReading(), {
    id: a.id,
    page: 144,
    offset: 16,
    title: "新书名",
  });
  assert.equal(
    (await (await command({ action: "restore" })).json()).book.page,
    144,
  );
  // 先查热缓存，之后再与重新加载的索引对比。调用者无需手动传 offset。
  const hot = await requestBook(new Request(root, { headers: { host } }), a.id);
  assert.equal(hot.offset, 16);
  assert.equal(hot.rows[143].page_number, 128);
  const again = await add(new Uint8Array(source));
  assert.equal(again.id, a.id);
  assert.equal(again.title, "新书名");
  assert.equal(again.offset, 16);
  assert.equal((await add(new Uint8Array(source), 5)).offset, 4);
  assert.equal((await getBook(a.id)).rows[143].page_number, 140);
  assert.equal((await command(body)).status, 200);
  // 模拟之前扫描进程失败，重新上传时必须重建索引，不重复生成书架条目。
  hot.scan = { phase: "failed", done: 0, total: 160, failed: 1 };
  const retried = await add(new Uint8Array(source));
  assert.equal(retried.id, a.id);
  assert.equal(retried.offset, 16);
  assert.notEqual(await getBook(a.id), hot);
  assert.equal((await getBook(a.id)).scan, undefined);
  assert.equal((await command({ action: "rescan", id: a.id })).status, 400);
  const b = await add(
    new Uint8Array(Buffer.concat([source, Buffer.from("\n% second book\n")])),
  );
  assert.notEqual(a.id, b.id);
  assert.equal((await command({ ...body, id: b.id, offset: -3 })).status, 200);
  assert.equal((await command({ ...body, offset: a.count })).status, 400);
  const restored = await (await command({ action: "restore" })).json();
  assert.equal(restored.book.id, b.id);
  assert.equal(restored.book.offset, -3);
  assert.equal(restored.items.length, 2);
  forget(a.id);
  const reopen = await (await command({ action: "select", id: a.id })).json();
  assert.equal(reopen.book.offset, 16);
  assert.equal(reopen.book.title, "新书名");
  assert.equal(reopen.book.textPages, a.textPages);
  assert.equal(reopen.book.id, a.id);
  const response = await range(a.id, "bytes=0-4");
  assert.equal(response.status, 206);
  assert.equal(await response.text(), "%PDF-");
  assert.equal((await range(a.id, "bytes=9999999-")).status, 416);
  forget(a.id);
  const index = await requestBook(
    new Request(root, { headers: { host } }),
    a.id,
  );
  assert.equal(index.offset, 16);
  assert.equal(index.rows[143].page_number, 128);
  assert.equal((await getPage(b.id, "144")).status, 200);
  assert.equal((await command({ action: "remove", id: b.id })).status, 200);
  // 即便刚读取过该页，移除后也不可再访问缓存。
  assert.equal((await getPage(b.id, "144")).status, 404);
  assert.equal((await range(b.id, "bytes=0-4")).status, 404);
  assert.equal(
    (await (await command({ action: "restore" })).json()).book.id,
    a.id,
  );
  assert.equal((await command({ action: "remove", id: a.id })).status, 200);
  assert.deepEqual(await (await command({ action: "restore" })).json(), {
    items: [],
  });
  assert.deepEqual(await readdir(".data/library"), ["shelf.json"]);
  await unlink(".data/library/shelf.json");
  await rmdir(".data/library");
  await rmdir(".data");
  process.chdir(base);
  await rmdir(dir);
});
