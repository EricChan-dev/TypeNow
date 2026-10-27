/**
 * 练习页音效 —— 统一入口，带可持久化的总开关。
 *
 * 存在的理由：练习页每次按键都放一个 2400Hz sine（playTick），
 * 而设置里只有 TTS 音量，**没有任何地方能关掉击键音**。
 * 打字应用一节课要响上千次，用户只能去调系统音量。
 *
 * 另外这里顺手收掉了两处历史问题：
 *   1. ReviewClient 有一份**自己的** playBuzz（220Hz 单音），与练习页的
 *      双音 buzz 完全不同 —— 同一个产品里「错了」的声音却不一样；
 *   2. 那份实现每次按键都 `new AudioContext()`，浏览器对 AudioContext 数量
 *      有上限（Chrome 约 6 个/页），长时间复习会把上下文耗光后彻底静音。
 * 现在全站共用一个惰性创建的 AudioContext。
 *
 * 开关默认开，保证不改变现有用户听到的声音。
 */

export const SFX_STORAGE_KEY = "typenow_sfx_enabled"

/**
 * 解析存下来的开关值。默认开，脏数据也回落到开 ——
 * 静默把声音关掉是比「多响一次」糟糕得多的失败。
 */
export function parseSfxEnabled(raw: string | null): boolean {
  if (raw === null) return true
  if (raw === "0" || raw === "false") return false
  return true
}

/** 当前是否开启音效。SSR / 无 localStorage 时按默认开处理。 */
export function isSfxEnabled(): boolean {
  if (typeof window === "undefined") return true
  try {
    return parseSfxEnabled(window.localStorage.getItem(SFX_STORAGE_KEY))
  } catch {
    return true
  }
}

/** 写入音效开关。localStorage 不可用（隐私模式）时不抛异常，只是不持久化。 */
export function setSfxEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return
  // 值没变就不通知：快照不变还通知，useSyncExternalStore 会白白重渲染一轮
  if (isSfxEnabled() === enabled) return
  try {
    window.localStorage.setItem(SFX_STORAGE_KEY, enabled ? "1" : "0")
  } catch {
    /* ignore */
  }
  notify()
}

// ── 订阅（useSyncExternalStore）────────────────────────────────────────────
//
// 设置面板有两个入口（练习页内的 SettingsModal 与全局 GlobalSettingsModal），
// 它们必须显示同一个状态。用 effect 里 setState 读 localStorage 会同时踩两个坑：
// 首屏水合不一致，以及两处开关各说各话。订阅式读值把这两件事一次解决。

const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of listeners) listener()
}

/** 订阅开关变化，返回取消订阅函数。 */
export function subscribeSfxEnabled(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 客户端快照。返回布尔字面量，值不变时引用天然相等。 */
export function getSfxEnabledSnapshot(): boolean {
  return isSfxEnabled()
}

/** 服务端/首屏快照：恒为默认开，保证 SSR 输出与客户端首帧一致。 */
export function getSfxEnabledServerSnapshot(): boolean {
  return true
}


// ── Web Audio ────────────────────────────────────────────────────────────────

let audioCtx: AudioContext | null = null

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null
  if (!isSfxEnabled()) return null
  try {
    if (!audioCtx) audioCtx = new AudioContext()
    /*
      移动端（iOS Safari / Android Chrome）只给「用户手势里」创建的
      AudioContext 放行，其余情况一律建出 `state === "suspended"` 的哑上下文。
      平板上更明显：用户点开输入框到真正敲下第一个字母之间常常超过手势的
      几秒时限，首次创建发生在 `input` 事件里 —— 那不是激活触发点，
      上下文就此一直挂着 suspended，听感就是「完全没有按键音」。
      所以每次取上下文都顺手恢复一次，成败都不影响练习。
    */
    if (audioCtx.state === "suspended") {
      void audioCtx.resume().catch(() => {
        /* 没有用户手势时恢复会被拒绝，忽略即可 */
      })
    }
    return audioCtx
  } catch {
    return null
  }
}

/**
 * 提前解锁音效上下文 —— 练习页挂载时调一次。
 *
 * 只在真正的手势里建/恢复上下文，之后所有音效复用同一个。监听用
 * `once` + `capture`：注册一次即可，不拦截业务事件，也不常驻监听器。
 */
let unlockBound = false

export function primeSfxAudio(): void {
  if (typeof window === "undefined" || unlockBound) return
  unlockBound = true
  const unlock = () => {
    const ctx = getCtx()
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => {
        /* ignore */
      })
    }
  }
  for (const type of ["pointerdown", "touchstart", "keydown"] as const) {
    window.addEventListener(type, unlock, { capture: true, once: true, passive: true })
  }
}

/**
 * 击键音的最小间隔（毫秒）。
 *
 * 硬性下限 `if (gap < 40) return`（40ms ≈ 支持 25 次/秒 的快速输入）。
 * 别自己另调这个数字：打字快的人一秒敲 10~15 次，40ms 的窗口刚好把
 * 「同一个字的连击」和「正常连续输入」分开，调大了会漏音、调小了会嗡嗡响。
 */
const TYPING_SOUND_MIN_GAP_MS = 40

let lastTypingSoundAt = -Infinity

/**
 * 1. 击键音（playTyping）。
 *
 * 这里不用音频文件、直接落回 playTick 的合成音色（用户已确认改用合成音），
 * 但必须保留那层 40ms 节流：没有节流的话，按住一个键不放或是快速连打，
 * 每个字符都会叠一层音，听感是噪音而不是打字声。
 */
export function playTyping(): void {
  const now = typeof performance !== "undefined" ? performance.now() : Date.now()
  if (now - lastTypingSoundAt < TYPING_SOUND_MIN_GAP_MS) return
  lastTypingSoundAt = now
  playTick()
}

/** 1. 字符输入 / 词确认 —— 干脆的咔哒声 */
export function playTick(): void {
  const ctx = getCtx()
  if (!ctx) return
  const now = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.type = "sine"
  osc.frequency.setValueAtTime(2400, now)
  osc.frequency.exponentialRampToValueAtTime(1800, now + 0.02)
  gain.gain.setValueAtTime(0.3, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03)
  osc.start(now)
  osc.stop(now + 0.03)
}

/** 2. 敲错 —— 尖锐的双音提示 */
export function playBuzz(): void {
  const ctx = getCtx()
  if (!ctx) return
  const now = ctx.currentTime
  ;[800, 600].forEach((freq, i) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.type = "triangle"
    const t = now + i * 0.08
    osc.frequency.setValueAtTime(freq, t)
    gain.gain.setValueAtTime(0.24, t)
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.08)
    osc.start(t)
    osc.stop(t + 0.1)
  })
}

/**
 * 4. 答错音（playError）。
 *
 * 这段音效是**合成**的，不是音频文件，参数如下：
 * sawtooth 400Hz → 200Hz 指数下滑 0.3s，增益 0.15 → 0.01 指数衰减。
 * 注意用 `gain.gain.setValueAtTime(0.15, now)` 起手而不是从 0 渐入，
 * 起音是硬的 —— 这正是它听起来像"错误提示音"而不是"音符"的原因。
 */
export function playError(): void {
  const ctx = getCtx()
  if (!ctx) return
  const now = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.frequency.setValueAtTime(400, now)
  osc.frequency.exponentialRampToValueAtTime(200, now + 0.3)
  osc.type = "sawtooth"
  gain.gain.setValueAtTime(0.15, now)
  gain.gain.exponentialRampToValueAtTime(0.01, now + 0.3)
  osc.start(now)
  osc.stop(now + 0.3)
}

/** 3. 整句完成 —— 明亮的上升琶音 */
export function playChime(): void {
  const ctx = getCtx()
  if (!ctx) return
  const now = ctx.currentTime
  const notes = [880, 1109, 1319, 1760] // A5, C#6, E6, A6
  notes.forEach((freq, i) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.type = "sine"
    const t = now + i * 0.08
    osc.frequency.setValueAtTime(freq, t)
    gain.gain.setValueAtTime(0.001, t)
    gain.gain.linearRampToValueAtTime(0.24, t + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.25)
    osc.start(t)
    osc.stop(t + 0.25)
  })
}

// ── 完成音效：直接播放音频文件（哇学社同款）────────────────────────────────
//
// 为什么不用 WebAudio 合成：用户明确要「哇学社的音效」。句子完成是它
// `success` 组里 0.6s 的短音，课时完成是 `finish` 组里 2.3s 的长音 ——
// 两段都是从它前端包里的资源地址取的，放在 public/sfx 下。
//
// 缓存 Audio 实例：完成音会随每句/每课触发，重复 new Audio 会不断创建
// 解码器；同一 src 只建一次，play() 前把 currentTime 归零以支持连播。

const FILE_CACHE = new Map<string, HTMLAudioElement>()

/** 播放一个音频文件；总开关关闭 / 浏览器拒绝自动播放时静默失败。 */
export function playSoundFile(src: string, volume = 0.7): void {
  if (!isSfxEnabled() || typeof Audio === "undefined") return
  try {
    let audio = FILE_CACHE.get(src)
    if (!audio) {
      audio = new Audio(src)
      audio.preload = "auto"
      FILE_CACHE.set(src, audio)
    }
    audio.volume = volume
    audio.currentTime = 0
    void audio.play().catch(() => {
      /* 未获得用户手势时浏览器会拒绝，忽略即可 */
    })
  } catch {
    /* 资源缺失/解码失败不影响练习 */
  }
}

/** 句子练习完成：短促庆祝音（0.6s）。 */
export function playSentenceComplete(): void {
  playSoundFile("/sfx/sentence-success.mp3", 0.65)
}

/** 整课练习完成：稍长的庆祝音（约 2.3s）。 */
export function playLessonComplete(): void {
  playSoundFile("/sfx/lesson-complete.mp3", 0.75)
}

/**
 * 整课完成的新音（2026-11，4.0s 的拇指琴五声上下行）。
 *
 * 为什么另开一个入口、而不是把 playLessonComplete 的文件路径改掉：
 *   1. 旧资源是老站那套 2.3s 的 `finish` 音，用户嫌不够好听；但资源与入口
 *      留着无妨（单测钉着它），要换的只是「练习页真的会响的那一个」；
 *   2. 两代音共存时排错最省事：听到旧的 2.3s，就说明调用点没换干净。
 *
 * 音源是本地合成的，版权干净（第二批生成脚本
 * docs/waxueshe-compare/gen-sfx2.mjs，候选 14-kalimba-warm）。第一批 6 条用户
 * 不满意，第二批换了 Freeverb 混响 / 真立体声 / ADSR 包络重做，用户在 15 条里选的 14。
 * 响度与句子短音（sentence-success）不打架。
 */
export function playLessonFinish(): void {
  playSoundFile("/sfx/lesson-finish.mp3", 0.7)
}
