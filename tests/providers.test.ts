import test from "node:test";
import assert from "node:assert/strict";
import { POST as configure, GET as read } from "../app/api/settings/route";
import { POST as match } from "../app/api/match/route";
import { POST as solve } from "../app/api/solve/route";
import { sampleSolution } from "../lib/sample";
import { Result } from "../lib/schema";
process.env.AI_PROVIDER = "demo";
// 模拟不同浏览器的请求。所有 Key 都是仅本地用的占位符。
async function post(body: BodyInit, cookie = "", rev = "default") {
  const req = new Request("http://localhost/api", { method: "POST", body });
  const data = await req.arrayBuffer();
  return new Request(req, {
    body: data,
    headers: {
      "Content-Type":
        typeof body === "string"
          ? "application/json"
          : req.headers.get("content-type")!,
      "Content-Length": String(data.byteLength),
      "x-study-profile": rev,
      cookie,
    },
  });
}
const deep = {
  action: "save",
  service: "deepseek",
  key: "local-demo-deep",
  model: "deepseek-flash",
};
async function save(data: object, cookie = "", revision = "default") {
  const res = await configure(
    await post(JSON.stringify(data), cookie, revision),
  );
  assert.equal(res.status, 200);
  const set = res.headers.get("set-cookie")!;
  assert.match(set, /HttpOnly; SameSite=Strict/);
  const state = await res.json();
  assert.doesNotMatch(JSON.stringify(state), /local-demo-/);
  return { cookie: set.split(";")[0], state };
}
function completion(content: string) {
  return Response.json({
    choices: [
      {
        message: {
          content,
          annotations: [
            {
              type: "url_citation",
              url_citation: {
                url: "https://example.org/course",
                title: "课程大纲",
              },
            },
          ],
        },
      },
    ],
  });
}
test("按浏览器隔离，能切换服务、复用密钥及移除，不会回传原文", async () => {
  const a = await save(deep);
  const b = await save({
    ...deep,
    service: "openai",
    key: "local-demo-open",
    model: "gpt-5-mini",
  });
  assert.notEqual(a.cookie, b.cookie);
  assert.deepEqual((await read(await post("{}", a.cookie)).json()).saved, {
    deepseek: "deepseek-flash",
  });
  assert.deepEqual((await read(await post("{}", b.cookie)).json()).saved, {
    openai: "gpt-5-mini",
  });
  const second = await save(
    {
      ...deep,
      service: "gemini",
      model: "gemini-3.1-flash-lite",
      key: "local-demo-gemini",
    },
    a.cookie,
    a.state.revision,
  );
  assert.equal(second.state.service, "gemini");
  assert.equal(
    (
      await configure(
        await post(JSON.stringify(deep), a.cookie, a.state.revision),
      )
    ).status,
    409,
  );
  const reactivated = await save(
    { ...deep, key: "" },
    a.cookie,
    second.state.revision,
  );
  const removed = await save(
    { action: "remove", service: "deepseek" },
    a.cookie,
    reactivated.state.revision,
  );
  assert.equal(removed.state.service, "demo");
  assert.deepEqual(removed.state.saved, { gemini: "gemini-3.1-flash-lite" });
  assert.equal(
    (
      await configure(
        await post(
          JSON.stringify({ ...deep, key: "" }),
          a.cookie,
          removed.state.revision,
        ),
      )
    ).status,
    400,
  );
});
test("只测试模型，不修改会话，错误响应不泄露密钥", async (t) => {
  let count = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.deepseek.com/chat/completions");
    assert.equal(
      new Headers(init.headers).get("Authorization"),
      "Bearer " + deep.key,
    );
    const data = JSON.parse(String(init.body));
    assert.equal(data.response_format.type, "json_object");
    assert.equal(data.model, deep.model);
    assert.doesNotMatch(String(init.body), /教材|题目|local-demo/);
    return ++count === 1
      ? completion('{"status":"ok"}')
      : new Response(deep.key, { status: 401 });
  });
  const json = JSON.stringify({ ...deep, action: "test" });
  const good = await configure(await post(json));
  assert.equal(good.headers.get("set-cookie"), null);
  assert.deepEqual(await good.json(), { ok: true });
  const bad = await configure(await post(json));
  assert.equal(bad.status, 502);
  assert.doesNotMatch(await bad.text(), /local-demo/);
  assert.equal((await read(await post("{}")).json()).service, "demo");
});
test("DeepSeek Flash 识图、搜索和教材引用的完整流程", async (t) => {
  const { cookie, state } = await save(deep);
  let count = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.deepseek.com/chat/completions");
    assert.equal(
      new Headers(init.headers).get("authorization"),
      "Bearer " + deep.key,
    );
    const data = JSON.parse(String(init.body));
    assert.equal(data.model, "deepseek-flash");
    count++;
    if (count === 1) {
      assert.match(
        data.messages.at(-1).content[1].image_url.url,
        /^data:image\/png;base64,/,
      );
      return completion(
        JSON.stringify({ text: "图片题", keywords: "拉格朗日中值定理" }),
      );
    }
    if (count === 2) {
      assert.deepEqual(data.tools, [{ type: "deepseek_web_search" }]);
      assert.equal(data.response_format, undefined);
      assert.doesNotMatch(String(init.body), /罗尔定理/);
      return completion("来自搜索的资料");
    }
    assert.match(data.messages[0].content, /matched_sections/);
    assert.match(data.messages[1].content, /来自搜索的资料/);
    assert.match(data.messages[1].content, /罗尔定理/);
    const { demo, sources, ...value } = sampleSolution("full");
    return completion(JSON.stringify(value));
  });
  const form = new FormData();
  form.set(
    "data",
    JSON.stringify({
      question: "",
      book: "sample",
      context: "",
      mode: "full",
      web: true,
    }),
  );
  form.set("image", new Blob(["demo"], { type: "image/png" }), "q.png");
  const out = Result.parse(
    await (await solve(await post(form, cookie, state.revision))).json(),
  );
  assert.equal(out.sources[0].title, "课程大纲");
  assert.equal(out.matched_chapters[0].page_number, 142);
  assert.equal(count, 3);
});
test("DeepSeek V4 Pro 教材匹配只使用文字，主动拦截不支持的联网要求", async (t) => {
  const { cookie, state } = await save({ ...deep, model: "deepseek-v4-pro" });
  let count = 0;
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    count++;
    const data = JSON.parse(String(init.body));
    assert.equal(data.tools, undefined);
    assert.equal(data.model, "deepseek-v4-pro");
    return completion(
      JSON.stringify({
        title: "示例讲义",
        author: "老师",
        isbn: "待核对",
        publisher: "待核实",
        edition: "第一版",
        reason: "依据课程名",
      }),
    );
  });
  const req = await post(
    JSON.stringify({
      school: "测试",
      course: "高数",
      major: "理工",
      direct: "",
      teacher: "",
      feature: "",
      rejected: "",
    }),
    cookie,
    state.revision,
  );
  const res = await (await match(req)).json();
  assert.match(res.reason, /未联网/);
  const form = new FormData();
  form.set(
    "data",
    JSON.stringify({
      book: "sample",
      question: "题目",
      context: "",
      mode: "hint",
      web: true,
    }),
  );
  assert.equal(
    (await solve(await post(form, cookie, state.revision))).status,
    400,
  );
  assert.equal(count, 1);
});
