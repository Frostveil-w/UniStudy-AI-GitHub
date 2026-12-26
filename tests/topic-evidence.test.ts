import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { buildMap, buildCheatSheet } from "../lib/outline";
import { ReviewMap } from "../lib/study";
import { mainText, questionForms } from "../lib/topic-evidence";
import { topicSearch } from "../lib/topic-search";
import { pageRoles } from "../lib/page-role";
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

test("扩展问句保留主术语与六种别称，主名和别名均能定位", () => {
  const primary = topicSearch(book("价格敏感度描述需求对价格变化的反应。"));
  const alternate = topicSearch(book("价格弹性用于衡量价格变化对需求的影响。"));
  for (const marker of ["又称", "也称", "亦称", "又叫", "简称", "又称作"]) {
    for (const ending of [
      "有哪些特点",
      "的特点有哪些",
      "的主要作用是什么",
      "有什么意义",
      "有何作用",
      "有哪些主要表现",
    ]) {
      const query = "价格敏感度（" + marker + "价格弹性）" + ending + "？";
      const parsed = questionForms(query);
      assert.equal(parsed.name, "价格敏感度", query);
      assert.equal(parsed.alias, "价格弹性", query);
      assert.deepEqual(parsed.forms, ["价格敏感度", "价格弹性"], query);
      assert.equal(primary(query)?.row.pageNumber, 8, query);
      assert.equal(alternate(query)?.row.pageNumber, 8, query);
    }
  }
});

test("问句外壳不吞术语词尾，短别称与举例、限定括号分开处理", () => {
  const search = topicSearch(book("压强是单位面积上的压力。"));
  assert.equal(search("压力强度（又称作压强）有什么意义？")?.row.pageNumber, 8);
  for (const query of [
    "压力强度（以压强为例）是什么？",
    "压力强度（以压强为例）有哪些特点？",
    "压力强度（仅限压强）有何作用？",
  ]) {
    assert.equal(questionForms(query).alias, undefined);
    assert.ok(!questionForms(query).forms.includes("压强"));
    assert.equal(search(query), undefined);
  }
  for (const term of ["光合作用", "相互作用", "统计意义", "气候特点"]) {
    assert.equal(questionForms(term).name, term);
    assert.equal(questionForms(term + "是什么？").name, term);
    const parsed = questionForms(term + "（也称测试术语）有哪些特点？");
    assert.equal(parsed.name, term);
  }
});

test("动量重复加分只计独立命中，角动量不能改变排序", () => {
  // 第一页凭等号领先 1 分，第二页只有真的重复才应凭 2 分反超。
  const rank = (second: string) =>
    topicSearch(book("碰撞前动量满足 p=mv。", second))("动量")?.row.pageNumber;
  assert.equal(rank("本节比较动量和角动量。"), 8);
  assert.equal(rank("本节比较角动量和动量。"), 8);
  assert.equal(rank("本节比较初动量和末动量。"), 9);
  assert.equal(rank("先讨论动量和角动量，再测动量。"), 9);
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

test("小数倍数和计时正文允许跨页，编号标题阻断跨页", () => {
  for (const value of ["3.5倍", "2.4秒后", "10.25厘米", "０．５毫秒后"]) {
    const query = "观测记录显示" + value;
    const search = topicSearch(
      untitled("重复实验的观测记录显示", value + "达到阈值。"),
    );
    const hit = search(query);
    assert.equal(hit?.row.pageNumber, 8, value);
    assert.equal(hit?.nextPage, 9, value);
    assert.ok(hit?.snippet.includes(query.normalize("NFKC")));
  }
  // 用两页拼出的原词探测边界，若丢掉标题保护就会命中。
  for (const title of [
    "3.2 动量守恒定律",
    "3.2动量守恒定律",
    "3.2天体运动",
    "3.2倍角公式",
    "§3.2 动量",
    "第3节 动量守恒定律",
    "Chapter 2 动量",
  ]) {
    const search = topicSearch(
      untitled("上页实验记录", title + "\n此处开始新的内容。"),
    );
    assert.equal(search("上页实验记录" + title), undefined, title);
  }
});

test("整页仅有印刷页码时清空，保留其他单行数值和页码旁的正文", () => {
  const row = { pageNumber: 49, page_number: 42, chapter: "第三章" };
  const clean = (text: string) => mainText({ ...row, text });
  assert.equal(clean("42"), "");
  assert.equal(clean(" \r\n42  \n"), "");
  assert.equal(clean("42\n42"), "");
  assert.equal(clean("49"), "49");
  assert.equal(clean("2024"), "2024");
  assert.equal(clean("42倍"), "42倍");
  assert.equal(clean("42\n正文\n42"), "正文");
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

test("单位开头的节名仍是标题，不能和上一页末句拼成考点", async () => {
  for (const title of [
    "3.4 米制单位", "3.4米制单位", "4.7 伏安特性", "2.5 倍角公式",
    "2.5安全用电", "2.1 安培力", "3.1 牛顿第二定律",
  ]) {
    const index = untitled("附录中另有单位说明", title + "\n本节讨论测量规范。");
    assert.equal(topicSearch(index)("单位说明" + title), undefined, title);
    const { topics } = await run(title, index);
    assert.equal(topics[0].topic_name, title.slice(3).trim());
  }
});

test("提纲与速查表保留行首倍率，不同数值不能共用同一出处", async () => {
  const queries = ["3.5倍光学放大", "2.0倍光学放大", "使用3.5倍光学放大", "使用2.0倍光学放大"];
  const map = await run(queries.join("\n"), book("微距摄影使用2.0倍光学放大进行采样。"));
  assert.deepEqual(map.topics.map(t => t.topic_name), queries);
  assert.deepEqual(map.topics.map(t => t.pdf_page), [null, 8, null, 8]);
  const sheet = await buildCheatSheet({ ...map, sections: [] }, demo);
  assert.equal(sheet.items.find(t => t.id === 1)?.chapter, "待核对");
  assert.equal(topicSearch(book("使用13.5倍光学放大。"))(queries[0]), undefined);
  assert.equal(topicSearch(book("降至-2.5摄氏度。"))("2.5摄氏度"), undefined);
});

test("数字开头的物理量和列表编号分开处理，保留负号、百分数和单位", async () => {
  const names = ["1.8伏阈值", "4.2 千瓦负荷", "2.5 V 电源", "0.8%溶液", "-2.5摄氏度"];
  const map = await run(
    [...names, "3.2动量守恒", "3.2.1 光学", "1. 2.5倍增益", "４．２ 罗尔定理"].join("\n"),
    book("校准仪表需要参考标准值。"),
  );
  assert.deepEqual(map.topics.map(t => t.topic_name), [
    ...names, "动量守恒", "光学", "2.5倍增益", "罗尔定理",
  ]);
});

test("跨页电压、电流和其他计量值可精确续读", () => {
  const short = topicSearch(untitled("仪表测得电流", "0.45安培，正常。"));
  assert.equal(short("电流0.45安培")?.nextPage, 9);
  for (const value of ["1.8伏", "0.45安培", "5.6毫升", "4.2千瓦", "2.5牛顿"]) {
    const search = topicSearch(untitled("打开负载后，端电压降至", value + "，仪器报警。"));
    const hit = search("端电压降至" + value);
    assert.equal(hit?.row.pageNumber, 8, value);
    assert.equal(hit?.nextPage, 9);
    assert.equal(search("端电压降至9.9伏"), undefined);
  }
});

test("别称后的具有哪些特点可检索，同时保留工具等术语末字", () => {
  const search = topicSearch(book("盐沼植被具有消浪能力，能够减弱入射波。"));
  for (const end of ["具有哪些特点", "具有什么意义", "具有何种作用"]) {
    const q = "盐沼减浪（又称消浪能力）" + end + "？";
    assert.deepEqual(questionForms(q).forms, ["盐沼减浪", "消浪能力"]);
    assert.equal(search(q)?.row.pageNumber, 8);
  }
  assert.equal(questionForms("测量工具有哪些特点？").name, "测量工具");
  assert.equal(search("人工设施（以消浪能力为例）具有哪些特点？"), undefined);
});

test("随堂练习整页排除，混排只保留栏目之前的讲解", async () => {
  const index = untitled(
    "随堂练习\n如何核对方向？",
    "随堂练习：请计算滑动距离。",
    "相位差表示两个振动的相位之差。\n随堂练习\n试求水平分量。",
    "随堂练习的设计应与课程目标一致。",
  );
  const roles = pageRoles(index);
  assert.deepEqual([...roles.values()], ["习题", "习题", "正文", "正文"]);
  const map = await run("随堂练习\n如何核对方向\n滑动距离\n水平分量\n相位差\n课程目标", index);
  assert.deepEqual(map.topics.map(t => t.pdf_page), [11, null, null, null, 10, 11]);
  assert.doesNotMatch(map.topics[4].core_summary, /随堂练习|水平分量/);
  const only = topicSearch(untitled("随堂练习\n如何核对方向？"));
  assert.equal(only("随堂练习"), undefined);
});
