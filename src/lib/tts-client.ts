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

  const res = await fetch(buildTtsGetUrl(params)!)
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
 * 拼 GET 朗读的 URL（与 fetchTtsAudio 的实际请求**逐字符一致**）。
 *
 * 抽出来是因为预热（prefetchTtsAudio）必须用与正式播放完全相同的 URL 才能
 * 命中同一条 HTTP 缓存 —— 两处各拼各的，参数顺序或默认值漂移一个字符，
 * 预热就白做。文本超长（走 POST、不可缓存）时返回 null，调用方据此跳过。
 *
 * 不传音色时用全站默认（有雅婷）。以前这里省略 voice，服务端回退成
 * youxiaomei，于是单词本等入口播放出来的声音与练习页不一致。
 */
export function buildTtsGetUrl(params: TtsRequest): string | null {
  if (params.text.length > TTS_GET_MAX_TEXT_CHARS) return null
  const query = new URLSearchParams({ text: params.text })
  query.set("voice", params.voiceName || DEFAULT_YOUDAO_VOICE)
  if (params.speed !== undefined) query.set("spd", String(params.speed))
  if (params.volume !== undefined) query.set("vol", String(params.volume))
  return `/api/youdao/tts?${query.toString()}`
}

/**
 * 预热的 URL 去重表：同一条 URL 只发一次，防止「进页/切句/重渲染」各触发
 * 一轮预热，把同一句的音频反复拉回来（服务端 tts_cache 命中是零成本，但
 * 网络往返不是）。成功后**留在表里**（缓存已热，再发纯属浪费）；失败移除，
 * 下次切到这句还能重试。
 */
const warmedUrls = new Set<string>()

/**
 * 提前把一段朗读的音频拉进浏览器 HTTP 缓存。
 *
 * ── 为什么值得做 ───────────────────────────────────────────────────────────
 *
 * 练习页进句即自动朗读：用户按下播放的瞬间才发起合成，快慢完全取决于
 * 那一次网络往返。服务端有 tts_cache（同文本第二次零成本），但**第一次**
 * 仍要跑一趟有道。把「下一句」的音频在用户还在练上一句时提前拉回来，
 * 等他翻到下一句，朗读是即时的。
 *
 * ── 为什么只对 GET 有效 ────────────────────────────────────────────────────
 *
 * 预热利用的是 GET 响应的 `Cache-Control: public, max-age=604800, immutable`
 * （api/youdao/tts/route.ts）—— 浏览器把响应存进 HTTP 缓存，之后
 * fetchTtsAudio 用同一条 URL 直接命中、零请求。POST 响应一律不缓存，
 * 预热等于白下载一遍，所以超长文本直接跳过。
 *
 * ── 静默失败 ──────────────────────────────────────────────────────────────
 *
 * 预热是纯优化，失败不能有任何用户可见的后果：正式播放走的 fetchTtsAudio
 * 自带完整的错误处理与降级链，这里 catch 掉即可。
 */
export function prefetchTtsAudio(params: TtsRequest): void {
  if (typeof window === "undefined") return
  const url = buildTtsGetUrl(params)
  if (!url || warmedUrls.has(url)) return
  warmedUrls.add(url)
  void fetch(url)
    .then((res) => {
      // 非 2xx 的响应不会被缓存复用，从表里移除让下次能重试
      if (!res.ok) warmedUrls.delete(url)
    })
    .catch(() => {
      warmedUrls.delete(url)
    })
}
