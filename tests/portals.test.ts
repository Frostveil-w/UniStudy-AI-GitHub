import test from "node:test";
import assert from "node:assert/strict";
import { portalURL, portalLink, Portal, schoolSearch } from "../lib/catalog";
import { discover } from "../lib/books";

const book = {
  title: "大学物理 / C++ & 100% #1",
  isbn: "978-0-13-110362-7",
  author: "",
  edition: "",
};
test("镜像域名按书名生成检索页，中文和特殊字符只编码一次", () => {
  for (const input of [
    "books.example.org",
    " https://books.example.org/ ",
    "https://books.example.org///",
  ]) {
    const link = portalLink("zlibrary", input, book);
    assert.equal(
      link?.url,
      "https://books.example.org/s/" + encodeURIComponent(book.title),
    );
    assert.equal(link?.prefilled, true);
  }
  assert.equal(
    portalURL("https://books.example.org", "", "zlibrary"),
    undefined,
  );
  assert.equal(
    portalLink("zlibrary", "https://books.example.org/search?isbn={q}", book)
      ?.url,
    "https://books.example.org/search?isbn=9780131103627",
  );
});
test("馆藏模板兼容新旧占位符、重复参数和编码后的占位符，首页保留原样", () => {
  for (const key of ["{q}", "{query}", "%7Bquery%7D"]) {
    const input =
      "https://lib.example.edu.cn:8443/search?q=" + key + "&title=" + key;
    assert.ok(Portal.safeParse(input).success);
    const link = portalLink("campus", input, book);
    assert.equal(
      link?.url,
      "https://lib.example.edu.cn:8443/search?q=9780131103627&title=9780131103627",
    );
    assert.ok(link?.prefilled);
    assert.equal(
      portalLink("campus", input, { ...book, isbn: "待核对" })?.url,
      "https://lib.example.edu.cn:8443/search?q=" +
        encodeURIComponent(book.title) +
        "&title=" +
        encodeURIComponent(book.title),
    );
  }
  const home = portalLink("campus", "https://lib.example.edu.cn/home", book);
  assert.equal(home?.url, "https://lib.example.edu.cn/home");
  assert.equal(home?.query, "9780131103627");
  assert.equal(home?.prefilled, false);
});
test("模板拒绝协议、域名插值、嵌入凭证和未知占位符", () => {
  for (const bad of [
    "http://abc.test",
    "javascript:alert(1)",
    "https://{query}.example.org/",
    "https://%7Bq%7D.example.org/",
    "https://a.test:99999/",
    "https://user:pass@a.test/",
    "https://a.test/?%74oken=secret",
    "https://a.test/?q={title}",
    "https://a.test\\@b.test/",
    "https://a.test /path",
  ]) {
    assert.equal(portalURL(bad, "abc"), undefined, bad);
    assert.equal(Portal.safeParse(bad).success, false, bad);
  }
});
test("按学校名称构建百度与 Google 入口，不发送课程信息", () => {
  assert.equal(schoolSearch(" ", "baidu"), undefined);
  for (const engine of ["baidu", "google"] as const) {
    const url = new URL(schoolSearch(" 示例大学 & 分校 ", engine)!);
    assert.equal(
      url.hostname,
      engine === "baidu" ? "www.baidu.com" : "www.google.com",
    );
    assert.equal(
      url.searchParams.get(engine === "baidu" ? "wd" : "q"),
      "示例大学 & 分校 图书馆 电子资源",
    );
  }
});
test("外部入口只生成链接，后端不访问镜像和学校网页，不签发下载编号", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async () => {
    throw Error("意外联网");
  });
  const result = await discover(book, {
    enabled: ["campus", "zlibrary"],
    campus: "https://lib.example.edu.cn/?q={query}",
    zlibrary: "https://books.example.org",
    token: "",
    keys: {},
  });
  assert.equal(result.portals.length, 2);
  assert.ok(result.portals.every((p) => p.prefilled));
  assert.deepEqual(result.candidates, []);
  assert.equal(mock.mock.callCount(), 0);
});
