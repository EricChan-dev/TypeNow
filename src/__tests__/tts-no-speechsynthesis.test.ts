/**
 * 没有 Web Speech API 的设备（真机小米15 报错的那一类）。
 *
 * 事故现场（2026-10-21，生产库 client_error_reports id 3/4/5）：
 *   TypeError: Cannot read properties of undefined (reading 'getVoices')
 *   url: /home/learn/<courseId>?lesson=<lessonId>&mode=dictation
 *   UA:  Linux; U; Android 16; zh-cn; 24129PN74C（小米15）
 *
 * 根因：`useTTSSettings` 挂载时的 effect 只守卫了 `typeof window === "undefined"`，
 * 随后直接 `window.speechSynthesis.getVoices()`。小米15 的浏览器/WebView 上
 * `window.speechSynthesis` 是 `undefined`，对 undefined 取属性抛 TypeError，
 * 异常从 effect 冒出去 → 整个练习页被 error boundary 接管。
 * 桌面 Chrome 永远有该 API，所以此前在 :3001 / 生产构建 / 线上站 / 小米15 UA
 * 全矩阵上都无法复现 —— 只有真机才炸。
 *
 * 这组用例把「不支持的设备上是降级，不是崩溃」钉住：
 *   · 探测函数如实返回 false；
 *   · 选「系统语音」时 globalSpeak 返回 false（调用方据此提示），不抛；
 *   · 有道不可用要降级到系统语音时，发现降级目标不存在也得如实返回 false；
 *   · stopSpeaking 在无 API 设备上不抛。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"

const store = new Map<string, string>()

class FakeAudio {
  src: string
  onended: (() => void) | null = null
  onerror: (() => void) | null = null

  constructor(src: string) {
    this.src = src
  }

  play(): Promise<void> {
    setTimeout(() => this.onended?.(), 10)
    return Promise.resolve()
  }

  pause(): void {
    /* 打桩 */
  }
}

/**
 * 装一套「小米15 式」的全局：**没有** speechSynthesis。
 * `window` 上不定义该属性，模块里 `window.speechSynthesis` 取到的就是 undefined ——
 * 与真机表现一致（而不是故意抛错的 getter）。
 */
function installGlobals({ source, withSynth }: { source: "youdao" | "browser"; withSynth: boolean }) {
  store.clear()
  store.set(
    "typenow_tts_settings",
    JSON.stringify({ source, voice: "", youdaoVoice: "youyating", volume: 1, rate: 0.9, version: 3 }),
  )

  const fakeWindow: Record<string, unknown> = {
    localStorage: {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => void store.set(k, v),
    },
    setTimeout: (fn: () => void, ms?: number) => setTimeout(fn, ms),
  }
  if (withSynth) {
    fakeWindow.speechSynthesis = { cancel: () => {}, getVoices: () => [], speak: () => {} }
  }

  vi.stubGlobal("window", fakeWindow)
  vi.stubGlobal("localStorage", fakeWindow.localStorage)
  vi.stubGlobal("Audio", FakeAudio)
  vi.stubGlobal(
    "SpeechSynthesisUtterance",
    class {
      lang = ""
      rate = 1
      volume = 1
      voice: unknown = null
      onend: (() => void) | null = null
      onerror: (() => void) | null = null
    },
  )
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => {
    fn()
    return 0
  })
  vi.stubGlobal("URL", { createObjectURL: () => "blob:fake", revokeObjectURL: () => {} })
}

async function loadModule() {
  vi.resetModules()
  return import("@/lib/hooks/useTTSSettings")
}

beforeEach(() => {
  vi.resetModules()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("无 Web Speech API 的设备（小米15）", () => {
  it("isBrowserTtsSupported 如实返回 false", async () => {
    installGlobals({ source: "browser", withSynth: false })
    const { isBrowserTtsSupported } = await loadModule()
    expect(isBrowserTtsSupported()).toBe(false)
  })

  it("有 API 时 isBrowserTtsSupported 返回 true（守卫不能把正常设备也劝退）", async () => {
    installGlobals({ source: "browser", withSynth: true })
    const { isBrowserTtsSupported } = await loadModule()
    expect(isBrowserTtsSupported()).toBe(true)
  })

  it("选「系统语音」但设备不支持 ⇒ 返回 false 且不抛（不能谎报成功）", async () => {
    installGlobals({ source: "browser", withSynth: false })
    const { globalSpeak } = await loadModule()

    // 事故现场就是这一句把整页炸掉的；现在必须是静默失败
    await expect(globalSpeak("hello world")).resolves.toBe(false)
  })

  it("有道不可用要降级到系统语音、但降级目标不存在 ⇒ 返回 false 且不抛", async () => {
    installGlobals({ source: "youdao", withSynth: false })
    const { globalSpeak } = await loadModule()
    vi.stubGlobal("fetch", async () => {
      throw new Error("有道API未配置")
    })
    vi.spyOn(console, "warn").mockImplementation(() => {})

    // 旧行为是 `browserFallback(); return true` —— 降级目标不存在时等于
    // 「谎报成功 + 一声不响」，用户面对彻底无声却没有任何提示。
    await expect(globalSpeak("hello world")).resolves.toBe(false)
  })

  it("stopSpeaking 在无 API 设备上不抛（离开练习页会调它）", async () => {
    installGlobals({ source: "browser", withSynth: false })
    const { stopSpeaking } = await loadModule()
    expect(() => stopSpeaking()).not.toThrow()
  })

  it("源码里不再有裸的 window.speechSynthesis.xxx 调用", async () => {
    // 这条是防回归的核心：只要有人再写一句 `window.speechSynthesis.getVoices()`
    // 这种裸访问，小米15 就会重新整页报错。所有访问都必须走 getSynth()。
    const fs = await import("node:fs")
    const path = await import("node:path")
    const src = fs.readFileSync(
      path.join(process.cwd(), "src/lib/hooks/useTTSSettings.ts"),
      "utf8",
    )
    // 先剥掉注释，否则本文件里的示例写法（注释中提到的 `window.speechSynthesis.xxx`）
    // 会把自己判成违规 —— 我们要抓的是可执行代码里的裸访问。
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
    const bare = code.match(/window\.speechSynthesis\.\w+/g) ?? []
    // 唯一允许的裸访问是 stopSpeaking 里那句，且它自带真值守卫
    // （`if (typeof window !== "undefined" && window.speechSynthesis) { ... .cancel() }`）
    expect(bare).toEqual(["window.speechSynthesis.cancel"])
  })
})
