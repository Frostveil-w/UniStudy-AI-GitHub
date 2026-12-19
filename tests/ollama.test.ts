import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { GET } from "../app/api/ollama/route";
import { POST } from "../app/api/ollama/pull/route";
import {
  recommendModel,
  parseNvidia,
  stripThinking,
  ollamaBase,
  extractObject,
} from "../lib/ollama";
import { readPull } from "../lib/ollama-models";
import {
  candidate,
  changeSettings,
  Command,
  connectionFor,
  cookieName,
  publicSettings,
} from "../lib/session";
import { structured, materialMarkdown } from "../lib/ai";

const samples: [number, string, number][] = [
  [0, "0.8b", 1.2],
  [3.99, "0.8b", 1.2],
  [4, "2b", 2.7],
  [5.5, "2b", 2.7],
  [6, "4b", 3.3],
  [7.5, "4b", 3.3],
  [8, "9b", 6.6],
  [11.5, "9b", 6.6],
  [12, "9b", 6.6],
  [15.5, "9b", 6.6],
  [16, "9b-q8_0", 11],
  [23.5, "9b-q8_0", 11],
  [24, "27b", 17],
  [31.5, "27b", 17],
  [32, "35b", 22],
  [95.9, "35b", 22],
  [96, "122b", 81],
  [128, "122b", 81],
];
test("显存档位覆盖边界、大小、命令和备选版本", () => {
  for (const [gb, tag, size] of samples) {
    const item = recommendModel(gb);
    assert.equal(item.modelTag, "qwen3.5:" + tag);
    assert.equal(item.estimatedSizeGb, size);
    assert.equal(item.pullCommand, "ollama pull " + item.modelTag);
    assert.ok(item.recommendedContext > 0 && item.reason);
  }
  assert.ok(
    recommendModel(8).recommendedContext <
      recommendModel(12).recommendedContext,
  );
  for (const [gb, tag] of [
    [4, "2b-q4_K_M"],
    [8, "4b"],
    [16, "9b"],
    [24, "35b-a3b"],
  ] as const)
    assert.equal(recommendModel(gb).alternatives[0].modelTag, "qwen3.5:" + tag);
});
test("多显卡不累加，兼容驱动保留的显存和无效行", () => {
  assert.deepEqual(parseNvidia("Intel, [N/A]\nA, 4096\r\nB, 12227\n"), {
    name: "B",
    vramGb: 12,
  });
  assert.equal(parseNvidia("N/A"), undefined);
});
test("思考块不会污染 Markdown，JSON 提取保留嵌套、转义引号和花括号", () => {
  assert.equal(
    stripThinking("<think>1\n2</think>\n**解答** <think>3</think>"),
    "**解答**",
  );
  assert.equal(stripThinking("<THINK>未完成"), "");
  assert.equal(stripThinking("思考</think> 结论"), "结论");
  const json = JSON.stringify({ items: [{ s: '"}{' }] });
  assert.equal(extractObject("说明\n" + json + "\n结束"), json);
});
const model = "qwen3.5:9b";
const local = {
  service: "ollama",
  model,
  key: "ollama",
  baseUrl: "http://127.0.0.1:12434/v1",
} as const;
test("保存本地配置免密，切回云端时仍能使用原有凭据", () => {
  const cloud = changeSettings(undefined, {
    action: "save",
    service: "gemini",
    key: "testonly123",
    model: "gemini-test",
  });
  const id = changeSettings(
    cloud,
    Command.parse({
      action: "save",
      service: "ollama",
      model,
      baseUrl: "http://127.0.0.1:12434",
    }),
  );
  const req = new Request("http://localhost", {
    headers: { cookie: cookieName + "=" + id },
  });
  assert.deepEqual(connectionFor(req), local);
  assert.equal(publicSettings(id).saved.gemini, "gemini-test");
  assert.equal(
    candidate(id, {
      action: "save",
      service: "gemini",
      key: "",
      model: "gemini-test",
    }).key,
    "testonly123",
  );
  changeSettings(id, {
    action: "save",
    service: "gemini",
    key: "",
    model: "gemini-test",
  });
  assert.equal(connectionFor(req).service, "gemini");
  assert.throws(() => ollamaBase("http://example.org:11434/"));
  assert.throws(() => ollamaBase("http://localhost:11434/other"));
});
test("本地结构化接口降级仍校验 JSON，Markdown 清除思考内容", async (t) => {
  let calls = 0;
  t.mock.method(
    globalThis,
    "fetch",
    async (url: unknown, init?: RequestInit) => {
      assert.equal(url, local.baseUrl + "/chat/completions");
      const body = JSON.parse(String(init?.body));
      calls++;
      if (calls === 1) {
        assert.equal(body.response_format.type, "json_object");
        return new Response("", { status: 400 });
      }
      assert.equal(body.response_format, undefined);
      return Response.json({
        choices: [
          {
            message: {
              content:
                calls === 2
                  ? '<think>草稿</think>说明\n{"status":"ok"}\n结束'
                  : "<think>隐藏</think>## 要点",
            },
          },
        ],
      });
    },
  );
  assert.deepEqual(
    await structured(
      "测试",
      z.strictObject({ status: z.string() }),
      undefined,
      local,
    ),
    { status: "ok" },
  );
  assert.equal(
    await materialMarkdown("要点", local, new AbortController().signal),
    "## 要点",
  );
  assert.equal(calls, 3);
});
function req(body?: object, host = "localhost") {
  const raw = body ? JSON.stringify(body) : undefined;
  return new Request(
    "http://localhost/api/ollama?action=status&baseUrl=http://127.0.0.1:12434/v1",
    {
      method: body ? "POST" : "GET",
      headers: {
        host,
        "content-type": "application/json",
        "content-length": String(raw?.length || 0),
      },
      body: raw,
    },
  );
}
test("状态查询和下载只访问本机服务，验证流式分块与失败退出", async (t) => {
  const mock = t.mock.method(
    globalThis,
    "fetch",
    async (url: unknown, init?: RequestInit) => {
      if (String(url).endsWith("tags"))
        return Response.json({ models: [{ name: model }] });
      assert.equal(url, "http://127.0.0.1:12434/api/pull");
      assert.deepEqual(JSON.parse(String(init?.body)), { model, stream: true });
      const bytes = new TextEncoder().encode(
        '{"status":"下载","completed":15,"total":30}\n{"status":"success"}',
      );
      return new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(bytes.slice(0, 13));
            c.enqueue(bytes.slice(13));
            c.close();
          },
        }),
      );
    },
  );
  assert.equal((await GET(req(undefined, "other.example"))).status, 403);
  assert.deepEqual(await (await GET(req())).json(), {
    online: true,
    models: [model],
  });
  assert.equal((await POST(req({ model: "bad" }))).status, 400);
  const result = await POST(req({ model, baseUrl: local.baseUrl }));
  const events: string[] = [];
  await readPull(result.body!, (e) => events.push(e.status));
  assert.deepEqual(events, ["下载", "success"]);
  assert.equal(mock.mock.callCount(), 2);
  await assert.rejects(
    readPull(new Response('{"error":"无可用空间"}').body!, () => {}),
    /无可用空间/,
  );
  await assert.rejects(
    readPull(new Response('{"status":"pulling"}').body!, () => {}),
    /中断/,
  );
});
test("离线时返回引导状态，不会错误启用模型", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw Error("offline");
  });
  assert.deepEqual(await (await GET(req())).json(), {
    online: false,
    models: [],
  });
  assert.equal((await POST(req({ model }))).status, 503);
});
