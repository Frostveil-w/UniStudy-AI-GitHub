import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  assets,
  installed,
  nativeFiles,
  ready,
  signature,
} from "../scripts/setup.mjs";
import { calibratedAnswer, locationText } from "../lib/study";
import {
  localPoints,
  bodyPages,
  countBody,
  organize,
} from "../lib/note-builder";
import { modes } from "../lib/note-modes";

test("Windows 启动脚本在源码包中保留 CRLF，避免 cmd 截断命令", () => {
  const script = readFileSync("启动应用.cmd", "utf8");
  assert.match(script, /^@echo off\r\n/);
  assert.doesNotMatch(script, /(?<!\r)\n|\r(?!\n)/);
});

test("安装中断、缺少 PDF Worker、锁文件变化时均不能直接启动", (t) => {
  const root = mkdtempSync(join(tmpdir(), "启动 测试-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function put(file: string, data = "ok") {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data);
  }
  put("package.json", '{"dependencies":{"next":"1"}}');
  for (const f of [
    "package-lock.json",
    "scripts/assets.mjs",
    "scripts/setup.mjs",
    "node_modules/next/dist/bin/next",
    "node_modules/next/package.json",
    "node_modules/typescript/bin/tsc",
    "node_modules/pdfjs-dist/legacy/build/pdf.mjs",
  ])
    put(f);
  assert.equal(ready(root), false);
  for (const path of assets) put("node_modules/pdfjs-dist/" + path);
  assert.equal(ready(root), false);
  put(installed, signature(root));
  if (nativeFiles().length) assert.equal(ready(root), false);
  for (const file of nativeFiles()) put("node_modules/" + file);
  assert.equal(ready(root), true);
  const worker = "node_modules/pdfjs-dist/build/pdf.worker.min.mjs";
  rmSync(join(root, worker));
  assert.equal(ready(root), false);
  put(worker, "");
  assert.equal(ready(root), false);
  put(worker);
  put("package-lock.json", "updated");
  assert.equal(ready(root), false);
});

test("旧检索正文按当前偏移换算，零偏移和前言回退到物理页，保留扫描提示", () => {
  const sections = [
    {
      pdf_page: 17,
      book_page: 9,
      chapter_title: "离散分布",
      quote_summary: "例 7",
    },
  ];
  const end =
    "** 找到了匹配内容。点击下方页码对照原文。 扫描件中的数学符号请以原图为准。";
  for (const old of ["课本第 9 页（PDF 第 17 页）", "PDF 第 17 页"]) {
    const message = "在 **" + old + end;
    for (const offset of [-3, 0, 4, 17, 20])
      assert.equal(
        calibratedAnswer(message, sections, offset),
        "在 **" + locationText(17, offset) + end,
      );
    assert.equal(calibratedAnswer(message, [], 3), message);
  }
  assert.equal(locationText(17, -3), "课本第 20 页（PDF 第 17 页）");
  assert.equal(locationText(17, 4), "课本第 13 页（PDF 第 17 页）");
  assert.equal(locationText(17, 17), "PDF 第 17 页");
  const original = "见课本第 9 页，第 17 页例题有另一种解法。";
  assert.equal(calibratedAnswer(original, sections, 2), original);
});

// 和演示教材、实际验收文件分开，使用三门课及公共提示验证顺序、去重与追溯。
test("不等长资料的六种排列在三档里保留相同要点，详细版覆盖各文件的独立公式", () => {
  const shared = "注意先核对单位。";
  const inputs = [
    {
      name: "甲.pdf",
      size: 900,
      pages: [
        shared + "\n圆柱体体积\nV = pi*r^2*h\nS = 2*pi*r*h",
        ...Array.from(
          { length: 8 },
          (_, i) => "课堂练习" + i + "，计算不同圆柱的侧面积。",
        ),
      ],
    },
    {
      name: "乙.pptx",
      size: 42,
      pages: ["等差数列\n只有公差固定时才适用。\na_n = a_1+(n-1)d\n" + shared],
    },
    {
      name: "丙.pdf",
      size: 63,
      pages: ["汇率换算\nY = kX\n换算前应统一报价方向。"],
    },
  ];
  const expected = new Map<string, string[]>();
  for (const order of ["012", "021", "102", "120", "201", "210"]) {
    const files = order.split("").map((i) => inputs[Number(i)]);
    const notes = organize(localPoints(files), files, countBody(files));
    for (const mode of modes) {
      const version = notes.versions[mode.id];
      const items = version.sections.flatMap((s) => s.items).sort();
      if (!expected.has(mode.id)) expected.set(mode.id, items);
      assert.deepEqual(items, expected.get(mode.id), order + mode.id);
      if (mode.id === "detail") {
        for (const term of [
          "Y = kX",
          "V = pi*r^2*h",
          "S = 2*pi*r*h",
          "a_n = a_1+(n-1)d",
          "只有公差固定时才适用。",
        ])
          assert.ok(items.includes(term), term);
        assert.equal(items.filter((s) => s === shared).length, 1);
        const sources = version.sections.find((s) =>
          s.items.includes(shared),
        )!.sources;
        assert.ok(
          sources.includes("资料 " + (order.indexOf("1") + 1) + " · 幻灯片 1"),
        );
        assert.ok(
          sources.includes("资料 " + (order.indexOf("0") + 1) + " · PDF 1"),
        );
      }
    }
  }
});
test("重复页尾的等式不会当作页脚，课后习题标题不抢占考点", () => {
  const pages = ["A", "B", "C"].map(
    (title) => title + "\n课后习题\n练习一 判断必要条件。\nD = vt",
  );
  const points = localPoints(
    bodyPages([{ pages, size: 80, name: "测试.pptx" }]),
  );
  assert.equal(points.find((p) => p.text === "D = vt")?.refs.length, 3);
  assert.ok(!points.some((p) => p.text === "课后习题"));
  assert.equal(points.find((p) => p.text.startsWith("练习一"))?.kind, "理解");
});
