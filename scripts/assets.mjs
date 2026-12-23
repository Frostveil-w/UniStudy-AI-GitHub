// Worker、字体和解析器保持同一版本。只有全部资源复制完成，才写入安装标记。
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { assets, installed, signature } from "./setup.mjs";
mkdirSync("public/pdfjs", { recursive: true });
for (const name of assets)
  cpSync("node_modules/pdfjs-dist/" + name, "public/pdfjs/" + name, {
    recursive: true,
  });
writeFileSync(installed, signature());
