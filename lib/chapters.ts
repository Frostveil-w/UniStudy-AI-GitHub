type Section = { name: string; page: number };
const chapter = /^(第[一二三四五六七八九十百零〇\d]+章|chapter\s+\d+\b)/i;
function clean(value: string) {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .replace(/(?<=\p{Script=Han})\s+(?=\p{Script=Han})/gu, "");
}
// 在拼接正文前识别独立的页眉文本块，排除目录点线和正文中的章节引用。
export function pageHeading(items: object[]) {
  for (const item of items) {
    if (!("str" in item) || typeof item.str !== "string") continue;
    const name = clean(item.str);
    if (!name || /^\d{1,5}$/.test(name)) continue;
    return name.length <= 80 &&
      chapter.test(name) &&
      !/[。！？；…]|[·.]{3}/.test(name)
      ? name
      : "";
  }
  return "";
}

// PDF 有时只带前几章书签。优先采用书签，其余章节按重复页眉投票，避免将正文粘到章名。
export function chapterSections(
  bookmarks: Section[],
  headers: Section[],
  fallback: Section[],
) {
  const result = bookmarks
    .map((s) => ({ ...s, name: clean(s.name) }))
    .filter((s) => s.name);
  const key = (name: string) => chapter.exec(name)?.[1].toLowerCase();
  const groups = new Map<string, Section[]>();
  for (const h of headers) {
    const number = key(h.name);
    if (!number) continue;
    if (!groups.has(number)) groups.set(number, []);
    groups.get(number)!.push(h);
  }
  const known = new Set(result.map((s) => key(s.name)).filter(Boolean));
  for (const [number, list] of groups) {
    if (known.has(number) || list.length < 2) continue;
    const counts = new Map<string, number>();
    for (const h of list)
      if (h.name.length > number.length)
        counts.set(h.name, (counts.get(h.name) ?? 0) + 1);
    const best = [...counts].sort((a, b) => b[1] - a[1])[0];
    if (!best || best[1] < 2) continue;
    result.push({ name: best[0], page: list[0].page });
    known.add(number);
  }
  if (!known.size && !result.length) return fallback;
  const pages = new Set(result.map((s) => s.page));
  // 没有重复页眉的小章节仍可使用原有的文本目录识别。
  for (const s of fallback) {
    if (pages.has(s.page)) continue;
    const number = key(s.name);
    if (number && known.has(number)) continue;
    if (!number && bookmarks.length) continue;
    result.push(s);
  }
  return result.sort((a, b) => a.page - b.page);
}
