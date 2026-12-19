// 坐标统一为视口 CSS 像素。手机预览采用 object-fit: contain，图片顶部居中。
export type Box = { left: number; top: number; width: number; height: number };
type Point = { x: number; y: number };
export function fitPreview(rect: Box, width: number, height: number): Box {
  const scale = Math.min(rect.width / width, rect.height / height);
  return {
    left: rect.left + (rect.width - width * scale) / 2,
    top: rect.top,
    width: width * scale,
    height: height * scale,
  };
}

// 反向拖动和越界拖动都截在当前页内。
export function clipSelection(bounds: Box, a: Point, b: Point): Box {
  const x = (p: Point) =>
    Math.min(bounds.left + bounds.width, Math.max(bounds.left, p.x));
  const y = (p: Point) =>
    Math.min(bounds.top + bounds.height, Math.max(bounds.top, p.y));
  return {
    left: Math.min(x(a), x(b)),
    top: Math.min(y(a), y(b)),
    width: Math.abs(x(a) - x(b)),
    height: Math.abs(y(a) - y(b)),
  };
}

// PDF 经过缩放或在高分屏上绘制时，实际像素与页面 CSS 像素可能不同。
export function pixelSelection(
  bounds: Box,
  rect: Box,
  width: number,
  height: number,
): Box {
  const sx = width / bounds.width,
    sy = height / bounds.height;
  const left = Math.max(0, Math.floor((rect.left - bounds.left) * sx));
  const top = Math.max(0, Math.floor((rect.top - bounds.top) * sy));
  return {
    left,
    top,
    width:
      Math.min(width, Math.ceil((rect.left + rect.width - bounds.left) * sx)) -
      left,
    height:
      Math.min(height, Math.ceil((rect.top + rect.height - bounds.top) * sy)) -
      top,
  };
}
