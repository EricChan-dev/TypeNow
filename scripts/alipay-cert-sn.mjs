#!/usr/bin/env node
/**
 * 从支付宝证书文件算 `app_cert_sn` / `alipay_root_cert_sn`（公钥证书模式必需）。
 *
 * 用法（在服务器上跑，证书文件放一起即可）：
 *   node scripts/alipay-cert-sn.mjs ./certs/appCertPublicKey.crt ./certs/alipayRootCert.crt
 *
 * 输出直接粘进 .env.production：
 *   ALIPAY_APP_CERT_SN=...
 *   ALIPAY_ROOT_CERT_SN=...
 *
 * 算法与官方 Java SDK `AlipaySignature.getCertSN / getRootCertSN` 一致：
 *   SN = hex(SHA1(javaStyleIssuer + 十进制 serial))
 * 其中 javaStyleIssuer 是 Java `getIssuerDN().getName()` 的
 * 「CN=..., O=..., C=CN」顺序（Node 的 issuer 顺序相反，必须反转）。
 */
import { createHash, X509Certificate } from "node:crypto"
import { readFileSync } from "node:fs"

function splitCerts(text) {
  return (text.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ?? []).map((s) => s.trim())
}

function javaStyleIssuer(cert) {
  return cert.issuer
    .split("\n")
    .map((p) => p.trim())
    .filter(Boolean)
    .reverse()
    .join(", ")
}

function certSn(cert) {
  const serial = BigInt(`0x${cert.serialNumber}`).toString()
  return createHash("sha1").update(javaStyleIssuer(cert) + serial, "utf8").digest("hex")
}

const [appPath, rootPath] = process.argv.slice(2)
if (!appPath || !rootPath) {
  console.error("用法: node scripts/alipay-cert-sn.mjs <appCertPublicKey.crt> <alipayRootCert.crt>")
  process.exit(1)
}

const appCerts = splitCerts(readFileSync(appPath, "utf8"))
if (!appCerts.length) {
  console.error(`✗ ${appPath} 里没有证书（是不是下载成了公钥而不是 .crt？）`)
  process.exit(1)
}
const appSn = certSn(new X509Certificate(appCerts[0]))
console.log(`应用证书张数: ${appCerts.length}`)
console.log(`ALIPAY_APP_CERT_SN=${appSn}`)

const rootCerts = splitCerts(readFileSync(rootPath, "utf8"))
const rootSns = []
for (const block of rootCerts) {
  const cert = new X509Certificate(block)
  const issuer = javaStyleIssuer(cert)
  if (!/Alipay|支付宝|Ant Financial/i.test(issuer)) continue
  rootSns.push(certSn(cert))
}
console.log(`根证书张数: ${rootCerts.length}（其中支付宝签发 ${rootSns.length} 张）`)
if (!rootSns.length) {
  console.error("✗ 根证书里没找到支付宝签发的证书，检查是不是下错了文件")
  process.exit(1)
}
console.log(`ALIPAY_ROOT_CERT_SN=${rootSns.join("_")}`)
