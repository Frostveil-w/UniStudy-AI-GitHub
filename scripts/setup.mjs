// 启动前只使用 Node 内置模块。锁文件、运行环境或源码变化都会使旧标记失效。
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export const installed = "node_modules/.unistudy-ready";
export const built = ".next/.unistudy-ready";
export const assets = [
  "cmaps",
  "standard_fonts",
  "wasm",
  "LICENSE",
  "build/pdf.worker.min.mjs",
];

export function signature(root = ".", source = false) {
  const hash = createHash("sha256").update(
    [process.platform, process.arch, process.versions.modules].join("/"),
  );
  const paths = [
    "package.json",
    "package-lock.json",
    "scripts/assets.mjs",
    "scripts/setup.mjs",
  ];
  if (source) {
    paths.push("next.config.mjs", "postcss.config.mjs", "tsconfig.json");
    for (const dir of ["app", "components", "lib"]) {
      for (const file of readdirSync(join(root, dir), {
        recursive: true,
      }).sort()) {
        if (/\.(?:tsx?|jsx?|mjs|css|json|svg|ico)$/.test(file))
          paths.push(join(dir, file));
      }
    }
  }
  for (const file of paths)
    hash.update(file).update(readFileSync(join(root, file)));
  return hash.digest("hex");
}

export function matches(path, expected) {
  try {
    return readFileSync(path, "utf8") === expected;
  } catch {
    return false;
  }
}

// npm 把各平台二进制包标为可选项，某一项下载失败时仍可能以 0 退出。
export function nativeFiles(platform = process.platform, arch = process.arch) {
  if (platform !== "win32") return [];
  const tag = "win32-" + arch + "-msvc";
  return [
    "@next/swc-" + tag + "/next-swc." + tag + ".node",
    "@tailwindcss/oxide-" + tag + "/tailwindcss-oxide." + tag + ".node",
    "@napi-rs/canvas-" + tag + "/skia." + tag + ".node",
    "lightningcss-" + tag + "/lightningcss." + tag + ".node",
  ];
}

export function populated(path) {
  const stat = statSync(path, { throwIfNoEntry: false });
  return stat && (stat.isDirectory() || stat.size > 0);
}

// npm ci 会清空 node_modules。即使中断时 next 已解压，也不能据此推断整棵依赖树可用。
export function ready(root = ".") {
  if (!matches(join(root, installed), signature(root))) return false;
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const files = [
    ...nativeFiles(),
    "next/dist/bin/next",
    "typescript/bin/tsc",
    "pdfjs-dist/legacy/build/pdf.mjs",
    ...assets.map((name) => "pdfjs-dist/" + name),
    ...Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).map(
      (name) => name + "/package.json",
    ),
  ];
  return (
    files.every((file) => populated(join(root, "node_modules", file))) &&
    !existsSync(
      join(
        root,
        "node_modules/micromark-extension-math/node_modules/katex/package.json",
      ),
    )
  );
}
