import test from "node:test";
import assert from "node:assert/strict";
import { buildMap, buildCheatSheet } from "../lib/outline";
import { ReviewMap } from "../lib/study";
import { topicSearch } from "../lib/topic-search";
import type { Index } from "../lib/retrieval";

// 合成异学科教材片段，不依赖个人教材、账号或固定页号。
const demo = { service: "demo" as const, model: "", key: "" };
const conn = {
  service: "deepseek" as const,
  model: "deepseek-flash",
  key: "fixture-only",
};
const book = (...source: string[]): Index => ({
  at: Date.now(),
  df: new Map(),
  offset: 7,
  sections: [],
  rows: source.map((text, i) => ({
    pageNumber: i + 8,
    page_number: i + 1,
    chapter: "第三章",
    text,
  })),
});
const run = (
  text: string,
  index: Index,
  service: typeof demo | typeof conn = demo,
) => buildMap(text, index, service, new AbortController().signal);

test("编号长题不按顿号拆题，术语附注和跨页续文优先于列表提及与章末思考题", async () => {
  const queries = [
    "如何推动雨水收集、净化与回用？",
    "自然降水收集（通常表述为“雨水收集”）",
    "雨水回用的科学内涵和实施要求",
    "北极潮汐能",
  ];
  const index = book(
    "第一章 城市建设\n规划内容包括绿化、推动雨水收集、净化与回用,改善城市景观。",
    "第三节 城市水循环\n雨水收集是储存屋面降水以备利用的过程。推动雨水收集、净化与回用。首先将初期",
    "雨水分流。要坚持分类利用的原则，根据用途选择处理工艺。",
    "四、雨水回用\n雨水回用要核对水质，并定期维护设备。",
    "实训目标\n课后思考\n1.如何推动雨水收集、净化与回用？\n2.北极潮汐能有什么作用？",
  );
  const map = ReviewMap.parse(
    await run(queries.map((q, i) => i + 1 + "、" + q).join("\n"), index),
  );
  assert.deepEqual(
    map.topics.map((q) => q.topic_name),
    queries,
  );
  assert.deepEqual(
    map.topics.map((q) => q.pdf_page),
    [9, 9, 11, null],
  );
  assert.equal(map.topics[0].adjacent_pdf_page, 10);
  assert.match(map.topics[0].core_summary, /分类利用/);
  assert.equal(map.topics[2].coverage, "partial");
  assert.equal(map.topics[3].coverage, "unverified");
  const sheet = await buildCheatSheet({ ...map, sections: [] }, demo);
  assert.equal(sheet.items.find((t) => t.id === 4)?.chapter, "待核对");
  assert.match(sheet.items.find((t) => t.id === 3)!.content, /部分覆盖/);
});

test("跨物理页的术语可还原，跨章、非连续页、习题、只有半个组合均不能拼接", () => {
  const index = book(
    "物体受热时会发生晶格热",
    "膨胀现象。晶体间距随温度改变。",
  );
  assert.equal(topicSearch(index)("晶格热膨胀")?.nextPage, 9);
  index.rows[1].chapter = "第四章";
  assert.equal(topicSearch(index)("晶格热膨胀"), undefined);
  index.rows[1].chapter = "第三章";
  index.rows[1].pageNumber = 10;
  assert.equal(topicSearch(index)("晶格热膨胀"), undefined);
  const search = topicSearch(
    book("电容充电是电荷积累的过程。", "习题\n电容放电的时间常数？"),
  );
  assert.equal(search("电容充电与电容放电的主要举措"), undefined);
  assert.equal(search("电容放电"), undefined);
});
test("按考点复核候选，原文可验证才恢复，拒绝借用别题证据并兼容缺省字段", async (t) => {
  const index = book(
    "热岛效应是城区气温较郊区高的现象。",
    "逆温现象表示气温随高度上升而升高。",
  );
  const questions = ["城市中心偏暖的原因", "高空气温反常变化", "海面升温机制"];
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    const prompt = JSON.parse(String(init.body)).messages.at(-1).content;
    const payload = JSON.parse(prompt.split("\n").at(-1));
    const item = {
      topic_id: 1,
      score: 4,
      anchor: "城区气温较郊区高",
      pdf_page: 8,
      core_summary: "城区相对温度更高。",
    };
    calls++;
    const result =
      calls === 1
        ? {
            topics: questions.map((topic_name, i) => ({
              topic_name,
              keywords: [["热岛效应", "逆温现象", "热岛效应"][i]],
            })),
          }
        : calls === 2
          ? { matches: [] }
          : {
              matches: [
                item,
                { ...item, topic_id: 2 },
                { ...item, topic_id: 3, anchor: "无法核实的无关证据" },
              ],
            };
    if (calls === 3)
      assert.deepEqual(
        payload.candidates[1].pages.map(
          (p: { pdf_page: number }) => p.pdf_page,
        ),
        [9],
      );
    return Response.json({
      choices: [{ message: { content: JSON.stringify(result) } }],
    });
  });
  const map = await run(questions.join("\n"), index, conn);
  assert.equal(calls, 3);
  assert.deepEqual(
    map.topics.map((p) => p.pdf_page),
    [8, null, null],
  );
  assert.equal(map.topics[0].coverage, "partial");
  assert.match(map.notice!, /二次复核 3 项，补回 1 项/);
});
test("无效复核 JSON 不丢条目，明确编号时模型擅自合并的题按原题还原", async (t) => {
  const index = book(
    "第一节 价格弹性\n价格弹性是需求量对价格变化的敏感程度。",
    "供给变化要区分时间范围。",
  );
  const qs = ["价格敏感度（又称价格弹性）", "供给变化的实践要求"];
  const replies = [{ topics: ["价格敏感度与供给变化"] }, { matches: [] }, null];
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      choices: [{ message: { content: JSON.stringify(replies.shift()) } }],
    }),
  );
  const map = await run(
    qs.map((s, i) => i + 1 + "、" + s).join("\n"),
    index,
    conn,
  );
  assert.deepEqual(
    map.topics.map((p) => p.topic_name),
    qs,
  );
  assert.deepEqual(
    map.topics.map((p) => p.book_page),
    [1, 2],
  );
  assert.match(map.notice!, /复核返回格式异常/);
});

test("带页脚的续页只补足正文，不混入下一节标题及数字", async () => {
  const index = book(
    "第一章 交通\n如何安排站台观测。首班车发车后需要记录到站\n1",
    "时刻。要坚持统一的采样规则。\n二、车流调查\n另一主题。\n2",
  );
  const {
    topics: [hit],
  } = await run("如何安排站台观测？", index);
  assert.equal(hit.pdf_page, 8);
  assert.equal(hit.adjacent_pdf_page, 9);
  assert.match(hit.core_summary, /到站时刻/);
  assert.doesNotMatch(hit.core_summary, /车流调查|到站1/);
});
