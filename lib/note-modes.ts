// 浏览器和服务端使用同一套档位。百分比指删减比例，篇幅以实际输出为准。
export const modes = [
  { id: "quick", name: "极简速记", min: 80, max: 90, hint: "冲刺记忆" },
  { id: "focus", name: "精华复习", min: 60, max: 75, hint: "考前复习" },
  { id: "detail", name: "详细整理", min: 30, max: 50, hint: "系统学习" },
] as const;
export type Mode = (typeof modes)[number]["id"];
export type NoteSection = { heading: string; items: string[]; sources: string };
export type Version = { sections: NoteSection[]; chars: number };
export type Notes = {
  versions: Record<Mode, Version>;
  inputChars: number;
  list: string;
};

// 屏幕、下载和打印共享同一份投影。隐藏来源时连文件名也不带出。
export function noteMarkdown(notes: Notes, mode: Mode, sources: boolean) {
  const sections = notes.versions[mode].sections.map((section) => {
    const lines = section.items.map((item) => "- " + item).join("\n");
    const refs = sources && section.sources ? "\n\n> " + section.sources : "";
    return "## " + section.heading + "\n\n" + lines + refs;
  });
  return [
    "# 复习资料",
    ...sections,
    ...(sources ? ["## 材料清单\n\n" + notes.list] : []),
  ].join("\n\n");
}
