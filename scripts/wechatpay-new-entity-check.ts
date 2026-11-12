/**
 * 新主体微信支付接入自检 —— 商户号 1004333961 / 北京喵学科技有限公司
 *
 * 用途：在商户平台申请完 API 证书后，**在把私钥写进生产环境之前**先把三件事验掉：
 *   1. 私钥与证书是不是一对（签一段字，用证书里的公钥验回来）
 *   2. 证书序列号 / APIv3 密钥 / 微信支付公钥 ID 是否合规
 *   3. 拿这套凭据去打真实的微信支付接口，确认 mchid + 证书 + appid 是通的
 *
 * 为什么要有第 3 步：签名错误在本地看不出来。私钥贴错一个字符、序列号多了个
 * 换行、appid 没绑到商户号，表现都是「用户点了支付，二维码转不出来」，而且是
 * 在生产上、在有人要付钱的那一刻才发现。第 3 步用 GET 查一个不存在的订单，
 * 期望 404 ORDER_NOT_EXIST —— 能拿到 404 就说明签名与鉴权全通了，且没有资
 * 金副作用。
 *
 * 用法：
 *   npx tsx scripts/wechatpay-new-entity-check.ts \
 *     --key ./apiclient_key.pem --cert ./apiclient_cert.pem \
 *     --apiv3 <32位APIv3密钥> --pubkey ./pub_key.pem \
 *     --pubkey-id PUB_KEY_ID_011104333961... --appid wxXXXXXXXX --live
 *
 *   # 验通了再写进生产 env（会先备份，只改 WECHAT_PAY_* 这几行）
 *   ... 同上 ... --write-env /home/admin/typenow.env
 *
 * 注意：--create-order 会真的在商户号里建一笔 1 分钱的 Native 订单（不会扣钱，
 * 订单 2 小时后自动过期），只在需要确认 appid 绑定 / Native 产品已开通时用。
 */
import { X509Certificate, createSign, createVerify, createPublicKey, randomUUID } from "node:crypto"
import { readFileSync, writeFileSync, copyFileSync } from "node:fs"

const WECHAT_PAY_HOST = "https://api.mch.weixin.qq.com"
const PUBLIC_KEY_ID_PREFIX = "PUB_KEY_ID_"

const argv = process.argv.slice(2)
function arg(name: string, fallback = ""): string {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : fallback
}
function has(name: string): boolean {
  return argv.includes(`--${name}`)
}

const MCH_ID = arg("mch-id", "1004333961")
const APP_ID = arg("appid")
const NOTIFY_URL = arg("notify-url", "https://miaoxueshe.cn/api/payment/notify")
const SERIAL_OVERRIDE = arg("serial")
const PUBLIC_KEY_ID = arg("pubkey-id")
const API_V3_KEY = arg("apiv3")
const WRITE_ENV = arg("write-env")

const problems: string[] = []
const warnings: string[] = []

function ok(label: string, detail = "") {
  console.log(`  ✅ ${label}${detail ? ` — ${detail}` : ""}`)
}
function bad(label: string, detail: string) {
  console.log(`  ❌ ${label} — ${detail}`)
  problems.push(`${label}: ${detail}`)
}
function warn(label: string, detail: string) {
  console.log(`  ⚠️  ${label} — ${detail}`)
  warnings.push(`${label}: ${detail}`)
}

function readPem(path: string, what: string): string {
  if (!path) throw new Error(`缺少 --${what}`)
  return readFileSync(path, "utf8")
}

async function main() {
  console.log(`\n微信支付新主体自检 — mchid ${MCH_ID}\n${"─".repeat(56)}`)

  // ── 1. 证书与私钥 ──────────────────────────────────────────────
  console.log("\n[1/4] 证书与私钥")
  const keyPem = readPem(arg("key"), "key")
  const certPem = readPem(arg("cert"), "cert")

  let cert: X509Certificate
  try {
    cert = new X509Certificate(certPem)
  } catch (err) {
    throw new Error(`apiclient_cert.pem 解析失败：${err instanceof Error ? err.message : err}`)
  }

  if (!/BEGIN (RSA |EC )?PRIVATE KEY-----/.test(keyPem)) {
    throw new Error("apiclient_key.pem 里没有 PRIVATE KEY 块（应是 -----BEGIN PRIVATE KEY----- 或 -----BEGIN RSA PRIVATE KEY-----）")
  }

  // 签一段字，用证书里的公钥验回来 —— 这是「私钥配的是这张证书」的唯一硬证据
  const probe = `typenow-wechatpay-check-${Date.now()}`
  const sig = createSign("RSA-SHA256").update(probe).sign(keyPem, "base64")
  const paired = createVerify("RSA-SHA256").update(probe).verify(cert.publicKey, sig, "base64")
  if (paired) ok("私钥与证书配对")
  else bad("私钥与证书配对", "这份私钥签出来的字，用证书里的公钥验不过 —— 两个文件不是同一次生成的")

  const serial = cert.serialNumber.toUpperCase()
  if (SERIAL_OVERRIDE && SERIAL_OVERRIDE.toUpperCase() !== serial) {
    bad("证书序列号", `--serial 传的是 ${SERIAL_OVERRIDE}，证书里实际是 ${serial}`)
  } else {
    ok("证书序列号", serial)
  }

  const now = Date.now()
  const from = Date.parse(cert.validFrom)
  const to = Date.parse(cert.validTo)
  if (Number.isFinite(to) && to < now) bad("证书有效期", `已过期（${cert.validTo}）`)
  else if (Number.isFinite(from) && from > now + 86_400_000) bad("证书有效期", `尚未生效（${cert.validFrom}）`)
  else ok("证书有效期", `${cert.validFrom} → ${cert.validTo}`)

  // Node 的 X509Certificate.subject 对不同编码（UTF8String / BMPString）返回的
  // 字符串不一致：有时是已经解好的 UTF-8，有时是 UTF-8 字节被当成 latin1。
  // 用「解完出现替换字符就退回原样」来兜住两种情况，避免把证书信息显示成乱码。
  const decoded = Buffer.from(cert.subject, "latin1").toString("utf8")
  const subject = (decoded.includes("\uFFFD") ? cert.subject : decoded).replace(/\n/g, ", ")
  ok("证书主体", subject)

  // ── 2. APIv3 密钥与微信支付公钥 ────────────────────────────────
  console.log("\n[2/4] APIv3 密钥与微信支付公钥")
  if (!API_V3_KEY) {
    warn("APIv3 密钥", "未传 --apiv3，跳过。它对了才解得开回调，写错只有第一笔真实回调才会暴露")
  } else if (Buffer.byteLength(API_V3_KEY, "utf8") !== 32) {
    bad("APIv3 密钥", `必须是 32 字节，当前 ${Buffer.byteLength(API_V3_KEY, "utf8")} 字节`)
  } else {
    // 内容本身无从离线校验（微信不提供接口），只能保证长度与字符集符合要求
    ok("APIv3 密钥长度", "32 字节")
  }

  const pubKeyPath = arg("pubkey")
  let pubKeyPem = ""
  if (!pubKeyPath) {
    warn("微信支付公钥", "未传 --pubkey。新商户是公钥模式，没有这把公钥就验不了回调与应答签名")
  } else {
    pubKeyPem = readPem(pubKeyPath, "pubkey")
    try {
      const k = createPublicKey(pubKeyPem)
      ok("微信支付公钥", `已解析（${k.asymmetricKeyType}，${k.asymmetricKeyDetails?.modulusLength ?? "?"} bit）`)
    } catch (err) {
      bad("微信支付公钥", err instanceof Error ? err.message : String(err))
    }
  }

  if (!PUBLIC_KEY_ID) {
    warn("公钥 ID", "未传 --pubkey-id。回执头 Wechatpay-Serial 带的是它，缺了就验签失败")
  } else if (!PUBLIC_KEY_ID.startsWith(PUBLIC_KEY_ID_PREFIX)) {
    bad("公钥 ID", `应以 ${PUBLIC_KEY_ID_PREFIX} 开头，当前 ${PUBLIC_KEY_ID}`)
  } else if (!/^PUB_KEY_ID_[0-9A-Za-z]{10,}$/.test(PUBLIC_KEY_ID)) {
    warn("公钥 ID", `${PUBLIC_KEY_ID} 形态不像微信支付公钥 ID，--live 时以回执头为准`)
  } else {
    ok("公钥 ID", PUBLIC_KEY_ID)
  }

  // ── 3. 变量清单 ────────────────────────────────────────────────
  const keyBase64 = Buffer.from(keyPem, "utf8").toString("base64")
  const envBlock: Record<string, string> = {
    WECHAT_PAY_MCH_ID: MCH_ID,
    WECHAT_PAY_SERIAL_NO: serial,
    WECHAT_PAY_PRIVATE_KEY: keyBase64,
    WECHAT_PAY_PLACEHOLDER: "false",
    WECHAT_PAY_NOTIFY_URL: NOTIFY_URL,
  }
  if (APP_ID) envBlock.WECHAT_PAY_APP_ID = APP_ID
  if (API_V3_KEY) envBlock.WECHAT_PAY_API_V3_KEY = API_V3_KEY
  if (PUBLIC_KEY_ID) envBlock.WECHAT_PAY_PUBLIC_KEY_ID = PUBLIC_KEY_ID
  if (pubKeyPath) envBlock.WECHAT_PAY_PUBLIC_KEY_PATH = arg("pubkey-remote", "/home/admin/keys/wechatpay_pub_key_1004333961.pem")

  console.log("\n[3/4] 将要写入的环境变量")
  for (const [k, v] of Object.entries(envBlock)) {
    const shown = k === "WECHAT_PAY_PRIVATE_KEY" ? `${v.slice(0, 16)}…(${v.length} 字符)` : v
    console.log(`  ${k}=${shown}`)
  }
  if (!APP_ID) warn("appid", "未传 --appid。商户号必须绑定一个同主体的 appid 才能下单")

  // ── 4. 真实接口探活 ────────────────────────────────────────────
  console.log("\n[4/4] 真实接口探活")
  if (!has("live")) {
    console.log("  跳过（加 --live 才打微信接口）")
  } else {
    await liveProbe(keyPem, serial, pubKeyPem)
  }

  // ── 5. 落盘 ────────────────────────────────────────────────────
  if (WRITE_ENV) {
    writeEnvFile(WRITE_ENV, envBlock)
  }

  console.log(`\n${"─".repeat(56)}`)
  if (problems.length === 0) {
    console.log(`结果：${warnings.length ? "可用，但有 " + warnings.length + " 条提醒" : "全部通过"}`)
  } else {
    console.log(`结果：${problems.length} 处必须修，先别往生产写`)
    for (const p of problems) console.log(`  · ${p}`)
    process.exitCode = 1
  }
}

function authHeader(method: string, urlPath: string, body: string, keyPem: string, serial: string) {
  const timestamp = Math.floor(Date.now() / 1000)
  const nonce = randomUUID().replace(/-/g, "").substring(0, 32)
  const message = `${method}\n${urlPath}\n${timestamp}\n${nonce}\n${body}\n`
  const signature = createSign("RSA-SHA256").update(message).sign(keyPem, "base64")
  return `WECHATPAY2-SHA256-RSA2048 mchid="${MCH_ID}",nonce_str="${nonce}",signature="${signature}",timestamp="${timestamp}",serial_no="${serial}"`
}

async function liveProbe(keyPem: string, serial: string, pubKeyPem: string) {
  // 查一个不存在的订单：404 ORDER_NOT_EXIST = 签名与商户号都对，且零资金副作用
  const outTradeNo = `TNCHK${Date.now()}`
  const urlPath = `/v3/pay/transactions/out-trade-no/${outTradeNo}?mchid=${MCH_ID}`
  let res: Response
  try {
    res = await fetch(`${WECHAT_PAY_HOST}${urlPath}`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: authHeader("GET", urlPath, "", keyPem, serial),
      },
    })
  } catch (err) {
    bad("接口连通性", `请求没发出去：${err instanceof Error ? err.message : String(err)}`)
    return
  }
  const body = await res.text()

  // 公钥验签：微信用它登记的私钥签回执，我们能用手里的 pub_key.pem 验通，
  // 才证明这把公钥确实登记在这个商户号下（光看文件名/目录看不出来）。
  const hSerial = res.headers.get("wechatpay-serial")
  const hSig = res.headers.get("wechatpay-signature")
  const hTs = res.headers.get("wechatpay-timestamp")
  const hNonce = res.headers.get("wechatpay-nonce")
  if (hSig && pubKeyPem) {
    const verified = createVerify("RSA-SHA256")
      .update(`${hTs}\n${hNonce}\n${body}\n`)
      .verify(pubKeyPem, hSig, "base64")
    if (verified) ok("公钥验签", `回执验签通过（Wechatpay-Serial=${hSerial}）`)
    else bad("公钥验签", "回执验签失败 —— 这把 pub_key.pem 不属于该商户号")
    if (PUBLIC_KEY_ID && hSerial && hSerial !== PUBLIC_KEY_ID) {
      bad("公钥 ID", `回执头是 ${hSerial}，与传入的 ${PUBLIC_KEY_ID} 不一致`)
    } else if (PUBLIC_KEY_ID) {
      ok("公钥 ID", `${hSerial} 与传入一致`)
    }
  } else if (pubKeyPem) {
    warn("公钥验签", "该响应未带签名头，无法验证公钥（部分错误响应不签名）")
  }
  const code = (() => {
    try {
      return (JSON.parse(body) as { code?: string }).code ?? ""
    } catch {
      return ""
    }
  })()

  if (res.status === 404 && code === "ORDER_NOT_EXIST") {
    ok("签名与商户号", "404 ORDER_NOT_EXIST —— 鉴权通过（这正是期望值）")
  } else if (res.status === 401) {
    bad("签名与商户号", `401 ${code} ${body.slice(0, 200)} —— 多是序列号/私钥不匹配`)
  } else if (res.status === 403) {
    bad("接口权限", `403 ${code} ${body.slice(0, 200)} —— 商户号未开通该产品，或 appid 未绑定`)
  } else {
    bad("接口响应", `${res.status} ${body.slice(0, 300)}`)
  }

  if (has("create-order")) {
    // 真要确认「能下单」就建一笔 1 分钱的 Native 订单：能拿到 code_url 才说明
    // mchid + appid 的绑定关系与 Native 产品开通状态都成立。不会扣钱。
    const orderPath = "/v3/pay/transactions/native"
    const payload = {
      appid: APP_ID,
      mchid: MCH_ID,
      description: "接入自检-1分钱-勿付",
      out_trade_no: `TYPENOW-SMOKE-${Date.now()}`,
      notify_url: NOTIFY_URL,
      amount: { total: 1, currency: "CNY" },
    }
    const body = JSON.stringify(payload)
    const res2 = await fetch(`${WECHAT_PAY_HOST}${orderPath}`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: authHeader("POST", orderPath, body, keyPem, serial),
      },
      body,
    })
    const text2 = await res2.text()
    if (res2.ok && text2.includes("code_url")) {
      const url = (JSON.parse(text2) as { code_url: string }).code_url
      ok("Native 下单", `成功，code_url=${url}`)
      console.log("     说明 mchid + appid 绑定正常、Native 产品已开通")
    } else {
      bad("Native 下单", `${res2.status} ${text2.slice(0, 300)}`)
      if (text2.includes("APPID_MCHID_NOT_MATCH")) {
        console.log("     → appid 与商户号不是同一主体 / 未关联，去「产品中心 → AppID 账号管理」绑定")
      }
      if (text2.includes("NO_AUTH")) {
        console.log("     → 商户号没开通「Native 支付」，去「产品中心」申请")
      }
    }
  }
}

function writeEnvFile(path: string, kv: Record<string, string>) {
  const backup = `${path}.bak.${Date.now()}`
  copyFileSync(path, backup)
  const lines = readFileSync(path, "utf8").split("\n")
  const seen = new Set<string>()
  const out = lines.map((line) => {
    const m = /^([A-Z0-9_]+)=/.exec(line)
    if (m && kv[m[1]] !== undefined) {
      seen.add(m[1])
      return `${m[1]}=${kv[m[1]]}`
    }
    return line
  })
  const missing = Object.entries(kv).filter(([k]) => !seen.has(k))
  if (missing.length) {
    out.push("", "# ── 微信支付 · 新主体 北京喵学科技有限公司 / 1004333961 ──")
    for (const [k, v] of missing) out.push(`${k}=${v}`)
  }
  writeFileSync(path, out.join("\n"))
  console.log(`\n已写入 ${path}`)
  console.log(`备份：${backup}`)
  console.log("生效：pm2 restart typenow && pm2 logs typenow --lines 30")
  console.log(`回滚：cp ${backup} ${path} && pm2 restart typenow`)
}

main().catch((err) => {
  console.error(`\n失败：${err instanceof Error ? err.message : String(err)}`)
  process.exitCode = 1
})
