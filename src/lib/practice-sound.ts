/**
 * 练习页音效引擎 —— 参数与 typlingo 的 Web Audio 实现逐项对齐。
 *
 * 一个关键事实：这套音效**不是**一堆 mp3。原站只有 3 个真文件
 * （键盘 / Bingo / 下一题），其余分支（青轴之外的合成回退、经典、涟漪、
 * 轻柔）都是现场用 OscillatorNode 合成出来的。所以这里照抄合成参数，
 * 而不是去凑素材 —— 凑出来的音色一定不对。
 *
 * 设计约束：
 * - 懒建 AudioContext，且必须在用户手势里 resume（浏览器自动播放策略）。
 * - 解码后的 AudioBuffer 按 URL 缓存，键盘音每敲一键都要用，不能每次解码。
 * - 任何一步失败都静默降级（没网、没文件、浏览器不支持），不能打断练习。
 */

import type {
  ErrorSoundId,
  KeyboardSoundId,
  QuestionSoundId,
  SuccessSoundId,
} from "@/lib/practice-settings"

/* ── 素材表 ──────────────────────────────────────────────────────────────── */

/**
 * 键盘音。原站的 `sound2`(青轴) 指向 `/sounds/keyboard-soft.wav`，
 * 但那个文件在源站上是 403（缺失），原站自己的 `load().catch()` 会回退到
 * 合成音 —— 我们保持一致：文件在就用文件，不在就走合成。
 */
const KEYBOARD_SOURCES: Record<KeyboardSoundId, string> = {
  sound1: "/sounds/keybord.wav",
  sound2: "/sounds/keyboard-soft.wav",
  sound3: "/sounds/keyboard-laptop.wav",
  sound4: "/sounds/keyboard-hard.wav",
}

const SUCCESS_SOURCES: Record<SuccessSoundId, string | null> = {
  bingo: "/sounds/bingo.wav",
  classic: null, // 纯合成
  meow: null, // 纯合成轻柔喵声彩蛋
}

const QUESTION_SOURCES: Record<QuestionSoundId, string> = {
  next: "/sounds/next.wav",
  ding: "/sounds/dingling.m4a",
}

/** 录音开始提示音，原站固定 0.4 的倍率。 */
const RECORD_START_SRC = "/sounds/di.mp3"
const LESSON_COMPLETE_SRC = "/sounds/finished.mp3"
const RECORD_START_GAIN = 0.4

/* ── 上下文与缓存 ────────────────────────────────────────────────────────── */

type AudioCtor = typeof AudioContext

let ctx: AudioContext | null = null
const buffers = new Map<string, AudioBuffer>()
const loading = new Map<string, Promise<AudioBuffer | null>>()

function getAudioContextCtor(): AudioCtor | null {
  if (typeof window === "undefined") return null
  // 走 `unknown` 中转：`AudioContext` 是全局构造器，但不一定挂在 `Window` 接口上
  // （Safari 前缀版更是只暴露 `webkitAudioContext`），直接读会过不了类型检查。
  const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor }
  return w.AudioContext ?? w.webkitAudioContext ?? null
}

/** 取（并按需创建）AudioContext。用户手势外调用只会拿到 suspended 的实例。 */
export function getAudioContext(): AudioContext | null {
  if (!ctx) {
    const Ctor = getAudioContextCtor()
    if (!Ctor) return null
    try {
      ctx = new Ctor()
    } catch {
      ctx = null
      return null
    }
  }
  /*
   * 自动恢复。
   *
   * 上下文多半在挂载时（`preloadPracticeSounds`）就被创建，那时还没有用户手势，
   * Chrome/Safari 会把它留在 `suspended` —— 之后所有声音都是"调用成功但没声音"。
   * 这里每次取用都顺手 resume 一次：处在手势里会立刻成功，不在手势里则被浏览器
   * 拒绝、静默失败，不影响调用方。`primePracticeAudio` 再补一层首次手势监听兜底。
   */
  if (ctx.state === "suspended") {
    void ctx.resume().catch(() => {
      /* 没有手势时会被拒绝，等下一次 */
    })
  }
  return ctx
}

/** 在手势里调用：把 suspended 的上下文拉起来。 */
export async function unlockAudio(): Promise<void> {
  const c = getAudioContext()
  if (!c) return
  if (c.state === "suspended") {
    try {
      await c.resume()
    } catch {
      /* 用户没给手势就继续挂着，下次再试 */
    }
  }
}

async function loadBuffer(url: string): Promise<AudioBuffer | null> {
  const cached = buffers.get(url)
  if (cached) return cached
  const inFlight = loading.get(url)
  if (inFlight) return inFlight

  const task = (async () => {
    const c = getAudioContext()
    if (!c) return null
    try {
      const res = await fetch(url)
      if (!res.ok) return null
      const arr = await res.arrayBuffer()
      const buf = await c.decodeAudioData(arr)
      buffers.set(url, buf)
      return buf
    } catch {
      return null
    } finally {
      loading.delete(url)
    }
  })()
  loading.set(url, task)
  return task
}

/**
 * 首次用户手势里把音频上下文拉起来。
 *
 * 必须在真手势里 resume —— 浏览器只认 `pointerdown` / `keydown` 这类事件。
 * 用 `once` + `capture`：注册一次就够，不拦业务事件，也不留常驻监听。
 */
let unlockBound = false

export function primePracticeAudio(): void {
  if (typeof window === "undefined" || unlockBound) return
  unlockBound = true
  const unlock = () => {
    void unlockAudio()
  }
  window.addEventListener("pointerdown", unlock, { capture: true, once: true, passive: true })
  window.addEventListener("keydown", unlock, { capture: true, once: true, passive: true })
  window.addEventListener("touchstart", unlock, { capture: true, once: true, passive: true })
}

/** 预热素材（进入练习页时调一次，避免第一声延迟）。失败无所谓。 */
export function preloadPracticeSounds(): void {
  primePracticeAudio()
  void loadBuffer(SUCCESS_SOURCES.bingo as string)
  void loadBuffer(KEYBOARD_SOURCES.sound1)
  void loadBuffer(KEYBOARD_SOURCES.sound2)
  void loadBuffer(QUESTION_SOURCES.next)
  void loadBuffer(QUESTION_SOURCES.ding)
  void loadBuffer(RECORD_START_SRC)
  void loadBuffer(LESSON_COMPLETE_SRC)
}

/* ── 合成原语（照抄原站参数） ────────────────────────────────────────────── */

interface ToneSpec {
  type: OscillatorType
  freq: number
  freqEnd?: number
  gainPeak: number
  duration: number
  start?: number
}

function tone(c: AudioContext, spec: ToneSpec): void {
  const osc = c.createOscillator()
  const gain = c.createGain()
  osc.connect(gain)
  gain.connect(c.destination)
  osc.type = spec.type
  const at = spec.start ?? 0
  osc.frequency.setValueAtTime(spec.freq, at)
  if (spec.freqEnd) osc.frequency.exponentialRampToValueAtTime(spec.freqEnd, at + spec.duration * 0.35)
  gain.gain.setValueAtTime(0, at)
  gain.gain.linearRampToValueAtTime(spec.gainPeak, at + 0.003)
  gain.gain.exponentialRampToValueAtTime(0.001, at + spec.duration)
  osc.start(at)
  osc.stop(at + spec.duration + 0.01)
}

interface StackSpec {
  base?: number
  ratio?: number
  layers?: number
  stagger?: number
  gain?: number
  gainDecay?: number
  duration?: number
  durationDecay?: number
}

/** 正弦叠层 —— 原站机械键盘的合成回退、以及「涟漪」错音都是它。 */
function toneStack(c: AudioContext, startAt: number, spec: StackSpec = {}): void {
  const base = spec.base ?? 1800
  const ratio = spec.ratio ?? 1.5
  const layers = spec.layers ?? 3
  const stagger = spec.stagger ?? 0.012
  const gain = spec.gain ?? 0.32
  const gainDecay = spec.gainDecay ?? 0.07
  const duration = spec.duration ?? 0.055
  const durationDecay = spec.durationDecay ?? 0.01
  for (let i = 0; i < layers; i++) {
    tone(c, {
      type: "sine",
      freq: base * ratio ** i,
      gainPeak: gain - i * gainDecay,
      duration: duration - i * durationDecay,
      start: startAt + i * stagger,
    })
  }
}

function playBuffer(c: AudioContext, buf: AudioBuffer, volume: number): void {
  const src = c.createBufferSource()
  const gain = c.createGain()
  src.buffer = buf
  gain.gain.value = Math.max(0, Math.min(1, volume))
  src.connect(gain)
  gain.connect(c.destination)
  src.start()
}

/* ── 对外接口 ────────────────────────────────────────────────────────────── */

export interface PlayOptions {
  /** 试听：忽略「开关关着」这一条，强制发声（面板里的「试听」按钮用）。 */
  preview?: boolean
}

/** 键盘音。每敲一个字符调一次，必须便宜。 */
export function playKeyboardSound(soundId: KeyboardSoundId, volume: number, enabled: boolean): void {
  if (!enabled || volume <= 0) return
  const c = getAudioContext()
  if (!c) return
  const url = KEYBOARD_SOURCES[soundId]
  const cached = buffers.get(url)
  if (cached) {
    playBuffer(c, cached, volume)
    return
  }
  // 还没解码好 —— 先用合成音顶上，保证不留空键；解码完缓存自会生效
  toneStack(c, c.currentTime, { gain: 0.32 * volume })
  void loadBuffer(url)
}

/** 答对音效。 */
export function playSuccessSound(soundId: SuccessSoundId, volume: number, enabled: boolean, opts: PlayOptions = {}): void {
  if (!opts.preview && (!enabled || volume <= 0)) return
  const c = getAudioContext()
  if (!c) return
  if (soundId === "meow") {
    // 轻柔「喵~」彩蛋：柔和正弦主音 + 轻泛音，先微扬再柔滑收尾（不刺耳、0.28s）
    const now = c.currentTime
    const peak = 0.14 * Math.max(volume, 0.0001)
    const osc = c.createOscillator()
    const harmonic = c.createOscillator()
    const filter = c.createBiquadFilter()
    const gain = c.createGain()

    osc.type = "triangle"
    harmonic.type = "sine"
    filter.type = "bandpass"
    filter.Q.setValueAtTime(2.2, now)
    filter.frequency.setValueAtTime(920, now)
    filter.frequency.exponentialRampToValueAtTime(1450, now + 0.09)
    filter.frequency.exponentialRampToValueAtTime(780, now + 0.28)

    osc.frequency.setValueAtTime(640, now)
    osc.frequency.exponentialRampToValueAtTime(960, now + 0.085)
    osc.frequency.exponentialRampToValueAtTime(590, now + 0.28)

    harmonic.frequency.setValueAtTime(1280, now)
    harmonic.frequency.exponentialRampToValueAtTime(1920, now + 0.085)
    harmonic.frequency.exponentialRampToValueAtTime(1180, now + 0.28)

    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(peak, now + 0.035)
    gain.gain.exponentialRampToValueAtTime(peak * 0.72, now + 0.14)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.29)

    osc.connect(filter)
    harmonic.connect(filter)
    filter.connect(gain)
    gain.connect(c.destination)

    osc.start(now)
    harmonic.start(now)
    osc.stop(now + 0.3)
    harmonic.stop(now + 0.3)
    return
  }
  const src = SUCCESS_SOURCES[soundId]
  if (src) {
    const cached = buffers.get(src)
    if (cached) {
      playBuffer(c, cached, volume)
      return
    }
    void loadBuffer(src)
  }
  // 「经典」= 三音上行；同时也是 bingo 文件缺失时的回退
  const notes = [523.25, 659.25, 783.99]
  const now = c.currentTime
  notes.forEach((freq, i) => {
    const osc = c.createOscillator()
    const gain = c.createGain()
    osc.connect(gain)
    gain.connect(c.destination)
    osc.type = "sine"
    const at = now + i * 0.13
    osc.frequency.setValueAtTime(freq, at)
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(0.12 * Math.max(volume, 0.0001), at + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.35)
    osc.start(at)
    osc.stop(at + 0.35)
  })
}

/** 答错音效。 */
export function playErrorSound(soundId: ErrorSoundId, volume: number, enabled: boolean, opts: PlayOptions = {}): void {
  if (!opts.preview && (!enabled || volume <= 0)) return
  const c = getAudioContext()
  if (!c) return
  const now = c.currentTime
  if (soundId === "soft") {
    tone(c, { type: "sine", freq: 420, freqEnd: 280, gainPeak: 0.22 * volume, duration: 0.18, start: now })
    return
  }
  toneStack(c, now, { base: 900, ratio: 1.4, gain: 0.38 * volume, stagger: 0.02, duration: 0.08, layers: 2 })
  toneStack(c, now + 0.09, { base: 700, ratio: 1.35, gain: 0.28 * volume, stagger: 0.025, duration: 0.09, layers: 2 })
}

/** 进入下一题音效。 */
export function playQuestionSound(soundId: QuestionSoundId, volume: number, enabled: boolean, opts: PlayOptions = {}): void {
  if (!opts.preview && (!enabled || volume <= 0)) return
  const c = getAudioContext()
  if (!c) return
  const url = QUESTION_SOURCES[soundId]
  const cached = buffers.get(url)
  if (cached) {
    playBuffer(c, cached, volume)
    return
  }
  void loadBuffer(url)
  // 文件没就绪时给一个轻提示音，别让「进入下一题」完全静默
  toneStack(c, c.currentTime, { base: 1400, ratio: 1.4, gain: 0.26 * volume, layers: 2, duration: 0.07 })
}

/** 开始录音的提示音（口语题）。 */
export function playRecordStartSound(volume: number, enabled: boolean, opts: PlayOptions = {}): void {
  if (!opts.preview && (!enabled || volume <= 0)) return
  const c = getAudioContext()
  if (!c) return
  const gain = volume * RECORD_START_GAIN
  if (gain <= 0) return
  const cached = buffers.get(RECORD_START_SRC)
  if (cached) {
    playBuffer(c, cached, gain)
    return
  }
  void loadBuffer(RECORD_START_SRC)
}

/**
 * 课时完成 / 结算音效。
 *
 * 原站结算播的是 `finished.mp3`（已在 public/sounds/），这里沿用同一份素材，
 * 走统一的总开关。**不改** `sfx.playLessonFinish()`：那支卡林巴是用户 2026-11
 * 在 15 条候选里亲手挑的，练习页到底响哪一个由调用点决定，两代共存便于排错
 * （听到旧音就说明调用点没换干净）。
 */
export function playLessonCompleteSound(
  volume = 0.85,
  enabled = true,
  opts: PlayOptions = {},
): void {
  if (!opts.preview && (!enabled || volume <= 0)) return
  const c = getAudioContext()
  if (!c) return
  const cached = buffers.get(LESSON_COMPLETE_SRC)
  if (cached) {
    playBuffer(c, cached, volume)
    return
  }
  void loadBuffer(LESSON_COMPLETE_SRC)
}
