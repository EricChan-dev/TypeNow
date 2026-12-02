/**
 * 练习页配图的**整课预取**。
 *
 * 用户的诉求（2026-11）：进入一节课就把这一课会用到的图**按顺序**缓存掉，
 * 第 1 张存完立刻存第 2 张，而不是「练到这句才去拿这句的图」。理由很直白：
 * 练到某句才请求，网络抖一下就是一个空白块，而配图恰恰是那句的唯一提示。
 *
 * 起点是**当前这句**，不是第一句（2026-11 用户追问：按进度直接进第 5 句时，
 * 还从第 1 句开始缓存就不对了）。所以队列从 `currentIndex` 起向前排到课尾，
 * 再回头补前面那几句 —— 学生接下来的路径永远是队头。
 *
 * 为什么串行（同一时刻只有一张在飞）：配图是**锦上添花**，不能跟当前这句的
 * 音频、判定接口抢带宽。串行 + 空闲调度（见 `prefetchImageSequence`）能保证
 * 「现在正在练的这张」永远排在队首。
 *
 * 这一层把「要拿哪些图」做成纯函数，方便单测；真正发请求的部分单独一个
 * 函数，并且可以随时取消（换课 / 关开关 / 卸载）。
 */

import { resolvePracticeImage } from "@/lib/practice-image"
import type { PosTaggedWord } from "@/lib/word-pos"

/**
 * 预取的输入：要么只有英文（老调用方），要么带上词性。
 *
 * 为什么允许两种形态：页面那边手里有整条 `Sentence`（含 `words` 词性），整句阶段
 * 出不出图要靠词性判断（见 `lib/practice-image`）；而单测与别的调用方只关心
 * 「这句英文会配哪张图」。混成一种结构反而让老调用方被迫造 `{ english }`。
 */
export type PrefetchSentenceInput =
  | string
  | { english: string | null | undefined; words?: readonly PosTaggedWord[] | null }
  | null
  | undefined

/** 把两种输入形态收成 `{ english, words }`，下面只处理这一种。 */
function normalizeInput(item: PrefetchSentenceInput): {
  english: string | null | undefined
  words: readonly PosTaggedWord[] | null
} {
  if (item && typeof item === "object") return { english: item.english, words: item.words ?? null }
  return { english: item, words: null }
}

/**
 * 一节课要预取的图地址，**按句子顺序、已去重**。
 *
 * 去重很关键：词图是按单词命名的，一课两百句里同一个 `book.webp` 可能出现
 * 十几次；不去重会白白发起十几次重复请求（虽然有缓存，仍要走一遍解码）。
 *
 * 判定与页面上的显示**同源**（`resolvePracticeImage`），所以永远不会出现
 * 「预取了但显示的是另一张」——两张图各回各家的那种错位最难查。
 */
export function practiceImageUrls(
  sentences: readonly PrefetchSentenceInput[],
  available: ReadonlySet<string>,
  options: {
    startIndex?: number
    allowWordImages?: boolean
    wordFallbackPos?: "noun-only" | "any"
  } = {},
): string[] {
  const total = sentences.length
  const start = total > 0 ? Math.min(Math.max(options.startIndex ?? 0, 0), total - 1) : 0
  const seen = new Set<string>()
  const urls: string[] = []
  // 从 start 绕一圈回到 start 前一位：恢复进度到第 5 句时，第 5 句的图排在最前，
  // 第 1~4 句的图排到最后（它们已经被练过了，但缓存留着不亏，回头复习就是瞬时）。
  for (let i = 0; i < total; i += 1) {
    const { english, words } = normalizeInput(sentences[(start + i) % total])
    // 词图兜底默认与页面同源（`PRACTICE_WORD_IMAGE_FALLBACK_ENABLED`，P0 关）：
    // 页面不出词图时这里也不该预取，否则白占带宽。
    const image = resolvePracticeImage(english, null, available, words, {
      allowWordImages: options.allowWordImages,
      // 与页面同源：热度课放宽到全部实词（见 lib/course-image-tier），
      // 冷门课保持 noun-only。不传时维持各自默认。
      wordFallbackPos: options.wordFallbackPos,
    })
    if (!image) continue
    if (seen.has(image.url)) continue
    seen.add(image.url)
    urls.push(image.url)
  }
  return urls
}

/** 预取句柄：换课/关开关时调 `cancel()`，让还没发的那几张不再发。 */
export interface ImagePrefetchHandle {
  cancel(): void
}

/** `navigator.connection` 的类型在 lib.dom 里还是实验性的，这里自己收窄。 */
interface NetworkInformationLike {
  saveData?: boolean
  effectiveType?: string
}

/**
 * 串行预取一组图片地址：一张 settle（成功或失败）后立刻排下一张。
 *
 * 调度用 `requestIdleCallback`（有就用），让浏览器先干完当前帧的活 ——
 * 用户明确说过「空闲就缓存就行」。没有这个 API 的浏览器退回 `setTimeout 0`。
 *
 * 失败不重试、不报错：某张图取不到就是取不到，页面该显示时 `onError`
 * 会把整块卸载（不留空框），预取层没必要再喊一遍。
 */
export function prefetchImageSequence(
  urls: readonly string[],
  options: { onSettled?: (url: string) => void } = {},
): ImagePrefetchHandle {
  let cancelled = false
  let current: HTMLImageElement | null = null

  const schedule = (fn: () => void) => {
    if (cancelled) return
    if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(fn, { timeout: 1200 })
    } else {
      setTimeout(fn, 0)
    }
  }

  const step = (index: number) => {
    if (cancelled || index >= urls.length) return
    const el = new Image()
    current = el
    // 低优先级：不跟当前这句的图/音频抢带宽。
    el.fetchPriority = "low"
    el.decoding = "async"
    const settle = () => {
      el.onload = null
      el.onerror = null
      current = null
      // 成功失败都算「settle」：失败的那张不重试，但也别让上层反复把它排进队。
      options.onSettled?.(urls[index])
      schedule(() => step(index + 1))
    }
    el.onload = settle
    el.onerror = settle
    el.src = urls[index]
  }

  schedule(() => step(0))

  return {
    cancel() {
      cancelled = true
      if (current) {
        // 断掉在飞的那张，别让它继续占带宽。
        current.onload = null
        current.onerror = null
        current.src = ""
        current = null
      }
    },
  }
}

/** 省流量模式下不预取（用户自己开了省流量，就别替他下几十张图）。 */
export function shouldPrefetchImages(): boolean {
  if (typeof navigator === "undefined") return false
  const conn = (navigator as Navigator & { connection?: NetworkInformationLike }).connection
  if (!conn) return true
  if (conn.saveData) return false
  const type = conn.effectiveType ?? ""
  // 2g / slow-2g 下预取只会拖慢当前这句。
  return !/(^|-)2g$/.test(type)
}
