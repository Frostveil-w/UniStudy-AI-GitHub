import type { Row } from "./retrieval";

// 提纲去编号和正文跨页必须使用同一规则。只看单个小数之后的单位，
// 不能把“米制单位”“伏安特性”等节名的第一个字当成物理量。
export function startsWithQuantity(line: string) {
  const value = line.normalize("NFKC").trimStart();
  const number = /^[+-]?\d+\.\d+(?!\d|\.\d)\s*/.exec(value);
  if (!number) return false;
  const rest = value.slice(number[0].length);
  if (/^(?:米制|米氏|倍角|秒表|伏安|伏打|安培(?:力|定律|环路)|牛顿(?:第|运动)|瓦特表)/.test(rest))
    return false;
  if (/^(?:倍|毫?秒|分钟|小时|天[前后内]|公里|公斤|摄氏度|[%‰°])/.test(rest))
    return true;
  if (/^[μumckMG]?(?:V|A|W|Hz|Pa|J|N|F|Ω|m|s|g|L)(?![a-zA-Z])/.test(rest))
    return true;
  // “安”也常是“安全”“安装”等节名的首字，缩写只认明确的单位边界。
  return /^(?:微|毫|厘|分|千|兆)?(?:米|克|升|伏特?|安培|安(?=$|[\s，。,:：；、的时后电])|瓦特?|欧姆|赫兹|牛顿|焦耳|帕斯卡)/.test(rest);
}

// 页角色只描述整页。混排页须再排除章末栏目，尤其是 OCR 把习题标题粘在页眉末尾时。
export function mainText(row: Row) {
  return pageBody(row).text;
}

// 记录正文是否被页内习题或小结截断，避免将截断处误当作物理页末。
export function pageBody(row: Row) {
  const lines = row.text.trim().split(/\r?\n/);
  // 首尾只移除与印刷页码一致的独立行，保留年份、正文数值和公式。
  const printed = String(row.page_number);
  if (lines.at(-1)?.trim() === printed) lines.pop();
  // 单独在小节名下排页码的奇数页，重复页眉不属于本页正文。
  if (/^第.{1,8}节.{1,50}$/.test(lines[0]) && lines[1]?.trim() === printed) {
    lines.splice(0, 2);
  } else if (lines[0]?.trim() === printed) {
    lines.shift();
  }
  let text = lines.join("\n").trim();
  const marker =
    /课后思考(?:题)?|课后习题|本章小结|章末习题|本章习题|(?:^|\n)\s*(?:【?随堂练习题?】?(?=\s|[:：]|\d|$)|(?:复习思考题|思考与练习|习题|思考题|练习题)(?=\s|\d|$))/m;
  const cut = text.search(marker);
  if (cut >= 0) text = text.slice(0, cut);
  // 扫描教材常把偶数页的章名和正文连成一行。只去掉能复核的重复章名。
  if (
    row.chapter.length >= 4 &&
    /^第.+章/.test(row.chapter) &&
    text.startsWith(row.chapter) &&
    text.length > row.chapter.length
  ) {
    text = text.slice(row.chapter.length);
  }
  // 纸书页底引注会打断下页续文，仅清除有出处格式的尾注。
  return {
    text: text.replace(/[①-⑳]\s*《[^\n]{1,130}第\s*\d+\s*页。?\s*$/u, "").trim(),
    truncated: cut >= 0,
  };
}

// 只接受明确注明的同义表述。录音误写、例子、公式限定不能作为同义词使用。
export function questionForms(query: string) {
  const raw = query
    .normalize("NFKC")
    .replace(/\s/g, "")
    .replace(/[?！!。]+$/, "");
  // 只连同明确的疑问词去掉提问角度，保留“光合作用”等术语本身的词尾。
  const aspect =
    /(?:(?:科学|基本|主要|丰富|重要|重大|实践|贯彻|实施|具体|现实|根本|深刻|核心|基本的)?(?:内涵|要求|意义|举措|措施|途径|原因|作用|内容|路径|做法|方法|要义|策略|对策|表现|特点|原则|价值))/;
  const questionEnd = new RegExp(
    "(?:是什么原因|是什么|有哪些" +
      "|(?:(?<=\\))具)?有(?:何种?|什么|哪些)" + aspect.source +
      "|(?<=\\))的?" + aspect.source + "(?:有哪些|是什么))$",
  );
  const subject = raw.replace(questionEnd, "");
  const alias = subject.match(
    /\((?:通常|也|又|亦|规范|标准)?(?:表述为|称为|称作|叫作|称|叫|写作|即|简称|全称为|又称|也称)[:“「"]?([^()”」"]{2,45})[”」"]?\)$/,
  );
  const name = (
    alias
      ? subject.slice(0, -alias[0].length)
      : subject.replace(/\(录音(?:作|为|误作)[^()]+\)$/, "")
  )
    .replace(
      /^(?:请|试)?(?:为什么(?:说|必须|要)?|怎样(?:理解|认识|看待)?|如何(?:理解|认识|看待)?|简述|阐述|说明|论述|分析|谈谈|简要说明)/,
      "",
    )
    .replace(questionEnd, "");
  const suffix = name.match(
    new RegExp(
      "的?(" +
        aspect.source +
        "(?:(?:以及|及其|与|和|及|、)" +
        aspect.source +
        ")*)$",
    ),
  );
  const stem = suffix ? name.slice(0, -suffix[0].length) : name;
  const reduced = stem.replace(
    /^(?:新时代|我国|当前|中国共产党|持之以恒|持续|深入|推进|推动|促进|加快|加强|坚持|贯彻|落实|实施|实现|的)+/,
    "",
  );
  const forms = new Set([name, alias?.[1] ?? "", stem]);
  if (reduced.length >= 4) forms.add(reduced);
  // “经济高质量发展”与“高质量发展”一类表达允许上位限定省略，但只作部分证据。
  const narrower = reduced.match(
    /^.{2,4}((?:高质量|可持续|现代化|数字化|绿色|协调|创新|协同|安全)(?:发展|治理|建设|转型|管理))$/,
  )?.[1];
  if (narrower) forms.add(narrower);
  if (stem.endsWith("目标") && !stem.endsWith("总目标"))
    forms.add(stem.slice(0, -2) + "总目标");
  return {
    forms: [...forms].filter((s) => s.length >= 2),
    alias: alias?.[1],
    name,
    stem,
    narrower,
    compound: !!suffix && /与|和|及|、/.test(suffix[1]),
    action: /要求|措施|举措|路径|做法|如何|怎样/.test(raw),
    causes: /为什么|原因|缘由/.test(raw),
  };
}

// 匹配时保留字符对应关系，方便从原句截取，不从页首截断或直接使用页眉。
export function prose(text: string) {
  return text
    .normalize("NFKC")
    .replace(/[\s\u200b\u00ad]/g, "")
    .replace(/[“”「」‘’]/g, "");
}
export function excerptAt(
  text: string,
  pos: number,
  length: number,
  acrossPages = false,
) {
  const before = text.slice(0, pos);
  const boundary = Math.max(
    before.lastIndexOf("。"),
    before.lastIndexOf("！"),
    before.lastIndexOf("？"),
  );
  const start = before.endsWith(")")
    ? pos
    : Math.max(0, pos - 38, boundary + 1);
  const end = Math.min(
    text.length,
    start + Math.max(155, pos - start + length),
  );
  const last = text.lastIndexOf("。", end - 1);
  // 续页可能紧接另一个跨页术语。命中后已有完整句子时，舍去末尾未完的半句。
  const minimum = pos + length + (acrossPages ? 0 : 14);
  const snippet = text.slice(start, last >= minimum ? last + 1 : end);
  // 同一标题若紧跟重复的定义，直接保留定义，去掉后续独立问题。
  const term = text.slice(pos, pos + length);
  const body =
    term && text.startsWith(term, pos + length)
      ? snippet.slice(pos - start + length)
      : term && before.endsWith(term)
        ? snippet.slice(pos - start)
        : snippet;
  const next = body
    .slice(length)
    .search(/。(?:[一二三四五六七八九十]+、|第[一二三四五六七八九十]+节)/);
  return (next >= 0 ? body.slice(0, length + next + 1) : body).replace(
    /。(?:(?:如何|怎样|为什么)[^。]{3,32}[。?]?)$/,
    "。",
  );
}

// 逐个检查命中位置，避免把“角动量”当成“动量”，也不改变后续摘录的字符偏移。
export function termIndex(text: string, term: string, from = 0) {
  let at = text.indexOf(term, from);
  // 不把 13.5 倍的尾部当成 3.5 倍。
  if (/^\d+\.\d/.test(term)) {
    while (at > 0 && /[\d.−-]/.test(text[at - 1])) {
      at = text.indexOf(term, at + 1);
    }
  }
  if (term.startsWith("动量")) {
    while (at > 0 && text[at - 1] === "角") {
      at = text.indexOf(term, at + term.length);
    }
  }
  return at;
}

// 比较每一次出现，避免页首罗列、学习目标、导读盖过后面的完整定义和小节。
export function passage(
  text: string,
  term: string,
  action = false,
  next = "",
  causes = false,
  first = termIndex(text, term),
) {
  let best = -Infinity,
    offset = -1,
    continued = false,
    strong = false;
  for (let i = first; i >= 0; i = termIndex(text, term, i + term.length)) {
    const left = text.slice(Math.max(0, i - 24), i);
    const tail = text.slice(i + term.length);
    const right = tail.slice(0, 64);
    const heading =
      /(?:第[一二三四五六七八九十\d]+节|[一二三四五六七八九十]+、)[^。！？,;]{0,14}$/.test(
        left,
      );
    const explains =
      /^(?:,?(?:就)?是(?:指|要|以|在|由|对|把|一|指的)?|指的是|即|意味着|包括|要求|就是指|为指|总目标是)/.test(
        right,
      );
    const measures = /^,?(?:就?要|必须|应当|需|关键|首先|可以|应|可通过)/.test(
      right,
    );
    const after = tail.length < 95 ? next.slice(0, 220) : "";
    const detail = !!after && !/^[。!?]$/.test(tail) && !/[。!?]$/.test(tail);
    const list = /[、]$/.test(left) || /^、/.test(right);
    const prominent =
      /(?:如何|怎样)$/.test(left) ||
      /(?:^|[。!?)])(?:如何|怎样|推动|推进|加快|坚持|贯彻|加强|落实|实现|建设|促进)?$/.test(
        left,
      );
    const causal =
      causes &&
      /因为|原因|决定了|之所以|由于|取决于/.test(left + tail.slice(0, 100));
    const defines =
      /^(?:具有.{0,8}(?:内涵|含义|特征)|是指|就是指|是一个|的定义|(?:,?是).{1,28}的产物)/.test(
        right,
      );
    const repeated = explains && tail.slice(0, 165).includes(term + "是");
    const score =
      (causal ? 26 : 0) +
      (defines && !action ? 17 : 0) +
      (repeated ? 8 : 0) +
      (heading ? 13 : 0) +
      (explains ? (action ? 3 : 8) : 0) +
      (measures ? (action ? 15 : 6) : 0) +
      (/^[。:]/.test(right) ? 3 : 0) +
      (/(?:^|、)[^。]{1,14}等$/.test(left) ? 3 : 0) +
      (detail && (measures || prominent) ? 6 : 0) +
      (prominent ? 3 : 0) +
      (termIndex(text, term, i + term.length) >= 0 ? 2 : 0) -
      (list ? 4 : 0) -
      (/学习要点|学习目标/.test(text.slice(0, 60)) ? 9 : 0) -
      (/^[?？]/.test(right) ? 9 : 0);
    if (score > best) {
      best = score;
      offset = i;
      continued = detail && (measures || prominent);
      strong =
        heading || measures || explains || continued || causal || defines;
    }
  }
  return { score: best, offset, continued, strong };
}

// 只将近似表述用于候选召回，保留首尾与不同数值、否定和极性，组合概念不可截半命中。
export function closePhrase(query: string, text: string) {
  if (!/^[\p{Script=Han}]{7,55}$/u.test(query) || /与|和|以及|及其/.test(query))
    return;
  // “甲的乙”有时写作“甲的……是乙”。要求两端均是长词且在同一短句内。
  const pair = query.match(/^([\p{Script=Han}]{4,})的([\p{Script=Han}]{4,})$/u);
  if (pair) {
    const phrase = text.match(
      new RegExp(pair[1] + "的[\\p{Script=Han}]{2,10},?是" + pair[2], "u"),
    );
    if (phrase) return phrase[0];
  }
  const head = query.slice(0, 2),
    tail = query.slice(-2);
  for (let i = text.indexOf(head); i >= 0; i = text.indexOf(head, i + 1)) {
    const stop = text.indexOf(tail, i + 3);
    if (stop < 0 || stop - i > query.length + 4) continue;
    const phrase = text.slice(i, stop + 2);
    if (!/^[\p{Script=Han}]+$/u.test(phrase)) continue;
    // 只忽略有限的一组语法修饰词，不允许近似编辑任意领域名、数字或专业概念。
    const semantic = (s: string) =>
      s.replace(
        /的|领域|(?:广泛|全面|深入|系统)而|推进|深入|积极|有效|全面地|持续|总(?=目标)|必须|就是/g,
        (m) => (m === "就是" ? "是" : ""),
      );
    if (semantic(query) === semantic(phrase)) return phrase;
  }
}
