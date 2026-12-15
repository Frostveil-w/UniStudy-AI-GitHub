import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { crc32 } from "node:zlib";
import { GET, POST as homework } from "../app/api/solve-homework/route";
import { POST as outline } from "../app/api/map-outline/route";
import { POST as find } from "../app/api/search-pdf/route";
import { POST as match } from "../app/api/match-book/route";
import { POST as download } from "../app/api/books/download/route";
import { getBook, calibrate } from "../lib/retrieval";
import { checkAddress, savePDF } from "../lib/download";
import { outlineFile } from "../lib/outline-file";
import { sampleSolution } from "../lib/sample";
import { ReviewMap, HomeworkResult } from "../lib/study";
import { buildMap } from "../lib/outline";
import { structured } from "../lib/ai";
import { Keywords } from "../lib/schema";
process.env.AI_PROVIDER = "demo";
process.env.SEARCH_PROVIDER = "off";
async function req(data: object) {
  const body = data instanceof FormData ? data : JSON.stringify(data);
  const base = new Request("http://localhost/api", { method: "POST", body });
  const bytes = await base.arrayBuffer();
  return new Request(base, {
    body: bytes,
    headers: {
      "Content-Length": String(bytes.byteLength),
      "Content-Type": base.headers.get("content-type")!,
    },
  });
}
// 构造一个只含正文 XML 的未压缩 Open XML 测试容器。
function docx() {
  const name = Buffer.from("word/document.xml");
  const content = Buffer.from(
    '<w:document xmlns:w="urn:word"><w:body><w:p><w:r><w:t>罗尔定理</w:t></w:r></w:p><w:p><w:r><w:t>对数不等式</w:t></w:r></w:p></w:body></w:document>',
  );
  const local = Buffer.alloc(30),
    central = Buffer.alloc(46),
    end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc32(content), 14);
  local.writeUInt32LE(content.length, 18);
  local.writeUInt32LE(content.length, 22);
  local.writeUInt16LE(name.length, 26);
  central.writeUInt32LE(0x02014b50);
  central.writeUInt16LE(20, 4);
  local.copy(central, 6, 4, 30);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(local.length + name.length + content.length, 16);
  return Buffer.concat([local, name, content, central, name, end]);
}
test("四种考纲文本提取、标签与未覆盖项、实时校准", async () => {
  for (const suffix of ["txt", "md"])
    assert.equal(
      await outlineFile(new File(["罗尔定理"], "a." + suffix)),
      "罗尔定理",
    );
  const pdf = new Uint8Array(await readFile("public/calculus.pdf"));
  assert.match(await outlineFile(new File([pdf], "a.pdf")), /拉格朗日/);
  const form = new FormData();
  form.set("book", "sample");
  form.set("offset", "12");
  form.set("text", "1、【高频核心】拉格朗日中值定理\n二、傅里叶变换");
  form.set("file", new File([new Uint8Array(docx())], "考纲.docx"));
  const result = ReviewMap.parse(await (await outline(await req(form))).json());
  assert.deepEqual(
    result.topics.map((t) => [t.book_page, t.pdf_page]),
    [
      [132, 144],
      [null, null],
      [131, 143],
      [134, 146],
    ],
  );
  assert.ok(result.topics[1].external_tips);
  assert.equal(result.topics[0].importance, "高频核心");
  assert.equal((await getBook("sample")).offset, 2);
  assert.equal(
    (
      await outline(
        await req({ book: "sample", text: "罗尔定理", offset: 160 }),
      )
    ).status,
    400,
  );
  await assert.rejects(() => outlineFile(new File(["invalid"], "bad.docx")));
});
test("全书批量对齐遍历每个物理页，拒绝臆造的原文依据", async (t) => {
  process.env.OUTLINE_BATCH_CHARS = "12000";
  const seen: number[] = [];
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    const data = JSON.parse(String(init.body));
    const prompt = data.messages.at(-1).content;
    let response;
    if (!calls++)
      response = {
        topics: ["罗尔定理", "超纲命题"].map((topic_name) => ({
          topic_name,
          importance: "未标注",
          tip: "补充阅读",
        })),
      };
    else {
      const { pages } = JSON.parse(prompt.split("\n").at(-1));
      seen.push(...pages.map((p: { pdf_page: number }) => p.pdf_page));
      const m = {
        topic_id: 1,
        pdf_page: 143,
        anchor: "两端点函数值相等",
        score: 4,
        core_summary: "罗尔定理摘要",
      };
      response = {
        matches: [m, { ...m, topic_id: 2, anchor: "根本不存在的原文" }],
      };
    }
    return Response.json({
      choices: [{ message: { content: JSON.stringify(response) } }],
    });
  });
  const index = calibrate(await getBook("sample"), 2);
  const map = await buildMap(
    "罗尔定理、超纲命题",
    index,
    { service: "glm", model: "glm-4.6v-flash", key: "fixture-key" },
    new AbortController().signal,
  );
  assert.deepEqual(
    seen,
    index.rows.map((x) => x.pageNumber),
  );
  assert.ok(map.batches >= 2);
  assert.equal(map.topics[0].book_page, 141);
  assert.equal(map.topics[1].pdf_page, null);
});
test("智谱视觉题图、严格题解 Schema、修正错误页码及兼容端点", async (t) => {
  process.env.AI_PROVIDER = "glm";
  process.env.GLM_API_KEY = "fixture-key";
  t.after(() => {
    process.env.AI_PROVIDER = "demo";
  });
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const data = JSON.parse(String(init.body));
    calls++;
    let result: unknown;
    if (calls === 1) {
      assert.equal(data.model, "glm-4.6v-flash");
      assert.equal(
        url,
        "https://open.bigmodel.cn/api/paas/v4/chat/completions",
      );
      assert.match(
        data.messages.at(-1).content[1].image_url.url,
        /^data:image\/png;base64,/,
      );
      result = { text: "题目", keywords: "拉格朗日中值定理" };
    } else if (calls === 2) {
      const { demo, sources, ...answer } = sampleSolution("hint");
      answer.matched_sections[0].book_page = 999;
      answer.matched_sections.push({
        ...answer.matched_sections[0],
        pdf_page: 888,
      });
      result = answer;
    } else {
      assert.equal(url, "https://example.org/v1/chat/completions");
      result = { keywords: "课程" };
    }
    return Response.json({
      choices: [{ message: { content: JSON.stringify(result) } }],
    });
  });
  const form = new FormData();
  form.set(
    "data",
    JSON.stringify({ question: "", book: "sample", offset: 12, mode: "hint" }),
  );
  form.set("image", new File(["fixture"], "q.png", { type: "image/png" }));
  const body = HomeworkResult.parse(
    await (await homework(await req(form))).json(),
  );
  assert.deepEqual(
    body.matched_sections.map((x) => x.book_page),
    [132],
  );
  assert.equal((await GET().json()).additionalProperties, false);
  process.env.COMPATIBLE_BASE_URL = "https://example.org/v1";
  await structured("兼容接口", Keywords, undefined, {
    service: "compatible",
    key: "fixture-key",
    model: "demo",
  });
  assert.equal(calls, 3);
});
test("搜索与书目推测集成、双引擎、公开授权筛选和 Archive 限制", async (t) => {
  process.env.SEARCH_PROVIDER = "serper";
  process.env.SERPER_API_KEY = "example";
  process.env.TAVILY_API_KEY = "example";
  process.env.AI_PROVIDER = "glm";
  t.after(() => {
    process.env.AI_PROVIDER = "demo";
    process.env.SEARCH_PROVIDER = "off";
  });
  const expected = {
    title: "测试教材",
    author: "老师",
    publisher: "出版社",
    edition: "第二版",
    isbn: "待核实",
    reason: "校方书目",
  };
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push(url);
    if (url.includes("advancedsearch"))
      return Response.json({
        response: {
          docs: [
            { identifier: "unrestricted", title: "公开教材" },
            { identifier: "restricted", title: "限制项目" },
          ],
        },
      });
    if (url.includes("/metadata/"))
      return Response.json({
        metadata: {
          licenseurl: "https://creativecommons.org/licenses/by/4.0/",
          "access-restricted-item": url.endsWith("/restricted"),
        },
        files: [{ name: "book.pdf" }],
      });
    if (url.includes("bigmodel")) {
      assert.match(String(init.body), /教学大纲/);
      return Response.json({
        choices: [{ message: { content: JSON.stringify(expected) } }],
      });
    }
    const body = JSON.parse(String(init.body));
    const hit = { title: "教学大纲", link: "https://openstax.org/test.pdf" };
    if (url.includes("tavily")) {
      assert.equal(body.query, '"测试教材" "老师" filetype:pdf');
      return Response.json({ results: [{ ...hit, url: hit.link }] });
    }
    return Response.json({
      organic: [
        hit,
        { link: "https://example.net/a.pdf" },
        { link: "https://openstax.org/no.html" },
      ],
    });
  });
  const book = await (
    await match(await req({ school: "学校", major: "院系", course: "课程" }))
  ).json();
  assert.equal(book.isbn, expected.isbn);
  for (const engine of ["serper", "tavily"]) {
    process.env.SEARCH_PROVIDER = engine;
    const result = await (await find(await req(expected))).json();
    assert.deepEqual(
      result.candidates.map((x: { domain: string }) => x.domain),
      ["openstax.org", "archive.org"],
    );
  }
  assert.equal(
    (await download(await req({ url: "https://example.org/book.pdf" }))).status,
    400,
  );
  assert.equal(
    (await download(await req({ id: crypto.randomUUID() }))).status,
    410,
  );
});
test("流式写入校验文件类型、字节上限与签名，成功才公开 PDF", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "study-dl-"));
  const pdf = await readFile("public/calculus.pdf"),
    headers = { "content-type": "application/pdf; charset=binary" };
  for (const ip of ["127.0.0.1", "10.1.0.1", "::1", "::ffff:127.0.0.1"])
    assert.throws(() => checkAddress(ip));
  await assert.rejects(
    () => savePDF(Readable.from([pdf]), { "content-type": "text/html" }, root),
    /application/,
  );
  await assert.rejects(
    () =>
      savePDF(
        Readable.from([pdf]),
        { ...headers, "content-length": "299999999" },
        root,
      ),
    /200 MB/,
  );
  await assert.rejects(
    () => savePDF(Readable.from([Buffer.from("bad")]), headers, root),
    /签名/,
  );
  const result = await savePDF(
    Readable.from([pdf.subarray(0, 80), pdf.subarray(80)]),
    headers,
    root,
  );
  assert.equal(result.count, 160);
  assert.equal((await readdir(path.join(root, "public/downloads"))).length, 1);
  assert.deepEqual(await readdir(path.join(root, ".data")), []);
});

test("离线考纲兼容多级章节、全角句点、列表格式并保留考点和标签", async () => {
  const input =
    "3.3 罗尔定理\n## 3.2.1 【高频核心】拉格朗日中值定理\n- ４．２ 罗尔定理\n**1. 罗尔定理**\n3.2.1. 对数不等式";
  const result = ReviewMap.parse(
    await (await outline(await req({ book: "sample", text: input }))).json(),
  );
  assert.deepEqual(
    result.topics.map((p) => p.topic_name),
    ["罗尔定理", "拉格朗日中值定理", "罗尔定理", "罗尔定理", "对数不等式"],
  );
  assert.deepEqual(
    result.topics.map((p) => p.book_page),
    [141, 142, 141, 141, 144],
  );
  assert.equal(result.topics[1].importance, "高频核心");
});
test("GLM 和兼容模型缺少联网配置时，识图、检索词和解题调用次数均为零", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    throw Error("不应发起请求");
  });
  t.after(() => {
    process.env.AI_PROVIDER = "demo";
  });
  for (const provider of ["glm", "compatible"]) {
    process.env.AI_PROVIDER = provider;
    process.env[provider.toUpperCase() + "_API_KEY"] = "fixture-only";
    const data = {
      book: "sample",
      mode: "full",
      question: "用 E=mc² 算能量",
      web: true,
    };
    const form = new FormData();
    form.set("data", JSON.stringify(data));
    form.set("image", new File(["fixture"], "ex.png", { type: "image/png" }));
    for (const input of [data, form]) {
      const response = await homework(await req(input));
      assert.equal(response.status, 400);
      assert.match((await response.json()).error, /搜索密钥/);
    }
  }
  assert.equal(calls, 0);
});
