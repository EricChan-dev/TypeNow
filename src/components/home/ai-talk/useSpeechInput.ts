"use client"

import { useSyncExternalStore } from "react"

/**
 * 浏览器语音输入（Web Speech API）。
 *
 * 为什么不用 MediaRecorder + 自己接 ASR：
 *   · 我们已经有「说一句 → 变成文字 → 交给对话引擎」的链路，识别只要文字；
 *   · 自己接 ASR 要上传音频、要计费、要等 1~2s，而 SpeechRecognition 是流式的，
 *     用户还没说完就能看到自己的话在屏幕上长出来 —— 这个即时反馈才是「像在说话」的关键；
 *   · 它在 Chrome / Edge / Safari(webkit) 上都是原生实现，TTS 那边我们已经有兜底，
 *     语音输入没有可用引擎时直接把按钮藏掉，不降级成录音上传（成本不可控）。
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

/** 服务端渲染时一律 false：按钮在 hydration 之后才可能出现，避免闪一下再消失 */
export function isSpeechInputSupported(): boolean {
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
  /** 一次识别会话自己结束了（静音超时 / 用户停止），不代表出错 */
  onEnd?: () => void
  onError?: (code: string) => void
}

export interface SpeechInputController {
  start: () => void
  stop: () => void
  isListening: () => boolean
}

const ERROR_TEXT: Record<string, string> = {
  "not-allowed": "麦克风权限被拒绝，去浏览器地址栏左边的图标里允许一下",
  "service-not-allowed": "这个浏览器不允许网页用麦克风",
  "no-speech": "没听到声音，再靠近一点说一次",
  "audio-capture": "找不到麦克风设备",
  network: "语音识别服务连不上，检查网络",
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
  }
}
