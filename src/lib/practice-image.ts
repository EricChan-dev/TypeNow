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

import { fragmentImagePick } from "@/lib/fragment-image"
import { getSentenceImage } from "@/lib/sentence-images"
import { getWordImage } from "@/lib/word-images"
import type { PosTaggedWord } from "@/lib/word-pos"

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
 * @param words           当前句的 `Sentence.words`（带词性）。**整句阶段必须传**：
 *                        没有词性就无从判断「挑中的是不是名词」，见下。
 *
 * 返回 null 时**不要渲染占位块** —— 空占位比没图难看，这条从词图一直沿用。
 */
export function resolvePracticeImage(
  sentenceEnglish: string | null | undefined,
  fragmentText: string | null | undefined,
  available: ReadonlySet<string>,
  words?: readonly PosTaggedWord[] | null,
): ResolvedPracticeImage | null {
  const sentenceUrl = getSentenceImage(sentenceEnglish, available)
  if (sentenceUrl) return { url: sentenceUrl, kind: "sentence" }

  // 句图没有就退到词图。短语阶段用短语挑词（更贴当前在敲的内容，语义中心靠后），
  // 整句阶段用整句挑（主语是第一个名词，见 lib/fragment-image 的 nounOrder）。
  const pick = fragmentImagePick(fragmentText || sentenceEnglish, words, {
    nounOrder: fragmentText ? "rightmost" : "leftmost",
  })
  if (!pick) return null

  /*
    整句阶段只认名词（2026-11 用户定，问题原话：「他妹妹两岁了。的配图不对呀，
    怎么是个老头呢」）。

    原因：`His sister is two years old.` 里最靠右的实词是 `old`（表语形容词，
    意思是「……岁」），词图 `old.webp` 画的却是一位拄拐杖的老人；同类还有
    `two` / `five` / `three`（数词）和 `look`（抽象动词）。这类图不是「画得不够
    贴切」，而是**说了另一件事**，比不配图更误导。

    判据是「有没有词性信息」而不是「pos 是否等于 noun」：老数据缺 words 时
    （`pos` 全是 null）不能把所有图一次性删光，那种情况维持原来的宽松行为。
  */
  if (!fragmentText && words && words.length > 0 && pick.pos !== "noun") return null

  const wordUrl = getWordImage(pick.word)
  if (wordUrl) return { url: wordUrl, kind: "word" }

  return null
}
