import type { Box } from "./selection-crop";

// 个别扫描书把横排 OCR 行写成极扁的字串，再将整页旋转 90°。
// 正常旋转页、竖排文字以及已有独立旋转的字串沿用 PDF.js 的布局。
export function distortedRow(
  rotation: number,
  text: string,
  scale: number,
  box: Box,
) {
  return (
    (rotation === 90 || rotation === 270) &&
    scale > 0 &&
    scale < 0.06 &&
    text.trim().length >= 2 &&
    box.height > 0 &&
    box.width >= 1.5 * box.height
  );
}

// 仅在当前行附近寻找纸面墨迹，排除零星噪点；图表、空白等不可靠区域不做推断。
export function inkBox(
  image: { width: number; height: number; data: ArrayLike<number> },
  row: Box,
): Box | undefined {
  const { width, height, data } = image;
  const h = row.height;
  const x0 = Math.max(0, Math.floor(row.left - row.width * 0.1));
  const x1 = Math.min(width, Math.ceil(row.left + row.width * 1.1));
  const y0 = Math.max(0, Math.floor(row.top - h * 0.45));
  const y1 = Math.min(height, Math.ceil(row.top + h * 1.85));
  const dark = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return data[i + 3] > 128 && data[i] + data[i + 1] + data[i + 2] < 540;
  };
  let top = y1,
    bottom = y0;
  for (let y = y0; y < y1; y++) {
    let count = 0;
    for (let x = x0; x < x1; x++) if (dark(x, y)) count++;
    if (count < Math.max(2, row.width * 0.025)) continue;
    top = Math.min(top, y);
    bottom = y + 1;
  }
  if (bottom - top < h * 0.45 || bottom - top > h * 1.8) return;
  // 页边的装订噪点可能连续占几像素，只采纳半个字宽内有足够笔画的列。
  const columns = new Uint32Array(x1 - x0 + 1);
  for (let x = x0; x < x1; x++) {
    let count = 0;
    for (let y = top; y < bottom; y++) if (dark(x, y)) count++;
    columns[x - x0 + 1] = columns[x - x0] + count;
  }
  const radius = Math.ceil(h * 0.35);
  // 只忽略隔着大段空白的窄点簇，标点或公式分开的正文仍按一整行处理。
  let left = x1,
    right = x0,
    start = x0,
    previous = -Infinity;
  function includeGroup() {
    if (previous + 1 - start < h * 0.6) return;
    left = Math.min(left, start);
    right = previous + 1;
  }
  for (let x = x0; x < x1; x++) {
    const i = x - x0;
    if (columns[i + 1] === columns[i]) continue;
    const ink =
      columns[Math.min(x1 - x0, i + radius + 1)] -
      columns[Math.max(0, i - radius)];
    if (ink < Math.max(4, h * h * 0.048)) continue;
    if (x - previous > 1.4 * h) {
      includeGroup();
      start = x;
    }
    previous = x;
  }
  includeGroup();
  if (right - left < row.width * 0.65 || right - left > row.width * 1.15)
    return;
  return { left, top, width: right - left, height: bottom - top };
}

// 方向矫正只在划词期间生效。使用原来的文本节点，保留浏览器的选字、复制和跨行行为。
export function alignSelectionText(area: HTMLElement) {
  const original = new WeakMap<HTMLElement, string>();
  function align(layer: HTMLElement) {
    const rotation = Number(layer.dataset.mainRotation);
    const canvas = layer.parentElement?.querySelector("canvas");
    if (
      !canvas?.width ||
      canvas.style.visibility === "hidden" ||
      !layer.querySelector(".endOfContent")
    )
      return;
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    const spans = Array.from(
      layer.querySelectorAll<HTMLElement>('span[role="presentation"]'),
    );
    const rows = [];
    for (const el of spans) {
      if (original.has(el) || el.style.getPropertyValue("--rotate")) continue;
      const scale = Number(el.style.getPropertyValue("--scale-x"));
      if (!scale || scale >= 0.06) continue;
      const box = el.getBoundingClientRect();
      const text = el.textContent || "";
      if (distortedRow(rotation, text, scale, box))
        rows.push({ el, text, box });
    }
    if (!rows.length) return;
    // 每页仅读一次缩小的画布，不更改 PDF、截图或发送任何图像。
    const sample = document.createElement("canvas");
    const ratio = Math.min(1, 1400 / bounds.width);
    sample.width = Math.round(bounds.width * ratio);
    sample.height = Math.round(bounds.height * ratio);
    const ctx = sample.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(canvas, 0, 0, sample.width, sample.height);
    const image = ctx.getImageData(0, 0, sample.width, sample.height);
    const sx = sample.width / bounds.width,
      sy = sample.height / bounds.height;
    for (const { el, box, text } of rows) {
      const row = {
        left: (box.left - bounds.left) * sx,
        top: (box.top - bounds.top) * sy,
        width: box.width * sx,
        height: box.height * sy,
      };
      const ink = inkBox(image, row) ?? row;
      const x = ink.left / sx,
        y = ink.top / sy;
      const size = ink.height / sy;
      ctx.font = size + "px sans-serif";
      const width = ctx.measureText(text).width;
      if (!width) continue;
      original.set(el, el.style.cssText);
      // 将纸面左上角反算到旋转前的局部坐标，再抵消父层旋转。
      el.style.left = (rotation === 90 ? y : bounds.height - y) + "px";
      el.style.top = (rotation === 90 ? bounds.width - x : x) + "px";
      el.style.fontSize = size + "px";
      el.style.transform =
        "rotate(" + -rotation + "deg) scaleX(" + ink.width / sx / width + ")";
    }
    for (const el of spans) {
      if (el.textContent?.trim() || original.has(el)) continue;
      original.set(el, el.style.cssText);
      el.style.display = "none";
    }
  }
  function update() {
    area
      .querySelectorAll<HTMLElement>(
        '.textLayer[data-main-rotation="90"], .textLayer[data-main-rotation="270"]',
      )
      .forEach(align);
  }
  // 虚拟翻页和缩放会重建文字层，画布和文字层可能按不同顺序就绪。
  const observer = new MutationObserver((changes) => {
    if (
      changes.some(
        (c) => c.type === "childList" || c.target instanceof HTMLCanvasElement,
      )
    )
      update();
  });
  observer.observe(area, {
    childList: true,
    subtree: true,
    attributeFilter: ["style"],
  });
  update();
  return () => {
    observer.disconnect();
    area.querySelectorAll<HTMLElement>(".textLayer span").forEach((el) => {
      const style = original.get(el);
      if (style !== undefined) el.style.cssText = style;
    });
  };
}
