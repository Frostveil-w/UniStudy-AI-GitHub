import type { Index } from "./retrieval";
import { pageRoles } from "./page-role";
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
  匀加速直线运动: [["匀加速运动"], ["直线"]],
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
    /^(?:第[一二三四五六七八九十百零\d]+[章节]|§?\d+(?:[.,]\d+)*[、.:]?|应用举例)/,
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
// 第二轮只去掉明确的复习要求，保留“与”连接的其他学科概念和公式。
function coreTopic(name: string) {
  const core = name.replace(
    /(?:[(:：,]|以及|及其|与|和|及)?(?:适用条件|使用条件|成立条件|适用范围|使用范围|常见易错点|常见错误|易错点|注意事项|解题步骤|解题方法|常见题型|典型例题|考查要点|易错陷阱|基本概念|定义|应用|推导)(?:[)。，,;；!?？]|$)$/,
    "",
  );
  if (core === name || core.length < 2) return name;
  return core;
}

// 检索和速查表使用同一套去后缀规则，展示时仍保留提纲原名。
export function topicConcept(query: string) {
  const name = cleaned(query) || fold(query);
  let core = name;
  while (core.length >= 2) {
    const shorter = coreTopic(core);
    if (shorter === core) break;
    core = shorter;
  }
  return /(?:与|和|及|以及|[,(])$/.test(core) ? name : core;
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
export function topicSearch(index: Index, roles = pageRoles(index)) {
  const pages = index.rows.flatMap((row) => {
    const role = roles.get(row.pageNumber);
    if (role !== "正文" && role !== "提要" && role !== "拓展") return [];
    const lines = row.text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    // 连续页的页眉可能只重复标题。另需正文段落出现同一概念，确认该页确有讲解。
    const sections = lines
      .filter((l) =>
        /^(?:§?\d+[.,]\d+|第[一二三四五六七八九十百零\d]+节)/.test(fold(l)),
      )
      .map(heading);
    const titles = lines.filter((l) => l.length <= 65).map(heading);
    return [
      {
        row,
        lines,
        titles,
        sections,
        text: fold(row.text),
        tier: role === "正文" ? 0 : role === "拓展" ? 1 : 2,
      },
    ];
  });
  function find(name: string) {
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
      const { row, lines, titles, text, tier } = page;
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
              /^(?:[:(]|定律|力$|系数|描述$|定义$)/.test(l.slice(t.length))),
        ),
      ).length;
      const related =
        card?.related.filter((t) => text.includes(fold(t))).length ?? 0;
      const onlyHeader = anchors.length === 1 && text === anchors[0];
      // 编号标题、定义和相关概念同时出现，比习题中的偶然引用更有用。
      const defines = anchors.some(
        (t) =>
          text.includes("称为" + t) ||
          text.includes("叫做" + t) ||
          text.includes(t + "定义为") ||
          text.includes(t + "是指"),
      );
      const sectionStart =
        tier === 0 &&
        !!direct &&
        page.sections.includes(direct) &&
        lines.some((line) => {
          const body = fold(line);
          return (
            body.includes(direct) &&
            body.length >= direct.length + 6 &&
            heading(line) !== direct
          );
        });
      const score =
        (sectionStart ? 14 : 0) +
        (direct === name ? 10 : direct ? 9 : anchors.length > 1 ? 8 : 3) +
        (anchors.some((t) => row.chapter.includes(t)) ? 4 : 0) +
        (7 * headingCount) / anchors.length +
        related * 3.5 +
        (defines ? 7 : 0) +
        (text.includes("=") ? 1 : 0) +
        (direct && text.lastIndexOf(direct) !== pos[0] ? 2 : 0) -
        (Math.max(...pos) - Math.min(...pos) > 400 ? 3 : 0);
      // 分层选择：即使提要同时罗列更多关键词，也不能挤掉已核实的正文。
      if (
        onlyHeader ||
        score <= 0 ||
        (hit && (hit.tier === tier ? score <= best : tier > hit.tier))
      )
        continue;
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
      hit = { row, snippet, card, tier, sectionStart };
    }
    // 合并考点可能分属同章相邻小节。仅当同页正文不足且两项都有独立讲解证据时，定位到第一项。
    if ((!hit || hit.tier > 0) && groups.length === 2) {
      const candidates = groups.map((group) =>
        pages.filter(
          (p) =>
            p.tier === 0 &&
            group.some((term) => {
              const body = term.startsWith("动量")
                ? p.text.replaceAll("角动量", "")
                : p.text;
              return (
                body.includes(term) &&
                body !== term &&
                (p.titles.includes(term) ||
                  body.split(term).length >= 4 ||
                  body.includes(term + "定义为"))
              );
            }),
        ),
      );
      const first = candidates[0].find((a) =>
        candidates[1].some(
          (b) =>
            a.row.chapter === b.row.chapter &&
            Math.abs(a.row.pageNumber - b.row.pageNumber) <= 5,
        ),
      );
      if (first) {
        const at = Math.min(
          ...groups[0].map((t) => first.text.indexOf(t)).filter((i) => i >= 0),
        );
        const snippet = first.text.slice(Math.max(0, at - 20), at + 110);
        return { row: first.row, snippet, card, tier: 0, sectionStart: false };
      }
    }
    return hit;
  }
  return (query: string) => {
    const name = cleaned(query) || fold(query);
    const match = find(name);
    const exact = match && { ...match, concept: name };
    if (exact?.tier === 0) return exact;
    const core = topicConcept(query);
    if (core === name) return exact;
    const fallback = find(core);
    if (!fallback || (exact && exact.tier <= fallback.tier)) return exact;
    return { ...fallback, concept: core };
  };
}
