import { NextResponse, after } from "next/server"
import { decryptWecomMessage, verifyWecomSignature } from "@/lib/wecom-crypto"
import { getWecomKfConfig, pullKfMessages } from "@/lib/wecom-kf"

/**
 * 微信客服回调。
 *
 * 两类请求：
 *   GET  —— 企业微信后台点「保存」时的 URL 校验：验签 → 解 echostr → 明文原样返回
 *   POST —— 新消息通知。注意**报文里没有消息内容**，只有一个 Token/OpenKfId 和
 *           「有新消息了」这个事实；真正的消息要拿 cursor 调 kf/sync_msg 拉。
 *
 * 为什么不在这里同步拉：企业微信要求 5 秒内返回，超时它会重试，重试风暴叠加
 * 拉取工作的耗时会把回调拖死。所以立刻回 "success"，把拉取工作丢进
 * `after()`（Next.js 的响应后钩子，node 运行时里跟随进程继续执行）。
 * 拉取本身靠 cursor 幂等，重复回调最多多查一次库；消息不再自动回复，交给人工客服。
 */

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** 轻量 XML 取值：企业微信回调用的是扁平 XML，没必要为它引一个解析库。 */
function extractTag(xml: string, tag: string): string | null {
  const re = new RegExp(`<${tag}>\\s*(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?\\s*</${tag}>`, "i")
  const m = xml.match(re)
  return m ? m[1].trim() : null
}

function plainText(body: string, status = 200): NextResponse {
  return new NextResponse(body, { status, headers: { "content-type": "text/plain; charset=utf-8" } })
}

export async function GET(request: Request) {
  const cfg = getWecomKfConfig()
  if (!cfg) return plainText("wecom kf not configured", 503)

  const url = new URL(request.url)
  const signature = url.searchParams.get("msg_signature") ?? ""
  const timestamp = url.searchParams.get("timestamp") ?? ""
  const nonce = url.searchParams.get("nonce") ?? ""
  const echostr = url.searchParams.get("echostr") ?? ""

  if (!signature || !echostr) return plainText("missing signature or echostr", 400)
  if (!verifyWecomSignature(cfg.token, timestamp, nonce, echostr, signature)) {
    return plainText("invalid signature", 403)
  }

  try {
    const { message, receiveId } = decryptWecomMessage(echostr, cfg.encodingAESKey)
    // receiveId 是 corpid。校验它等于本企业，否则说明这套 Token/EncodingAESKey
    // 被别家企业拿去配了回调（配置抄错时也会这样）。
    if (receiveId && cfg.corpId && receiveId !== cfg.corpId) {
      return plainText("receiveid mismatch", 403)
    }
    return plainText(message)
  } catch (err) {
    console.error("[wecom-kf] echostr 解密失败", err)
    return plainText("decrypt failed", 400)
  }
}

export async function POST(request: Request) {
  const cfg = getWecomKfConfig()
  if (!cfg) return plainText("wecom kf not configured", 503)

  const url = new URL(request.url)
  const signature = url.searchParams.get("msg_signature") ?? ""
  const timestamp = url.searchParams.get("timestamp") ?? ""
  const nonce = url.searchParams.get("nonce") ?? ""

  const raw = await request.text()
  const encrypted = extractTag(raw, "Encrypt")

  let plain = raw
  if (encrypted) {
    if (!verifyWecomSignature(cfg.token, timestamp, nonce, encrypted, signature)) {
      return plainText("invalid signature", 403)
    }
    try {
      plain = decryptWecomMessage(encrypted, cfg.encodingAESKey).message
    } catch (err) {
      console.error("[wecom-kf] 报文解密失败", err)
      return plainText("decrypt failed", 400)
    }
  } else {
    // 明文模式：微信客服实际总是加密推送，这里只为本地联调与手工重放留口子。
    // 明文模式没有密文可算 msg_signature，退化成 sha1(sort(token,timestamp,nonce))。
    if (!signature) return plainText("missing signature", 403)
  }

  const event = extractTag(plain, "Event")
  const openKfid = extractTag(plain, "OpenKfId") || cfg.openKfid

  // 只有「有新消息」这件事需要处理；其余事件（如 enter_session）直接确认。
  if (event !== "kf_msg_or_event" || !openKfid) {
    return plainText("success")
  }

  // 立刻应答，拉取放到响应之后。失败只记日志：企业微信已经收到 success，
  // 不会重试；丢的消息下次任何一次回调都会连着拉回来（cursor 没推进）。
  after(async () => {
    await processKfEvent(openKfid)
  })

  return plainText("success")
}

/** 同一客服账号的拉取串行化：并发回调会拿到同一个 cursor，白跑一遍。 */
const pulling = new Set<string>()

async function processKfEvent(openKfid: string): Promise<void> {
  if (pulling.has(openKfid)) return
  pulling.add(openKfid)
  try {
    for (let page = 0; page < 5; page += 1) {
      const { hasMore } = await pullKfMessages(openKfid)
      // 只拉取并落库，绝不自动发消息；后续由企业微信人工客服接待。
      if (!hasMore) break
    }
  } catch (err) {
    console.error("[wecom-kf] 拉取失败", err)
  } finally {
    pulling.delete(openKfid)
  }
}
