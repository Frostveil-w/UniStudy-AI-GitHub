import test from "node:test";
import assert from "node:assert/strict";
import katex from "katex";
import { buildMap, buildCheatSheet } from "../lib/outline";
import { pageRoles } from "../lib/page-role";
import { locate } from "../lib/locator";
import { topicSearch } from "../lib/topic-search";
import { physicsCards } from "../lib/physics";
import { mechanicsAndHeat, bookTopics } from "../lib/review-plan";
import type { Index } from "../lib/retrieval";

// 使用可移动的小型合成书页，测试不依赖个人书架、页码或 OCR 缓存。
const demo = { service: "demo" as const, model: "", key: "" };
function pages(...lines: string[]): Index {
  return {
    rows: lines.map((text, i) => ({
      text,
      chapter: "正文",
      pageNumber: i + 4,
      page_number: i + 1,
    })),
    df: new Map(),
    offset: 3,
    sections: [],
    at: Date.now(),
  };
}
test("同页组合检索兼容逆序、拆字，拒绝目录、仅匹配一部分和其他书的页码", async () => {
  const index = pages(
    "目录\n静摩擦与滑动摩擦",
    "摩擦力\n滑动摩擦力与正压力成正比",
    "1. 摩擦力\n滑 动\n摩 擦 力随正压力变化。静摩擦力有上限。",
    "索引\n理想气体状态方程",
  );
  const text = "静摩擦与滑动摩擦\n静摩擦与量子纠缠\n理想气体状态方程";
  const map = await buildMap(text, index, demo, new AbortController().signal);
  assert.deepEqual(
    map.topics.map((t) => t.pdf_page),
    [6, null, null],
  );
  assert.equal(map.topics[0].book_page, 3);
  assert.match(map.topics[0].core_summary, /\\mu_s/);
  assert.ok(map.topics[1].external_tips);
  assert.equal(
    topicSearch(pages("静摩擦力影响运动。\n滑动摩擦力随压力变化。"))(
      "静摩擦与滑动摩擦",
    )?.row.pageNumber,
    4,
  );
});
test("跨学科同义词、OCR 标题、原文位置和无关近似表达", () => {
  const idx = pages(
    "习题\n洛必达法则能否求极限？",
    "3.2 洛必塔法则\n满足条件时再对分子分母分别求导。",
    "时间延缓\n长度收缩\n相对论的时空观",
    "角动量守恒定律，角动量不变。",
    "完全竞争巿场均衡\n均衡价格下供求相等。",
    "理想气体状态方程\n绝对温度与压强。",
    "索引内容\n全微分",
  );
  idx.rows[6].chapter = "索引";
  idx.scan = { phase: "done", done: 7, total: 7, failed: 0 };
  const search = topicSearch(idx);
  assert.equal(search("洛必达法则的应用")?.row.page_number, 2);
  assert.equal(search("时间膨胀与尺缩效应")?.row.page_number, 3);
  assert.equal(search("动量守恒"), undefined);
  assert.equal(search("完全竞争市场均衡")?.row.page_number, 5);
  assert.equal(search("pV=nRT")?.row.page_number, 6);
  assert.equal(search("全微分"), undefined);
});
test("统计速率必须有完整依据，区分热力学教材和力学热学合册", () => {
  const search = topicSearch(
    pages(
      "分子速率分布和平均速率",
      "最概然速率、平均速率、方均根速率随温度改变。",
    ),
  );
  assert.equal(search("三种统计速率")?.row.page_number, 2);
  assert.equal(mechanicsAndHeat({ title: "热力学", sections: [] }), false);
  assert.equal(
    mechanicsAndHeat({ title: "大学物理学（力学、热学）", sections: [] }),
    true,
  );
  assert.deepEqual(
    bookTopics([{ name: "目录" }, { name: "第二章　基本概念" }]),
    ["基本概念"],
  );
});
test("物理复习卡的全部公式可由实际 KaTeX 渲染，换章后按物理页排列", async () => {
  const names = physicsCards.map((c) => c.title);
  assert.equal(new Set(names).size, 24);
  const map = await buildMap(
    names.join("\n"),
    pages(...names.map((n) => n + "\n定理和适用条件。")),
    demo,
    new AbortController().signal,
  );
  const sheet = await buildCheatSheet(
    {
      topics: [...map.topics].reverse(),
      sections: [
        { page: 4, name: "第1章 运动" },
        { page: 16, name: "第2章 其他" },
      ],
    },
    demo,
  );
  assert.equal(sheet.items[0].chapter, "第1章 运动");
  for (const item of sheet.items) {
    assert.ok(item.pdf_page);
    const formula = item.content.match(/^\$(.+)\$/)?.[1];
    assert.ok(formula);
    assert.doesNotThrow(() =>
      katex.renderToString(formula, { throwOnError: true }),
    );
  }
});

// 使用与实书无关的章节、顺序和偏移量，防止按给定页号修正。
test("正文优先于习题、章末提要及其无标题续页，问答与地图排序一致", async () => {
  const book = pages(
    "第一章 习题\n圆周运动\n求角速度？",
    "1.2 运动\n物体沿着圆周运动，速度方向不断变化。参见习题 1.2。",
    "提 要\n1. 圆周运动\n角速度和切向加速度。",
    "17\n第一章 运动\n2 · 圆周运动\n角速度、法向加速度、切向加速度。",
    "思考题\n求圆周运动的周期？",
    "2.1 圆周运动\n第二章的讲解。",
  );
  book.rows[5].chapter = "第二章";
  assert.deepEqual(
    [...pageRoles(book).values()],
    ["习题", "正文", "提要", "提要", "习题", "正文"],
  );
  assert.ok(locate(book, "圆周运动在哪一页").hits.length);
  assert.equal(
    locate(book, "圆周运动在哪一页").hits.every((p) =>
      [5, 9].includes(p.pageNumber),
    ),
    true,
  );
  const map = await buildMap(
    "圆周运动",
    book,
    demo,
    new AbortController().signal,
  );
  assert.equal(map.topics[0].pdf_page, 9);
  assert.equal(map.topics[0].book_page, 6);
  assert.equal(map.notice, undefined);
});
test("同章相邻小节能覆盖合并考点，缺失其中一项不能靠习题补齐", async () => {
  const index = pages(
    "2.3 动能定理\n合力做功决定动能变化。",
    "其他内容",
    "2.4 势能\n保守力做功与势能有关。",
    "本章小结\n动能定理与势能\n弹性势能",
  );
  const query = "动能定理与势能";
  assert.equal(topicSearch(index)(query)?.row.pageNumber, 4);
  index.rows[2].chapter = "另一章";
  const map = await buildMap(query, index, demo, new AbortController().signal);
  assert.equal(map.topics[0].pdf_page, 7);
  assert.match(map.notice!, /提要.*7/);
  assert.equal(
    topicSearch(pages("动能定理\n合力做功", "习题\n动能定理与势能怎样计算？"))(
      query,
    ),
    undefined,
  );
});
test("模型给习题和提要打满分也不会覆盖正文，漏选时由本地正文接管", async (t) => {
  const book = pages(
    "习题\n圆周运动过程中求出角速度？",
    "提要\n伯努利方程表示能量守恒。",
    "1.3 圆周运动\n速度方向沿切线方向。",
    "2.4 伯努利方程\n沿流线讨论理想流体。",
  );
  let calls = 0;
  const topics = ["圆周运动", "伯努利方程"];
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: string, init: RequestInit) => {
      const prompt = JSON.parse(String(init.body)).messages.at(-1).content;
      const items = [
        {
          topic_id: 1,
          pdf_page: 4,
          score: 5,
          anchor: "圆周运动过程中求出角速度",
          core_summary: "错选习题",
        },
        {
          topic_id: 2,
          pdf_page: 5,
          score: 5,
          anchor: "伯努利方程表示能量守恒",
          core_summary: "错选提要",
        },
        {
          topic_id: 1,
          pdf_page: 6,
          score: 3,
          anchor: "速度方向沿切线方向",
          core_summary: "正文讲解",
        },
      ];
      if (calls)
        assert.deepEqual(
          JSON.parse(prompt.split("\n").at(-1)).pages.map(
            (p: { role: string }) => p.role,
          ),
          ["习题", "提要", "正文", "正文"],
        );
      const content = JSON.stringify(calls++ ? { matches: items } : { topics });
      return Response.json({ choices: [{ message: { content } }] });
    },
  );
  const map = await buildMap(
    topics.join("\n"),
    book,
    { service: "deepseek", model: "deepseek-flash", key: "fixture-only" },
    new AbortController().signal,
  );
  assert.deepEqual(
    map.topics.map((p) => p.pdf_page),
    [6, 7],
  );
  assert.equal(map.topics[0].core_summary, "正文讲解");
  assert.doesNotMatch(JSON.stringify(map), /错选/);
  assert.match(map.notice!, /本地正文复核 1 项/);
});

test("模型命中后文应用时优先同名小节，跳转时不沿用旧页摘要", async (t) => {
  const index = pages(
    "1.6 圆周运动\n质点沿圆周运动时，速度始终与半径垂直。",
    "后续推导",
    "其他内容",
    "刚体上质点绕固定轴做圆周运动。",
  );
  const replies = [
    { topics: ["圆周运动"] },
    {
      matches: [
        {
          topic_id: 1,
          pdf_page: 7,
          score: 5,
          anchor: "质点绕固定轴做圆周运动",
          core_summary: "后文刚体应用",
        },
      ],
    },
  ];
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      choices: [{ message: { content: JSON.stringify(replies.shift()) } }],
    }),
  );
  const map = await buildMap(
    "圆周运动",
    index,
    { service: "deepseek", model: "deepseek-flash", key: "fixture-only" },
    new AbortController().signal,
  );
  assert.equal(map.topics[0].pdf_page, 4);
  assert.equal(map.topics[0].book_page, 1);
  assert.doesNotMatch(map.topics[0].core_summary, /后文刚体应用/);
  assert.match(map.notice!, /同名小节正文/);
});

test("带复习要求时提取概念，保留标题、组合条件和精确命中", async () => {
  const index = pages(
    "目录\n罗尔定理 …… 5",
    "第一节 罗尔定理\n两端点函数值相等，检验全部假设。",
    "习题\n拉格朗日中值定理的适用条件",
    "第二节 拉格朗日中值定理\n闭区间连续，开区间内可导。",
    "对数不等式\n用 ln 函数的导数估计。",
    "动量守恒的适用条件\n动量守恒的适用条件包括合外力为零。",
    "动量守恒\n物体受力。",
  );
  const text = [
    "罗尔定理的适用条件",
    "拉格朗日中值定理的适用条件与常见易错点",
    "对数不等式的常见易错点",
    "罗尔定理与量子纠缠的适用条件",
    "不存在的定理的适用范围",
    "动量守恒的适用条件",
  ];
  const map = await buildMap(
    text.join("\n"),
    index,
    demo,
    new AbortController().signal,
  );
  assert.deepEqual(
    map.topics.map((t) => t.topic_name),
    text,
  );
  assert.deepEqual(
    map.topics.map((t) => t.pdf_page),
    [5, 7, 8, null, null, 9],
  );
  assert.match(map.topics[0].core_summary, /两端点/);
  assert.equal(map.topics[0].book_page, 2);
});
