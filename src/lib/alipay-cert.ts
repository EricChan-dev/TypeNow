/**
 * 支付宝「公钥证书模式」所需的两个证书序列号。
 *
 * 背景（2026-11 线上事故）：应用在开放平台配的是**公钥证书模式**，而网关请求
 * 只做了 RSA2 签名、没带 `app_cert_sn`/`alipay_root_cert_sn`，支付宝一律回
 * `isv.missing-app-cert-sn 缺少应用公钥证书序列号` —— 表现为「转账单一直显示
 * 出款中，钱没到账」。签名字段对不对看不出来，只有带上这两个 SN 才能过。
 *
 * 算法与官方 Java SDK `AlipaySignature.getCertSN/getRootCertSN` 一致：
 *   SN = lowercase(hex(SHA1(issuerDN + serialNumber十进制)))
 * 其中 `issuerDN` 是 Java 的 `getIssuerDN().getName()` 格式
 * （`CN=...,OU=...,O=...,C=CN`，逗号+空格分隔），与 Node 的
 * `X509Certificate.issuer`（`C=CN\nO=...\nCN=...`）**顺序相反**，这里做了转换。
 *
 * 两个来源，按优先级：
 *   1. 直接给值：`ALIPAY_APP_CERT_SN` / `ALIPAY_ROOT_CERT_SN`（推荐，最不容易错）
 *   2. 给证书文件：`ALIPAY_APP_CERT_PEM` / `ALIPAY_ROOT_CERT_PEM`（也可用
 *      `ALIPAY_APP_CERT_FILE` / `ALIPAY_ROOT_CERT_FILE` 指路径），运行时现算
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
 * Java `getIssuerDN().getName()` 风格的 DN。
 *
 * Node 给的是 RFC2253 且用 `\n` 分隔（`C=CN\nO=Ant Financial\nCN=...`），
 * Java（Sun provider）给的是反序、`, ` 分隔（`CN=..., O=Ant Financial, C=CN`）。
 * 顺序错了 SHA1 就完全不同，所以这里显式反转。
 */
export function javaStyleIssuer(cert: X509Certificate): string {
  return cert.issuer
    .split("\n")
    .map((part) => part.trim())
    .filter(Boolean)
    .reverse()
    .join(", ")
}

/** 单张证书的 SN。`serialNumber` 是 16 进制字符串，要转十进制再参与摘要。 */
export function certSnFromCertificate(cert: X509Certificate): string {
  const serial = BigInt(`0x${cert.serialNumber}`).toString()
  return sha1Hex(`${javaStyleIssuer(cert)}${serial}`)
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
 * 支付宝根证书 SN：根证书文件里可能有多张（RSA2 新旧两套 + 中间证书），
 * 官方做法是只取「签发者名字里带 Alipay」的那些，用 `_` 连起来。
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
    const issuer = javaStyleIssuer(cert)
    if (!/Alipay|支付宝|Ant Financial/i.test(issuer)) continue
    sns.push(certSnFromCertificate(cert))
  }
  return sns.length ? sns.join("_") : null
}

function sha1Hex(input: string): string {
  return createHash("sha1").update(input, "utf8").digest("hex")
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
