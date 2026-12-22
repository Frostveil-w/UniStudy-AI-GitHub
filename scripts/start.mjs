// 桌面入口只探测本机回环地址，不连接、不关闭已占用端口的服务。
import { createServer } from "node:net";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const host = "127.0.0.1";
async function available(port) {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", (error) => {
      if (error.code === "EADDRINUSE" || error.code === "EACCES")
        resolve(false);
      else reject(error);
    });
    probe.listen({ port, host, exclusive: true }, () =>
      probe.close(() => resolve(true)),
    );
  });
}

async function main() {
  const preferred = 3217;
  let port = preferred;
  while (port <= 3227 && !(await available(port))) port++;
  if (port > 3227) {
    console.error(
      "本机 3217 至 3227 端口都被占用或无法使用。请关闭多余的启动窗口，或运行 npm start -- -p 3417 指定其他可用端口。",
    );
    return 1;
  }
  if (port !== preferred)
    console.log(
      "默认端口 3217 已被占用或无法使用，已自动切换到 " +
        port +
        "。如已启动过应用，请核对要使用的窗口。",
    );
  const cli = createRequire(import.meta.url).resolve("next/dist/bin/next");
  console.log(
    "请在浏览器打开 http://" +
      host +
      ":" +
      port +
      " ，使用期间请保持此窗口开启。",
  );
  const result = spawnSync(
    process.execPath,
    [cli, "start", "-H", host, "-p", String(port)],
    { stdio: "inherit" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0)
    console.error("工作台启动失败或已中断，请检查上方提示后重新运行。");
  return result.status ?? 1;
}
try {
  process.exitCode = await main();
} catch (error) {
  console.error("工作台无法启动，请检查本机网络与依赖安装。", error.message);
  process.exitCode = 1;
}
