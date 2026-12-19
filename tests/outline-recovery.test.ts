import test from "node:test";
import assert from "node:assert/strict";
import { testConnection } from "../lib/ai";
import { buildMap, SheetRequest } from "../lib/outline";
import { keep, type Index } from "../lib/retrieval";
import { ReviewMap } from "../lib/study";
import { POST } from "../app/api/map-outline/route";

// 仅在测试进程模拟 DeepSeek，无需真实账户或个人教材。
const conn = {
  service: "deepseek" as const,
  model: "deepseek-flash",
  key: "fixture-only",
};
const prompt = "理想气体状态方程\n熵增加原理";
const original = "一定温度下气体的压强与体积成反比";
const plan = {
  topics: prompt
    .split("\n")
    .map((topic_name) => ({ topic_name, importance: "未标注", tip: "" })),
};
const match = {
  topic_id: 1,
  pdf_page: 3,
  score: 5,
  anchor: original,
  core_summary: "已核对模型摘要",
};
function book(...content: string[]): Index {
  return {
    offset: 2,
    df: new Map(),
    at: Date.now(),
    sections: [],
    rows: ["前言", "目录", ...content].map((text, i) => ({
      text,
      chapter: "热学",
      pageNumber: i + 1,
      page_number: i - 1,
    })),
  };
}
function reply(value: unknown, finish_reason = "stop") {
  const content = typeof value === "string" ? value : JSON.stringify(value);
  return Response.json({ choices: [{ message: { content }, finish_reason }] });
}
const run = (index: Index) =>
  buildMap(prompt, index, conn, new AbortController().signal);

test("DeepSeek 短连接测试成功后，地图兼容缺省提示、数字字符串和局部无效项", async (t) => {
  const responses = [
    reply({ status: "ok" }),
    reply({
      topics: [{ topic_name: "理想气体状态方程", tip: null }, "熵增加原理"],
    }),
    reply({
      matches: [
        { ...match, pdf_page: "3", topic_id: "1", score: "5", other: "extra" },
        { ...match, topic_id: 2, pdf_page: null, core_summary: "占位条目" },
        {
          ...match,
          topic_id: 2,
          anchor: "教材没有这一句",
          core_summary: "伪造条目",
        },
      ],
    }),
  ];
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: string, init: RequestInit) => {
      const data = JSON.parse(String(init.body));
      assert.equal(data.response_format.type, "json_object");
      return responses.shift()!;
    },
  );
  await testConnection(conn);
  const map = ReviewMap.parse(await run(book(original)));
  assert.deepEqual(
    map.topics.map((t) => t.pdf_page),
    [3, null],
  );
  assert.equal(map.topics[0].book_page, 1);
  assert.equal(map.topics[0].core_summary, match.core_summary);
  assert.equal(map.topics[0].importance, "未标注");
  assert.match(map.notice!, /忽略 1 条/);
  assert.doesNotMatch(JSON.stringify(map), /占位条目|伪造条目/);
  assert.ok(SheetRequest.safeParse(map).success);
  assert.equal(responses.length, 0);
});

test("地图分批截断后保留前后批次的结果，缺少依据的页码由正文补回", async (t) => {
  process.env.OUTLINE_BATCH_CHARS = "12000";
  t.after(() => {
    delete process.env.OUTLINE_BATCH_CHARS;
  });
  const replies = [
    reply({ topics: [...plan.topics, "热力学第一定律"] }),
    reply({ matches: [match] }),
    reply('{"matches":[{"private":"do-not-expose"', "length"),
    reply({
      matches: [
        {
          ...match,
          topic_id: 3,
          pdf_page: 5,
          anchor: "系统吸热等于内能增加量",
          core_summary: "第三批摘要",
        },
      ],
    }),
  ];
  const mock = t.mock.method(globalThis, "fetch", async () => replies.shift()!);
  const index = book(
    original + "甲".repeat(6500),
    "熵增加原理\n孤立系统" + "乙".repeat(6500),
    "系统吸热等于内能增加量与对外做功之和" + "丙".repeat(6500),
  );
  const map = await buildMap(
    prompt + "\n热力学第一定律",
    index,
    conn,
    new AbortController().signal,
  );
  assert.equal(mock.mock.callCount(), 4);
  assert.equal(map.batches, 3);
  assert.deepEqual(
    map.topics.map((p) => p.pdf_page),
    [3, 4, 5],
  );
  assert.equal(map.topics[0].core_summary, match.core_summary);
  assert.equal(map.topics[2].core_summary, "第三批摘要");
  assert.match(map.notice!, /第 2 批.*截断.*本地正文/);
  assert.doesNotMatch(JSON.stringify(map), /do-not-expose/);
});

test("拆解 JSON 错误及教材响应为空时，原提纲逐行复核，保留标签，不泄露模型原文", async (t) => {
  const replies = [reply('{"topics": [private-data'), reply("")];
  t.mock.method(globalThis, "fetch", async () => replies.shift()!);
  const map = await buildMap(
    "【重点掌握】" + prompt,
    book("理想气体状态方程\n" + original),
    conn,
    new AbortController().signal,
  );
  assert.deepEqual(
    map.topics.map((p) => p.book_page),
    [1, null],
  );
  assert.equal(map.topics[0].importance, "重点掌握");
  assert.match(map.notice!, /拆解.*按原文分行.*空内容/);
  assert.doesNotMatch(JSON.stringify(map), /private-data/);
});

test("行内 LaTeX 的单反斜杠可恢复，合法的双反斜杠、Unicode 及正文换行保持原样", async (t) => {
  const payload = JSON.stringify({
    matches: [{ ...match, core_summary: "AUTHORED\n$\\sqrt{x}$" }],
  }).replace("AUTHORED", () => "$\\frac{\\nu RT}{V}+\\alpha+\\u03c0$");
  const replies = [reply(plan), reply(payload)];
  t.mock.method(globalThis, "fetch", async () => replies.shift()!);
  const map = await run(book(original));
  assert.equal(
    map.topics[0].core_summary,
    "$\\frac{\\nu RT}{V}+\\alpha+π$\n$\\sqrt{x}$",
  );
});

test("密钥失效、限流和用户取消不能伪装为本地匹配成功", async (t) => {
  const replies = [
    new Response("secret", { status: 401 }),
    reply(plan),
    new Response("secret", { status: 429 }),
  ];
  const mock = t.mock.method(globalThis, "fetch", async () => replies.shift()!);
  const index = book(original);
  await assert.rejects(run(index), /401.*密钥验证失败/);
  await assert.rejects(run(index), /第 1 .*429/);
  await assert.rejects(
    buildMap(prompt, index, conn, AbortSignal.abort()),
    /已取消/,
  );
  assert.equal(mock.mock.callCount(), 3);
});

test("已选择 DeepSeek 时可提交本地模式表单，复习地图不触发模型", async (t) => {
  process.env.AI_PROVIDER = "deepseek";
  process.env.DEEPSEEK_API_KEY = conn.key;
  const mock = t.mock.method(globalThis, "fetch", async () => {
    throw Error("不应联网");
  });
  const form = new FormData();
  form.set("local", "true");
  form.set("text", prompt);
  form.set("book", keep(book("理想气体状态方程\n" + original)));
  const req = new Request("http://localhost/api/map-outline", {
    method: "POST",
    body: form,
  });
  req.headers.set(
    "content-length",
    String((await req.clone().arrayBuffer()).byteLength),
  );
  const res = await POST(req);
  assert.equal(res.status, 200);
  const map = ReviewMap.parse(await res.json());
  assert.equal(map.demo, true);
  assert.equal(map.topics[0].pdf_page, 3);
  assert.equal(mock.mock.callCount(), 0);
});
