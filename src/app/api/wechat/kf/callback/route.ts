/**
 * 微信客服回调。
 *
 * 企业微信在这条 URL 上要求两件事：
 *   · GET  —— 配置回调时的一次性校验，把加密的 echostr 解出来原样返回；
 *   · POST —— 客服会话事件（Event=kf_msg_or_event），只带一个 Token，
 *             真正的消息要去 sync_msg 拉。
 *
 * 为什么 POST 先回 "success"、再异步处理：企业微信等 5 秒就重推，
 * 而「拉消息 + 调一次大模型 + 发消息」经常超过 5 秒。同步做完的结果是
 * 微信连推 3 次、用户收到 3 条一样的回答（去重能兜住，但白烧三次 token）。
 *
 * 幂等靠 cursor（lib/kf-state）而不是 msgid：重推拿到的还是同一段 cursor，
 * 不会重复消费；msgid 集合只是并发的第二道闸。
 */

import { NextRequest, NextResponse } from "next/server"
import { decryptWeChatMessage, verifyWeChatSignature } from "@/lib/wechat-crypto"
import { getKfConfig } from "@/lib/wechat-kf"
import { processKfEvents } from "@/lib/kf-process"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** 从 JSON `{"Encrypt":"..."}` 或 XML `<Encrypt><![CDATA[...]]></Encrypt>` 里取密文。 */
export function extractEncrypt(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw) as { Encrypt?: unknown; encrypt?: unknown }
    const v = parsed.Encrypt ?? parsed.encrypt
    if (typeof v === "string" && v) return v
  } catch {
    // 不是 JSON，继续按 XML 找
  }
  const m = raw.match(/<Encrypt>\s*(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?\s*<\/Encrypt>/)
  return m?.[1]?.trim() || null
}

function logBadRequest(message: string, detail?: unknown) {
  console.error(`[wechat-kf] ${message}`, detail ?? "")
}

export async function GET(request: NextRequest) {
  const config = getKfConfig()
  if (!config) {
    return NextResponse.json({ error: "微信客服未配置" }, { status: 500 })
  }

  const { searchParams } = new URL(request.url)
  const signature = searchParams.get("msg_signature") ?? ""
  const timestamp = searchParams.get("timestamp") ?? ""
  const nonce = searchParams.get("nonce") ?? ""
  const echostr = searchParams.get("echostr") ?? ""

  if (!signature || !timestamp || !nonce || !echostr) {
    return NextResponse.json({ error: "缺少校验参数" }, { status: 400 })
  }

  if (!verifyWeChatSignature(config.token, timestamp, nonce, echostr, signature)) {
    return NextResponse.json({ error: "签名不匹配" }, { status: 403 })
  }

  try {
    const { content } = decryptWeChatMessage(echostr, config.encodingAESKey)
    return new NextResponse(content, { status: 200, headers: { "Content-Type": "text/plain" } })
  } catch (e) {
    logBadRequest("echostr 解密失败", e)
    return NextResponse.json({ error: "解密失败" }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const config = getKfConfig()
  if (!config) {
    return NextResponse.json({ error: "微信客服未配置" }, { status: 500 })
  }

  const { searchParams } = new URL(request.url)
  const signature = searchParams.get("msg_signature") ?? ""
  const timestamp = searchParams.get("timestamp") ?? ""
  const nonce = searchParams.get("nonce") ?? ""

  const raw = await request.text()
  const encrypt = extractEncrypt(raw)
  if (!encrypt) {
    logBadRequest("回调体里没有 Encrypt", raw.slice(0, 200))
    return new NextResponse("success") // 回 success 避免微信无限重推
  }

  if (!verifyWeChatSignature(config.token, timestamp, nonce, encrypt, signature)) {
    return NextResponse.json({ error: "签名不匹配" }, { status: 403 })
  }

  let event: { Event?: string; Token?: string; OpenKfId?: string } = {}
  try {
    const { content } = decryptWeChatMessage(encrypt, config.encodingAESKey)
    event = JSON.parse(content)
  } catch (e) {
    logBadRequest("回调体解密/解析失败", e)
    return new NextResponse("success")
  }

  if (event.Event === "kf_msg_or_event") {
    // 故意不 await：先让微信拿到 200，避免它 5 秒后重推
    void processKfEvents()
      .then((r) => {
        if (r.replied || r.failed) {
          console.log(`[wechat-kf] 本轮 replied=${r.replied} skipped=${r.skipped} failed=${r.failed}`)
        }
      })
      .catch((e) => console.error("[wechat-kf] 处理失败:", e))
  }

  return new NextResponse("success")
}
