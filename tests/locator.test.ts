import test from "node:test";
import assert from "node:assert/strict";
import { POST } from "../app/api/solve-homework/route";
import { getBook, keep, type Index } from "../lib/retrieval";
import { locate, asksLocation } from "../lib/locator";
import { example, sampleSolution } from "../lib/sample";
import { inferOffset } from "../lib/scan";
import { HomeworkResult } from "../lib/study";
process.env.AI_PROVIDER = "deepseek";
process.env.DEEPSEEK_API_KEY = "fixture-only";
process.env.DEEPSEEK_MODEL = "deepseek-flash";
// 用不同于实书的页号验证从索引计算位置，避免在实现中写死书名和页码。
function fixture(): Index {
  const pages = [
    "封面",
    "目录\n理想气体状态方程………2",
    "概论",
    "温度",
    "4.3 理想气体状态方程\npV 亠 vRT\n( 4.18 )",
    "由理想气体状态方程式(4.18)可得",
    "索引\n理想气体状态方程",
  ];
  return {
    rows: pages.map((text, i) => ({
      text,
      chapter: i === 1 ? "目录" : i === 6 ? "索引" : "气体",
      pageNumber: i + 1,
      page_number: i + 1,
    })),
    sections: [],
    offset: 0,
    df: new Map(),
    at: Date.now(),
  };
}
async function ask(
  book: string,
  question: string,
  offset: number,
  context = "",
) {
  const body = JSON.stringify({
    book,
    question,
    offset,
    context,
    mode: "full",
  });
  const r = await POST(
    new Request("http://localhost/api/solve-homework", {
      method: "POST",
      headers: { "Content-Length": String(Buffer.byteLength(body)) },
      body,
    }),
  );
  assert.equal(r.status, 200);
  return HomeworkResult.parse(await r.json());
}
test("查找公式名称、编号、数学符号及追问，目录和引用不抢占正文", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    throw Error("无需联网");
  });
  const id = keep(fixture());
  for (const question of [
    "请定位理想气体状态方程在教材中的页码",
    "请问理想气体的状态方程在教材哪一页？",
    "式（4.18）在哪",
    "公式4-18在第几页",
    "pV=nRT在哪一页",
    "这个公式在哪",
  ]) {
    const result = await ask(id, question, 1, "理想气体状态方程\n说明");
    const first = result.matched_sections[0];
    assert.equal(first?.pdf_page, 5, question);
    assert.equal(first?.book_page, 4);
    assert.match(result.solution_content, /PDF 第 5 页/);
  }
  assert.equal(calls, 0);
  assert.equal(asksLocation("怎么用这个公式求解位置？"), false);
});
test("扫描空索引和进行中的 OCR 请求不发送给模型", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw Error("不能发出请求");
  });
  const data = fixture();
  for (const row of data.rows) row.text = "";
  const id = keep(data);
  const question = "请定位理想气体状态方程在教材中的页码";
  assert.match((await ask(id, question, 0)).solution_content, /OCR/);
  data.scan = { done: 1, total: 7, phase: "running", failed: 0 };
  const answer = await ask(id, question, 0);
  assert.match(answer.solution_content, /1\/7/);
  assert.deepEqual(answer.matched_sections, []);
});
test("实际 PDF 拆字、全角公式编号、单字符及中文章节标题匹配", async () => {
  const book = await getBook("sample");
  for (const [q, n] of [
    ["公式（3.2）在哪一页", 142],
    ["f(b)-f(a)=f'(ξ)(b-a)在书上哪？", 142],
    ["罗尔定理在书上哪", 141],
    ["f'(ξ)=0 在课本哪一页？", 141],
  ] as const)
    assert.equal(locate(book, q).hits[0]?.page_number, n, q);
  assert.equal(locate(book, "这个公式在哪").hits.length, 0);
  assert.equal(locate(book, "光电效应在哪").hits.length, 0);
});
test("建议偏移量需要多页一致的页眉页脚证据", () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({
    n: i + 10,
    text: "",
    numbers: [i + 2],
  }));
  assert.equal(inferOffset(rows), 8);
  assert.equal(inferOffset(rows.slice(0, 4)), undefined);
  assert.equal(
    inferOffset(rows.map((p) => ({ ...p, numbers: [1] }))),
    undefined,
  );
});

test("物理位置和纠错按解题处理，明确询问教材页码时才定位", async (t) => {
  for (const q of [
    "求质点的位置矢量",
    "小球经过平衡位置时速度是多少",
    "我哪里算错了？",
    "请分析这个式子错在哪",
    "我错在哪里？",
    "质点的位置随时间如何变化",
    "请帮我找出错误",
  ])
    assert.equal(asksLocation(q), false, q);
  for (const q of [
    "位置矢量在书上哪一页？",
    "罗尔定理在哪一页？请给出页码",
    "请定位理想气体状态方程在教材中的页码",
    "式（4.18）在哪一页",
    "这个公式在哪",
  ])
    assert.equal(asksLocation(q), true, q);
  // 验证实际送给模型的任务类型，不只检查正则。
  let answered = false;
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: string, init: RequestInit) => {
      const prompt = JSON.parse(String(init.body)).messages.at(-1).content;
      const keyword = prompt.startsWith("仅列出");
      if (!keyword) {
        answered = true;
        assert.match(prompt, /"looking":false/);
      }
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify(
                keyword
                  ? { keywords: "运动学" }
                  : {
                      solution_content: "检查代入步骤",
                      matched_sections: [],
                      missing_knowledge: [],
                    },
              ),
            },
          },
        ],
      });
    },
  );
  const out = await ask(
    keep(fixture()),
    "我哪里算错了？",
    0,
    "求质点的位置矢量\n上一轮解答",
  );
  assert.equal(answered, true);
  assert.equal(out.solution_content, "检查代入步骤");
});
test("示例两种模式的连续追问、引用标题及附加页码要求都能在本地查证", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw Error("定位不应调用模型");
  });
  for (const mode of ["hint", "full"] as const) {
    const context = [example, sampleSolution(mode).solution_content].join("\n");
    const answer = await ask("sample", "这个公式在哪", 2, context);
    assert.equal(answer.matched_sections[0]?.book_page, 142);
  }
  assert.equal(
    (await ask("sample", "罗尔定理在哪一页？请给出页码", 2)).matched_sections[0]
      ?.book_page,
    141,
  );
  assert.equal(
    (
      await ask(
        "sample",
        "这个定理在哪？",
        2,
        "这个公式在哪\n教材引用：第三章 · 拉格朗日中值定理\n在教材中找到了匹配内容",
      )
    ).matched_sections[0]?.pdf_page,
    144,
  );
  assert.equal(
    (
      await ask(
        keep(fixture()),
        "这个公式在哪",
        1,
        "帮我看下这道题\n可用 $pV=nRT$ 计算。",
      )
    ).matched_sections[0]?.pdf_page,
    5,
  );
  assert.equal(
    (await ask("sample", "这个公式在哪", 2)).matched_sections.length,
    0,
  );
  assert.equal(
    locate(await getBook("sample"), "光电效应在哪", example).hits.length,
    0,
  );
});
