import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import { Failure } from "./http";
// 浏览器持有随机密钥，磁盘只保存经认证加密的配置。文件名由单向摘要生成。
const dir = () => path.resolve(".data/profiles");
const file = (token: string) =>
  path.join(dir(), createHash("sha256").update(token).digest("hex") + ".bin");
export const durable = (id: string) => /^[a-f\d]{64}$/.test(id);
export const newToken = () => randomBytes(32).toString("hex");
export function readProfile<T>(id: string): T | undefined {
  if (!durable(id)) return;
  try {
    const bytes = readFileSync(file(id));
    const decipher = createDecipheriv(
      "aes-256-gcm",
      Buffer.from(id, "hex"),
      bytes.subarray(0, 12),
    );
    decipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([
        decipher.update(bytes.subarray(28)),
        decipher.final(),
      ]).toString("utf8"),
    );
  } catch {
    return;
  }
}
export function storeProfile(id: string, data: object) {
  const dest = file(id),
    temp = dest + "." + crypto.randomUUID() + ".tmp";
  try {
    mkdirSync(dir(), { recursive: true, mode: 0o700 });
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", Buffer.from(id, "hex"), iv);
    const encrypted = Buffer.concat([
      cipher.update(JSON.stringify(data), "utf8"),
      cipher.final(),
    ]);
    writeFileSync(temp, Buffer.concat([iv, cipher.getAuthTag(), encrypted]), {
      flag: "wx",
      mode: 0o600,
    });
    renameSync(temp, dest);
  } catch {
    try {
      rmSync(temp, { force: true });
    } catch {}
    throw new Failure("无法保存长期设置，请检查 .data 目录写入权限", 500);
  }
}
export function clearProfile(id: string) {
  try {
    rmSync(file(id), { force: true });
  } catch {
    throw new Failure("无法移除本机保存的设置", 500);
  }
}
