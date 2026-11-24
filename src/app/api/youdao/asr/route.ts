import { NextResponse } from "next/server"
import { randomUUID } from "crypto"
import { getSession } from "@/lib/auth/session"
import { checkRateLimit, getClientIP } from "@/lib/rate-limit"
import { ASR_ENDPOINT, asrErrorCode, buildAsrParams, parseAsrResponse } from "@/lib/youdao-asr"

/**
 * 有道短语音识别代理（AI 口语对话的「说一句」）。
 *
 * ── 为什么必须走服务端 ──────────────────────────────────────────────────────
 *
 * appSecret 不能进浏览器。浏览器只负责录音 → 16k 单声道 WAV → base64，
 * 签名与调用都在这里。与 /api/youdao/evaluate 是两条独立的计费路径：
 * 评测按句算分，识别只出文字，错误码与额度也不共用。
 *
 * ── 额度 ────────────────────────────────────────────────────────────────────
 *
 * 有道按调用计费。对话里每说一句就是一次调用，正常一小时说不了几十句，
 * 但脚本可以。两道闸：
 *   · 每用户 240 次/小时 —— 正常对话碰不到，被刷时先在这里挡住；
 *   · 每 IP 600 次/小时 —— 学校/公司 NAT 下几十人共用一个出口，给得宽一些。
 * 这两个数不出现在任何用户可见文案里，不是产品额度。
 */

/** 15 秒 16k/16bit 单声道 ≈ 480KB，base64 后约 643KB；1.4MB 是异常请求体的闸门。 */
const MAX_AUDIO_BASE64 = 1_400_000
const MAX_ASR_PER_USER_HOUR = 240
const MAX_ASR_PER_IP_HOUR = 600
/** 有道侧超时。识别是同步接口，超过这个时间让用户重说比一直转圈好。 */
const YOUDAO_TIMEOUT_MS = 20_000

const UNCONFIGURED_CODE = "unconfigured"

export async function POST(request: Request) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ error: "未登录" }, { status: 401 })
  }

  let body: { audio?: unknown; lang?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 })
  }

  const audio = typeof body.audio === "string" ? body.audio : ""
  if (!audio) {
    return NextResponse.json({ error: "audio 不能为空" }, { status: 400 })
  }
  if (audio.length > MAX_AUDIO_BASE64) {
    return NextResponse.json({ error: "audio 数据过大" }, { status: 413 })
  }
  // 目前只有英语。留一个入口给英式（en-GBR），其余一律按美式处理 ——
  // 短语音语言码与实时流不同（en 就是美式），不要照抄 stream_asropenapi 的 en-class。
  const langType = body.lang === "en-GBR" ? "en-GBR" : "en"

  const appKey = process.env.YOUDAO_APP_KEY
  const appSecret = process.env.YOUDAO_APP_SECRET
  if (!appKey || !appSecret) {
    return NextResponse.json(
      { error: "语音识别服务尚未配置", code: UNCONFIGURED_CODE },
      { status: 503 },
    )
  }

  const userLimit = checkRateLimit("youdao-asr-user-hour", session.userId, MAX_ASR_PER_USER_HOUR, 3600_000)
  if (!userLimit.allowed) {
    return NextResponse.json(
      { error: `语音识别次数已达上限，请${userLimit.retryAfter ?? 60}秒后再试`, code: "busy" },
      { status: 429 },
    )
  }
  const ipLimit = checkRateLimit("youdao-asr-ip-hour", getClientIP(request), MAX_ASR_PER_IP_HOUR, 3600_000)
  if (!ipLimit.allowed) {
    return NextResponse.json(
      { error: `语音识别请求太频繁，请${ipLimit.retryAfter ?? 60}秒后再试`, code: "busy" },
      { status: 429 },
    )
  }

  const salt = randomUUID()
  const curtime = Math.floor(Date.now() / 1000).toString()
  const params = buildAsrParams({ appKey, appSecret, audio, salt, curtime, langType })

  let payload: unknown
  try {
    const res = await fetch(ASR_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
      signal: AbortSignal.timeout(YOUDAO_TIMEOUT_MS),
    })
    // 有道异常时可能返回网关 HTML：先取文本再解析，避免 res.json() 抛错后
    // 只剩一句没有信息量的「识别失败」。
    const raw = await res.text()
    try {
      payload = JSON.parse(raw)
    } catch {
      console.error("[youdao/asr] 响应不是 JSON:", res.status, raw.slice(0, 300))
      return NextResponse.json({ error: "语音识别服务返回异常" }, { status: 502 })
    }
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "TimeoutError"
    console.error("[youdao/asr] 调用失败:", timedOut ? "超时" : err)
    return NextResponse.json(
      { error: timedOut ? "语音识别超时，请再说一次" : "语音识别服务不可达" },
      { status: timedOut ? 504 : 502 },
    )
  }

  const errorCode = asrErrorCode(payload)
  const outcome = parseAsrResponse(payload)
  if (!outcome.ok) {
    // 4304/空结果不算故障，别刷日志；其余要留痕，方便区分「我们传错参数」和「有道抖动」。
    if (outcome.code !== "empty" && errorCode !== "0") {
      console.error("[youdao/asr] 有道返回错误:", errorCode, JSON.stringify(payload).slice(0, 300))
    }
    return NextResponse.json({ error: outcome.message, code: outcome.code }, { status: outcome.status })
  }

  return NextResponse.json({ text: outcome.text })
}
