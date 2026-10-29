/**
 * 练习页配图的选择规则（2026-11 用户定）：
 *
 *   **有句图显示句图，没有句图显示词图，都没有就不显示。**
 *
 * 为什么是这个优先级：句图是按**整句文本**命名的，画的就是这句话的场景，
 * 语义最准；但它的覆盖只有 4.4%（全库 419999 个唯一句里 18605 句有图，
 * 素材已经榨干）。词图是按**单词**命名的，覆盖到一万多个词、短语阶段八个
 * 片段里有六个能配上，天生稠密。两层叠起来才既有「整句场景」的准，又有
 * 「短语配图」的密。
 *
 * 这一层是纯函数：不碰 React、不碰网络，句图清单由调用方传进来（来自
 * `/api/sentence-images`），词图清单是构建期就打在包里的静态表。所以
 * 判定顺序可以完整单测，不需要渲染。
 */

import { getFragmentImage } from "@/lib/fragment-image"
import { getSentenceImage } from "@/lib/sentence-images"

/** 图是哪一层来的 —— 只用于决定排版（整句图宽、词图小），不影响是否展示。 */
export type PracticeImageKind = "sentence" | "word"

export interface ResolvedPracticeImage {
  url: string
  kind: PracticeImageKind
}

/**
 * 挑一张该显示的图。
 *
 * @param sentenceEnglish 当前整句英文（句图的查表 key）
 * @param fragmentText    当前短语（拆句重组阶段才有；没给就用整句去挑词）
 * @param available       句图清单里实际存在的文件名集合，空集合 = 没有句图
 *
 * 返回 null 时**不要渲染占位块** —— 空占位比没图难看，这条从词图一直沿用。
 */
export function resolvePracticeImage(
  sentenceEnglish: string | null | undefined,
  fragmentText: string | null | undefined,
  available: ReadonlySet<string>,
): ResolvedPracticeImage | null {
  const sentenceUrl = getSentenceImage(sentenceEnglish, available)
  if (sentenceUrl) return { url: sentenceUrl, kind: "sentence" }

  // 句图没有就退到词图。短语阶段用短语挑词（更贴当前在敲的内容），
  // 整句阶段用整句挑（从右往左取第一个有图的实词，见 lib/fragment-image）。
  const wordUrl = getFragmentImage(fragmentText || sentenceEnglish)
  if (wordUrl) return { url: wordUrl, kind: "word" }

  return null
}
