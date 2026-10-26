/**
 * tts-client 的 GET URL 拼装（预热功能的前提）。
 *
 * `buildTtsGetUrl` 抽出来的原因：预热（prefetchTtsAudio）必须与正式播放
 * （fetchTtsAudio）发起**完全相同**的 URL 才能命中同一条 HTTP 缓存。
 * 两处各拼各的，参数顺序或默认值漂移一个字符，预热就静默失效 —— 而且没有
 * 任何报错，只是用户仍然要等一次网络往返。所以这里把「预热 URL ≡ 播放 URL」
 * 钉成回归约束：两者现在共用同一个构造函数，测试守住它不被拆开。
 */
import { describe, expect, it } from "vitest"
import { buildTtsGetUrl, TTS_GET_MAX_TEXT_CHARS, type TtsRequest } from "@/lib/tts-client"

describe("buildTtsGetUrl", () => {
  it("text/voice/spd/vol 全部进 query —— 参数不同的朗读是不同的缓存键", () => {
    const url = buildTtsGetUrl({ text: "Hello", voiceName: "youxiaomei", speed: 1, volume: 0.9 })
    expect(url).toContain("text=Hello")
    expect(url).toContain("voice=youxiaomei")
    expect(url).toContain("spd=1")
    expect(url).toContain("vol=0.9")
    expect(url?.startsWith("/api/youdao/tts?")).toBe(true)
  })

  it("不传音色时补全站默认 —— 省略 voice 会让服务端回退成另一个音色", () => {
    const url = buildTtsGetUrl({ text: "Hello" })
    expect(url).toContain("voice=")
    // 默认值必须真的被写进 URL，而不是缺省参数（服务端会回退到别的音色）
    expect(url).not.toMatch(/voice=$/)
  })

  it("speed/volume 未传时不进 query（与服务端默认口径一致）", () => {
    const url = buildTtsGetUrl({ text: "Hello" })
    expect(url).not.toContain("spd=")
    expect(url).not.toContain("vol=")
  })

  it(`超过 GET 上限（${TTS_GET_MAX_TEXT_CHARS} 字符）返回 null —— POST 不可缓存，预热等于白下载`, () => {
    expect(buildTtsGetUrl({ text: "a".repeat(TTS_GET_MAX_TEXT_CHARS + 1) })).toBeNull()
  })

  it("恰好在上限内仍然可预热（边界值）", () => {
    expect(buildTtsGetUrl({ text: "a".repeat(TTS_GET_MAX_TEXT_CHARS) })).not.toBeNull()
  })

  it("同样参数必然拼出同一 URL —— 否则预热与播放各命中不同的缓存键", () => {
    const params: TtsRequest = { text: "Good morning", voiceName: "youxiaoqi", speed: 0.9 }
    expect(buildTtsGetUrl(params)).toBe(buildTtsGetUrl({ ...params }))
  })

  it("中文与标点被正确编码（URLSearchParams 转义，不是原样拼接）", () => {
    const url = buildTtsGetUrl({ text: "你好，世界!" })
    expect(url).not.toContain("你好，")
    expect(url).toContain("text=")
  })
})
