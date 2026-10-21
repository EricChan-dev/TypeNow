/**
 * 有道 TTS 的客户端统一入口（2026-10 GET 改造）。
 *
 * ── 为什么优先 GET ─────────────────────────────────────────────────────────
 *
 * 同一句话会被反复朗读（进页自动读 + 用户点重读 + 连读模式），改造前每次
 * 都是一个 POST /api/youdao/tts：浏览器对 POST 响应一律不缓存，哪怕服务端
 * tts_cache 已命中，网络往返照样全跑一遍。
 *
 * GET 把合成变成可缓存的读取：响应带 `Cache-Control: public, max-age=86400`
 * （见 api/youdao/tts/route.ts），浏览器当天内对**同一句 + 同参数**的朗读
 * 直接走本地缓存，零请求零等待。代价是 URL 有长度软上限，所以文本超长时
 * 客户端静默回退 POST，调用方无感。
 *
 * ── 上限常量 ────────────────────────────────────────────────────────────────
 *
 * 与服务端 GET 的 GET_MAX_TEXT_CHARS（api/youdao/tts/route.ts）是同一个数：
 * 两处必须同步改 —— 客户端只对 ≤ 上限的文本发 GET，服务端只对 ≤ 上限的
 * 文本放行，谁先漂移都会把可缓存的请求变成 400。
 */

import { DEFAULT_YOUDAO_VOICE } from "@/lib/tts-defaults"
export const TTS_GET_MAX_TEXT_CHARS = 512

export interface TtsRequest {
  text: string
  voiceName?: string
  speed?: number
  volume?: number
}

async function postTts(params: TtsRequest): Promise<Blob> {
  const res = await fetch("/api/youdao/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: params.text,
      voiceName: params.voiceName || DEFAULT_YOUDAO_VOICE,
      speed: params.speed,
      volume: params.volume,
    }),
  })
  if (!res.ok) {
    const message = await res
      .json()
      .then((b) => b?.error)
      .catch(() => null)
    throw new Error(message ?? `HTTP ${res.status}`)
  }
  return res.blob()
}

/**
 * 请求一段合成的 mp3（Blob，可直接 createObjectURL 给 <audio>）。
 *
 * 短文本走可缓存的 GET（voice/spd/vol 一并进 query —— 参数不同的朗读
 * 本来就是不同的缓存键，带全参数才能让自定义音色/语速的用户也命中缓存）；
 * 超过 GET 上限的长文本静默回退 POST。失败抛 Error（消息为服务端的
 * error 字段，或 HTTP 状态码）。
 */
export async function fetchTtsAudio(params: TtsRequest): Promise<Blob> {
  if (params.text.length > TTS_GET_MAX_TEXT_CHARS) {
    return postTts(params)
  }

  const query = new URLSearchParams({ text: params.text })
  // 不传音色时用全站默认（有雅婷）。以前这里省略 voice，服务端回退成 youxiaomei，
  // 于是单词本等入口播放出来的声音与练习页不一致。
  query.set("voice", params.voiceName || DEFAULT_YOUDAO_VOICE)
  if (params.speed !== undefined) query.set("spd", String(params.speed))
  if (params.volume !== undefined) query.set("vol", String(params.volume))

  const res = await fetch(`/api/youdao/tts?${query.toString()}`)
  if (!res.ok) {
    const message = await res
      .json()
      .then((b) => b?.error)
      .catch(() => null)
    throw new Error(message ?? `HTTP ${res.status}`)
  }
  return res.blob()
}
