"use client"

import { REQUEST_TIMEOUT_MS, blobToEvaluateWavBase64, detectRecordingSupport, pickMimeType } from "@/lib/recorder"
import type { SpeechInputController, SpeechInputHandlers } from "@/components/home/ai-talk/useSpeechInput"

/**
 * 有道短语音识别版的「说话」控制器。
 *
 * 与 Web Speech 版的差别，全部来自「音频要上传」这一件事：
 *   · 识别是**一次请求**，没有中间结果 —— 所以 onInterim 不再表示「话正在长出来」，
 *     只在识别期间发一个占位文案，避免界面停在「在听你说」；
 *   · 说完要**自动停**：用户不会为了让我们上传而再点一次。这里用音量做静音检测
 *     （AnalyserNode 的 RMS），说满 250ms 之后静 1 秒就收尾；
 *   · 10~15 秒上限：超过就不像一句口语了，也避免一次请求传太大的 wav。
 *
 * 录音/重采样/权限诊断复用 lib/recorder（跟读评测那条链路，同一套 16k 单声道 WAV），
 * 不在这里重写 —— 两处漂移过一次，代价是同一个句子在两个入口评出不同的结果。
 */

/** 单次说话上限。比跟读评测（10s）宽一点：对话里偶尔会有整句解释。 */
const MAX_UTTERANCE_MS = 15_000
/** 静音多久算「说完了」。要大于句间自然停顿，否则会被切成两段。 */
const SILENCE_STOP_MS = 1_000
/** 至少说这么久才允许静音触发自动结束，避免刚点开麦就被环境音收尾。 */
const MIN_SPEECH_MS = 250
/** RMS 阈值（0–1）。低于它视为静音；手机/耳机的底噪一般在 0.005 以下。 */
const SPEECH_RMS = 0.012

export function isYoudaoSpeechSupported(): boolean {
  return detectRecordingSupport().ok
}

export function createYoudaoSpeechInput(handlers: SpeechInputHandlers): SpeechInputController {
  let listening = false
  let starting = false
  /** 用户主动取消 / 组件卸载：录到的内容直接丢弃，不上传。 */
  let discarded = false
  /** 已经进入上传流程，避免 onstop 与 stop() 双触发。 */
  let finishing = false

  let stream: MediaStream | null = null
  let recorder: MediaRecorder | null = null
  let chunks: Blob[] = []
  let audioCtx: AudioContext | null = null
  let raf = 0
  let stopTimer: number | null = null
  let lastSpeechAt = 0
  let firstSpeechAt = 0

  function clearTimers() {
    if (stopTimer !== null) {
      window.clearTimeout(stopTimer)
      stopTimer = null
    }
    if (raf) {
      cancelAnimationFrame(raf)
      raf = 0
    }
  }

  function releaseCapture() {
    clearTimers()
    stream?.getTracks().forEach((track) => track.stop())
    stream = null
    if (audioCtx) {
      void audioCtx.close().catch(() => {})
      audioCtx = null
    }
  }

  /** 音量监听：只负责判断「说完了没有」，不产出任何文字。 */
  function watchSilence(media: MediaStream) {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return
    const ctx = new Ctor()
    audioCtx = ctx
    // 无用户手势/自动播放策略下 AudioContext 可能停在 suspended：
    // 那样 analyser 永远读到全 0，静音检测就永远不会触发「说完了」。
    // 录音本身就是点麦克风触发的，这里 resume 是合法且必要的。
    void ctx.resume().catch(() => {})
    const source = ctx.createMediaStreamSource(media)
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 1024
    source.connect(analyser)
    const buffer = new Float32Array(analyser.fftSize)

    const tick = () => {
      if (!listening) return
      analyser.getFloatTimeDomainData(buffer)
      let sum = 0
      for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i]
      const rms = Math.sqrt(sum / buffer.length)
      const now = performance.now()
      if (rms >= SPEECH_RMS) {
        if (firstSpeechAt === 0) {
          firstSpeechAt = now
          handlers.onStatus?.("listening")
        }
        lastSpeechAt = now
      } else if (firstSpeechAt > 0) {
        const spokeLongEnough = lastSpeechAt - firstSpeechAt >= MIN_SPEECH_MS
        if (spokeLongEnough && now - lastSpeechAt >= SILENCE_STOP_MS) {
          // 说完了，自己收尾并进入识别
          stop()
          return
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
  }

  function asrErrorCodeFrom(status: number, payload: unknown): string {
    const code = (payload as { code?: unknown } | null)?.code
    if (typeof code === "string" && code) return code
    if (status === 429) return "busy"
    return "server"
  }

  async function upload(blob: Blob) {
    handlers.onStatus?.("recognizing")
    handlers.onInterim?.("正在识别…")
    const mime = recorder?.mimeType || blob.type || "audio/webm"
    const typed = blob.type ? blob : new Blob([blob], { type: mime })
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    try {
      const wav = await blobToEvaluateWavBase64(typed)
      const res = await fetch("/api/youdao/asr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audio: wav, lang: "en" }),
        signal: controller.signal,
      })
      const data = (await res.json().catch(() => null)) as { text?: unknown } | null
      if (!res.ok) {
        handlers.onInterim?.("")
        handlers.onError?.(asrErrorCodeFrom(res.status, data))
        handlers.onEnd?.()
        return
      }
      const text = typeof data?.text === "string" ? data.text.trim() : ""
      handlers.onInterim?.("")
      if (!text) {
        handlers.onError?.("empty")
      } else {
        handlers.onFinal?.(text)
      }
      handlers.onEnd?.()
    } catch {
      handlers.onInterim?.("")
      handlers.onError?.(controller.signal.aborted ? "network" : "server")
      handlers.onEnd?.()
    } finally {
      window.clearTimeout(timer)
    }
  }

  async function finish() {
    if (finishing) return
    finishing = true
    const blobs = chunks
    chunks = []
    listening = false
    const wasDiscarded = discarded
    releaseCapture()
    if (wasDiscarded) {
      finishing = false
      handlers.onEnd?.()
      return
    }
    const blob = new Blob(blobs, { type: recorder?.mimeType || "audio/webm" })
    // 小于 ~40ms 的 webm 基本只有容器头：当作「没说话」，别浪费一次计费调用
    if (blob.size < 1200) {
      finishing = false
      handlers.onInterim?.("")
      handlers.onError?.("no-speech")
      handlers.onEnd?.()
      return
    }
    await upload(blob)
    finishing = false
  }

  function stop() {
    if (!listening) {
      // start() 还在等权限时点了停止：标记丢弃，等启动成功后立刻收尾
      discarded = true
      return
    }
    listening = false
    try {
      recorder?.stop()
    } catch {
      void finish()
    }
  }

  return {
    start: () => {
      if (listening || starting) return
      starting = true
      discarded = false
      finishing = false
      chunks = []
      firstSpeechAt = 0
      lastSpeechAt = 0
      handlers.onInterim?.("")

      void (async () => {
        const support = detectRecordingSupport()
        if (!support.ok) {
          starting = false
          handlers.onError?.("unsupported")
          return
        }
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          })
        } catch (err) {
          starting = false
          const name = (err as { name?: string } | null)?.name ?? ""
          console.error("[youdao-speech] getUserMedia 失败:", name, err)
          handlers.onError?.(
            name === "NotAllowedError" || name === "PermissionDeniedError"
              ? "not-allowed"
              : name === "NotFoundError"
                ? "audio-capture"
                : "server",
          )
          return
        }
        if (discarded) {
          stream.getTracks().forEach((track) => track.stop())
          stream = null
          starting = false
          handlers.onEnd?.()
          return
        }
        const mime = pickMimeType()
        try {
          recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream)
        } catch (err) {
          console.error("[youdao-speech] MediaRecorder 创建失败:", err)
          releaseCapture()
          starting = false
          handlers.onError?.("unsupported")
          return
        }
        recorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) chunks.push(event.data)
        }
        recorder.onstop = () => void finish()
        recorder.start(200)
        listening = true
        starting = false
        handlers.onStatus?.("listening")
        watchSilence(stream)
        stopTimer = window.setTimeout(() => stop(), MAX_UTTERANCE_MS)
      })()
    },
    stop,
    abort: () => {
      discarded = true
      stop()
    },
    isListening: () => listening,
    backend: "youdao",
  }
}
