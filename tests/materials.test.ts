import test from "node:test";
import assert from "node:assert/strict";
import { noteMarkdown, modes } from "../lib/note-modes";
import {
  bodyPages,
  countBody,
  organize,
  parsePoints,
} from "../lib/note-builder";
import { crc32 } from "node:zlib";
import { PDFDocument } from "pdf-lib";
import { POST as parse } from "../app/api/materials/extract/route";
import { POST as digest } from "../app/api/materials/route";
import { POST as map } from "../app/api/map-outline/route";
import { materialBytes, materialError } from "../lib/limits";
import { digestMaterials, Material, materialBatches } from "../lib/materials";
// 创建仅含必要结构的无压缩 ZIP，打乱幻灯片物理顺序，并放入不该被摘录的备注。
function deck(
  first = "守恒条件与能量转化",
  second = "能量守恒条件是系统没有外界做功与热交换。",
  padding = 0,
) {
  const slide = (s: string) =>
    '<p:sld xmlns:p="p" xmlns:a="a"><a:p><a:r><a:t>' +
    s +
    "</a:t></a:r></a:p></p:sld>";
  const data: Record<string, string | Buffer> = {
    "ppt/slides/slide1.xml": slide(second),
    "ppt/slides/slide2.xml": slide(first),
    "ppt/notesSlides/notesSlide1.xml": slide("private-note"),
    "ppt/presentation.xml":
      '<p:presentation xmlns:p="p" xmlns:r="r"><p:sldIdLst><p:sldId id="256" r:id="r2"/><p:sldId id="257" r:id="r1"/></p:sldIdLst></p:presentation>',
    "ppt/_rels/presentation.xml.rels":
      '<Relationships><Relationship Id="r1" Target="slides/slide1.xml"/><Relationship Id="r2" Target="slides/slide2.xml"/></Relationships>',
    "ppt/media/file.bin": Buffer.alloc(padding),
  };
  const local: Buffer[] = [],
    central: Buffer[] = [];
  let offset = 0;
  for (const [path, value] of Object.entries(data)) {
    const name = Buffer.from(path),
      content = typeof value === "string" ? Buffer.from(value) : value;
    const header = Buffer.alloc(30),
      entry = Buffer.alloc(46);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt32LE(crc32(content), 14);
    header.writeUInt32LE(content.length, 18);
    header.writeUInt32LE(content.length, 22);
    header.writeUInt16LE(name.length, 26);
    entry.writeUInt32LE(0x02014b50);
    header.copy(entry, 6, 4, 30);
    entry.writeUInt32LE(offset, 42);
    local.push(header, name, content);
    central.push(entry, name);
    offset += header.length + name.length + content.length;
  }
  const end = Buffer.alloc(22),
    directory = Buffer.concat(central);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...local, directory, end]));
}

async function req(body: FormData | object) {
  const form = body instanceof FormData;
  const r = new Request("http://127.0.0.1/api/materials", {
    method: "POST",
    body: form ? body : JSON.stringify(body),
  });
  r.headers.set(
    "content-length",
    String((await r.clone().arrayBuffer()).byteLength),
  );
  return r;
}
async function upload(file: File) {
  const form = new FormData();
  form.append("file", file);
  return parse(await req(form));
}
test("资料整理只读上传的 PDF、PPTX，按演示顺序合并，离线无需教材或外部接口", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async () => {
    throw Error("意外联网");
  });
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText("Work equals force times displacement.");
  const a = await upload(
    new File([new Uint8Array(await pdf.save())], "课后.pdf"),
  );
  const b = await upload(new File([deck()], "课上.pptx"));
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  const sources = [
    Material.parse(await a.json()),
    Material.parse(await b.json()),
  ];
  assert.deepEqual(sources[1].pages, [
    "守恒条件与能量转化",
    "能量守恒条件是系统没有外界做功与热交换。",
  ]);
  const response = await digest(await req({ sources, local: true }));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.match(result.markdown, /Work equals/);
  assert.match(result.markdown, /守恒条件/);
  assert.doesNotMatch(result.markdown, /private-note/);
  assert.equal(result.calls, 0);
  assert.equal(mock.mock.callCount(), 0);
  assert.equal(
    (await digest(await req({ sources, local: true, book: "sample" }))).status,
    400,
  );
});
test("无文字、损坏、类型错误、份数及容量超限有明确错误", async () => {
  assert.equal(
    (await upload(new File([deck("", "")], "空课件.pptx"))).status,
    400,
  );
  assert.equal(
    (await upload(new File(["invalid"], "broken.pptx"))).status,
    400,
  );
  assert.equal((await upload(new File(["a"], "资料.ppt"))).status, 400);
  const one = { name: "a.pdf", size: materialBytes };
  assert.equal(materialError([one, one, one]), "");
  assert.match(materialError([one, one, one, one]), /300 MB/);
  assert.match(materialError(Array(13).fill(one)), /12/);
  assert.match(materialError([{ ...one, size: one.size + 1 }]), /100 MB/);
});
test("长资料保留每一份末页，分批合并时不发送文件名、教材或联网工具", async (t) => {
  const sources = [
    {
      name: "private-name.pdf",
      size: 100,
      pages: ["甲".repeat(30000), "乙".repeat(20000)],
    },
    { name: "第二份.pptx", size: 120, pages: ["末页标记"] },
  ];
  assert.equal(materialBatches(sources).length, 2);
  const prompts: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      assert.equal(body.tools, undefined);
      prompts.push(body.messages.at(-1).content);
      return Response.json({
        choices: [{ message: { content: "第" + prompts.length + "段摘要" } }],
      });
    },
  );
  const result = await digestMaterials(
    { sources, local: false },
    { service: "deepseek", key: "fixture", model: "deepseek-flash" },
    new AbortController().signal,
  );
  assert.equal(result.calls, 3);
  assert.match(prompts[1], /资料2 · 幻灯片1.*\n末页标记/);
  assert.match(prompts[2], /第1段摘要[\s\S]*第2段摘要/);
  assert.doesNotMatch(
    prompts.join(""),
    /private-name|第二份\.pptx|拉格朗日|大学物理/,
  );
  assert.match(result.markdown, /第3段摘要/);
  assert.match(result.markdown, /第二份.pptx/);
});
test("教材映射入口也能合并多份提纲并保持原顺序", async () => {
  const form = new FormData();
  form.set("book", "sample");
  form.set("local", "true");
  form.append("file", new File(["罗尔定理"], "提纲.txt"));
  form.append(
    "file",
    new File([deck("拉格朗日中值定理", "对数不等式")], "重点.pptx"),
  );
  const r = await map(await req(form));
  assert.equal(r.status, 200);
  const output = await r.json();
  assert.deepEqual(
    output.topics.map((t: { topic_name: string }) => t.topic_name),
    ["罗尔定理", "拉格朗日中值定理", "对数不等式"],
  );
});

test("只调用一次模型，三档由短到长，合并来源并剔除越界引用", async (t) => {
  const data = [
    "【必背】给定非递减数组，查找第一个大于或等于目标的位置。〔1:1〕",
    "【公式】频次为 $U-B$，其中 $U$ 为严格大于目标的首个位置。〔2:1〕",
    "【易错】不能读取尾后位置。〔1:1,2:1〕",
    "【重点】不能读取尾后位置〔2:2〕",
    "【重点】若 $A[M]<x$，令 $L=M+1$。〔1:2〕",
    "【重点】若 $A[M]\\le x$，令 $L=M+1$。〔2:1〕",
    "【理解】不变量在每次更新后均成立，在左右端点相遇时返回。〔1:2,2:999〕",
    "【理解】迭代只需常数个变量，不计预先排序的代价。〔2:2〕",
    "【理解】示例中重复元素占据三个连续下标，对应出现三次。〔1:1〕",
  ].join("\n");
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ choices: [{ message: { content: data } }] }),
  );
  const sources = ["a.pdf", "b.pptx"].map((name) => ({
    name,
    pages: ["甲".repeat(85), "乙".repeat(85)],
    size: 150,
  }));
  const notes = await digestMaterials(
    { sources, local: false },
    { service: "deepseek", model: "deepseek-flash", key: "fixture" },
    new AbortController().signal,
  );
  const { quick, focus, detail } = notes.versions;
  assert.ok(quick.chars < focus.chars && focus.chars < detail.chars);
  const full = noteMarkdown(notes, "detail", true);
  assert.equal(full.match(/不能读取尾后位置/g)?.length, 1);
  assert.match(full, /资料 1 · PDF 1.*资料 2 · 幻灯片 1–2/);
  assert.doesNotMatch(full, /999|〔/);
  assert.match(full, /A\[M\]<x/);
  assert.match(full, /A\[M\]\\le x/);
  for (const m of modes) {
    const clean = noteMarkdown(notes, m.id, false);
    assert.match(clean, /核心公式/);
    assert.match(clean, /易错提醒/);
    assert.match(clean, /必背要点/);
    assert.doesNotMatch(clean, /材料清单|\.pptx|\.pdf|幻灯片|〔|资料 1/);
  }
  assert.equal(mock.mock.callCount(), 1);
});
test("本地分档去掉页眉、页脚和跨文件重复句，保留两份文件的独有信息", async () => {
  const sources = [
    {
      name: "1.pdf",
      pages: [1, 2, 3].map(
        (n) => "课程 " + n + "/3\n必背结论。\n正文" + n + "。\n页脚",
      ),
      size: 50,
    },
    { name: "2.pptx", pages: ["必背结论。\n注意边界。"], size: 60 },
  ];
  const normalized = bodyPages(sources);
  assert.equal(normalized[0].pages[0], "必背结论。\n正文1。");
  assert.ok(countBody(normalized) < countBody(sources));
  const note = await digestMaterials(
    { sources, local: true },
    { service: "demo", model: "", key: "" },
    new AbortController().signal,
  );
  const full = noteMarkdown(note, "detail", true);
  assert.equal(full.match(/必背结论。/g)?.length, 1);
  assert.match(full, /注意边界/);
  assert.match(full, /资料 2 · 幻灯片 1/);
  assert.equal(note.calls, 0);
});

test("篇幅受限时核心步骤优先，来源开关不会吞掉切片符号", () => {
  const files = [{ name: "test.pdf", size: 8, pages: ["甲", "乙", "丙"] }];
  const notes = organize(
    parsePoints(
      [
        "【必背】初始化区间。〔1:1〕",
        "【必背】不断缩小区间，直到边界相遇。〔1:2〕",
        "【公式】取中点 $M$。〔1:2〕",
        "【易错】先检查下标。（资料 1 · 页 3）",
        "【理解】例子中取出数组从下标一开始到第三个下标之前的部分 A[1:3]",
        "【重点】这是另外一个补充解释，它不能挤掉循环步骤和停止的条件。〔1:3〕",
        "【重点】还可针对不同条件，进行详细讨论与对比。〔1:3〕",
      ].join("\n"),
      files,
    ),
    files,
    224,
  );
  const quick = noteMarkdown(notes, "quick", false);
  assert.match(quick, /直到边界相遇/);
  assert.doesNotMatch(quick, /资料 1 · 页/);
  assert.match(noteMarkdown(notes, "detail", true), /A\[1:3\]/);
  assert.match(noteMarkdown(notes, "detail", true), /PDF 3/);
});
