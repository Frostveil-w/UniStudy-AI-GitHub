// Worker 与字体和解析器保持同一版本，离线阅读无需访问 CDN。
import { cpSync, mkdirSync } from "node:fs";
mkdirSync("public/pdfjs", { recursive: true });
for (const name of [
  "cmaps",
  "standard_fonts",
  "wasm",
  "LICENSE",
  "build/pdf.worker.min.mjs",
])
  cpSync("node_modules/pdfjs-dist/" + name, "public/pdfjs/" + name, {
    recursive: true,
  });
