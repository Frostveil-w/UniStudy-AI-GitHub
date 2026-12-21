import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PageSizes } from "pdf-lib";
import { createCanvas } from "@napi-rs/canvas";
import { sheetLayout, topicLabel } from "../lib/sheet-layout";
import { buildSheetPdf } from "../components/sheet-pdf";

// 模拟公式高度、手动调整页数及删减条目后的重排。
test("自动分栏和指定页数都按阅读顺序排入全部考点，不能用少页截断", () => {
  for (let n = 1; n <= 60; n++) {
    const heights = Array.from({ length: n }, (_, i) => 30 + ((i * 47) % 210));
    for (const requested of [0, 1, 2, 3, 7, 60]) {
      const { pages, minimum, oversized } = sheetLayout(
        heights,
        550,
        requested,
      );
      assert.equal(oversized, false);
      assert.equal(pages.length, Math.min(n, Math.max(minimum, requested)));
      let next = 0;
      for (const { start, split, end } of pages) {
        assert.equal(start, next);
        assert.ok(start < split && split <= end);
        for (const col of [
          heights.slice(start, split),
          heights.slice(split, end),
        ])
          assert.ok(col.reduce((a, b) => a + b, 0) <= 550);
        next = end;
      }
      assert.equal(next, n);
    }
  }
});
test("双栏边界、空表和异常长的单条内容", () => {
  assert.equal(sheetLayout([50, 50, 100], 100).minimum, 1);
  assert.equal(sheetLayout([50, 50, 100, 1], 100).minimum, 2);
  assert.equal(sheetLayout([100, 100, 100], 100, 1).pages.length, 2);
  assert.equal(sheetLayout([100, 100, 100], 100, 3).pages.length, 3);
  assert.ok(sheetLayout([101], 100).oversized);
  assert.deepEqual(sheetLayout([], 100).pages, []);
});
test("按显示顺序编号时剔除旧列表序号，保留章节、公式和小数", () => {
  for (const s of [
    "01. 圆周运动",
    "（三）圆周运动",
    "4、圆周运动",
    "⑦ 圆周运动",
  ])
    assert.equal(topicLabel(s), "圆周运动");
  for (const s of [
    "第七章 热学",
    "3.2 切线",
    "3.14 的意义",
    "式（3.1）",
    "（1）",
  ])
    assert.equal(topicLabel(s), s);
});
test("下载 PDF 的每一张纸都有独立的 A4 页面", async () => {
  const canvas = createCanvas(210, 296);
  const ctx = canvas.getContext("2d");
  const frames = ["red", "green", "blue"].map((color) => {
    ctx.fillStyle = color;
    ctx.fillRect(1, 1, 200, 280);
    return canvas.toBuffer("image/png");
  });
  const file = await PDFDocument.load(await buildSheetPdf(frames, "示例教材"));
  assert.equal(file.getPageCount(), 3);
  for (const page of file.getPages()) {
    assert.deepEqual([page.getWidth(), page.getHeight()], PageSizes.A4);
    assert.ok(page.node.Contents());
  }
});
