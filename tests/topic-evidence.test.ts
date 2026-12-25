import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { buildMap, buildCheatSheet } from "../lib/outline";
import { ReviewMap } from "../lib/study";
import { mainText, questionForms } from "../lib/topic-evidence";
import { topicSearch } from "../lib/topic-search";
import { extract, type Index } from "../lib/retrieval";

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

test("问句后缀不遮住括号别称，主名和别称都可定位，保留原题", async () => {
  const title = "价格敏感度（又称价格弹性）";
  for (const suffix of ["是什么", "有哪些", "有何意义", "是什么原因"]) {
    const query = title + suffix + "？";
    const parsed = questionForms(query);
    assert.deepEqual(parsed.forms, ["价格敏感度", "价格弹性"]);
    assert.equal(parsed.causes, suffix === "是什么原因");
    for (const term of parsed.forms) {
      const {
        topics: [point],
      } = await run(query, book(term + "是本节讨论的概念。"));
      assert.equal(point.topic_name, query);
      assert.equal(point.pdf_page, 8);
    }
  }
  assert.deepEqual(
    questionForms("海水倒灌（录音误作海水倒罐）是什么？").forms,
    ["海水倒灌"],
  );
  assert.equal(
    questionForms("声波传播（仅限气体）是什么？").forms.includes("仅限气体"),
    false,
  );
  const short = topicSearch(book("压强是单位面积上的压力。"));
  assert.equal(short("压力强度（即压强）是什么？")?.row.pageNumber, 8);
  assert.equal(short("压力强度（以压强为例）是什么？"), undefined);
});

test("动量问句复用术语检索，仍能区分动量和角动量", async () => {
  const questions = ["如何理解动量守恒定律", "角动量守恒定律是什么？"];
  const angular = "角动量守恒定律适用于合外力矩为零的系统。";
  const linear = "动量守恒定律可以用于分析碰撞。";
  const map = await run(questions.join("\n"), book(angular, linear));
  assert.deepEqual(
    map.topics.map((t) => [t.topic_name, t.pdf_page]),
    [
      [questions[0], 9],
      [questions[1], 8],
    ],
  );
  assert.equal(topicSearch(book(angular))(questions[0]), undefined);
  assert.equal(topicSearch(book(linear))(questions[1]), undefined);
  assert.equal(
    topicSearch(book("碰撞时系统满足动量守恒。"))(questions[0])?.row.pageNumber,
    8,
  );
});

test("同一页和跨页的角动量不冒充动量，摘录定位到正确的那次出现", () => {
  const query = "如何理解动量守恒定律？";
  const mixed = book(
    "角动量守恒定律是转动的例子。" +
      "转动。".repeat(60) +
      "动量守恒定律用于碰撞分析。",
  );
  const hit = topicSearch(mixed)(query);
  assert.ok(hit);
  assert.match(hit.snippet, /碰撞分析/);
  const angular = "角动量守恒定律";
  assert.equal(
    topicSearch(book("页末介绍" + angular, "下一页是别的正文。"))(query),
    undefined,
  );
  for (let split = 1; split < angular.length; split++) {
    const search = topicSearch(
      book("转动中" + angular.slice(0, split), angular.slice(split) + "成立。"),
    );
    assert.equal(search(query), undefined);
    assert.equal(search("如何理解角动量守恒定律？")?.nextPage, 9);
  }
  assert.equal(
    topicSearch(book("碰撞中动量守", "恒定律成立。"))(query)?.nextPage,
    9,
  );
});

// 不预填共同章名，实际走 PDF 提取、页码校准和复习地图生成。
test("无章名 PDF 的首行仅作显示，跨页词能复原，真正换章时停止", async () => {
  const pdf = await PDFDocument.create();
  for (const line of [
    "In porous matter capill",
    "arity draws fluid upwards.",
    "Chapter 2 Transport\nThe next term is diffu",
    "Chapter 3 Measurement\nsion is a suffix.",
  ]) pdf.addPage().drawText(line);
  const index = await extract(await pdf.save(), -38, true);
  assert.notEqual(index.rows[0].chapter, index.rows[1].chapter);
  const map = await run("如何理解capillarity\n如何理解diffusion", index);
  assert.deepEqual(
    map.topics.map((t) => [t.pdf_page, t.book_page, t.adjacent_pdf_page]),
    [
      [1, 39, 2],
      [null, null, undefined],
    ],
  );
  assert.match(map.topics[0].core_summary, /capillarity/);
});

// 模拟缺少目录、书签和章名时，PDF 或 OCR 用首行代替显示标题的情况。
function untitled(...pages: string[]): Index {
  const index = book(...pages);
  index.rows = index.rows.map((row) => ({
    ...row,
    chapter: row.text.split("\n")[0].slice(0, 26),
    chapterFallback: true,
  }));
  return index;
}

test("无章名教材在每个断点区分角动量与动量，保留正文、起始页及续读页", async () => {
  const qs = "如何理解动量守恒定律\n角动量守恒定律是什么？";
  for (const term of ["角动量守恒定律", "动量守恒定律"]) {
    for (let i = 1; i < term.length; i++) {
      const index = untitled(
        "本段讨论" + term.slice(0, i) + "\n1",
        "2\n" + term.slice(i) + "的应用。",
      );
      const { topics } = await run(qs, index);
      const hit = topics[term.startsWith("角") ? 1 : 0];
      const other = topics[term.startsWith("角") ? 0 : 1];
      assert.equal(other.pdf_page, null, term + " 断点 " + i);
      assert.deepEqual(
        [hit.pdf_page, hit.book_page, hit.adjacent_pdf_page],
        [8, 1, 9],
      );
      assert.ok(hit.core_summary.includes(term + "的应用"));
    }
  }
});

test("无章名的续页只排除残词，保留后面的独立命中", () => {
  const search = topicSearch(
    untitled(
      "转动中需要考虑角",
      "动量守恒定律的应用。动量守恒定律用于碰撞分析。",
    ),
  );
  assert.equal(search("角动量守恒定律是什么？")?.nextPage, 9);
  const linear = search("如何理解动量守恒定律");
  assert.ok(linear);
  assert.equal(linear.row.pageNumber, 9);
  assert.match(linear.snippet, /^动量守恒定律用于碰撞分析/);
});

test("跨页摘录保留完整解释，速查表不带入下一考点的残句", async () => {
  const map = await run(
    "毛细管现象是什么？\n光的全反射是什么？",
    untitled(
      "植物导管中可以观察到毛细管",
      "现象。液面沿管壁上升。实验中还能观察到光的全反",
      "射现象。光线会返回原介质。",
    ),
  );
  const sheet = await buildCheatSheet({ ...map, sections: [] }, demo);
  assert.match(map.topics[0].core_summary, /毛细管现象。液面沿管壁上升。$/);
  assert.doesNotMatch(sheet.items[0].content, /全反/);
  assert.match(map.topics[1].core_summary, /光的全反射现象/);
});

test("无章名不放宽跨页边界，也不把相邻的完整段落当续文", () => {
  const query = "如何理解毛细管现象";
  for (const index of [
    untitled("观察毛细管。", "现象各有不同。"),
    untitled("观察毛细管", "习题\n现象如何解释？"),
    untitled("观察毛细管", "本章小结\n现象各有不同。"),
    untitled("观察毛细管", "目录", "现象各有不同。"),
    untitled("观察毛细管\n课后思考\n讨论问题。", "现象各有不同。"),
    untitled("观察毛细管", "第2节 新主题\n2\n现象各有不同。"),
  ]) assert.equal(topicSearch(index)(query), undefined);
  const pages = untitled("观察毛细管", "现象由表面张力引起。");
  pages.rows[1].pageNumber++;
  assert.equal(topicSearch(pages)(query), undefined);
  const boundary = untitled("前一页讨论角", "动量守恒定律用于碰撞分析。");
  boundary.rows[1].chapter = "第四章 碰撞";
  boundary.rows[1].chapterFallback = false;
  assert.equal(topicSearch(boundary)("如何理解动量守恒定律")?.row.pageNumber, 9);
  assert.equal(topicSearch(boundary)("角动量守恒定律是什么？"), undefined);
  const independent = untitled("毛细管现象是液面升降的现象。", "另一页介绍浮力。");
  assert.equal(topicSearch(independent)(query)?.nextPage, undefined);
  const repeated = book("观察毛细管", "第三章 流体\n现象与润湿有关。");
  for (const row of repeated.rows) row.chapter = "第三章 流体";
  assert.equal(topicSearch(repeated)(query)?.nextPage, 9);
});

test("小节页眉和页脚同时去除，单独的前导页码以校准后的印刷页为准", () => {
  const row = { pageNumber: 49, page_number: 42, chapter: "第三章 水文学" };
  const clean = (text: string) => mainText({ ...row, text });
  assert.equal(clean("第3节 城市水循环\r\n42\r\n正文……\r\n42"), "正文……");
  assert.equal(clean("42\n没有重复章名的正文"), "没有重复章名的正文");
  assert.equal(clean("42\n第三章 水文学上接前页\n42"), "上接前页");
  assert.equal(clean("2024\n观测记录\n49"), "2024\n观测记录\n49");
  assert.equal(clean("流量\n42\n单位"), "流量\n42\n单位");
});
