// 本地教材与公开教材共享容量，题图、考纲各自使用独立限制。
export const pdfMB = 200;
export const pdfBytes = pdfMB * 1024 ** 2;
export const pdfPages = 2000;

// 独立复习资料与教材提纲共享选择器；二进制大小和模型正文预算分别限制。
export const materialMB = 100,
  materialTotalMB = 300,
  materialCount = 12;
export const materialBytes = materialMB * 1024 ** 2;
export const materialChars = 1200000;
export function materialError(
  files: Pick<File, "name" | "size">[],
  outline = false,
) {
  if (files.length > materialCount)
    return "每次最多选择 " + materialCount + " 份文件";
  let total = 0;
  for (const f of files) {
    if (
      !(outline ? /\.(pdf|pptx|md|txt|docx)$/i : /\.(pdf|pptx)$/i).test(f.name)
    )
      return (
        f.name +
        " 格式不支持，请选择 " +
        (outline ? "PDF、PPTX、TXT、MD 或 DOCX" : "PDF 或 PPTX")
      );
    if (!f.size) return f.name + " 是空文件";
    if (f.size > materialBytes)
      return f.name + " 超过单份 " + materialMB + " MB 上限";
    total += f.size;
  }
  if (total > materialTotalMB * 1024 ** 2)
    return "文件合计不能超过 " + materialTotalMB + " MB";
  return "";
}
