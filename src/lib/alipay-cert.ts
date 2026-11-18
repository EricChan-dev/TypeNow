/**
 * 支付宝「公钥证书模式」所需的两个证书序列号。
 *
 * 背景（2026-11 线上事故）：应用在开放平台配的是**公钥证书模式**，而网关请求
 * 只做了 RSA2 签名、没带 `app_cert_sn`/`alipay_root_cert_sn`，支付宝一律回
 * `isv.missing-app-cert-sn 缺少应用公钥证书序列号` —— 表现为「转账单一直显示
 * 出款中，钱没到账」。签名字段对不对看不出来，只有带上这两个 SN 才能过。
 *
 * 算法以官方 Node SDK `alipay-sdk`（`src/antcertutil.ts`）为准：
 *
 *   principalName = issuer 各段**反转**后用 `,`（无空格）连接，例如
 *                   `CN=Ant Financial Certification Authority R1,OU=…,O=Ant Financial,C=CN`
 *   序列号        = 证书 serialNumber 的**十进制**表示
 *   SN            = lowercase(hex(MD5(principalName + 序列号)))
 *
 * 两个易踩的坑（都踩过）：
 *   1. 摘要用的是 **MD5**，不是 SHA-1 —— 用 SHA-1 算出来的 SN 网关一律回
 *      `isv.invalid-alipay-root-cert-sn`，而网关**先校验根证书 SN**，
 *      所以连应用证书的错都看不到。
 *   2. 根证书文件里有 4 张（国密 SM2、Ant Financial R1(sha256RSA)、
 *      Ant Financial E1(ECDSA)、iTrusChina G3(sha1RSA)），只取**签名算法为
 *      RSA**（OID 1.2.840.113549.1.1.*）的那几张，按文件顺序用 `_` 连接。
 *      按「签发者名字里带 Alipay」筛选是错的（会漏掉 iTrusChina、误收 E1）。
 *
 * 两个来源，按优先级：
 *   1. 直接给值：`ALIPAY_APP_CERT_SN` / `ALIPAY_ROOT_CERT_SN`（推荐，最不容易错）
 *   2. 给证书内容：`ALIPAY_APP_CERT_PEM` / `ALIPAY_ROOT_CERT_PEM`，运行时现算
 *
 * 都没配就返回 null —— 公钥模式的应用不该带这两个参数，带上反而会报错。
 */

import { X509Certificate, createHash } from "crypto"

export interface AlipayCertSn {
  appCertSn: string
  rootCertSn: string
}

/** 从一段可能含多张证书的 PEM 里切出每一张。 */
export function splitPemCertificates(text: string): string[] {
  const matches = text.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g)
  return matches ? matches.map((m) => m.trim()) : []
}

/**
 * 参与摘要的 issuer 字符串。
 *
 * Node 的 `X509Certificate.issuer` 是最具体在前、`\n` 分隔
 * （`C=CN\nO=Ant Financial\nCN=…`），官方 SDK 用 DN 各段反转后以 `,` 连接
 * （`CN=…,O=Ant Financial,C=CN`）。顺序或空格错一个字符，MD5 就完全不同。
 */
export function issuerDnForSn(cert: X509Certificate): string {
  return cert.issuer
    .split("\n")
    .map((part) => part.trim())
    .filter(Boolean)
    .reverse()
    .join(",")
}

/** 单张证书的 SN。`serialNumber` 是 16 进制字符串，要转十进制再参与摘要。 */
export function certSnFromCertificate(cert: X509Certificate): string {
  const serial = BigInt(`0x${cert.serialNumber}`).toString()
  return md5Hex(`${issuerDnForSn(cert)}${serial}`)
}

/** 应用证书 SN：取第一张证书。 */
export function appCertSnFromPem(pem: string): string | null {
  const [first] = splitPemCertificates(pem)
  if (!first) return null
  try {
    return certSnFromCertificate(new X509Certificate(first))
  } catch {
    return null
  }
}

/**
 * 支付宝根证书 SN：只取签名算法为 RSA 的那些证书（OID 1.2.840.113549.1.1.*），
 * 按文件顺序用 `_` 连接；一张都没有则返回 null。
 */
export function rootCertSnFromPem(pem: string): string | null {
  const sns: string[] = []
  for (const block of splitPemCertificates(pem)) {
    let cert: X509Certificate
    try {
      cert = new X509Certificate(block)
    } catch {
      continue
    }
    const oid = certSignatureOid(cert)
    if (!oid || !oid.startsWith("1.2.840.113549.1.1")) continue
    sns.push(certSnFromCertificate(cert))
  }
  return sns.length ? sns.join("_") : null
}

/** 证书自身的签名算法 OID（如 `1.2.840.113549.1.1.11` = sha256WithRSA）。 */
export function certSignatureOid(cert: X509Certificate): string | null {
  try {
    const der = cert.raw
    const outer = derElement(der, 0)
    if (!outer) return null
    const tbs = derElement(der, outer.contentStart)
    if (!tbs) return null
    const sigAlg = derElement(der, tbs.next)
    if (!sigAlg) return null
    const oid = derElement(der, sigAlg.contentStart)
    if (!oid || oid.tag !== 0x06) return null
    return decodeOid(der.subarray(oid.contentStart, oid.next))
  } catch {
    return null
  }
}

interface DerElement {
  tag: number
  contentStart: number
  next: number
}

/** 极简 DER 读取：只够定位证书里的 signatureAlgorithm。 */
function derElement(buf: Buffer, offset: number): DerElement | null {
  if (offset + 2 > buf.length) return null
  const tag = buf[offset]
  let cursor = offset + 1
  let length = buf[cursor]
  cursor += 1
  if (length & 0x80) {
    const count = length & 0x7f
    if (count === 0 || cursor + count > buf.length) return null
    length = 0
    for (let i = 0; i < count; i += 1) length = length * 256 + buf[cursor + i]
    cursor += count
  }
  if (cursor + length > buf.length) return null
  return { tag, contentStart: cursor, next: cursor + length }
}

function decodeOid(bytes: Buffer): string {
  if (!bytes.length) return ""
  const parts: string[] = [String(Math.floor(bytes[0] / 40)), String(bytes[0] % 40)]
  let value = 0
  for (let i = 1; i < bytes.length; i += 1) {
    value = value * 128 + (bytes[i] & 0x7f)
    if (!(bytes[i] & 0x80)) {
      parts.push(String(value))
      value = 0
    }
  }
  return parts.join(".")
}

function md5Hex(input: string): string {
  return createHash("md5").update(input, "utf8").digest("hex")
}

function readCertSource(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  // 整段 PEM 直接给（环境变量里用 \n 转义）
  if (trimmed.includes("-----BEGIN CERTIFICATE-----")) return trimmed.replace(/\\n/g, "\n")
  return null
}

/**
 * 读取配置，返回要附加到网关请求上的两个 SN。
 * 未配置或算不出来时返回 null（公钥模式的应用走不到这里）。
 */
export function getAlipayCertSn(): AlipayCertSn | null {
  const rawApp = process.env.ALIPAY_APP_CERT_SN?.trim()
  const rawRoot = process.env.ALIPAY_ROOT_CERT_SN?.trim()
  if (rawApp && rawRoot) return { appCertSn: rawApp, rootCertSn: rawRoot }

  const appPem = readCertSource(process.env.ALIPAY_APP_CERT_PEM ?? "")
  const rootPem = readCertSource(process.env.ALIPAY_ROOT_CERT_PEM ?? "")

  const appCertSn = rawApp || (appPem ? appCertSnFromPem(appPem) : null)
  const rootCertSn = rawRoot || (rootPem ? rootCertSnFromPem(rootPem) : null)
  if (!appCertSn || !rootCertSn) return null
  return { appCertSn, rootCertSn }
}
