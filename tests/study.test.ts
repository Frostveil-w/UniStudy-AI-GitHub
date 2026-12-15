import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { extract, grounded, retrieve, getBook } from "../lib/retrieval";
import { Answer, Result, answerSchema } from "../lib/schema";
import { example, illustration, sampleSolution } from "../lib/sample";
import { POST as solve } from "../app/api/solve/route";
import { POST as index } from "../app/api/index/route";
import { POST as match } from "../app/api/match/route";
import { structured } from "../lib/ai";
// 整组测试只使用随附讲义与本地替身，不发送外部请求。
process.env.AI_PROVIDER = "demo";
async function post(body: BodyInit) {
  const payload = new Request("http://localhost/api", { method: "POST", body });
  const bytes = await payload.arrayBuffer();
  return new Request(payload, {
    body: bytes,
    headers: {
      "content-type": payload.headers.get("content-type")!,
      "content-length": String(bytes.byteLength),
    },
  });
}
async function ask(
  book: string,
  question: string,
  mode = "hint",
  image = false,
  web = false,
) {
  const form = new FormData();
  form.set("data", JSON.stringify({ book, question, mode, web, context: "" }));
  if (image)
    form.set("image", new Blob(["测试占位"], { type: "image/png" }), "q.png");
  return solve(await post(form));
}
test("教材匹配支持否决后指定书名", async () => {
  const data = {
    school: "测试大学",
    major: "数学",
    course: "高等数学",
    teacher: "",
    feature: "",
    direct: "",
    rejected: "",
  };
  const first = await (await match(await post(JSON.stringify(data)))).json();
  assert.equal(first.demo, true);
  const second = await (
    await match(
      await post(
        JSON.stringify({ ...data, rejected: first.title, direct: "数学分析" }),
      ),
    )
  ).json();
  assert.equal(second.title, "数学分析");
});
test("PDF 上传、提取、分页、索引共享和正偏移", async () => {
  const form = new FormData();
  form.set(
    "pdf",
    new Blob([new Uint8Array(await readFile("public/calculus.pdf"))]),
    "test.pdf",
  );
  form.set("printed", "1");
  form.set("physical", "3");
  const info = await (await index(await post(form))).json();
  assert.equal(info.offset, 2);
  assert.equal(info.count, 160);
  const answer = Result.parse(
    await (await ask(info.id, "拉格朗日中值定理")).json(),
  );
  assert.equal(answer.matched_chapters[0].page_number, 142);
  assert.match(answer.matched_chapters[0].summary, /拉格朗日/);
  assert.equal((await ask("expired", "提问")).status, 410);
});
test("负偏移和未命中不产生虚假引用", async () => {
  const data = await extract(
    new Uint8Array(await readFile("public/calculus.pdf")),
    -3,
  );
  assert.equal(retrieve(data, "拉格朗日中值定理")[0].page_number, 147);
  assert.deepEqual(retrieve(data, "mitochondria"), []);
  await assert.rejects(() => extract(new Uint8Array(100), 0));
});
test("严格 Schema、错误模式、额外字段和无效页码", async () => {
  const a = illustration("hint"),
    ref = a.matched_chapters[0];
  assert.equal(answerSchema.additionalProperties, false);
  assert.equal(Answer.safeParse({ ...a, other: 1 }).success, false);
  assert.equal(
    Answer.safeParse({ ...a, matched_chapters: [{ ...ref, page_number: 0 }] })
      .success,
    false,
  );
  assert.equal((await ask("sample", example, "unknown")).status, 400);
  const verified = grounded(
    { ...a, matched_chapters: [ref, ref, { ...ref, page_number: 99 }] },
    [{ page_number: 142, chapter: "来自教材", text: "原文" }],
  );
  assert.deepEqual(verified.matched_chapters, [
    { ...ref, chapter: "来自教材" },
  ]);
});
test("示例题引导与完整解析分离，未配置模型时不会假装识图", async () => {
  const hint = await (await ask("sample", example)).json();
  const full = await (await ask("sample", example, "full")).json();
  assert.notEqual(hint.analysis, full.analysis);
  assert.ok(!hint.analysis.includes("得到"));
  assert.match(full.analysis, /得到/);
  assert.equal((await ask("sample", "", "hint", true)).status, 503);
});
// 用两种真实接口的消息形状模拟 OCR、联网、结构化推导和异常结果。
for (const service of ["openai", "gemini"])
  test(service + " 请求适配、图片识别与引用约束", async (t) => {
    await getBook("sample");
    process.env.AI_PROVIDER = service;
    process.env.OPENAI_API_KEY = process.env.GEMINI_API_KEY = "local-mock";
    t.after(() => {
      process.env.AI_PROVIDER = "demo";
    });
    const open = service === "openai";
    let calls = 0;
    t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
      calls++;
      const data = JSON.parse(String(init.body));
      const ref = { title: "测试站", url: "https://example.org/" };
      const content = (text: string) =>
        Response.json(
          open
            ? { output: [{ content: [{ text, annotations: [ref] }] }] }
            : {
                candidates: [
                  {
                    content: { parts: [{ text }] },
                    groundingMetadata: {
                      groundingChunks: [
                        { web: open ? ref : { uri: ref.url, title: ref.title } },
                      ],
                    },
                  },
                ],
              },
        );
      if (calls === 1) {
        assert.ok(
          open
            ? data.input[0].content[1].image_url.startsWith("data:image/png")
            : data.contents[0].parts[1].inlineData.data,
        );
        return content(
          JSON.stringify({ text: "图片题", keywords: "拉格朗日中值定理" }),
        );
      }
      if (calls === 2) {
        assert.ok(data.tools);
        assert.doesNotMatch(JSON.stringify(data), /罗尔定理/);
        return content("网页证据");
      }
      if (calls === 3) {
        assert.match(JSON.stringify(data), /苏格拉底/);
        assert.match(JSON.stringify(data), /网页证据/);
        assert.match(JSON.stringify(data), /罗尔定理/);
        assert.ok(
          open
            ? data.text.format.strict
            : data.generationConfig.responseJsonSchema,
        );
        const { demo, sources, ...a } = sampleSolution("hint");
        a.matched_sections.push({ ...a.matched_sections[0], pdf_page: 990 });
        return content(JSON.stringify(a));
      }
      return content("{}");
    });
    const result = Result.parse(
      await (await ask("sample", "", "hint", true, true)).json(),
    );
    assert.equal(calls, 3);
    assert.equal(result.sources.length, 1);
    assert.deepEqual(
      result.matched_chapters.map((x) => x.page_number),
      [142],
    );
    await assert.rejects(() => structured("test", Answer), /JSON/);
  });
