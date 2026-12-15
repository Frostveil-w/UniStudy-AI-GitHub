import test from "node:test";
import assert from "node:assert/strict";
import katex from "katex";
import { buildMap, buildCheatSheet } from "../lib/outline";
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
