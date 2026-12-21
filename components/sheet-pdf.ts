// 将纸面和 KaTeX 原始 CSS 一并放进独立 SVG。逐个复制计算样式会把公式上下标和分数线的相对尺寸错误取整。
async function fontCSS(rule: CSSFontFaceRule, base: string) {
  const src = rule.style
    .getPropertyValue("src")
    .match(/url\(["']?([^()"']+\.woff2(?:\?[^()"']*)?)["']?\)/);
  if (!src) return "";
  const url = new URL(src[1], base);
  if (url.origin !== location.origin) throw Error("数学字体须来自本站");
  const res = await fetch(url);
  if (!res.ok) throw Error("数学字体读取失败");
  const bytes = new Uint8Array(await res.arrayBuffer());
  let raw = "";
  for (let i = 0; i < bytes.length; i += 4096)
    raw += String.fromCharCode(...bytes.subarray(i, i + 4096));
  return rule.cssText.replace(
    /src:\s*[^;]+;/,
    "src:url(data:font/woff2;base64," + btoa(raw) + ") format('woff2');",
  );
}

// 整份 PDF 只收集一次样式、嵌入一次字体资源。
async function sheetCSS() {
  const css: (string | Promise<string>)[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    if (sheet.href && new URL(sheet.href).origin !== location.origin) continue;
    for (const rule of Array.from(sheet.cssRules)) {
      if (rule instanceof CSSFontFaceRule) {
        if (rule.cssText.includes("KaTeX"))
          css.push(fontCSS(rule, sheet.href || location.href));
      } else if (
        rule instanceof CSSStyleRule &&
        /sheet-|study-paper|katex|markdown/.test(rule.selectorText)
      ) {
        css.push(rule.cssText);
      }
    }
  }
  // 独立文档不继承工作台布局，只带入纸面排版和公式所需的基础样式。
  return (
    "*{box-sizing:border-box;margin:0;padding:0;border:0 solid}svg{display:block}" +
    (await Promise.all(css)).join("\n")
  );
}

async function rasterize(paper: HTMLElement, css: string) {
  const width = paper.offsetWidth,
    height = paper.offsetHeight;
  const copy = paper.cloneNode(true) as HTMLElement;
  copy.querySelectorAll("button,.katex-mathml").forEach((el) => el.remove());
  const style = document.createElement("style");
  style.textContent = css;
  copy.prepend(style);
  copy.lang = "zh-CN";
  const xml = new XMLSerializer().serializeToString(copy);
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    width +
    '" height="' +
    height +
    '"><foreignObject width="100%" height="100%">' +
    xml +
    "</foreignObject></svg>";
  const image = new Image();
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = Math.round((width * 300) / 96);
  canvas.height = Math.round((height * 300) / 96);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}
// 依次写入每一张 A4，及时释放画布，避免长提纲同时占用多份 300 dpi 位图。
export async function buildSheetPdf(
  pages: Iterable<Uint8Array> | AsyncIterable<Uint8Array>,
  title: string,
) {
  const { PDFDocument, PageSizes } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  doc.setTitle(title + " · 考前速查表");
  doc.setCreator("UniStudy AI");
  for await (const png of pages) {
    const img = await doc.embedPng(png);
    const page = doc.addPage(PageSizes.A4);
    const scale = Math.min(
      page.getWidth() / img.width,
      page.getHeight() / img.height,
    );
    const width = img.width * scale,
      height = img.height * scale;
    page.drawImage(img, {
      x: (page.getWidth() - width) / 2,
      y: page.getHeight() - height,
      width,
      height,
    });
    await img.embed();
  }
  if (!doc.getPageCount()) throw Error("没有可导出的考点");
  return doc.save();
}

export async function downloadSheet(papers: HTMLElement[], title: string) {
  await document.fonts.ready;
  const css = await sheetCSS();
  async function* render() {
    for (const paper of papers) {
      if (!paper.offsetWidth) throw Error("预览已关闭");
      const canvas = await rasterize(paper, css);
      try {
        const blob = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(Error("导出失败"))),
            "image/png",
          ),
        );
        yield new Uint8Array(await blob.arrayBuffer());
      } finally {
        canvas.width = canvas.height = 0;
      }
    }
  }
  const bytes = await buildSheetPdf(render(), title);
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download =
    title.replace(/[\\/:*?"<>|]/g, "").slice(0, 50) + "-考前速查表.pdf";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
