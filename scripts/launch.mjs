// Windows 双击入口。分阶段执行，保留 npm 和 Next 的原始报错。
import { spawn } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import {
  assets,
  built,
  installed,
  matches,
  populated,
  ready,
  signature,
} from "./setup.mjs";

function run(command, args, stage) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const child = spawn(command, args, { stdio: "inherit" });
    const timer = setInterval(() => {
      console.log(
        stage + "，已等待 " + Math.floor((Date.now() - start) / 1000) + " 秒。",
      );
    }, 10000);
    child.once("error", reject);
    child.once("close", (code) => {
      clearInterval(timer);
      if (code === 0) resolve();
      else
        reject(new Error(stage + "未完成，请检查上方错误并重新运行启动脚本。"));
    });
  });
}

try {
  console.log("[1/4] 正在检查依赖与 PDF 阅读资源…");
  const install = !ready();
  if (install) {
    console.log(
      "[2/4] 正在安装或修复依赖。首次下载可能需要几分钟，请保持网络连接。",
    );
    rmSync(installed, { force: true });
    // 命令固定，不拼接路径和用户输入。由 npm 执行项目的 postinstall。
    for (let attempt = 0; attempt < 2; attempt++) {
      await run(
        "cmd.exe",
        [
          "/d",
          "/c",
          "npm.cmd ci --include=dev --include=optional --prefer-offline --fetch-timeout=900000 --no-fund --no-audit",
        ],
        "安装依赖",
      );
      if (ready()) break;
      if (attempt)
        throw new Error(
          "缺少构建或 PDF 组件，请检查网络和 npm 脚本设置后重新运行。",
        );
      console.log("部分依赖缺失，将复用已下载的缓存重试一次…");
    }
  } else {
    console.log("[2/4] 依赖已就绪。");
  }
  if (assets.some((name) => !populated("public/pdfjs/" + name))) {
    await run(process.execPath, ["scripts/assets.mjs"], "恢复 PDF 阅读资源");
  }

  const version = signature(".", true);
  if (install || !existsSync(".next/BUILD_ID") || !matches(built, version)) {
    console.log("[3/4] 正在构建学习工作台…");
    rmSync(built, { force: true });
    await run(
      process.execPath,
      ["node_modules/next/dist/bin/next", "build", "--webpack"],
      "构建工作台",
    );
    writeFileSync(built, version);
  } else {
    console.log("[3/4] 工作台已构建。");
  }
  console.log("[4/4] 正在启动本机服务…");
  await import("./start.mjs");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
