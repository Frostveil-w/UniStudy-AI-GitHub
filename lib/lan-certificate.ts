import forge from "node-forge";
import { generateKeyPairSync, randomBytes, X509Certificate } from "node:crypto";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";

// 每个局域网地址单独签发。仅落盘服务器私钥、叶证书和公开根证书，不保存根私钥。
function pair() {
  const keys = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { format: "pem", type: "spki" },
    privateKeyEncoding: { format: "pem", type: "pkcs8" },
  });
  return {
    pub: forge.pki.publicKeyFromPem(keys.publicKey),
    priv: forge.pki.privateKeyFromPem(keys.privateKey),
  };
}
function makeCert(name: string, pub: forge.pki.rsa.PublicKey, days: number) {
  const cert = forge.pki.createCertificate();
  cert.serialNumber = "01" + randomBytes(15).toString("hex");
  cert.validity.notBefore = new Date(Date.now() - 300000);
  cert.validity.notAfter = new Date(Date.now() + days * 86400000);
  cert.publicKey = pub;
  cert.setSubject([{ name: "commonName", value: name }]);
  return cert;
}
function issue(ip: string) {
  const ca = pair(),
    server = pair();
  const root = makeCert(
    "UniStudy Local " + ip + " " + randomBytes(3).toString("hex"),
    ca.pub,
    366,
  );
  root.setIssuer(root.subject.attributes);
  root.setExtensions([
    {
      name: "basicConstraints",
      critical: true,
      cA: true,
      pathLenConstraint: 0,
    },
    { name: "keyUsage", critical: true, keyCertSign: true, cRLSign: true },
    { name: "subjectKeyIdentifier" },
  ]);
  root.sign(ca.priv, forge.md.sha256.create());
  const cert = makeCert(ip, server.pub, 365);
  cert.setIssuer(root.subject.attributes);
  cert.setExtensions([
    { name: "basicConstraints", critical: true, cA: false },
    {
      name: "keyUsage",
      critical: true,
      digitalSignature: true,
      keyEncipherment: true,
    },
    { name: "extKeyUsage", serverAuth: true },
    { name: "subjectAltName", altNames: [{ type: 7, ip }] },
    { name: "subjectKeyIdentifier" },
    {
      name: "authorityKeyIdentifier",
      keyIdentifier: root.generateSubjectKeyIdentifier().getBytes(),
    },
  ]);
  cert.sign(ca.priv, forge.md.sha256.create());
  return {
    key: forge.pki.privateKeyToPem(server.priv),
    cert: forge.pki.certificateToPem(cert),
    ca: forge.pki.certificateToPem(root),
  };
}
export async function certificate(ip: string) {
  const file = path.resolve(".data/lan", ip + ".json");
  try {
    const stored = JSON.parse(await readFile(file, "utf8")) as ReturnType<
      typeof issue
    >;
    const cert = new X509Certificate(stored.cert);
    if (cert.checkIP(ip) && Date.parse(cert.validTo) > Date.now() + 86400000)
      return stored;
  } catch {
    /* 首次使用或证书到期时自动生成 */
  }
  const data = issue(ip);
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await writeFile(file + ".tmp", JSON.stringify(data), { mode: 0o600 });
  await rename(file + ".tmp", file);
  return data;
}
