import assert from "node:assert/strict";
import test from "node:test";
import { chapterSections, pageHeading } from "../lib/chapters";

test("页眉识别以 PDF 文本块为界，不把正文粘到章名", () => {
  assert.equal(
    pageHeading([
      { str: " 42 " },
      { str: "第二章 热 学" },
      { str: "正文第一句" },
    ]),
    "第二章热学",
  );
  assert.equal(pageHeading([{ str: "请复习第二章" }]), "");
  assert.equal(pageHeading([{ str: "第三章 练习……42" }]), "");
});
test("书签优先，缺章由重复页眉补齐，按章首页定位并保留书签子节", () => {
  const result = chapterSections(
    [
      { name: "导\n论", page: 2 },
      { name: "第二章 流体", page: 30 },
      { name: "第一节 压强", page: 31 },
    ],
    [
      { name: "第二章液体", page: 32 },
      { name: "第二章液体", page: 34 },
      { name: "第三章", page: 50 },
      { name: "第三章热学", page: 51 },
      { name: "第三章热字", page: 53 },
      { name: "第三章热学", page: 55 },
    ],
    [
      { name: "第二章流体正文", page: 33 },
      { name: "第三章热学正文", page: 51 },
      { name: "第四章光学", page: 80 },
    ],
  );
  assert.deepEqual(
    result.map((s) => [s.name, s.page]),
    [
      ["导论", 2],
      ["第二章流体", 30],
      ["第一节压强", 31],
      ["第三章热学", 50],
      ["第四章光学", 80],
    ],
  );
});
test("无书签且无多页一致证据时保留原目录", () => {
  const original = [{ page: 7, name: "第一节 运动" }];
  assert.deepEqual(
    chapterSections([], [{ name: "第三章热学", page: 4 }], original),
    original,
  );
});

test("拒绝目录点线和跨页目录项，保留正文标题", () => {
  const items = [
    { page: 2, name: "第一章 函数 …… 1" },
    { page: 3, name: "第一章 函数" },
    { page: 4, name: "第二章 极限 · · · １２" },
    { page: 5, name: "第三章 导数 ... 88" },
  ];
  assert.deepEqual(chapterSections([], [], items), [items[1]]);
  assert.equal(pageHeading([{ str: "第一章 函数 ........ 1" }]), "");
});
