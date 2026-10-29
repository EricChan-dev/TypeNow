/**
 * 48 个单音标音频清单（读 `src/data/phoneme-audios.json`，由
 * `scripts/ingest-phoneme-audio.ts` 生成，`scripts/upload-phoneme-videos.ts` 传 OSS）。
 *
 * ── 这是什么素材、跟视频什么关系 ────────────────────────────────────────────
 *
 * 视频（`phoneme-videos.json`，44 条）是**外教讲解**；这里是 48 条**孤立单音**录音，
 * 一句废话没有，就是那个音本身。两者的取舍不同：视频缺 `ts dz tr dr`（素材按英式
 * 44 音标录），而单音是完整 48 条 —— 因为它是我们自己按国内教材口径录的。
 *
 * ── 为什么点音素要优先播单音，而不是例词 ────────────────────────────────────
 *
 * 用户点 `ʃ` 的意图是"这个符号怎么念"，不是"哪个词里有它"。播 `sheep` 只能算近似的
 * 替代（没有单音素材时的兜底），现在有了单音就不该再兜底。详见 `PhoneticSymbols`。
 *
 * ── 为什么没有音频时不报错，而是返回 null ───────────────────────────────────
 *
 * 与视频同一条原则：素材可能分批补录、某条重录期间临时撤下，清单里少几条是
 * **正常状态**。拿不到就回落成播例词，功能不中断。
 */

import manifestRaw from "@/data/phoneme-audios.json"
import { PHONETICS_MEDIA_BASE } from "./phoneme-videos"

export interface PhonemeAudioRecord {
  /** 国际音标符号，如 `"ʃ"`。与 `phonetics.ts` 的 48 条一一对应。 */
  ipa: string
  /** ASCII slug，如 `"sh"`。与 `phoneme-slugs.ts` 一致。 */
  slug: string
  /** 带内容哈希的文件名，如 `"sh.3f2a1b7c.m4a"`。 */
  file: string
  durationSec: number
  bytes: number
}

interface PhonemeAudioManifest {
  version: number
  generatedAt: string | null
  audios: PhonemeAudioRecord[]
}

const manifest = manifestRaw as PhonemeAudioManifest

const byIpa = new Map<string, PhonemeAudioRecord>(
  (manifest.audios ?? []).map((a) => [a.ipa, a]),
)

/**
 * 取某个音素的单音音频地址；没有就返回 `null`（调用方回落成播例词）。
 *
 * 地址拼装口径与视频完全一致：清单只存文件名，CDN 前缀来自环境变量，
 * 这样换域名不用重新转码、不用重写清单。
 */
export function phonemeAudioUrl(ipa: string): string | null {
  const record = byIpa.get(ipa)
  return record ? `${PHONETICS_MEDIA_BASE}/audio/${record.file}` : null
}

/** 单音素材的覆盖情况，给测试与「素材缺失」提示用。 */
export function phonemeAudioCoverage(): { total: number; withAudio: number } {
  return { total: manifest.audios?.length ?? 0, withAudio: byIpa.size }
}

/**
 * 播放一段静态单音。
 *
 * ── 为什么要自己管一个 current ──────────────────────────────────────────────
 *
 * 连点三个音素时，`new Audio()` 会同时播三段，听起来像吵架。所以同一时刻只留一个：
 * 新的开始前先把上一个停掉。用模块级变量而不是 React state，是因为这个"当前音频"
 * 不属于任何一棵树 —— 词卡、弹层、查词页三处各有自己的组件实例，状态放组件里就
 * 拦不住跨组件的同时播放。
 */
let current: HTMLAudioElement | null = null

/** 停止正在播放的单音（切换页面、关闭弹层时用）。 */
export function stopPhonemeAudio(): void {
  if (current) {
    current.pause()
    current = null
  }
}

/**
 * 播一段单音，播不动就调 `onFail` 让调用方回落。
 *
 * 失败是真实存在的：CDN 偶发 404、用户网络断、浏览器自动播放策略拦截。
 * 这三种情况都不该让"点一下没反应"，所以兜底必须由调用方给。
 */
export function playPhonemeAudio(url: string, onFail?: () => void): void {
  if (typeof Audio === "undefined") {
    onFail?.()
    return
  }
  try {
    stopPhonemeAudio()
    const audio = new Audio(url)
    current = audio
    audio.addEventListener("ended", () => {
      if (current === audio) current = null
    })
    audio.play().catch(() => {
      if (current === audio) current = null
      onFail?.()
    })
  } catch {
    onFail?.()
  }
}
