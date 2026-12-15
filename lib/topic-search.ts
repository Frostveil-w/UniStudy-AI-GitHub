import type { Index } from "./retrieval";
import { physicsCards } from "./physics";

// 去除中文拆字空格、排版符号和冗余的“的”。不抹掉等号、正负号或公式上下标。
function fold(s: string) {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s·\u200b\u00ad]/g, "")
    .replace(/(?<=\p{Script=Han})的(?=\p{Script=Han})/gu, "");
}
const synonyms: string[][] = [
  ["简谐振动", "简谐运动"],
  ["时间膨胀", "时间延缓", "动钟变慢", "钟慢效应"],
  ["长度收缩", "尺缩效应", "长度缩短"],
  ["热机效率", "热循环效率", "循环效率"],
  ["平行轴定理", "平行轴公式"],
  ["伯努利方程", "伯努利定理", "伯努力方程"],
  ["能量均分", "能量均分定理", "能量按自由度均分"],
  ["熵增加原理", "熵增原理", "熵增定律"],
  ["理想气体状态方程", "理想气体方程", "克拉珀龙方程", "pv=nrt", "pv=νrt"],
  ["三种统计速率", "三种速率", "三种特征速率"],
  ["动量守恒", "动量守恒定律"],
  ["洛必达法则", "洛必塔法则", "洛比达法则"],
  ["罗尔定理", "罗耳定理"],
  ["拉格朗日中值定理", "拉格朗日微分中值定理"],
  ["定轴转动", "绕定轴转动"],
];
const variants = (s: string) => synonyms.find((a) => a.includes(s)) ?? [s];
const aliases: Record<string, string[][]> = {
  三种统计速率: [
    ["最概然速率", "最可几速率"],
    ["平均速率"],
    ["方均根速率", "均方根速率"],
  ],
  相对论动量与能量: [["相对论动量"], ["相对论能量", "动量能量关系"]],
  熵与熵增加原理: [
    ["熵公式", "熵定义", "熵是", "熵为"],
    variants("熵增加原理"),
  ],
  热机效率与卡诺循环: [["效率"], ["卡诺循环"]],
  平面简谐波: [["简谐波"], ["波函数", "平面波"]],
  牛顿第二定律: [["牛顿运动定律", "牛顿定律"], ["第二定律"]],
};
// 按概念拆分，保留组合条件。“角动量”不能靠单独的“动量”命中。
function parts(name: string) {
  const groups = name.split(/以及|与|和|及|、|[，,]/).filter(Boolean);
  return groups.length >= 2 && groups.every((s) => s.length >= 2)
    ? groups.map(variants)
    : [variants(name)];
}
function cardFor(name: string) {
  return physicsCards.find(
    (c) =>
      variants(name).includes(c.title) || c.title.replace("与", "和") === name,
  );
}
function heading(s: string) {
  return fold(s).replace(
    /^(?:第[一二三四五六七八九十百零\d]+[章节]|§?\d+(?:\.\d+)*[、.:]?|应用举例)/,
    "",
  );
}
function cleaned(s: string) {
  return fold(s.replace(/的(?:应用|推导|计算|定义|公式|概念)$/, ""))
    .replace(/^(?:理解|熟悉|掌握|了解|运用|复习|学习|简述|说明)+/, "")
    .replace(
      /(?:的)?(?:定义及应用|计算方法|概念及应用|基本概念|及其应用|及应用|公式推导|推导过程|应用举例|相关习题|重点内容|知识点)$/,
      "",
    )
    .replace(/(?:[(:]?式\(?\d+[.-]\d+\)?\)?)$/, "");
}
// 长中文词若仅一个中间字符 OCR 错误，可在小标题中恢复；保留首尾和数字以区分不同定律。
function nearTitle(s: string, n: string) {
  if (n.length !== s.length || s[0] !== n[0] || s.at(-1) !== n.at(-1))
    return false;
  let diff = 0;
  for (let i = 1; i < n.length - 1; i++)
    if (n[i] !== s[i]) {
      if (
        /[一二三四五六七八九十上下正负内外冷热大小有无不单双]/.test(
          n[i] + s[i],
        ) ||
        ++diff > 1
      )
        return false;
    }
  return diff === 1;
}
// 每次生成复习地图只清洗一次整本书，命中页始终取自带校准页号的行。
export function topicSearch(index: Index) {
  const pages = index.rows
    .filter(
      (r) =>
        r.page_number > 0 &&
        r.text.trim() &&
        !/^(目录|索引|部分习题答案|参考文献|contents|index)(?:$|\s)/i.test(
          r.chapter.trim(),
        ) &&
        !/^(目录|索引|参考文献|contents|index)(?:\d|$)/i.test(
          fold(r.text.split("\n")[0]),
        ) &&
        (r.text.match(/[.·…]{4,}/g)?.length ?? 0) < 4,
    )
    .map((row) => {
      const lines = row.text
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      const numbered = lines.filter((l) =>
        /^\s*\d+\s*[.,·、:，．]/.test(l),
      ).length;
      const titles = lines.filter((l) => l.length <= 65).map(heading);
      return {
        row,
        lines,
        titles,
        text: fold(row.text),
        review:
          (numbered >= 4 && !/\d\.\d/.test(fold(row.text.slice(0, 90)))) ||
          /提要|本章小结|本章总结|要点归纳|内容小结/.test(
            fold(row.text.slice(0, 130)),
          ),
      };
    });
  return (query: string) => {
    const name = cleaned(query) || fold(query);
    if (!name || name.length < 2) return;
    const card = cardFor(name);
    const root = card?.title ?? name;
    const choices = [...new Set([name, ...variants(root)])];
    const groups = parts(root);
    const other = Object.hasOwn(aliases, root) ? aliases[root] : undefined;
    const fuzzy = /^[\p{Script=Han}]{7,}$/u.test(name);
    let best = 0,
      hit;
    for (const page of pages) {
      const { row, lines, titles, text, review } = page;
      // 排除“角动量守恒”对“动量守恒”的子串误命中。
      const contains = (t: string) =>
        t.startsWith("动量")
          ? text.replaceAll("角动量", "").includes(t)
          : text.includes(t);
      const direct = choices.find(contains);
      let anchors: string[] = [];
      if (direct) anchors = [direct];
      else {
        for (const set of [other, groups]) {
          if (!set || set.length < 2) continue;
          const found = set.map((g) => g.find(contains));
          if (found.every((v): v is string => !!v)) {
            anchors = found;
            break;
          }
        }
        if (
          !anchors.length &&
          fuzzy &&
          index.scan &&
          groups.length === 1 &&
          !other
        ) {
          const close = titles.find((t) => nearTitle(t, name));
          if (close) anchors = [close];
        }
      }
      if (!anchors.length) continue;
      const pos = anchors.map((t) => text.indexOf(t));
      const headingCount = anchors.filter((t) =>
        titles.some(
          (l) =>
            l === t ||
            (l.startsWith(t) &&
              /^(?:[:(]|定律|力$|系数)/.test(l.slice(t.length))),
        ),
      ).length;
      const related =
        card?.related.filter((t) => text.includes(fold(t))).length ?? 0;
      const onlyHeader = anchors.length === 1 && text === anchors[0];
      // 编号标题、定义和相关概念同时出现，比习题中的偶然引用更有用。
      const score =
        (direct === name ? 10 : direct ? 9 : anchors.length > 1 ? 8 : 3) +
        (anchors.some((t) => row.chapter.includes(t)) ? 4 : 0) +
        (7 * headingCount) / anchors.length +
        related * 3.5 +
        (review ? 5 : 0) +
        (text.includes("=") ? 1 : 0) +
        (direct && text.lastIndexOf(direct) !== pos[0] ? 2 : 0) -
        (onlyHeader ? 8 : 0) -
        (Math.max(...pos) - Math.min(...pos) > 400 ? 3 : 0) -
        (/^(习题|思考题|复习题|练习题)/.test(text) ||
        (text.match(/[?？]/g)?.length ?? 0) >= 3
          ? 8
          : 0);
      if (score <= best || onlyHeader) continue;
      best = score;
      let at = 0,
        start = 0;
      for (const [i, line] of lines.entries()) {
        at += fold(line).length;
        if (at > Math.min(...pos)) {
          start = i;
          break;
        }
      }
      // 长段落以命中词为中心，避免只截到页首无关内容。
      const block = lines.slice(start, start + 6).join(" ");
      const offset = Math.max(
        0,
        Math.min(...pos) - (at - fold(lines[start]).length) - 28,
      );
      const snippet = block.slice(offset, offset + 130);
      hit = { row, snippet, card };
    }
    return hit;
  };
}
