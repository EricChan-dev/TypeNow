/**
 * 有道短语音识别（asrapi）的请求组装与响应解析。
 *
 * ── 为什么用短语音而不是实时流 ──────────────────────────────────────────────
 *
 * 有道有两套 ASR：实时流（`stream_asropenapi`，WebSocket，逐字返回）和短语音
 * （`asrapi`，一次 POST，≤60s）。对话场景选后者，理由：
 *
 *   · 实时流要在**服务端**代理一条 WebSocket。Next 的 Route Handler 不暴露
 *     upgrade，得额外起一个 ws server（端口、进程管理、部署脚本全要跟着改）；
 *   · 我们要的只是一句话的文字（说完 → 发出去），不是边说边出字幕；
 *   · 短语音的签名与参数和 iseapi（跟读评测）几乎一致，能复用同一套心智。
 *
 * 代价是「说完到出字」多约 0.5–1.5 秒。语音对练的交互本来就是「说完自动发」，
 * 这点等待可以接受；等的时候界面显示「正在识别…」。
 *
 * ── 参数约束（来自官方文档，缺一条就 11001/11002/11003）───────────────────
 *
 *   · q 是音频的 base64，签名时 q 要按「前 10 + 长度 + 后 10」截断（>20 字符）；
 *   · format=wav、rate=16000、channel=1、type=1（仅 base64 上传）、signType=v2；
 *   · langType 用 `en`（短语音文档里 en 就是美式英语；`en-class` 是实时流那套）。
 *
 * 这里只放纯函数：路由负责取 session、限流、发请求，单测直接测这几个函数。
 */

import { createHash } from "crypto"

export const ASR_ENDPOINT = "https://openapi.youdao.com/asrapi"

/**
 * 签名用的 q 截断。
 *
 * 与 iseapi 同一个规则：q 超过 20 字符时只取前 10 + 长度 + 后 10。
 * **必须对 base64 原文算**，不能先 URL encode —— 文档专门强调过这一点，
 * 编码发生在签名之后（URLSearchParams 会替我们做）。
 */
export function truncateAudioInput(q: string): string {
  if (q.length <= 20) return q
  return q.substring(0, 10) + q.length + q.substring(q.length - 10)
}

export interface AsrParamsInput {
  appKey: string
  appSecret: string
  audio: string
  salt: string
  curtime: string
  /** 短语音的语言码。默认 `en`（美式英语）。 */
  langType?: string
}

/**
 * 组装 asrapi 的表单参数（已签名）。
 *
 * `salt` / `curtime` 由调用方传入而不是在这里生成：签名是纯函数才能单测，
 * 时间与随机数留在路由里（也方便日志里对比同一次请求的参数）。
 */
export function buildAsrParams(input: AsrParamsInput): URLSearchParams {
  const sign = createHash("sha256")
    .update(input.appKey + truncateAudioInput(input.audio) + input.salt + input.curtime + input.appSecret)
    .digest("hex")
  return new URLSearchParams({
    q: input.audio,
    langType: input.langType ?? "en",
    appKey: input.appKey,
    salt: input.salt,
    curtime: input.curtime,
    sign,
    signType: "v2",
    format: "wav",
    rate: "16000",
    channel: "1",
    type: "1",
    docType: "json",
  })
}

export interface AsrSuccess {
  ok: true
  text: string
}

export interface AsrFailure {
  ok: false
  /** HTTP 状态码：429 额度/频率、503 未配置或服务不可用、422 没听清。 */
  status: number
  /** 给客户端判断用的稳定 code（"empty" / "busy" / "unconfigured" / "server"）。 */
  code: string
  message: string
}

export type AsrOutcome = AsrSuccess | AsrFailure

/** 有道侧表示「请求太频繁 / 额度用尽」的错误码。 */
const RATE_LIMIT_CODES = new Set(["411", "1411", "2411", "3411", "4411", "9411", "10411", "11411"])
/** 应用没绑定识别服务 / appKey 失效 —— 属于我们这边的配置问题，不是用户的错。 */
const CONFIG_CODES = new Set(["108", "110", "112", "203", "205"])

/** 从有道响应里读 errorCode；缺失或不是字符串时返回 null（别猜成 "0"）。 */
export function asrErrorCode(data: unknown): string | null {
  if (!data || typeof data !== "object") return null
  const code = (data as { errorCode?: unknown }).errorCode
  if (typeof code === "string") return code
  if (typeof code === "number") return String(code)
  return null
}

/**
 * 解析 asrapi 响应。
 *
 * 三种结局必须分开，否则用户会看到同一句「识别失败」却对应完全不同的处置：
 *   · 成功但有文本 → 交给对话；
 *   · errorCode=4304 / result 为空 → **没听清**（用户该再说一次，不是重试按钮）；
 *   · 其余 → 服务侧问题（限流 / 配置 / 未知）。
 */
export function parseAsrResponse(data: unknown): AsrOutcome {
  const code = asrErrorCode(data)
  if (code === null) {
    return { ok: false, status: 502, code: "server", message: "语音识别服务返回异常，试试打字" }
  }

  if (code === "0") {
    const text = asrText(data)
    if (!text) {
      return { ok: false, status: 422, code: "empty", message: "没听清，再说一次" }
    }
    return { ok: true, text }
  }

  // 4304「识别结果为空」：与「成功但 result 空」是同一件事
  if (code === "4304") {
    return { ok: false, status: 422, code: "empty", message: "没听清，再说一次" }
  }
  if (RATE_LIMIT_CODES.has(code)) {
    return { ok: false, status: 429, code: "busy", message: "识别请求太频繁，稍等一下再说" }
  }
  if (CONFIG_CODES.has(code)) {
    return {
      ok: false,
      status: 503,
      code: "unconfigured",
      message: "语音识别服务还没配置好，先用下面的输入框说吧",
    }
  }
  // 4001–4007 / 11001–11007：格式、采样率、声道、时长被拒。客户端是我们自己录的
  // 16k 单声道 WAV，出现这些说明录音链路坏了 —— 记为服务端问题并留日志。
  return { ok: false, status: 502, code: "server", message: "语音识别出错了，试试打字" }
}

/** 把 result 归一化成一段文本（兼容数组 / 字符串 / 缺字段）。 */
function asrText(data: unknown): string {
  const result = (data as { result?: unknown }).result
  if (typeof result === "string") return result.trim()
  if (Array.isArray(result)) {
    return result
      .map((item) => {
        if (typeof item === "string") return item
        // 少数返回会把文本包在对象里（历史接口形态），能读就读，读不出就算了
        if (item && typeof item === "object") {
          const inner = (item as { text?: unknown; sentence?: unknown }).text ?? (item as { sentence?: unknown }).sentence
          return typeof inner === "string" ? inner : ""
        }
        return ""
      })
      .join(" ")
      .replace(/\s+/g, " ")
      .trim()
  }
  return ""
}
