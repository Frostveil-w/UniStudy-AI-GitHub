import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { bodyPages, localPoints } from "../lib/note-builder";
import { extract } from "../lib/retrieval";
import { topicSearch } from "../lib/topic-search";

test("发布包示例 PDF 重新导入后目录、正文定位和摘录一致", async () => {
  const bytes = new Uint8Array(await readFile("public/calculus.pdf"));
  const index = await extract(bytes, 2, true);
  assert.deepEqual(
    index.sections.map((s) => s.page),
    [3, 73, 143],
  );
  const find = topicSearch(index);
  for (const [name, page] of [
    ["罗尔定理", 143],
    ["拉格朗日中值定理", 144],
    ["对数不等式", 146],
  ] as const) {
    for (const suffix of [
      "",
      "的适用条件",
      "的常见易错点",
      "的适用条件与常见易错点",
    ]) {
      assert.equal(find(name + suffix)?.row.pageNumber, page, name + suffix);
    }
  }
  const points = localPoints(
    bodyPages([
      {
        name: "calculus.pdf",
        size: 100,
        pages: index.rows.map((row) => row.text),
      },
    ]),
  );
  assert.ok(
    points.some(
      (p) =>
        p.text.includes("满足：") &&
        p.text.includes("闭区间") &&
        p.text.includes("开区间") &&
        p.text.includes("f (b) − f (a)"),
    ),
  );
  assert.equal(
    points.some((p) => p.text.includes("……") || p.text.startsWith("个条件")),
    false,
  );
  assert.ok(
    points.some(
      (p) => p.text.includes("如果去掉这个条件") && p.refs.includes("1:144"),
    ),
  );
});

test("本地中文断行按页合并，保留独立公式、列表、幻灯片和来源", () => {
  const points = localPoints([
    {
      name: "a.pdf",
      size: 88,
      pages: [
        "如果去掉这\n个条件，可以推广。\n公式如下：\nx = 1\n（1）条件甲\n（2）条件乙\n第一章 .... 2",
        "重要的",
        "后续说明。",
      ],
    },
    { name: "b.pptx", size: 70, pages: ["一个独立的\n另一个条目"] },
  ]);
  assert.deepEqual(
    points.map((p) => p.text),
    [
      "如果去掉这个条件，可以推广。",
      "公式如下：",
      "x = 1",
      "（1）条件甲",
      "（2）条件乙",
      "重要的",
      "后续说明。",
      "一个独立的",
      "另一个条目",
    ],
  );
});
test("Markdown 数学扩展使用与界面相同的 KaTeX，并可渲染分数", () => {
  const req = createRequire(process.cwd() + "/package.json");
  const nested = createRequire(req.resolve("micromark-extension-math"));
  assert.equal(nested.resolve("katex"), req.resolve("katex"));
  assert.match(nested("katex").renderToString("\\frac{1}{2}"), /katex-mathml/);
});

test("先去重再抽样，保留重复句的原始出处", () => {
  const pages = Array.from(
    { length: 500 },
    (_, i) => "共同的结论。\n第" + i + "种情形。",
  );
  const points = localPoints([{ name: "课堂笔记.pdf", size: 20000, pages }]);
  const shared = points.filter((p) => p.text === "共同的结论。");
  assert.equal(shared.length, 1);
  assert.equal(shared[0].refs.length, 500);
});
