import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { buildMap, buildCheatSheet } from "../lib/outline";
import { ReviewMap } from "../lib/study";
import { isPracticeHeading, mainText, questionForms, startsWithQuantity } from "../lib/topic-evidence";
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

test("无别称的具有问句去掉整个谓语，保留工具的具及原有问句后缀", () => {
  const search = topicSearch(book(
    "植物通过光合作用合成有机物。",
    "盐沼植被能减缓潮水流速。",
    "测量工具需要定期校准。",
  ));
  for (const ending of ["具有哪些特点", "具有哪些意义", "具有何种作用", "具有什么意义"]) {
    for (const [term, page] of [["光合作用", 8], ["盐沼植被", 9], ["测量工具", 10]] as const) {
      const query = term + ending + "？";
      const parsed = questionForms(query);
      assert.equal(parsed.name, term, query);
      assert.ok(parsed.forms.includes(term), query);
      assert.ok(!parsed.forms.includes(term + "具"), query);
      assert.equal(search(query)?.row.pageNumber, page, query);
    }
  }
  for (const end of [
    "有哪些特点", "有哪些", "是什么原因", "有何意义", "有哪些主要表现",
    "的特点有哪些", "的主要作用是什么",
  ]) {
    assert.equal(questionForms("测量工具" + end + "？").name, "测量工具", end);
  }
  assert.deepEqual(questionForms("盐沼减浪（又称消浪能力）具有哪些特点？").forms,
    ["盐沼减浪", "消浪能力"]);
});

const numberedTitles = [
  "3.3 焦耳定律", "4.1 欧姆定律", "3.2 安培定则", "3.2 牛顿力学",
  "3.2 米制单位", "2.5 米氏常数", "3.5 倍角公式", "2.5 伏安特性",
  "2.5 安培定律", "2.5 牛顿第二定律", "2.5 瓦特表", "5.1 帕斯卡原理",
];
const quantities = ["2.5千焦", "2.5千帕", "2.5千欧", "2.5兆欧"];

test("器具和用具的具不被问句吞掉，教材中的近似词不能抢占出处", async () => {
  const index = book(
    "教学用房是指学校开展教学活动的场所。消防器材用于预防火灾。",
    "地球仪、地图和标本均属于教学用具。",
    "消防器具按用途分区存放。",
  );
  const questions = ["教学用具有哪些特点？", "消防器具有哪些特点？"];
  const { topics } = await run(questions.join("\n"), index);
  assert.deepEqual(topics.map((t) => t.pdf_page), [9, 10]);
  const sheet = await buildCheatSheet({ topics, sections: [] }, demo);
  for (const item of sheet.items)
    assert.doesNotMatch(item.content, /教学用房|消防器材/);
  for (const q of questions)
    assert.equal(topicSearch(book(index.rows[0].text))(q), undefined);
});

test("具字名词与具有谓语分别处理，保留问句、别称和双具边界", () => {
  for (const term of [
    "教学用具", "消防器具", "绘图工具", "实验教具", "机床夹具", "传统农具", "野外炊具",
  ]) {
    for (const end of ["有哪些特点", "有什么意义", "有何作用", "具有哪些特点"]) {
      const q = term + end + "？";
      assert.equal(questionForms(q).name, term, q);
    }
  }
  for (const term of ["蒸腾作用", "光合作用", "精密仪器", "温度传感器", "电动机"]) {
    assert.equal(questionForms(term + "具有哪些特点？").name, term);
  }
  assert.deepEqual(questionForms("实验器具（又称实验用具）具有何种作用？").forms,
    ["实验器具", "实验用具"]);
});

test("单独的具字名词和乐器类名词在地图中保持完整", async () => {
  const names = ["厨具", "洁具", "灯具", "农具", "乐器", "吹奏乐器"];
  const queries = names.map((s) => s + (s.endsWith("具") ? "有哪些特点？" : "具有哪些特点？"));
  const index = book(...names.map((s) => s + "需要定期保养和维护。"));
  const { topics } = await run(queries.join("\n"), index);
  assert.deepEqual(queries.map((q) => questionForms(q).name), names);
  assert.deepEqual(topics.map((t) => t.pdf_page), [8, 9, 10, 11, 12, 13]);
});

test("短名词不因分词字典缺词变成不可检索的单字，修饰语和双具均保留", async () => {
  const names = [
    "检具", "酒具", "磨具", "礼具", "药具", "烟具", "卡具", "治具",
    "载具", "牙具", "炉具", "工装检具", "陶瓷酒具", "精密治具",
  ];
  for (const name of names) {
    const index = book(name + "需要定期清洁。");
    for (const end of ["有哪些特点？", "具有何种作用？", "有什么意义？"]) {
      const q = name + end;
      assert.deepEqual(questionForms(q).forms, [name], q);
      assert.equal(topicSearch(index)(q)?.row.pageNumber, 8, q);
    }
  }
  const { topics } = await run("检具有哪些特点？\n酒具有哪些特点？",
    book("检具需要定期检查。", "酒具需要定期清洁。"));
  assert.deepEqual(topics.map((t) => t.pdf_page), [8, 9]);
});

test("计量仪表是小节标题，既不能留下节号也不能和上页误拼", async () => {
  for (const title of [
    "9.2 兆欧表的使用", "3.1欧姆表原理", "5.2 毫安表的校准", "6.4伏特表",
    "9.2 伏特计", "3.6安培计", "2.8 欧姆计", "7.1 瓦特计", "2.6 兆欧表示值误差",
  ]) {
    const term = title.slice(3).trim();
    const index = untitled("参见仪表校准栏目", title + "\n本节介绍" + term + "及注意事项。");
    assert.equal(startsWithQuantity(title), false, title);
    const { topics } = await run(title + "\n仪表校准栏目" + title, index);
    assert.equal(topics[0].topic_name, term);
    assert.equal(topics[0].pdf_page, 9);
    assert.equal(topics[1].pdf_page, null, title);
    assert.equal(topicSearch(index)(term)?.sectionStart, true, title);
  }
});

test("具有不拆开前面的完整名词，也不把设备名称改成器具", async () => {
  const subjects = [
    "家用电器", "物理学家", "压力容器", "数字滤波器", "空气净化器", "航天器", "信号放大器",
    "服务器", "航空器", "无线电接收器",
  ];
  const index = book(...subjects.map((t) => "本页专门介绍" + t + "的分类。"));
  const queries = subjects.map((t) => t + "具有哪些特点？");
  assert.deepEqual(queries.map((q) => questionForms(q).name), subjects);
  const { topics } = await run(queries.join("\n"), index);
  assert.deepEqual(topics.map((t) => t.pdf_page), subjects.map((_, i) => i + 8));
  for (const noun of ["节能灯具", "农业机具", "厨具", "渔具", "玻璃器具", "防护用具"]) {
    assert.equal(questionForms(noun + "有哪些特点？").name, noun);
  }
});

test("设备名、复合工具名和单字主语不因具有的分词歧义改名", async () => {
  const devices = [
    "检测器", "高压断路器", "超声波发生器", "热交换器", "遥控器", "检波器",
    "恒温器", "熔断器", "电阻器", "连接器", "自动控制器", "调制器",
  ];
  const tools = ["电动工具", "钢制钻具", "实验器具", "测量器具", "医疗器具"];
  const terms = [...devices, ...tools];
  const questions = [
    ...devices.map((t) => t + "具有哪些特点？"),
    ...tools.map((t) => t + "有哪些特点？"),
  ];
  const index = book(...terms.map((t) => t + "应当按照规程使用。"));
  assert.deepEqual(questions.map((q) => questionForms(q).name), terms);
  const { topics } = await run(questions.join("\n"), index);
  assert.deepEqual(topics.map((t) => t.pdf_page), terms.map((_, i) => i + 8));
  for (const t of ["光", "水", "铜", "氧", "力"])
    assert.equal(questionForms(t + "具有哪些特点？").name, t);
  for (const t of ["科学家", "化学家", "艺术家", "音乐家", "小说家"])
    assert.equal(questionForms(t + "具有何种作用？").name, t);
  for (const t of ["现代家具", "实木家具", "医用器具", "金属器具", "实验室器具"])
    assert.equal(questionForms(t + "有何作用？").name, t);
});

test("单字主语的具有问句只定位明确陈述，不匹配复合词和随堂练习", async () => {
  const terms = ["水", "光", "铁", "泵"];
  const index = book(
    "污水在沉淀池中静置。水泵是常见设备。灯光在此处偏暗。钢铁是合金。",
    "水在常温下是液体。",
    "介质影响传播。光在同种均匀介质中沿直线传播。",
    "铁在潮湿空气中容易生锈。",
    "泵是输送流体的机械。",
  );
  const questions = terms.map((t) => t + "具有哪些特点？");
  const { topics } = await run(questions.join("\n"), index);
  assert.deepEqual(topics.map((t) => t.pdf_page), [9, 10, 11, 12]);
  const unrelated = topicSearch(book(index.rows[0].text, "随堂练习（一）\n水是液体吗？",
    "水能是一种可再生能源。光能是能量的一种形式。水具有哪些特点？"));
  for (const q of questions) assert.equal(unrelated(q), undefined);
  assert.equal(topicSearch(index)("水"), undefined);
});

test("单字主语可出现在重复页眉之后，普通断行不能拆开复合词", async () => {
  const header = "实验室讲义 / 检测与材料\n";
  const index = untitled(
    "处理污\n水在环保领域很重要。",
    header + "水在常温下是液体。", header + "光在同种均匀介质中沿直线传播。",
  );
  const { topics } = await run("水具有哪些特点？\n光具有哪些特点？", index);
  assert.deepEqual(topics.map((t) => t.pdf_page), [9, 10]);
});

test("重复的首行正文不能作为页眉删除，保留完整句及未加句号的陈述", async () => {
  for (const line of ["水在常温下是液体。", "水在常温下是液体"]) {
    const index = untitled(line + "\n水能溶解多种物质。", line + "\n其他说明。");
    const q = "水具有哪些特点？";
    const hit = topicSearch(index)(q);
    assert.equal(hit?.row.pageNumber, 8);
    assert.ok(hit?.snippet.includes(line));
    assert.equal((await run(q, index)).topics[0].pdf_page, 8);
  }
});

test("单字主语支持逗号分句及属性描述，同时排除复合词中的相同字", async () => {
  const mention = topicSearch(book("示例，水的污染需要治理。", "水的性质\n请完成讨论。"));
  assert.equal(mention("水具有哪些特点？"), undefined);
  for (const text of ["首先，水在常温下是液体。", "水的比热容较大。", "其次, 水的密度随温度改变。"]) {
    const index = book("污水的处理需要过滤。海水的盐度存在差异。", text);
    assert.equal(topicSearch(index)("水具有哪些特点？")?.row.pageNumber, 9, text);
  }
  const { topics } = await run("铜具有哪些特点？\n铁具有哪些特点？", book(
    "铜线的连接需要检查，钢铁的性能与含碳量有关。",
    "铝的密度小；铜的导电性能好。", "例如，铁在潮湿环境中易锈蚀。",
  ));
  assert.deepEqual(topics.map((t) => t.pdf_page), [9, 10]);
});

test("属性陈述不依赖固定形容词或短窗口，讨论任务和污染治理不能抢占定位", async () => {
  const q = "水具有哪些特点？";
  const distractors = [
    "水的污染很严重。", "水的处理很重要。", "水的性质需要讨论。",
    "水的性质请参见下一章。", "水的污染需要治理。", "污水的处理需要过滤。",
    "水的物理性质", "水的主要用途：", "水的化学性质有哪些？",
  ];
  for (const text of distractors)
    assert.equal(topicSearch(untitled(text))(q), undefined, text);
  for (const text of [
    "水的用途十分广泛。", "水的作用非常重要。", "水的分布十分普遍。",
    "水的颜色无色透明。", "水的形状不固定。", "水的历史十分悠久。",
    "水的物理性质包括无色无味。", "水的沸点高。", "水的用途很广。",
    "水的颜色深。", "水的味道咸。",
    "水的颜色红。", "水的颜色蓝。", "水的气味臭。",
    "水的密度通常在标准大气压力且环境温度接近四摄氏度时达到最大值。",
  ]) {
    const index = untitled(...distractors, text);
    assert.equal(topicSearch(index)(q)?.row.pageNumber, 8 + distractors.length, text);
    assert.equal((await run(q, index)).topics[0].pdf_page, 8 + distractors.length, text);
  }
});

test("属性陈述允许提及讨论与复习，排除布置任务和带修饰语的污染问题", async () => {
  const bad = [
    "水的严重污染问题值得关注。", "水的净化处理任务安排在下周。",
    "水的性质讨论安排在下周。", "水的性质复习任务见下表。",
    "水的用途需要进一步讨论。", "水的用途请同学们分组讨论。",
  ];
  const q = "水具有哪些特点？";
  for (const text of bad) assert.equal(topicSearch(untitled(text))(q), undefined, text);
  for (const text of [
    "水的密度是讨论浮力时的关键参数。", "水的温度需要达到100℃才会沸腾。",
    "水的比热容在讨论热学时很重要。", "水的比热容是复习热学时的重要内容。",
  ]) {
    const index = untitled(...bad, text);
    assert.equal(topicSearch(index)(q)?.row.pageNumber, 8 + bad.length, text);
    assert.equal((await run(q, index)).topics[0].pdf_page, 8 + bad.length, text);
  }
});

test("属性和污染程度之间的关系仍是属性证据，污染问题本身不能抢占出处", async () => {
  const bad = ["水的污染和治理值得关注。", "水的严重污染问题仍未解决。"];
  const q = "水具有哪些特点？";
  assert.equal(topicSearch(untitled(...bad))(q), undefined);
  for (const text of [
    "水的密度和污染程度有关。", "水的密度及污染程度有关。",
    "水的密度同污染程度变化。", "水的密度因污染程度而变化。",
    "水的密度由污染程度决定。", "水的密度取决于污染程度。",
    "水的透明度随污染程度变化。", "水的透明度受污染程度影响。",
  ]) {
    const index = untitled(...bad, text);
    assert.equal(topicSearch(index)(q)?.row.pageNumber, 10, text);
    assert.equal((await run(q, index)).topics[0].pdf_page, 10, text);
  }
});

test("讨论的时间安排与作业指令不作证据，保留学习语境下的知识陈述", async () => {
  const tasks = [
    "水的性质讨论将在下周进行。", "水的性质复习将在下周进行。",
    "水的性质讨论定于周五。", "水的性质需要认真讨论后再回答。",
    "水的性质由同学们分组讨论后汇报。", "水的性质应先独立思考再回答。",
  ];
  const q = "水具有哪些特点？";
  for (const text of tasks) assert.equal(topicSearch(untitled(text))(q), undefined, text);
  const index = untitled(...tasks, "水的密度是讨论浮力时的关键参数。");
  assert.equal((await run(q, index)).topics[0].pdf_page, 8 + tasks.length);
  assert.equal(topicSearch(untitled("水的比热容在讨论热学时很重要。"))(q)?.row.pageNumber, 8);
  assert.equal(topicSearch(untitled("水的化学反应是讨论电解时的基础。"))(q)?.row.pageNumber, 8);
});

test("区分学习场景与课堂指令，排除并列主题中的任务安排", async () => {
  const tasks = [
    "水的用途和污染处理安排在下周。", "水的性质及处理任务安排在下周。",
    "水的性质讨论由老师负责。", "水的性质讨论课在下周。",
    "水的性质讨论会由班长主持。", "水的净化与治理工作定于明日开展。",
  ];
  const q = "水具有哪些特点？";
  for (const t of tasks) assert.equal(topicSearch(untitled(t))(q), undefined, t);
  for (const t of [
    "水的密度是同学们讨论时的关键参数。", "水的比热容是分组讨论时的重要参数。",
    "水的密度是课后讨论的关键参数。", "水的密度在应用讨论中很重要。",
    "水的密度在应用研究中很重要。", "水的硬度与相应研究中的测量方法有关。",
    "水的密度在污染治理工作中很重要。", "水的热容是讨论后续实验的重要参数。",
    "水的密度是处理问题时的重要参数。", "水的密度与治理工作有关。",
  ]) {
    const index = untitled(...tasks, t);
    assert.equal(topicSearch(index)(q)?.row.pageNumber, 8 + tasks.length, t);
    assert.equal((await run(q, index)).topics[0].pdf_page, 8 + tasks.length, t);
  }
});

test("应字在复合词和研究指令中的边界，以及系词后的任务名词", async () => {
  const q = "水具有哪些特点？";
  const tasks = [
    "水的性质应仔细研究。", "水的性质应重点研究。", "水的性质应研究。",
    "水的性质是本次讨论任务。", "水的性质是小组讨论任务。",
    "水的性质是课后复习任务。", "水的性质是同学们讨论的任务。",
    "水的用途是污染处理任务。", "水的用途与污染处理任务安排明确。",
    "水的性质与讨论任务安排已确定。", "水的性质是本次研究作业。",
  ];
  for (const text of tasks) assert.equal(topicSearch(untitled(text))(q), undefined, text);
  for (const text of [
    "水的密度对应讨论中的关键参数。", "水的密度对应复习中的关键参数。",
    "水的密度在相应讨论中很重要。", "水的化学反应研究对电解实验很重要。",
    "水的密度与污染治理工作相关。", "水的比热容是处理问题时的依据。",
    "水的密度是讨论任务中的关键参数。", "水的比热容在复习作业中很重要。",
    "水的密度与处理任务的效率有关。",
  ]) {
    const index = untitled(...tasks, text);
    assert.equal(topicSearch(index)(q)?.row.pageNumber, 8 + tasks.length, text);
    assert.equal((await run(q, index)).topics[0].pdf_page, 8 + tasks.length, text);
  }
});

test("单字主语兼容双行、带页码和有明确格式的单页页眉，保留换行词界", () => {
  const q = "水具有哪些特点？";
  for (const [first, second] of [
    ["基础知识\n物质结构", "基础知识\n物质结构"],
    ["实验资料 1", "实验资料 2"],
    ["第 1 页 | 实验资料", "第 2 页 | 实验资料"],
    ["第3节 溶剂的性质", "另一节"],
    ["实验讲义 / 流体力学", "附录"],
    ["实验室讲义", "附录"],
  ]) {
    const hit = topicSearch(untitled(first + "\n水在常温下是液体。", second + "\n冰能融化。"))(q);
    assert.equal(hit?.row.pageNumber, 8, first);
    assert.ok(hit?.snippet.startsWith("水在常温下"), first);
  }
  assert.equal(topicSearch(untitled("实验讲义 / 流体\n污\n水在池内静置。"))(q), undefined);
});

test("区分讨论时长、待研究任务和包含应与的关系陈述", async () => {
  const q = "水具有哪些特点？";
  const tasks = ["水的性质讨论用十分钟。", "水的性质有待研究。", "水的性质应与同学讨论。"];
  assert.equal(topicSearch(untitled(...tasks))(q), undefined);
  for (const text of ["水的密度应与处理时间无关。", "水的密度应与研究进度无关。"]) {
    const index = untitled(...tasks, text);
    assert.equal(topicSearch(index)(q)?.row.pageNumber, 11, text);
    assert.equal((await run(q, index)).topics[0].pdf_page, 11, text);
  }
});

test("有待和需要在定语中保留属性关系，任务和讨论时长仍然排除", async () => {
  const q = "水具有哪些特点？";
  const tasks = [
    "水的性质有待研究。", "水的性质有待进一步研究。", "水的性质应与同学讨论相关。",
    "水的性质有待尽快研究。", "水的性质有待于研究。", "水的性质有待老师研究。",
    "水的性质有待研究的问题。", "水的性质应与课堂讨论相关。",
    "水的性质讨论需十分钟。", "水的性质讨论耗时十分钟。", "水的性质讨论需要半小时。",
  ];
  for (const task of tasks) {
    const index = untitled(task);
    assert.equal(topicSearch(index)(q), undefined, task);
    assert.equal((await run(q, index)).topics[0].pdf_page, null, task);
  }
  for (const attribute of [
    "水的密度与有待处理的污水浓度有关。", "水的密度与需要处理的污水浓度有关。",
    "水的透明度和有待治理的河道水质相关。",
    "水的密度与需要复习的公式有关。", "水的密度与需要思考的问题有关。",
  ]) {
    const index = untitled(...tasks, attribute);
    assert.equal(topicSearch(index)(q)?.row.pageNumber, 8 + tasks.length, attribute);
    assert.equal((await run(q, index)).topics[0].pdf_page, 8 + tasks.length, attribute);
  }
});

test("属性关系允许定语中的动宾结构、多个动作和不同关系词", async () => {
  const q = "水具有哪些特点？";
  const tasks = [
    "水的性质由同学们研究讨论后汇报。", "水的性质应与老师研究讨论。",
    "水的性质有待尽快深入研究。", "水的性质与讨论任务安排已确定。",
  ];
  for (const task of tasks) assert.equal(topicSearch(untitled(task))(q), undefined);
  for (const s of [
    "与有待处理污水的浓度有关", "跟有待处理的污水浓度有关",
    "由有待处理的污水浓度决定", "随有待处理的污水浓度变化",
    "受有待处理的污水浓度影响", "取决于有待处理的污水浓度",
    "依赖有待处理的污水浓度", "依赖于有待处理的污水浓度",
    "与有待治理河道的水质相关", "与有待研究课题的结论有关",
    "与需要研究讨论的课题有关", "与有待研究讨论的课题有关",
    "与需要进一步研究的课题相关",
  ]) {
    const text = "水的密度" + s + "。";
    const index = untitled(...tasks, text);
    assert.equal(topicSearch(index)(q)?.row.pageNumber, 8 + tasks.length, text);
    assert.equal((await run(q, index)).topics[0].pdf_page, 8 + tasks.length, text);
  }
});

test("真实电阻读数之后的表示和表明仍属于正文，可跨页续读", async () => {
  for (const value of ["4.7兆欧", "6.2千欧姆"]) {
    for (const tail of ["，读数稳定。", "表示当前读数。", "表明电阻已变化。"]) {
      const index = untitled("仪表测量结果为", value + tail);
      assert.equal(startsWithQuantity(value + tail), true);
      const { topics } = await run(value + "\n测量结果为" + value, index);
      assert.equal(topics[0].topic_name, value);
      assert.equal(topics[1].adjacent_pdf_page, 9);
    }
  }
});

test("单字单位在读数边界保留小数，普通词和仪器标题仍不拼接", async () => {
  for (const value of ["0.45安", "4.7欧", "1.3焦", "3.6帕"]) {
    for (const tail of ["", "，读数稳定。", "表示当前读数。", "表明仪器正常。"]) {
      assert.ok(startsWithQuantity(value + tail), value + tail);
      const index = untitled("仪表测量结果", value + tail);
      const { topics } = await run(value + "\n仪表测量结果" + value, index);
      assert.equal(topics[0].topic_name, value);
      assert.equal(topics[1].adjacent_pdf_page, 9, value + tail);
    }
  }
  for (const title of ["3.1 安装", "4.2 焦点", "3.6 欧拉公式", "4.7 帕金森定律"])
    assert.equal(startsWithQuantity(title), false, title);
});

test("随堂练习后有空格的叙述句仍可检索，题型标题能截断", async () => {
  for (const text of [
    "随堂练习 是巩固知识的重要环节。", "随堂练习 应结合课程目标。",
    "随堂练习 能加强理解。", "随堂练习 在课堂中很重要。",
  ]) {
    const index = untitled(text);
    assert.equal(isPracticeHeading(text), false, text);
    assert.equal(pageRoles(index).get(8), "正文");
    assert.equal(mainText(index.rows[0]), text);
  }
  const index = untitled("随堂练习 是巩固知识的重要环节。\n随堂练习 判断题\n计算纵波频率。");
  const { topics } = await run("巩固知识\n纵波频率", index);
  assert.deepEqual(topics.map((t) => t.pdf_page), [8, null]);
});

test("物理学词组与独立计量单位按边界区分，兼容有无空格和单位缩写", () => {
  for (const title of numberedTitles) {
    assert.equal(startsWithQuantity(title), false, title);
    assert.equal(startsWithQuantity(title.replace(" ", "")), false, title);
  }
  for (const value of [
    ...quantities, "2.5 千焦耳", "2.5千帕斯卡", "2.5兆欧姆", "2.5焦耳的热量",
    "2.5欧姆电阻", "2.5安培电流", "2.5牛顿的拉力",
  ]) {
    assert.equal(startsWithQuantity(value), true, value);
  }
});

test("提纲只去掉物理学小节编号，保留组合单位前的数值", async () => {
  const input = [...numberedTitles, ...quantities];
  const { topics } = await run(input.join("\n"), book("本章讨论能量与电路。"));
  assert.deepEqual(topics.map((t) => t.topic_name), [
    ...numberedTitles.map((s) => s.split(" ")[1]), ...quantities,
  ]);
});

test("人名定律按小节正文定位，标题不跨页拼接，组合单位允许续读", () => {
  for (const title of numberedTitles) {
    const term = title.split(" ")[1];
    const search = topicSearch(untitled(
      "这一页末尾提到参考资料",
      title + "\n本节将介绍" + term + "的主要内容。",
    ));
    assert.equal(search(term)?.sectionStart, true, term);
    assert.equal(search("参考资料" + title), undefined, title);
  }
  for (const value of quantities) {
    const search = topicSearch(untitled("测量结果为", value + "，读数稳定。"));
    assert.equal(search("测量结果为" + value)?.nextPage, 9, value);
  }
});

test("带中文序号的随堂练习整页排除，混排仅截断栏目且不跨页取证", () => {
  for (const label of [
    "随堂练习一、选择题", "随堂练习（一）", "随堂练习 一、选择题",
    "随堂练习（十二）", "随堂练习 (2)", "随堂练习 选择题",
  ]) {
    const full = untitled(label + "\n试求临界转速。");
    assert.equal(pageRoles(full).get(8), "习题", label);
    assert.equal(mainText(full.rows[0]), "", label);
    const mixed = untitled("仪器需要温度补偿\n" + label + "\n试求临界转速。", "系数可查表。");
    assert.equal(pageRoles(mixed).get(8), "正文", label);
    assert.equal(mainText(mixed.rows[0]), "仪器需要温度补偿", label);
    const search = topicSearch(mixed);
    assert.equal(search("温度补偿")?.row.pageNumber, 8, label);
    assert.equal(search("临界转速"), undefined, label);
    assert.equal(search("温度补偿系数"), undefined, label);
  }
  for (const text of [
    "随堂练习的设计应与课程目标一致。", "随堂练习一般安排在课中。",
    "随堂练习 的设计应与课程目标一致。",
  ]) {
    const index = untitled(text);
    assert.equal(pageRoles(index).get(8), "正文");
    assert.equal(mainText(index.rows[0]), text);
  }
});
