import test from "node:test";
import assert from "node:assert/strict";
import { createCanvas } from "@napi-rs/canvas";
import { distortedRow, inkBox } from "../lib/selection-text";
import { POST } from "../app/api/explain-selection/route";
import { keep, forget, selectionContext, type Index } from "../lib/retrieval";
import {
  fitPreview,
  clipSelection,
  pixelSelection,
} from "../lib/selection-crop";

const answer = {
  plain_translation: "速度随时间变化。",
  symbol_breakdown: [
    { symbol: "$a$", meaning: "加速度", unit_or_domain: "$\\mathrm{m/s^2}$" },
  ],
  intuition_tip: "速度变化越快，加速度越大。",
};
const image = createCanvas(40, 20).toBuffer("image/png").toString("base64");
// 页码偏移设为 2，让测试能区分印刷页和物理页。
function book(): Index {
  return {
    at: Date.now(),
    offset: 2,
    sections: [],
    df: new Map(),
    rows: ["封面", "前页", "当页", "后页", "其他页"].map((text, i) => ({
      pageNumber: i + 1,
      page_number: i - 1,
      chapter: "运动学",
      text,
    })),
  };
}
async function call(data: object, revision = "default") {
  const body = JSON.stringify(data);
  return POST(
    new Request("http://localhost/api/explain-selection", {
      method: "POST",
      body,
      headers: {
        "content-length": String(Buffer.byteLength(body)),
        "x-study-profile": revision,
      },
    }),
  );
}
function provider(service: string) {
  process.env.AI_PROVIDER = service;
  process.env[service.toUpperCase() + "_API_KEY"] = "local-test";
}

test("选区按物理页取相邻正文，处理首尾页、无文字页和长页", () => {
  const b = book();
  assert.deepEqual(
    selectionContext(b, 1).map((r) => r.pageNumber),
    [1, 2],
  );
  assert.deepEqual(
    selectionContext(b, 5).map((r) => r.pageNumber),
    [4, 5],
  );
  b.rows[1].text = "甲".repeat(3000) + "尾";
  b.rows[2].text = "";
  b.rows[3].text = "头" + "乙".repeat(3000);
  const c = selectionContext(b, 3);
  assert.equal(c.length, 2);
  assert.equal(c[0].text.length, 1500);
  assert.equal(c[0].text.at(-1), "尾");
  assert.equal(c[1].text[0], "头");
  assert.throws(() => selectionContext(b, 6), /页码/);
});
test("文字解释只发送相邻三页，OpenAI 请求包含严格 JSON 约束，校验缺失符号字段", async (t) => {
  provider("openai");
  const bookId = keep(book());
  t.after(() => forget(bookId));
  let valid = true;
  const mock = t.mock.method(
    globalThis,
    "fetch",
    async (_url: unknown, init?: RequestInit) => {
      const data = JSON.parse(String(init?.body));
      assert.equal(data.text.format.strict, true);
      assert.equal(data.input[0].content.length, 1);
      const text = data.input[0].content[0].text;
      assert.match(text, /加速度/);
      assert.match(text, /前页.*当页.*后页/);
      assert.doesNotMatch(text, /封面|其他页/);
      return Response.json({
        output: [
          {
            content: [
              {
                text: JSON.stringify(
                  valid
                    ? answer
                    : { ...answer, symbol_breakdown: [{ symbol: "a" }] },
                ),
              },
            ],
          },
        ],
      });
    },
  );
  const q = { bookId, pageNumber: 3, selectedText: "加速度" };
  const r = await call(q);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), answer);
  valid = false;
  assert.equal((await call(q)).status, 502);
  assert.equal(mock.mock.callCount(), 2);
});

test("扫描页无 OCR 仍能以截图解释，支持 Gemini、GLM 与 DeepSeek 的图片格式", async (t) => {
  const b = book();
  b.rows.forEach((row) => (row.text = ""));
  const bookId = keep(b);
  t.after(() => forget(bookId));
  let service = "";
  const mock = t.mock.method(
    globalThis,
    "fetch",
    async (_url: unknown, init?: RequestInit) => {
      const data = JSON.parse(String(init?.body));
      const text = JSON.stringify(answer);
      if (service === "gemini") {
        const parts = data.contents[0].parts;
        assert.match(parts[0].text, /"context":\[\]/);
        assert.deepEqual(parts[1].inlineData, {
          data: image,
          mimeType: "image/png",
        });
        assert.equal(
          data.generationConfig.responseMimeType,
          "application/json",
        );
        return Response.json({
          candidates: [{ content: { parts: [{ text }] } }],
        });
      }
      assert.equal(
        data.messages.at(-1).content[1].image_url.url,
        "data:image/png;base64," + image,
      );
      return Response.json({ choices: [{ message: { content: text } }] });
    },
  );
  for (service of ["gemini", "glm", "deepseek"]) {
    provider(service);
    process.env.DEEPSEEK_MODEL = "deepseek-flash";
    const r = await call({
      bookId,
      pageNumber: 3,
      imageBase64: service === "glm" ? "data:image/png;base64," + image : image,
    });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), answer);
  }
  assert.equal(mock.mock.callCount(), 3);
});

test("无效选区、纯文本模型图片、过期配置和越界请求均不消耗模型额度", async (t) => {
  provider("deepseek");
  process.env.DEEPSEEK_MODEL = "deepseek-v4-pro";
  const bookId = keep(book());
  t.after(() => forget(bookId));
  const mock = t.mock.method(globalThis, "fetch", async () => {
    throw Error("意外联网");
  });
  const q = { bookId, pageNumber: 2 };
  for (const extra of [
    {},
    { selectedText: " " },
    { selectedText: "字".repeat(4001) },
    { pageNumber: 6, selectedText: "A" },
    { selectedText: "x", imageBase64: image },
    { imageBase64: "!@" },
    { imageBase64: "data:image/jpeg;base64," + image },
    { imageBase64: image },
  ]) {
    assert.equal((await call({ ...q, ...extra })).status, 400);
  }
  assert.equal((await call({ ...q, selectedText: "x" }, "stale")).status, 409);
  assert.equal(
    (await call({ ...q, imageBase64: "x".repeat(4200000) })).status,
    413,
  );
  provider("demo");
  assert.equal((await call({ ...q, selectedText: "x" })).status, 503);
  assert.equal(mock.mock.callCount(), 0);
});

test("高分屏画布反向框选、越界裁剪与手机图片留白映射", () => {
  const rect = { left: 20, top: 60, width: 400, height: 600 };
  const crop = clipSelection(rect, { x: 320, y: 160 }, { x: 0, y: 70 });
  assert.deepEqual(pixelSelection(rect, crop, 800, 1200), {
    left: 0,
    top: 20,
    width: 600,
    height: 180,
  });
  const image = fitPreview(rect, 600, 1200);
  assert.deepEqual(image, { left: 70, top: 60, width: 300, height: 600 });
  const all = clipSelection(image, { x: 0, y: 0 }, { x: 900, y: 900 });
  assert.deepEqual(pixelSelection(image, all, 600, 1200), {
    left: 0,
    top: 0,
    width: 600,
    height: 1200,
  });
});

test("划词仅矫正异常旋转的扁平 OCR 行，保留正常页与竖排", () => {
  const box = { left: 8, top: 90, width: 720, height: 20 };
  for (const angle of [90, 270]) {
    assert.equal(distortedRow(angle, "光的折射", 0.0009, box), true);
    assert.equal(distortedRow(angle, "光的折射", 1, box), false);
    assert.equal(distortedRow(angle, "光的折射", 0.001, { ...box, width: 12 }), false);
    assert.equal(distortedRow(angle, "  ", 0.001, box), false);
  }
  assert.equal(distortedRow(0, "光的折射", 0.001, box), false);
});

test("扫描页边黑点与相邻行不应拉长高亮，缩放前后保持一致", () => {
  for (const zoom of [1, 2]) {
    const ctx = createCanvas(830 * zoom, 100 * zoom).getContext("2d");
    ctx.scale(zoom, zoom);
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 830, 100);
    ctx.fillStyle = "black";
    for (const y of [0, 40, 80]) {
      for (let x = 64; x < 744; x += 22) ctx.fillRect(x, y, 17, 20);
    }
    ctx.fillRect(7, 44, 2, 4);
    ctx.fillRect(15, 55, 1, 4);
    const image = ctx.getImageData(0, 0, 830 * zoom, 100 * zoom);
    const row = { left: 8 * zoom, top: 34 * zoom, width: 723 * zoom, height: 20 * zoom };
    const expected = {
      left: 64 * zoom, top: 40 * zoom, width: 677 * zoom, height: 20 * zoom,
    };
    assert.deepEqual(inkBox(image, row), expected);
    // 单点面积足以通过密度筛选，但与正文隔开数个字宽。
    ctx.fillRect(2, 44, 3, 7);
    ctx.fillRect(784, 50, 4, 8);
    assert.deepEqual(inkBox(ctx.getImageData(0, 0, 830 * zoom, 100 * zoom), row), expected);
    // 断开的标点、公式空隙不能使高亮丢失首段或末段。
    ctx.fillStyle = "white";
    ctx.fillRect(202, 40, 40, 20);
    ctx.fillRect(596, 40, 36, 20);
    assert.deepEqual(inkBox(ctx.getImageData(0, 0, 830 * zoom, 100 * zoom), row), expected);
  }
});
