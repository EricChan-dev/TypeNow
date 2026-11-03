import { PHONEME_GROUPS, type PhonemeType } from "@/lib/phonetics"
import { splitPhonetic } from "@/lib/phonetic-split"
import { phonemeAudioUrl, playPhonemeAudioAsync, stopPhonemeAudio } from "@/lib/phoneme-audio"

/**
 * 拼读（blending）—— 把音素一个个念出来，再连成整词。
 *
 * ── 这是什么东西 ──────────────────────────────────────────────────
 * 「拼读」是自然拼读法（phonics）里的核心动作，标准呈现是三段递进：
 *
 *     分音        连读        整词
 *     n  aʊ    →  naʊ    →   now
 *
 * 本站原来只做得到第一段：点 `n` 响 `n`，点 `aʊ` 响 `aʊ`，用户听不出这两个音
 * 连起来就是 `now`。
 *
 * ── 为什么第三段用整词 TTS，而不是"合成"一个 naʊ ──────────────────
 * 48 条素材是**孤立单音**，按顺序播只能得到「n…aʊ」，两声之间有真实断层，
 * 拼不出融合后的音节。而单音节词的整词发音**本身就是那个音节**，所以第三段
 * 直接播整词（有道 TTS）—— 零新素材、零后端改动，且它同时是**校准器**：
 * 用户听完前两段再听整词，才知道「连起来到底怎么念」。
 *
 * 多音节词（banana）第三段不等于某个音节，所以这里**只放行单音节词**：
 * 元音（含双元音）恰好一个才算数。
 */

export interface BlendStep {
  /** 在 `splitPhonetic()` 结果里的下标 —— 点播时要靠它高亮对应那一格 */
  tokenIndex: number
  /** 归一后的音标，如 `aʊ` */
  ipa: string
  /** 单音音频地址（48 条素材之一） */
  url: string
}

export interface BlendPlan {
  steps: BlendStep[]
}

const TYPE_BY_IPA = new Map<string, PhonemeType>()
for (const group of PHONEME_GROUPS) {
  for (const item of group.items) TYPE_BY_IPA.set(item.ipa, group.type)
}

const isVowel = (ipa: string): boolean => {
  const type = TYPE_BY_IPA.get(ipa)
  return type === "vowel" || type === "diphthong"
}

/**
 * 判断一段音标能不能拼读，能就返回步骤。
 *
 * 返回 null 的四种情况，都是"硬凑会误导"而不是"做不了"：
 *   1. 音素少于两个 —— 一个音没什么可拼的；
 *   2. 元音不止一个 —— 多音节词，第三段整词不等于任何一个音节；
 *   3. 一个元音都没有 —— `hmm` 这类，念不出音节；
 *   4. 某个音素缺单音素材 —— 中途回落成播例词会让拼读串味。
 */
export function analyzeBlend(text: string | null | undefined): BlendPlan | null {
  const raw = (text ?? "").trim()
  if (!raw) return null

  const tokens = splitPhonetic(raw)
  const steps: BlendStep[] = []
  let vowels = 0

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token.kind !== "phoneme") continue
    const ipa = token.ipa ?? token.raw
    if (isVowel(ipa)) vowels += 1
    const url = phonemeAudioUrl(ipa)
    if (!url) return null
    steps.push({ tokenIndex: i, ipa, url })
  }

  if (steps.length < 2) return null
  if (vowels !== 1) return null
  return { steps }
}

/** 拼读的节奏：段与段之间留的空隙，够听清又不像断气 */
export const BLEND_GAP_MS = 420

export interface BlendPlaybackOptions {
  /** 整词。第三段念它 */
  word: string
  accent?: "us" | "uk"
  gapMs?: number
  /**
   * 每一步的回调。`index` 是 `plan.steps` 的下标；
   * `plan.steps.length` 表示"开始念整词"；`null` 表示整段结束或被中断。
   */
  onStep?: (index: number | null) => void
}

/**
 * 播放一次拼读：逐个单音 → 停顿 → 整词。
 *
 * 中途被打断（用户又点了一次拼读、点了别的音素、组件卸载）时，靠模块级的
 * `playSeq` 让旧的那次立刻退出循环，不会出现两条序列互相插话。
 */
let playSeq = 0

/** 停止正在进行的拼读（组件卸载、切换词条时调用）。 */
export function stopBlend(): void {
  playSeq += 1
  stopPhonemeAudio()
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export async function playBlend(
  plan: BlendPlan | null,
  options: BlendPlaybackOptions,
): Promise<void> {
  if (!plan || plan.steps.length === 0 || !options.word) return
  const my = ++playSeq
  const gap = options.gapMs ?? BLEND_GAP_MS

  for (let i = 0; i < plan.steps.length; i++) {
    if (my !== playSeq) return
    options.onStep?.(i)
    await playPhonemeAudioAsync(plan.steps[i].url)
    if (my !== playSeq) return
    // 最后一段后面不用等 —— 整词马上接上，中间留白反而像断了
    if (i < plan.steps.length - 1) await sleep(gap)
  }

  if (my !== playSeq) return
  options.onStep?.(plan.steps.length)

  // 动态导入：这个模块本身要能在 node 环境的单测里被 import（analyzeBlend 是纯函数），
  // 而 useTTSSettings 是 "use client" 且有 React 依赖，静态引入会污染测试。
  const { globalSpeak, waitForSpeechEnd } = await import("@/lib/hooks/useTTSSettings")
  if (my !== playSeq) return

  const started = await globalSpeak(options.word, {
    youdaoVoice: options.accent === "uk" ? "youxiaoying" : "youyating",
    count: 1,
  })

  if (started) {
    await waitForSpeechEnd()
  } else {
    // 整词 TTS 没起来（有道的配额/网络/自动播放被拦）→ 用音标自己合成一次。
    // 拼读前三段都放出来了，第三段却哑掉，用户会以为"这个词念不出来"。
    await playIpaAudio(
      plan.steps.map((s) => s.ipa).join(""),
      options.accent === "uk" ? "en-gb" : "en-us",
    )
  }
  if (my === playSeq) options.onStep?.(null)
}

/**
 * 用音标合成音频（`/api/ipa/tts`，eSpeak）。
 *
 * 只在整词 TTS 失败时兜底用：拼读的价值全在"最后那一下是连起来的"，
 * 这一下没了，前三段白放。音质机械，但比没声音强。
 *
 * 失败一律静默 —— 兜底再失败就安静结束，不该弹出任何错误。
 */
async function playIpaAudio(ipa: string, voice: "en-gb" | "en-us"): Promise<void> {
  if (typeof window === "undefined" || typeof Audio === "undefined" || !ipa) return
  try {
    const res = await fetch(`/api/ipa/tts?ipa=${encodeURIComponent(ipa)}&voice=${voice}`)
    if (!res.ok) return
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    await new Promise<void>((resolve) => {
      const audio = new Audio(url)
      const done = () => {
        URL.revokeObjectURL(url)
        resolve()
      }
      audio.addEventListener("ended", done, { once: true })
      audio.addEventListener("error", done, { once: true })
      audio.play().catch(done)
    })
  } catch {
    /* 兜底失败就安静结束 */
  }
}
