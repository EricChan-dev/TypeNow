"use client"

import { useSyncExternalStore } from "react"
import { createYoudaoSpeechInput, isYoudaoSpeechSupported } from "@/components/home/ai-talk/youdao-speech"

/**
 * 语音输入：有道 ASR 优先，Web Speech 兜底。
 *
 * ── 为什么把默认后端换成了有道（2026-11-24）────────────────────────────────
 *
 * 原先只有 Web Speech API。它在**国内 Chrome 上基本不可用**：Chrome 把识别请求
 * 发到 Google 的语音服务，国内网络到不了，浏览器直接抛 `network` 错误 ——
 * 我们映成「语音识别服务连不上，检查网络」。结果是：桌面端最常见的浏览器里，
 * 「语音对练」等于只有打字。
 *
 * 现在默认走有道短语音（见 youdao-speech.ts + /api/youdao/asr）：
 * MediaRecorder 录音 → 16k 单声道 WAV → 服务端签名调 asrapi。
 * 代价是说完要等 0.5~1.5 秒（没有逐字中间结果），换来的是国内可用、识别质量稳定。
 *
 * Web Speech 仍保留为兜底：极老的浏览器没有 MediaRecorder（部分 iOS 内嵌壳），
 * 但装了识别引擎时还能用。两个后端对外是同一个控制器接口，组件不需要分叉。
 *
 * 注意几个真实世界的坑：
 *   1. continuous 模式下 Chrome 会每隔几十秒自己 end 一次（静音超时），
 *      所以 onend 里如果用户还处在「想说话」状态，要自动重开，否则会出现
 *      「我还在说，它却停了」。
 *   2. interimResults 给的是「可能要变成这样」的文本，会来回改。所以中间结果只用于
 *      展示，最终以最后一个 final 为准 —— 直接拿 interim 去发请求会发重复句。
 *   3. 权限被拒是 not-allowed，用户没说话是 no-speech，这两个要分开提示，
 *      否则「没出声」会被显示成「麦克风坏了」。
 */

type SpeechRecognitionAlternativeLike = { transcript: string; confidence: number }
type SpeechRecognitionResultLike = {
  isFinal: boolean
  length: number
  [index: number]: SpeechRecognitionAlternativeLike
}
type SpeechRecognitionEventLike = {
  resultIndex: number
  results: { length: number; [index: number]: SpeechRecognitionResultLike }
}
type SpeechRecognitionErrorLike = { error: string; message?: string }

interface RecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  start: () => void
  stop: () => void
  abort: () => void
  onresult: ((e: SpeechRecognitionEventLike) => void) | null
  onerror: ((e: SpeechRecognitionErrorLike) => void) | null
  onend: (() => void) | null
  onstart: (() => void) | null
}

type RecognitionCtor = new () => RecognitionLike

function getCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor
    webkitSpeechRecognition?: RecognitionCtor
  }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

/**
 * 服务端渲染时一律 false：按钮在 hydration 之后才可能出现，避免闪一下再消失。
 *
 * 客户端：能录音（有道）就算可用，不再要求浏览器自带识别引擎 ——
 * 这正是「国内 Chrome 也能说话」的前提。
 */
export function isSpeechInputSupported(): boolean {
  if (isYoudaoSpeechSupported()) return true
  return getCtor() !== null
}

const noopSubscribe = () => () => {}

/**
 * 组件里判断「能不能说话」用这个，不要在 effect 里 setState。
 * getServerSnapshot 固定 false，客户端首帧之后才翻成真实能力。
 */
export function useSpeechInputSupported(): boolean {
  return useSyncExternalStore(noopSubscribe, isSpeechInputSupported, () => false)
}

export interface SpeechInputHandlers {
  onFinal: (text: string) => void
  onInterim?: (text: string) => void
  /**
   * 识别阶段的切换。Web Speech 版不发（它只有 interim）；
   * 有道版会发 "listening" → "recognizing"，组件据此显示「正在识别…」。
   */
  onStatus?: (status: "listening" | "recognizing") => void
  /** 一次识别会话自己结束了（静音超时 / 用户停止），不代表出错 */
  onEnd?: () => void
  onError?: (code: string) => void
}

export interface SpeechInputController {
  start: () => void
  stop: () => void
  /** 放弃本次录音（组件卸载 / 用户取消）：不上传、不计费。 */
  abort?: () => void
  isListening: () => boolean
  backend?: "youdao" | "web-speech"
}

const ERROR_TEXT: Record<string, string> = {
  "not-allowed": "麦克风权限被拒绝，去浏览器地址栏左边的图标里允许一下",
  "service-not-allowed": "这个浏览器不允许网页用麦克风",
  "no-speech": "没听到声音，再靠近一点说一次",
  "audio-capture": "找不到麦克风设备",
  network: "语音识别服务连不上，检查网络",
  /** 有道：识别成功但没有文本（静音 / 太小声）—— 与「没听到声音」同义 */
  empty: "没听清，再靠近一点说一次",
  /** 有道：限流 / 额度用尽 */
  busy: "识别请求太频繁，稍等一下再说",
  /** 有道：服务端未配置或不可用 */
  unconfigured: "语音识别服务暂时不可用，先用下面的输入框说吧",
  server: "语音识别出错了，试试打字",
  unsupported: "这个浏览器不支持录音，先用下面的输入框说吧",
  /** 有道服务不可用（未绑定识别实例 / 故障）时自动切回浏览器识别 */
  "fallback-web": "有道语音识别暂不可用，已切回浏览器识别，请再说一遍",
  aborted: "",
}

export function speechErrorText(code: string): string {
  return ERROR_TEXT[code] ?? "语音识别出错了，试试打字"
}

/**
 * 建一个识别控制器。用命令式而不是 hook，是因为「语音对练」那套要按
 * 「AI 说完 → 自动开始听 → 用户说完 → 自动发出去」串起来，
 * 用 hook 的 state 驱动会跟 React 的重渲染抢时序。
 */
export function createSpeechInput(handlers: SpeechInputHandlers): SpeechInputController {
  // 能录音就走有道。Web Speech 只在「没有 MediaRecorder 但有识别引擎」时兜底。
  if (!isYoudaoSpeechSupported()) {
    return createWebSpeechInput(handlers)
  }

  // 有道这边可能是「实例没绑定 / 服务抖动」（路由回 unconfigured / server）。
  // 第一次撞上就**永久切回** Web Speech（同一控制器内），并把这次失败告诉用户，
  // 而不是让每次说话都失败一次。Edge 这类自带识别引擎的浏览器因此仍可用。
  let delegate = createYoudaoSpeechInput({
    ...handlers,
    onError: (code) => {
      if ((code === "unconfigured" || code === "server") && getCtor() !== null) {
        delegate = createWebSpeechInput(handlers)
        handlers.onError?.("fallback-web")
        return
      }
      handlers.onError?.(code)
    },
  })

  return {
    start: () => delegate.start(),
    stop: () => delegate.stop(),
    abort: () => delegate.abort?.() ?? delegate.stop(),
    isListening: () => delegate.isListening(),
    backend: "youdao",
  }
}

function createWebSpeechInput(handlers: SpeechInputHandlers): SpeechInputController {
  const Ctor = getCtor()
  let rec: RecognitionLike | null = null
  let wantListening = false

  if (!Ctor) {
    return {
      start: () => {},
      stop: () => {},
      isListening: () => false,
    }
  }

  const build = (): RecognitionLike => {
    const r = new Ctor()
    r.lang = "en-US"
    r.continuous = false
    // 短句场景用 false：continuous + interim 在 iOS 上经常只给一次 interim 就 end，
    // 结果半句话被当成整句发出去。一次一句反而稳。
    r.interimResults = true
    r.maxAlternatives = 1

    r.onstart = () => {
      handlers.onInterim?.("")
    }

    r.onresult = (e) => {
      let interim = ""
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]
        const text = res[0]?.transcript ?? ""
        if (res.isFinal) {
          const final = text.trim()
          if (final) handlers.onFinal(final)
        } else {
          interim += text
        }
      }
      if (interim) handlers.onInterim?.(interim.trim())
    }

    r.onerror = (e) => {
      // aborted 是我们自己 stop 引起的，不算错误
      if (e.error === "aborted") return
      // no-speech 也别报错：用户只是没开口，界面上提示一句就好
      if (e.error !== "no-speech") wantListening = false
      handlers.onError?.(e.error)
    }

    r.onend = () => {
      if (wantListening) {
        // Chrome 静音超时会自己 end，这里续上，用户不该感知到
        try {
          r.start()
          return
        } catch {
          wantListening = false
        }
      }
      handlers.onEnd?.()
    }

    return r
  }

  return {
    start: () => {
      if (wantListening) return
      wantListening = true
      try {
        rec = build()
        rec.start()
      } catch {
        // 已经有一个在跑（InvalidStateError）时忽略
      }
    },
    stop: () => {
      wantListening = false
      try {
        rec?.stop()
      } catch {
        /* 没在跑就算了 */
      }
    },
    isListening: () => wantListening,
    abort: () => {
      wantListening = false
      try {
        rec?.abort()
      } catch {
        /* 没在跑就算了 */
      }
    },
    backend: "web-speech",
  }
}
