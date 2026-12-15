import test from "node:test";
import assert from "node:assert/strict";
import { POST } from "../app/api/cheat-sheet/route";
import { sample } from "../lib/sample";
import type { CheatSheet } from "../lib/outline";

const topics = [
  {
    topic_name: "罗尔定理",
    importance: "重点掌握",
    book_page: 141,
    pdf_page: 143,
    core_summary: "两端点等高，存在 $f'(\\xi)=0$。",
    external_tips: "",
  },
  {
    topic_name: "拉格朗日中值定理",
    importance: "高频核心",
    book_page: 142,
    pdf_page: 144,
    core_summary: "闭区间连续，开区间可导。$f(b)-f(a)=f'(\\xi)(b-a)$。",
    external_tips: "",
  },
  {
    topic_name: "三角恒等式",
    importance: "了解即可",
    book_page: null,
    pdf_page: null,
    core_summary: "教材中未核实到对应内容。",
    external_tips: "$\\sin^2 x+\\cos^2 x=1$",
  },
];
const input = { topics, sections: sample.sections };
function send(data: object, headers: Record<string, string> = {}) {
  const body = JSON.stringify(data);
  return POST(
    new Request("http://127.0.0.1:3217/api/cheat-sheet", {
      method: "POST",
      body,
      headers: {
        host: "127.0.0.1:3217",
        "content-length": String(Buffer.byteLength(body)),
        "content-type": "application/json",
        ...headers,
      },
    }),
  );
}
// 模拟环境仅存在于本测试文件的进程内，模型和密钥均不访问真实账户。
test("离线速查表按章节分块，高频优先，保留课外公式与易错提示", async () => {
  process.env.AI_PROVIDER = "demo";
  const res = await send(input);
  assert.equal(res.status, 200);
  const sheet: CheatSheet = await res.json();
  assert.equal(sheet.demo, true);
  assert.deepEqual(
    sheet.items.map((it) => it.id),
    [2, 1, 3],
  );
  assert.equal(sheet.items[0].pdf_page, 144);
  assert.match(sheet.markdown, /## 第三章/);
  assert.equal(sheet.markdown.match(/## 第三章/g)?.length, 1);
  assert.match(sheet.markdown, /高频核心/);
  assert.match(sheet.markdown, /易错/);
  assert.match(sheet.markdown, /## 课外补充/);
  assert.ok(sheet.markdown.includes(topics[2].external_tips));
  const max = await send({
    topics: Array.from({ length: 60 }, () => topics[0]),
    demo: true,
    batches: 0,
  });
  assert.equal((await max.json()).items.length, 60);
});
test("拒绝空考纲、非法页码、越限、跨站和过期模型配置", async () => {
  assert.equal((await send({ topics: [] })).status, 400);
  assert.equal(
    (await send({ topics: [{ ...topics[0], pdf_page: 0 }] })).status,
    400,
  );
  assert.equal((await send({ topics: Array(61).fill(topics[0]) })).status, 400);
  assert.equal((await send(input, { "content-length": "800000" })).status, 413);
  assert.equal(
    (await send(input, { "content-type": "text/plain" })).status,
    415,
  );
  assert.equal(
    (await send(input, { origin: "https://example.org" })).status,
    403,
  );
  assert.equal(
    (await send(input, { "x-study-profile": "expired" })).status,
    409,
  );
});
for (const service of ["gemini", "openai", "compatible"]) {
  test(
    service + " 复用结构化模型，错号与重复编号不替换原题，缺项按原考点补回",
    async (t) => {
      process.env.AI_PROVIDER = service;
      process.env[service.toUpperCase() + "_API_KEY"] = "test-key";
      process.env.COMPATIBLE_BASE_URL = "https://example.org/v1";
      let calls = 0;
      t.mock.method(
        globalThis,
        "fetch",
        async (_url: string, init: RequestInit) => {
          calls++;
          const req = JSON.parse(String(init.body));
          const prompt =
            service === "gemini"
              ? req.contents[0].parts[0].text
              : service === "openai"
                ? req.input[0].content[0].text
                : req.messages.at(-1).content;
          assert.equal(JSON.parse(prompt.split("\n").at(-1)).topics.length, 3);
          assert.match(prompt, /易错/);
          const item = {
            topic_id: 1,
            chapter: "不存在的章节",
            summary: "$f(a)=f(b)$",
            trap: "端点连续",
            extra: "",
          };
          const text = JSON.stringify({
            items: [
              item,
              { ...item, topic_id: 55, summary: "无依据" },
              { ...item, summary: "重复项" },
            ],
          });
          return Response.json(
            service === "gemini"
              ? { candidates: [{ content: { parts: [{ text }] } }] }
              : service === "openai"
                ? { output: [{ content: [{ text }] }] }
                : { choices: [{ message: { content: text } }] },
          );
        },
      );
      const res = await send(input);
      assert.equal(res.status, 200);
      const sheet: CheatSheet = await res.json();
      assert.equal(calls, 1);
      assert.equal(sheet.demo, false);
      assert.equal(sheet.restored, 2);
      assert.ok(sheet.markdown.includes("$f(a)=f(b)$"));
      assert.ok(sheet.markdown.includes(topics[1].core_summary));
      assert.doesNotMatch(sheet.markdown, /无依据|重复项|不存在的章节/);
      assert.deepEqual(
        sheet.items.map((t) => t.pdf_page),
        [144, 143, null],
      );
    },
  );
}
test("拒绝全部错号或不符合 Schema 的模型结果", async (t) => {
  process.env.AI_PROVIDER = "glm";
  process.env.GLM_API_KEY = "fixture-key";
  let valid = false;
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      choices: [
        {
          message: {
            content: valid
              ? JSON.stringify({
                  items: [
                    {
                      topic_id: 5,
                      chapter: "",
                      summary: "超界",
                      trap: "",
                      extra: "",
                    },
                  ],
                })
              : "{}",
          },
        },
      ],
    }),
  );
  assert.equal((await send(input)).status, 502);
  valid = true;
  assert.equal((await send(input)).status, 502);
});
