import { createServer } from "node:http";
import { request as secure } from "node:https";
import { X509Certificate } from "node:crypto";
import { once } from "node:events";
import { unlink } from "node:fs/promises";
import { startGateway } from "../lib/lan-gateway";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { POST as homework } from "../app/api/solve-homework/route";
import { POST as sync } from "../app/api/sync/route";
import { sampleSolution } from "../lib/sample";
import { newRoom, setRoom, trimRoom } from "../lib/lan-state";
import { mkdtemp, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { library } from "../lib/library";

// 生成带真实 multipart 边界和长度的手机请求，第三方模型全部模拟。
async function request(body: BodyInit, device: string) {
  const host = "127.0.0.1:3217";
  const seed = new Request("http://" + host + "/api/test", {
    method: "POST",
    body,
  });
  const bytes = await seed.arrayBuffer();
  return new Request(seed.url, {
    method: "POST",
    body: bytes,
    headers: {
      host,
      "content-type": seed.headers.get("content-type") || "application/json",
      "content-length": String(bytes.byteLength),
      "x-study-device": device,
      "x-study-profile": "default",
    },
  });
}
test("手机发送题图后同步到电脑，识别和解答各执行一次，不重复分发", async (t) => {
  const old = { ...process.env };
  process.env.AI_PROVIDER = "glm";
  process.env.GLM_API_KEY = "mock-key";
  process.env.SEARCH_PROVIDER = "off";
  const r = newRoom();
  setRoom(r);
  t.after(() => {
    setRoom();
    process.env = old;
  });
  const phone = randomUUID(),
    desk = randomUUID();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    const { demo, sources, ...answer } = sampleSolution("hint");
    const result =
      ++calls === 1 ? { text: "罗尔定理", keywords: "罗尔定理" } : answer;
    return Response.json({
      choices: [{ message: { content: JSON.stringify(result) } }],
    });
  });
  const body = new FormData();
  body.set(
    "data",
    JSON.stringify({
      book: "sample",
      offset: 2,
      mode: "hint",
      question: "请分析题图",
    }),
  );
  body.set(
    "image",
    new File(["photo-fixture"], "q.png", { type: "image/png" }),
  );
  const res = await homework(await request(body, phone));
  assert.equal(res.status, 200);
  const answer = await res.json();
  const base = process.cwd(),
    dir = await mkdtemp(path.join(tmpdir(), "study-sync-"));
  process.chdir(dir);
  t.after(async () => {
    process.chdir(base);
    await rmdir(dir);
  });
  async function poll(device: string, book = "sample", cursor = 0) {
    return (
      await sync(
        await request(
          JSON.stringify({ device, book, cursor, session: r.session }),
          device,
        ),
      )
    ).json();
  }
  await library({ action: "page", id: "sample", page: 147 });
  await library({ action: "offset", id: "sample", offset: 5 });
  const data = await poll(desk);
  assert.deepEqual(data.current, { id: "sample", page: 147, offset: 5 });
  assert.equal(data.turns.length, 1);
  assert.equal(
    data.turns[0].img,
    "data:image/png;base64," + Buffer.from("photo-fixture").toString("base64"),
  );
  assert.equal(data.turns[0].q, "请分析题图");
  assert.deepEqual(data.turns[0].result, answer);
  assert.equal(answer.recognized_question, "罗尔定理");
  assert.equal((await poll(desk, "sample", data.cursor)).turns.length, 0);
  assert.equal((await poll(phone)).turns.length, 0);
  assert.equal((await poll(desk, randomUUID())).turns.length, 0);
  assert.equal(calls, 2);
  r.turns[0].at -= 31 * 60 * 1000;
  trimRoom(r);
  assert.equal(r.turns.length, 0);
  setRoom(newRoom(randomUUID()));
  assert.equal((await poll(desk)).active, false);
  setRoom();
  assert.equal((await poll(desk)).active, false);
});

test("局域网 HTTPS 入口验证证书和登录，限制访问设置，退出时撤销凭据", async (t) => {
  // 整个测试只绑定回环地址，证书与私钥写入临时目录。
  const base = process.cwd(),
    dir = await mkdtemp(path.join(tmpdir(), "study-tls-"));
  process.chdir(dir);
  const upstream = createServer((req, res) => {
    res.setHeader("set-cookie", "desktop=never-forward");
    res.end(req.headers["x-study-peer"] === "phone" ? "ok" : "no");
  });
  upstream.listen(0, "127.0.0.1");
  await once(upstream, "listening");
  t.after(async () => {
    upstream.close();
    process.chdir(base);
    await unlink(path.join(dir, ".data/lan/127.0.0.1.json"));
    await rmdir(path.join(dir, ".data/lan"));
    await rmdir(path.join(dir, ".data"));
    await rmdir(dir);
  });
  const address = upstream.address();
  assert.ok(address && typeof address !== "string");
  const password = randomUUID();
  const gateway = await startGateway(
    { ip: "127.0.0.1", cidr: "127.0.0.1/32" },
    address.port,
    password,
    undefined,
    [0, 0],
  );
  try {
    const { url, certificateUrl, fingerprint } = gateway.details;
    const ca = new X509Certificate(
      Buffer.from(await (await fetch(certificateUrl)).arrayBuffer()),
    );
    assert.equal(ca.fingerprint256, fingerprint);
    assert.equal((await fetch(new URL("/", certificateUrl))).status, 404);
    let cookie = "";
    function phone(
      route: string,
      body?: string,
      origin = url,
      method = body ? "POST" : "GET",
    ) {
      return new Promise<{
        status: number | undefined;
        cookie?: string;
        data: string;
      }>((resolve, reject) => {
        const req = secure(
          url + route,
          {
            method,
            ca: ca.toString(),
            headers: {
              cookie,
              ...(body
                ? {
                    origin,
                    "content-length": String(Buffer.byteLength(body)),
                    "content-type": "application/x-www-form-urlencoded",
                  }
                : {}),
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on("data", (chunk) => chunks.push(chunk));
            res.on("end", () =>
              resolve({
                status: res.statusCode,
                cookie: res.headers["set-cookie"]?.[0],
                data: Buffer.concat(chunks).toString(),
              }),
            );
          },
        );
        req.on("error", reject);
        req.end(body);
      });
    }
    const preview = "/api/preview/sample/144";
    assert.equal((await phone(preview)).status, 401);
    assert.equal((await phone("/manifest.webmanifest")).status, 200);
    assert.equal((await phone("/api/library", "list")).status, 401);
    assert.equal((await phone("/phone-login", "password=wrong")).status, 401);
    assert.equal((await phone("/api/mistakes?bookId=sample")).status, 401);
    assert.equal((await phone("/api/cheat-sheet", "{}")).status, 401);
    assert.equal((await phone("/api/explain-selection", "{}")).status, 401);
    assert.equal((await phone("/api/materials", "{}")).status, 401);
    const login = await phone("/phone-login", "password=" + password);
    assert.equal(login.status, 303);
    assert.match(login.cookie!, /Secure; HttpOnly/);
    cookie = login.cookie!.split(";")[0];
    assert.equal((await phone("/api/settings", "save")).status, 403);
    assert.equal((await phone("/api/lan", "info")).status, 403);
    assert.equal(
      (await phone("/api/library", "list", "https://example.org")).status,
      403,
    );
    assert.equal((await phone(preview)).status, 200);
    assert.equal((await phone("/api/cheat-sheet", "{}")).status, 200);
    assert.equal((await phone("/api/explain-selection", "{}")).status, 200);
    assert.equal((await phone("/api/materials", "{}")).status, 200);
    assert.equal((await phone("/api/materials/extract", "{}")).status, 200);
    assert.equal(
      (await phone("/api/cheat-sheet", "{}", "https://example.org")).status,
      403,
    );
    assert.equal((await phone("/api/preview/sample/0")).status, 403);
    for (const method of ["PATCH", "DELETE"]) {
      assert.equal(
        (await phone("/api/mistakes", "{}", url, method)).status,
        200,
      );
      assert.equal(
        (await phone("/api/mistakes", "{}", "https://example.org", method))
          .status,
        403,
      );
      assert.equal(
        (await phone("/api/settings", "{}", url, method)).status,
        403,
      );
    }
    const settings = await phone("/api/settings");
    assert.equal(settings.data, "ok");
    assert.equal(settings.cookie, undefined);
    assert.equal((await phone("/phone-logout", "exit=yes")).status, 303);
    assert.equal((await phone(preview)).status, 401);
    assert.equal((await phone("/api/library", "list")).status, 401);
  } finally {
    gateway.stop();
  }
});
