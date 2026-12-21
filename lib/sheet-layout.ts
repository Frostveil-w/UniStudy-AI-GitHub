// 下标采用左闭右开区间，一页按左栏、右栏的顺序阅读。
export type SheetPage = { start: number; split: number; end: number };

// 只清除题目前的列表编号，保留章节号、小数、物理量和公式编号。
export function topicLabel(name: string) {
  const text = name.trim();
  return (
    text
      .replace(
        /^(?:[（(][0-9０-９一二三四五六七八九十百]+[）)]|[0-9０-９]+(?:[.．](?![0-9０-９])|[、)）])|[一二三四五六七八九十百]+、|[①-⑳])\s*(?=\S)/u,
        "",
      )
      .trim() || text
  );
}

// 按实际测量的条目高度规划栏，条目和它前面的章标题作为一个整体。
// 先求最少页数，再在用户指定的可用页数中均衡各栏高度，不截掉内容。
export function sheetLayout(
  heights: number[],
  capacity: number,
  requested = 0,
) {
  const count = heights.length;
  if (!count) return { pages: [] as SheetPage[], minimum: 0, oversized: false };
  const oversized = heights.some((h) => h > capacity);
  const prefix = [0];
  for (const h of heights) prefix.push(prefix[prefix.length - 1] + h);
  function columnCount(max: number) {
    let used = 0,
      n = 1;
    for (const h of heights) {
      if (used > 0 && used + h > max) {
        n++;
        used = 0;
      }
      used += h;
    }
    return n;
  }
  const minimum = Math.ceil(columnCount(capacity) / 2);
  const total = Math.min(count, Math.max(minimum, requested));
  const columns = Math.min(count, total * 2);
  // 以高度平方和为代价，保留阅读顺序且禁止空页。最多 60 条考点。
  const cut: number[][] = [];
  let prev = Array<number>(count + 1).fill(Infinity);
  prev[0] = 0;
  for (let c = 1; c <= columns; c++) {
    const costs = Array<number>(count + 1).fill(Infinity);
    cut[c] = [];
    for (let end = c; end <= count; end++) {
      for (let start = end - 1; start >= c - 1; start--) {
        const used = prefix[end] - prefix[start];
        if (used > capacity + 0.001 && start < end - 1) break;
        const cost = prev[start] + used ** 2;
        if (cost < costs[end]) {
          costs[end] = cost;
          cut[c][end] = start;
        }
      }
    }
    prev = costs;
  }
  const stops = [count];
  for (let c = columns; c > 0; c--) stops.unshift(cut[c][stops[0]]);
  const pages: SheetPage[] = [];
  for (let i = 0; i < columns;) {
    const next =
      i + (i + 1 < columns && columns - i > total - pages.length ? 2 : 1);
    pages.push({ start: stops[i], split: stops[i + 1], end: stops[next] });
    i = next;
  }
  return { pages, minimum, oversized };
}
