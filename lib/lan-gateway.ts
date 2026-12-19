import http, { type IncomingMessage, type ServerResponse } from "node:http";
import https from "node:https";
import { networkInterfaces } from "node:os";
import {
  randomBytes,
  scrypt,
  timingSafeEqual,
  X509Certificate,
} from "node:crypto";
import ipaddr from "ipaddr.js";
import QRCode from "qrcode";
import { certificate } from "./lan-certificate";
import { newRoom, peers, setRoom, trimRoom, type Room } from "./lan-state";
import { cookieName } from "./session";
import { Failure } from "./http";
import type { LinkInfo } from "./lan-types";

// 只绑定用户选中的私网接口。优先展示无线网卡，虚拟网卡靠后。
export function interfaces() {
  const rank = (s: string) =>
    /wlan|wi-fi|无线/i.test(s)
      ? 0
      : /virtual|vethernet|wsl|vmware|本地连接\*/i.test(s)
        ? 2
        : 1;
  return Object.entries(networkInterfaces())
    .flatMap(([name, items]) =>
      (items || []).flatMap((i) =>
        i.family === "IPv4" &&
        !i.internal &&
        i.cidr &&
        ipaddr.parse(i.address).range() === "private"
          ? [{ name, ip: i.address, cidr: i.cidr }]
          : [],
      ),
    )
    .sort((a, b) => rank(a.name) - rank(b.name));
}
function derive(pass: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      pass,
      salt,
      32,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (e, k) => (e ? reject(e) : resolve(k)),
    ),
  );
}
function login(error: string) {
  return (
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#6746e7"><title>连接电脑 · UniStudy AI</title><style>*{box-sizing:border-box}body{margin:0;display:grid;place-items:center;min-height:100dvh;background:#f5f5fb;color:#222339;font:15px/1.7 system-ui}main{width:min(92vw,400px);padding:32px 24px;background:white;border-radius:24px;box-shadow:0 12px 64px #312b6910}b{color:#6746e7;font-size:21px}h1{margin:24px 0 4px;font-size:23px}p{color:#696d82;margin:0 0 18px}input,button{width:100%;font-size:16px;padding:13px;border-radius:12px;border:1px solid #d8d9e5;margin:6px 0}button{background:#6746e7;color:white;border:none;font-weight:600;margin-top:12px}small{color:#ad3818}</style><main><b>UniStudy AI</b><h1>连接学习工作台</h1><p>输入电脑端设置的局域网访问密码，继续阅读和拍照搜题。</p><form method="post" action="/phone-login"><label>访问密码<input type="password" required maxlength="128" name="password" autocomplete="current-password" placeholder="请输入访问密码"></label><small role="alert">' +
    error +
    "</small><button>连接电脑</button></form></main></html>"
  );
}
function listen(server: http.Server, port: number, ip: string) {
  return new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, ip, () => {
      server.off("error", reject);
      resolve((server.address() as { port: number }).port);
    });
  });
}
function close(server: http.Server) {
  server.close();
  server.closeAllConnections();
}
const sessionCookie = "__Host-uniPhone";
// 正向列出可访问路径。管理入口与凭据写入接口只在电脑回环端口可用。
function permitted(path: string, method: string) {
  // 手机登录验证之后才可管理共享错题，不开放其他接口的修改方法。
  if (path === "/api/mistakes")
    return ["GET", "POST", "PATCH", "DELETE"].includes(method);
  if (method === "POST")
    return /^\/api\/(?:sync|library|index|index-status|map-outline|materials(?:\/extract)?|cheat-sheet|explain-selection|solve-homework|match-book|search-pdf|download-pdf)$/.test(
      path,
    );
  if (method !== "GET" && method !== "HEAD") return false;
  return (
    [
      "/",
      "/api/settings",
      "/sw.js",
      "/offline.html",
      "/manifest.webmanifest",
      "/avatar.svg",
      "/cover.svg",
      "/icon.svg",
      "/calculus.pdf",
      "/outline.md",
      "/app-192.png",
      "/app-512.png",
    ].includes(path) ||
    /^\/api\/preview\/(?:sample|[a-f0-9-]{36})\/[1-9]\d{0,3}$/.test(path) ||
    /^\/(?:api\/library\/[a-f0-9-]{36}|downloads\/[a-f0-9-]{36}\.pdf)$/.test(
      path,
    ) ||
    /^\/(?:_next\/static|pdfjs)\/[a-zA-Z0-9_.%/-]+$/.test(path)
  );
}
// 按流转发 PDF 与图片，仅转发必要的请求头。桌面端会话只存在于本机回环请求内。
function forward(
  req: IncomingMessage,
  res: ServerResponse,
  port: number,
  r?: Room,
) {
  const headers: http.OutgoingHttpHeaders = {
    host: "127.0.0.1:" + port,
    "x-study-peer": "phone",
  };
  for (const key of [
    "content-type",
    "content-length",
    "range",
    "accept",
    "accept-encoding",
    "x-study-title",
    "x-study-device",
    "x-study-profile",
  ]) {
    const value = req.headers[key];
    if (typeof value === "string") headers[key] = value;
  }
  if (r?.profile) headers.cookie = cookieName + "=" + r.profile;
  const upstream = http.request(
    { hostname: "127.0.0.1", port, path: req.url, method: req.method, headers },
    (reply) => {
      for (const key of [
        "content-type",
        "content-length",
        "content-range",
        "accept-ranges",
        "content-encoding",
        "content-disposition",
        "content-security-policy",
        "service-worker-allowed",
      ]) {
        const value = reply.headers[key];
        if (value) res.setHeader(key, value);
      }
      res.statusCode = reply.statusCode ?? 502;
      reply.on("error", () => res.destroy());
      reply.pipe(res);
    },
  );
  res.on("close", () => {
    if (!res.writableEnded) upstream.destroy();
  });
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
  req.pipe(upstream);
}
export async function startGateway(
  target: { ip: string; cidr: string },
  port: number,
  password: string,
  profile?: string,
  ports = [3218, 3219],
) {
  const { ip, cidr } = target,
    network = ipaddr.IPv4.parseCIDR(cidr);
  const credentials = await certificate(ip);
  const ca = new X509Certificate(credentials.ca);
  const salt = randomBytes(16),
    hash = await derive(password, salt);
  const r = newRoom(profile);
  const tokens = new Map<string, number>(),
    attempts = new Map<string, number[]>();
  let active = true,
    inFlight = 0;
  function allowed(req: IncomingMessage, expected: number) {
    const peer = req.socket.remoteAddress;
    return (
      active &&
      peer &&
      ipaddr.IPv4.isValid(peer) &&
      ipaddr.IPv4.parse(peer).match(network) &&
      req.headers.host === ip + ":" + expected
    );
  }
  // 明文端口仅分发公开证书，任何其他路径均不提供内容。
  const certServer = http.createServer((req, res) => {
    if (
      !allowed(req, certPort) ||
      req.method !== "GET" ||
      req.url !== "/UniStudy.cer"
    ) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {
      "Content-Type": "application/x-x509-ca-cert",
      "Content-Disposition": 'attachment; filename="UniStudy.cer"',
      "Cache-Control": "no-store",
    });
    res.end(ca.raw);
  });
  function form(res: ServerResponse, status = 200, msg = "") {
    res
      .writeHead(status, {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
      })
      .end(login(msg));
  }
  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "same-origin");
    const path = (req.url || "").split("?")[0];
    const origin = req.headers.origin;
    if (
      !allowed(req, tlsPort) ||
      (origin && origin !== url) ||
      (["POST", "PATCH", "DELETE"].includes(req.method || "") &&
        origin !== url) ||
      path.includes("..") ||
      /%(?:2e|2f|5c|25)/i.test(path)
    ) {
      res.writeHead(403).end();
      return;
    }
    const peer = req.socket.remoteAddress!;
    const cookie =
      req.headers.cookie
        ?.split(/;\s*/)
        .find((c) => c.startsWith(sessionCookie + "="))
        ?.slice(sessionCookie.length + 1) || "";
    if (path === "/phone-login" && req.method === "POST") {
      const now = Date.now(),
        recent = (attempts.get(peer) || []).filter((n) => n > now - 60000);
      if (recent.length >= 5 || inFlight >= 3)
        return form(res, 429, "尝试过于频繁，请稍后再试。");
      if (
        !req.headers["content-type"]?.startsWith(
          "application/x-www-form-urlencoded",
        )
      ) {
        res.writeHead(415).end();
        return;
      }
      recent.push(now);
      attempts.set(peer, recent);
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 2048) {
          res.writeHead(413).end();
          return;
        }
      }
      const pass = new URLSearchParams(raw).get("password") || "";
      inFlight++;
      try {
        if (!timingSafeEqual(hash, await derive(pass, salt)))
          return form(res, 401, "密码不正确，请重新输入。");
      } finally {
        inFlight--;
      }
      attempts.delete(peer);
      const token = randomBytes(32).toString("hex");
      if (tokens.size >= 16) tokens.delete(tokens.keys().next().value!);
      tokens.set(token, Date.now() + 12 * 3600000);
      res
        .writeHead(303, {
          Location: "/",
          "Set-Cookie":
            sessionCookie +
            "=" +
            token +
            "; Secure; HttpOnly; Path=/; SameSite=Strict; Max-Age=43200",
        })
        .end();
      return;
    }
    if (path === "/phone-logout" && req.method === "POST") {
      tokens.delete(cookie);
      r.online.delete(cookie);
      res
        .writeHead(303, {
          Location: "/",
          "Set-Cookie":
            sessionCookie +
            "=; Secure; HttpOnly; Path=/; SameSite=Strict; Max-Age=0",
        })
        .end();
      return;
    }
    // 安装清单和图标的请求可能不携带 Cookie，只开放这些固定公共资源。
    if (
      (req.method === "GET" || req.method === "HEAD") &&
      [
        "/manifest.webmanifest",
        "/app-192.png",
        "/app-512.png",
        "/sw.js",
        "/icon.svg",
      ].includes(path)
    ) {
      return forward(req, res, port);
    }
    if (!tokens.has(cookie) || tokens.get(cookie)! <= Date.now()) {
      if (path === "/" && req.method === "GET") return form(res);
      res
        .writeHead(401, { "Content-Type": "application/json" })
        .end(JSON.stringify({ error: "请重新连接电脑" }));
      return;
    }
    if (!permitted(path, req.method || "GET")) {
      res.writeHead(403).end();
      return;
    }
    r.online.set(cookie, Date.now());
    forward(req, res, port, r);
  }
  const server = https.createServer(
    { key: credentials.key, cert: credentials.cert, minVersion: "TLSv1.2" },
    (req, res) => {
      handle(req, res).catch(() => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
    },
  );
  let certPort = 0,
    tlsPort = 0,
    url = "";
  const stop = () => {
    active = false;
    tokens.clear();
    r.online.clear();
    r.turns.length = 0;
    close(server);
    close(certServer);
  };
  try {
    certPort = await listen(certServer, ports[0], ip);
    tlsPort = await listen(server, ports[1], ip);
    url = "https://" + ip + ":" + tlsPort;
    const certificateUrl = "http://" + ip + ":" + certPort + "/UniStudy.cer";
    const opts = {
      width: 296,
      margin: 3,
      color: { dark: "#201e3e", light: "#ffffff" },
    };
    const details = {
      url,
      ip,
      certificateUrl,
      fingerprint: ca.fingerprint256,
      qr: await QRCode.toDataURL(url, opts),
      certificateQr: await QRCode.toDataURL(certificateUrl, opts),
    };
    const timer = setInterval(() => {
      peers(r);
      trimRoom(r);
      for (const [id, until] of tokens)
        if (until < Date.now()) tokens.delete(id);
      for (const [key, times] of attempts)
        if (times.at(-1)! < Date.now() - 60000) attempts.delete(key);
    }, 60000);
    timer.unref();
    return {
      r,
      details,
      stop: () => {
        clearInterval(timer);
        stop();
      },
    };
  } catch (e) {
    stop();
    throw e;
  }
}
const root = globalThis as typeof globalThis & {
  studyGateway?: Awaited<ReturnType<typeof startGateway>>;
  studyStarting?: boolean;
};
export function info(): LinkInfo {
  const g = root.studyGateway;
  return {
    addresses: interfaces().map(({ name, ip }) => ({ name, ip })),
    running: g ? { ...g.details, devices: peers(g.r) } : undefined,
  };
}
export async function enable(
  ip: string,
  port: number,
  password: string,
  profile?: string,
) {
  const target = interfaces().find((x) => x.ip === ip);
  if (!target) throw new Failure("请选择当前电脑正在使用的局域网地址。");
  if (root.studyStarting || root.studyGateway)
    throw new Failure("局域网已开启或正在启动。", 409);
  root.studyStarting = true;
  try {
    const g = await startGateway(target, port, password, profile);
    root.studyGateway = g;
    setRoom(g.r);
  } catch (e) {
    throw new Failure(
      (e as NodeJS.ErrnoException).code === "EADDRINUSE"
        ? "端口 3218 或 3219 已占用，请关闭其他局域网实例。"
        : "无法启动局域网，请检查网络权限与项目目录写入权限。",
      503,
    );
  } finally {
    root.studyStarting = false;
  }
}
export function disable() {
  root.studyGateway?.stop();
  root.studyGateway = undefined;
  setRoom(undefined);
}
