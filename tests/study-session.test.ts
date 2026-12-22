import test from "node:test";
import assert from "node:assert/strict";
import { POST } from "../app/api/solve-homework/route";
import { sampleSolution, example } from "../lib/sample";
import { buildCheatSheet, buildMap } from "../lib/outline";
import { getBook } from "../lib/retrieval";
import {
  ChatSession,
  ExamSession,
  readSession,
  writeSession,
} from "../lib/study-session";
import { HomeworkResult } from "../lib/study";
const demo = { service: "demo", model: "", key: "" } as const;
process.env.AI_PROVIDER = "demo";

test("直接给答案模式仅定位教材时不能标为完整解析，示例推导仍可使用", async () => {
  for (const question of [
    "求函数 f(x)=x² 在 x=3 处的导数。",
    "罗尔定理在哪一页？",
    "傅里叶变换在哪一页？",
    example,
  ]) {
    const body = JSON.stringify({ book: "sample", mode: "full", question });
    const response = await POST(
      new Request("http://localhost/api/solve-homework", {
        method: "POST",
        body,
        headers: {
          "content-type": "application/json",
          "content-length": String(Buffer.byteLength(body)),
        },
      }),
    );
    assert.equal(response.status, 200);
    const result = HomeworkResult.parse(await response.json());
    assert.equal(!!result.retrievalOnly, question !== example);
  }
});

test("按章生成时从正文条件恢复罗尔定理，损坏的未知公式不猜符号", async () => {
  const book = await getBook("sample");
  const map = await buildMap(
    "微分中值定理与导数的应用",
    book,
    demo,
    new AbortController().signal,
  );
  const sheet = await buildCheatSheet(
    { ...map, sections: book.sections },
    demo,
  );
  assert.match(sheet.markdown, /\\xi\\in\(a,b\)/);
  assert.doesNotMatch(sheet.markdown, /[\u0000\ufffd]/);
  const unknown = await buildCheatSheet(
    {
      sections: [],
      topics: [
        { ...map.topics[0], core_summary: "文字说明。\na = b \u0000 \ufffd c" },
      ],
    },
    demo,
  );
  assert.match(unknown.markdown, /文字说明。.*核对公式/);
  assert.doesNotMatch(unknown.markdown, /a = b|[\u0000\ufffd]/);
});

test("长题名保留原名和易错提示，组合考点不误拆", async () => {
  const book = await getBook("sample");
  const names = [
    "罗尔定理的适用条件",
    "拉格朗日中值定理的适用条件与常见易错点",
    "对数不等式的常见易错点",
    "罗尔定理与量子纠缠的适用条件",
  ];
  const map = await buildMap(
    names.join("\n"),
    book,
    demo,
    new AbortController().signal,
  );
  const sheet = await buildCheatSheet(
    { ...map, sections: book.sections },
    demo,
  );
  assert.deepEqual(
    sheet.items.map((t) => t.title),
    names,
  );
  assert.deepEqual(
    sheet.items.map((t) => t.pdf_page),
    [143, 144, 146, null],
  );
  assert.deepEqual(
    sheet.items.map((t) => t.content.includes("**易错**")),
    [true, true, true, false],
  );
});

test("分书刷新恢复地图、勾选和对话，排除题图与密钥并容忍无效缓存", async () => {
  const data = new Map<string, string>();
  const prior = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => data.get(k),
      setItem: (k: string, v: string) => data.set(k, v),
    },
  });
  try {
    const result = await buildMap(
      "罗尔定理",
      await getBook("sample"),
      demo,
      new AbortController().signal,
    );
    const exam = {
      text: "罗尔定理",
      editing: false,
      checked: [0],
      result,
      localPlan: true,
    };
    assert.ok(writeSession("exam:a", ExamSession, exam));
    assert.deepEqual(readSession("exam:a", ExamSession), exam);
    assert.equal(readSession("exam:b", ExamSession), undefined);
    const turn = {
      q: example,
      mode: "hint" as const,
      img: "private-img",
      result: sampleSolution("hint"),
    };
    const chat = {
      panel: "exam" as const,
      turns: [turn],
      past: [[turn]],
      mode: "hint" as const,
      key: "private-key",
    };
    assert.ok(writeSession("chat:a", ChatSession, chat));
    assert.doesNotMatch(data.get("chat:a")!, /private-/);
    assert.equal(readSession("chat:a", ChatSession)?.turns[0].q, example);
    data.set("exam:a", JSON.stringify({ ...exam, checked: [1] }));
    assert.equal(readSession("exam:a", ExamSession), undefined);
    data.set("exam:a", "{");
    assert.equal(readSession("exam:a", ExamSession), undefined);
  } finally {
    if (prior) Object.defineProperty(globalThis, "sessionStorage", prior);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  }
});
