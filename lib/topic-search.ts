import type { Index, Row } from "./retrieval";
import {
  pageBody,
  passage,
  questionForms,
  closePhrase,
  prose,
  excerptAt,
  termIndex,
  startsWithQuantity,
  hasStudyDirective,
  attributeLink,
} from "./topic-evidence";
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
  if (startsWithQuantity(s)) return fold(s);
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
// 分清“水的密度是讨论浮力时的关键参数”和“水的性质需要讨论”。
// 只在当前分句判断任务指令，不因为后文出现“复习”等词就排除整段。
function describesProperty(clause: string) {
  if (/请|参见|见下|有哪些|是什么|有何|有什么/.test(clause)) return false;
  // 区分主语和谓语中的污染、治理。例如“密度和污染程度有关”讲的是密度。
  const subject = clause.split(attributeLink, 1)[0].split(/[是为在较很会]/, 1)[0];
  if (/污染|处理|治理/.test(subject)) return false;
  // 并列主题仍需检查后半句是否在安排任务。
  if (/污染|处理|治理|讨论|复习|思考|研究/.test(clause)) {
    if (/安排在|定于|改为|负责|主持|下周|下节课|交作业/.test(clause)) return false;
    if (hasStudyDirective(clause)) return false;
    // “是本次讨论任务”中的系词不能覆盖任务证据。再区分“治理工作”
    // 本身和“密度与治理工作有关”等明确表达属性关系的句子。
    const task = /任务|作业|安排|计划|通知|要求|(?:污染|处理|治理)(?:问题|工作)/.exec(clause);
    if (task) {
      const rest = clause.slice(task.index + task[0].length);
      if (!/有关|相关|影响|取决于|参数|依据|基础|重要|作用|决定|变化/.test(rest))
        return false;
    }
    if (/(?:讨论|复习|思考)(?:题|将|后(?!续)|再|时间|于|(?:用时?|耗时|需(?:要|时)?)[一二三四五六七八九十半\d]+(?:分钟|小时|课时)|$)/.test(clause))
      return false;
  }
  if (/(?:性质|特点|用途|特征|作用|意义)$/.test(clause)) return false;
  return clause.length >= 4 || /^(?:颜色|气味|味道|质地).$/.test(clause) ||
    /[高低强弱大小快慢好差广多少长短深浅浓淡咸甜酸苦0-9]$/.test(clause);
}

type Hit = {
  row: Row;
  snippet: string;
  tier: number;
  sectionStart: boolean;
  card: ReturnType<typeof cardFor>;
  partial?: boolean;
  nextPage?: number;
};
// 每次生成复习地图只清洗一次整本书，命中页始终取自带校准页号的行。
export function topicSearch(index: Index, roles = pageRoles(index)) {
  const pages = index.rows.flatMap((row) => {
    const role = roles.get(row.pageNumber);
    if (role !== "正文" && role !== "提要" && role !== "拓展") return [];
    const { text: source, truncated } =
      role === "正文" ? pageBody(row) : { text: row.text, truncated: false };
    if (!source) return [];
    const lines = source
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    // 连续页的页眉可能只重复标题。另需正文段落出现同一概念，确认该页确有讲解。
    const sections = lines
      .filter((l) =>
        /^(?:§?\d+[.,]\d+|第[一二三四五六七八九十百零\d]+节)/.test(fold(l)) &&
        !startsWithQuantity(l),
      )
      .map(heading);
    const titles = lines.filter((l) => l.length <= 65).map(heading);
    return [
      {
        row,
        lines,
        titles,
        sections,
        text: fold(source),
        body: prose(source),
        truncated,
        tier: role === "正文" ? 0 : role === "拓展" ? 1 : 2,
      },
    ];
  });
  const byPage = new Map(pages.map((p) => [p.row.pageNumber, p]));
  // 只放宽横跨页缝的完整术语匹配，不据此合并段落或推断两个考点同章。
  // 两个方向共用同一组边界，避免排除了“动量”却没有还原“角动量”。
  const bridges = new Map<number, (typeof pages)[number]>();
  // § 是明确的节号；裸小数紧跟倍数、时间或计量单位时，优先按正文处理。
  const headingStart = (text: string) =>
    /^(?:第[一二三四五六七八九十百零〇\d]+[章节]|chapter\d+|§\d+\.\d+|\d+\.\d+\p{Script=Han})/iu.test(text) &&
    !startsWithQuantity(text);
  for (const p of pages) {
    const n = byPage.get(p.row.pageNumber + 1);
    if (
      !n ||
      p.tier !== 0 ||
      n.tier !== 0 ||
      p.truncated ||
      /[。!?]$/.test(p.body)
    )
      continue;
    const unknown = p.row.chapterFallback && n.row.chapterFallback;
    const sameChapter =
      !p.row.chapterFallback &&
      !n.row.chapterFallback &&
      p.row.chapter === n.row.chapter;
    if (!unknown && !sameChapter) continue;
    // 跳过明确的新标题；已识别的同章重复页眉可由 pageBody 正常剔除。
    if (
      headingStart(n.body) ||
      (unknown && headingStart(prose(n.row.text.trim().split("\n", 1)[0])))
    )
      continue;
    bridges.set(p.row.pageNumber, n);
  }
  // 上页末字可能就是“角”。保留原文供跨页拼接，只跳过本页首个不完整的动量命中。
  function indexIn(
    page: (typeof pages)[number],
    term: string,
    text = page.text,
  ) {
    if (term.startsWith("动量") && text.startsWith("动量")) {
      const prev = byPage.get(page.row.pageNumber - 1);
      if (
        prev &&
        bridges.get(prev.row.pageNumber) === page &&
        prev.body.endsWith("角")
      )
        return termIndex(text, term, 1);
    }
    return termIndex(text, term);
  }
  function find(name: string): Hit | undefined {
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
      const contains = (t: string) => indexIn(page, t) >= 0;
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
      const pos = anchors.map((t) => indexIn(page, t));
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
            termIndex(body, direct) >= 0 &&
            body.length >= direct.length + 6 &&
            heading(line) !== direct
          );
        });
      const score =
        (sectionStart ? 14 : 0) +
        (direct && page.sections.includes(direct) ? 18 : 0) +
        (direct && /^[\p{Script=Han}]{3,}$/u.test(direct)
          ? passage(text, direct, false, "", false, pos[0]).score
          : 0) +
        (direct === name ? 10 : direct ? 9 : anchors.length > 1 ? 8 : 3) +
        (anchors.some((t) => row.chapter.includes(t)) ? 4 : 0) +
        (7 * headingCount) / anchors.length +
        related * 3.5 +
        (defines ? 7 : 0) +
        (text.includes("=") ? 1 : 0) +
        (direct && termIndex(text, direct, pos[0] + direct.length) >= 0 ? 2 : 0) -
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
              const body = p.text;
              const first = indexIn(p, term);
              if (first < 0 || body === term) return false;
              const second = termIndex(body, term, first + term.length);
              return (
                p.titles.includes(term) ||
                (second >= 0 &&
                  termIndex(body, term, second + term.length) >= 0) ||
                indexIn(p, term + "定义为") >= 0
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
          ...groups[0].map((t) => indexIn(first, t)).filter((i) => i >= 0),
        );
        const snippet = first.text.slice(Math.max(0, at - 20), at + 110);
        return { row: first.row, snippet, card, tier: 0, sectionStart: false };
      }
    }
    return hit;
  }
  function original(query: string) {
    const name = cleaned(query) || fold(query);
    const match = find(name);
    const exact = match && { ...match, concept: name };
    if (exact?.tier === 0) return exact;
    const core = topicConcept(query);
    if (core === name) return exact;
    const fallback = find(core);
    if (!fallback || (exact && exact.tier <= fallback.tier)) return exact;
    return { ...fallback, concept: core };
  }

  // 短公式、组合条件仍走严格匹配。中文问句再比较教材原词、规范别名和相邻正文。
  function lookup(query: string) {
    const exact = original(query);
    if (exact?.card || exact?.sectionStart || /[=+^$\\]/.test(query))
      return exact;
    const { forms, name, alias, stem, narrower, compound, action, causes } =
      questionForms(query);
    // 仅对“水具有哪些特点”一类完整问句放行单字主语。必须有正文陈述，
    // 不把“污水在…”“水泵是…”或题目本身当作定义，普通单字搜索仍不放宽。
    if (!alias && /^\p{Script=Han}$/u.test(name) &&
        query.replace(/\s/g, "").includes(name + "具有")) {
      const statement = new RegExp(
        "(?:^|(?<=[。!?:,;]))" + name +
        "(在|是|为|能够|可以|属于|具有|的)(?!哪些|什么|何)([^。!?,;:]{2,})(?=。|!|,|;|$)", "g",
      );
      function firstStatement(text: string) {
        for (const hit of text.matchAll(statement)) {
          if (hit[1] !== "的" || describesProperty(hit[2])) return hit;
        }
      }
      // 页码变化不影响相邻页的页眉比对，不能把普通换行当作句首。
      const headerKey = (line: string) => prose(line)
        .replace(/^(?:第?\d+页?)[|·-]?|[|·-]?(?:第?\d+页?)$/g, "");
      for (const p of pages) {
        if (p.tier !== 0) continue;
        let body = p.body;
        for (let i = 0; i < 2 && i + 1 < p.lines.length; i++) {
          const line = prose(p.lines[i]);
          if (line.length > 40 || /[。!?]$/.test(line) || firstStatement(line)) break;
          const key = headerKey(line);
          const repeated = key.length >= 2 && [p.row.pageNumber - 1, p.row.pageNumber + 1]
            .some((n) => headerKey(byPage.get(n)?.lines[i] ?? "") === key);
          const heading = /^第.{1,8}[章节]|^§\d|^第\d+页|(?:讲义|教材|课程)[/|·]|^.{1,14}讲义$/.test(line);
          if (!repeated && !heading) break;
          body = body.slice(line.length);
        }
        const hit = firstStatement(body);
        if (!hit) continue;
        return {
          row: p.row, tier: 0, concept: name, card: undefined, sectionStart: false,
          snippet: excerptAt(body, hit.index, name.length),
        } satisfies Hit & { concept: string };
      }
      return undefined;
    }
    // “电流0.45安培”这样的短语也可能在量值之前换页。
    const quantity = name.match(/\d+\.\d+.*$/)?.[0];
    if (!alias && !/\p{Script=Han}{4}/u.test(query) &&
        !(quantity && startsWithQuantity(quantity))) return exact;
    let best = -Infinity;
    let match: (Hit & { concept: string }) | undefined;
    for (const p of pages) {
      if (p.tier !== 0) continue;
      const n = byPage.get(p.row.pageNumber + 1);
      const bridge = bridges.get(p.row.pageNumber);
      const next =
        n?.tier === 0 &&
        n.row.chapter === p.row.chapter &&
        !/^第[一二三四五六七八九十\d]+章.*学习要点/.test(n.body)
          ? n
          : undefined;
      for (const form of forms) {
        if (form.length < 4 || p.body === form) continue;
        if (p.sections.includes(fold(form)) && exact?.row === p.row)
          return exact;
        const atTerm = indexIn(p, form, p.body);
        const direct = atTerm >= 0;
        if (!direct && bridge && best < 13) {
          // 多保留一个前导字核对“角动量”的边界，命中本身必须横跨两页。
          const left = p.body.slice(-form.length);
          const at = termIndex(
            left + bridge.body.slice(0, form.length - 1),
            form,
            left.length === form.length ? 1 : 0,
          );
          if (at >= 0) {
            const combined = p.body + bridge.body.slice(0, 170);
            best = 13;
            match = {
              row: p.row,
              snippet: excerptAt(
                combined,
                p.body.length - left.length + at,
                form.length,
                true,
              ),
              tier: 0,
              sectionStart: false,
              card: undefined,
              concept: fold(form),
              nextPage: bridge.row.pageNumber,
              partial: compound,
            };
          }
        }
        const term = direct ? form : closePhrase(form, p.body);
        if (!term) continue;
        const info = passage(
          p.body,
          term,
          action,
          next?.body,
          causes,
          direct ? atTerm : indexIn(p, term, p.body),
        );
        if (info.offset < 0) continue;
        const weak =
          form === narrower ||
          (form !== name &&
            form !== stem &&
            name.endsWith(form) &&
            !info.strong);
        const score =
          info.score +
          (form === name ? (name !== stem && info.strong ? 21 : 5) : 0) +
          (!direct && term.includes(",是") ? 15 : 0) +
          (direct ? 2 : 0) +
          (term.length >= 7 ? 2 : 0) -
          (weak ? 3 : 0);
        if (score <= best) continue;
        best = score;
        const prev = byPage.get(p.row.pageNumber - 1);
        const fromPrevious =
          prev?.tier === 0 &&
          prev.row.chapter === p.row.chapter &&
          info.offset < 8 &&
          p.body.slice(0, info.offset).endsWith("等") &&
          /[、,]$/.test(prev.body);
        let snippet = fromPrevious
          ? excerptAt(
              prev.body + p.body,
              prev.body.length + info.offset,
              term.length,
            )
          : excerptAt(p.body, info.offset, term.length);
        if (info.continued && next) snippet += excerptAt(next.body, 0, 0);
        match = {
          row: p.row,
          snippet,
          card: undefined,
          tier: 0,
          concept: fold(form),
          sectionStart: info.strong && score >= 14,
          partial:
            (compound && form !== name) ||
            weak ||
            (!direct && !info.strong) ||
            (action && form !== name && !info.strong),
          nextPage: info.continued
            ? next?.row.pageNumber
            : fromPrevious
              ? prev?.row.pageNumber
              : undefined,
        };
      }
    }
    // 去掉问句外壳后仍可复用原有同义词，例如“动量守恒定律”和“动量守恒”。
    if (!match)
      return (
        exact ??
        (name !== query ? original(name) : undefined) ??
        (alias ? original(alias) : undefined)
      );
    if (
      exact?.tier === 0 &&
      best < 12 &&
      !match.snippet.includes("。") &&
      !match.nextPage &&
      !match.partial &&
      !match.sectionStart
    )
      return exact;
    return match;
  }
  const cache = new Map<string, ReturnType<typeof lookup>>();
  return (q: string) => {
    if (!cache.has(q)) cache.set(q, lookup(q));
    return cache.get(q);
  };
}
