// 章节或书名可提示复习范围。具体考点仍需在当前教材正文逐项核实。
export function mechanicsAndHeat(book: {
  title: string;
  sections: { name: string }[];
}) {
  const labels = [book.title, ...book.sections.map((s) => s.name)].join(" ");
  return (
    /(?<!热|动)力学|质点运动|牛顿运动|刚体转动|角动量/.test(labels) &&
    /热学|热力学|气体动理论/.test(labels)
  );
}
export function bookTopics(sections: { name: string }[]) {
  const topics = sections
    .filter((s) =>
      /^(第[零一二三四五六七八九十百\d]+章|chapter\s+\d+)/i.test(s.name),
    )
    .map((s) =>
      s.name
        .replace(
          /^(第[零一二三四五六七八九十百\d]+章|chapter\s+\d+)[：:\s.、-]*/i,
          "",
        )
        .trim(),
    )
    .filter((s) => s.length >= 2 && s.length <= 80);
  return [...new Set(topics)].slice(0, 24);
}
