/**
 * 练习页配图的选择规则（2026-11 用户定；2026-11-30 P0 收紧）：
 *
 *   **有句图显示句图；没有句图就默认不显示**（词图兜底默认关，见
 *   `PRACTICE_WORD_IMAGE_FALLBACK_ENABLED`）。
 *
 * 为什么收紧：句图是按**整句文本**命名的，画的就是这句话的场景，语义最准；
 * 词图是按**单词**命名的，本来指望它把覆盖率兜起来，但 2026-11-23 的「图片
 * 换源」把词图池换成了外部镜像，那批图其实是 typlingo 的**课程封面**：
 * `words-v2/milk.webp` 是「奶好」两个汉字、`bear.webp` 是一个搬纸箱子的
 * 女人。用户 2026-11-26 起的 5 条反馈全落在这一层，而且不是「画得不够贴切」，
 * 是**说了另一件事**——比不配图更误导。所以 P0 先关掉兜底，素材清洗完再
 * 逐个放行，不要整体重开。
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

/**
 * 练习页是否允许用「词图」兜底（2026-11-30：**保留**）。
 *
 * 曾经短暂全关过（P0 止血），用户否决：词图兜底要继续用，池子里的坏图靠
 * **人工逐词审核**清掉，不能因为池子脏就把整层摘掉。
 *
 * 这里继续留着开关是为了将来能按词灰度（审核过的白名单、未审核的黑名单），
 * 以及给单测显式指定行为；平时不要动它。
 */
export const PRACTICE_WORD_IMAGE_FALLBACK_ENABLED = true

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
 * @param options.allowWordImages 是否允许退到词图；默认取
 *                        `PRACTICE_WORD_IMAGE_FALLBACK_ENABLED`（关）。
 * @param options.wordFallbackPos 整句阶段词图兜底的词性口径：
 *                        `"noun-only"`（默认，2026-11 用户定）只认名词；
 *                        `"any"`（2026-12-02 热度课启用，见 lib/course-image-tier）
 *                        放宽到全部实词 —— 句图覆盖太低（热门课 ~5%），
 *                        功能句没有可画名词时宁可给一张贴切的词图。
 *                        挑词本身仍走 `fragmentImagePick` 的虚词过滤，
 *                        数词/抽象动词误配靠人工清池子。
 *
 * 返回 null 时**不要渲染占位块** —— 空占位比没图难看，这条从词图一直沿用。
 */
export function resolvePracticeImage(
  sentenceEnglish: string | null | undefined,
  fragmentText: string | null | undefined,
  available: ReadonlySet<string>,
  words?: readonly PosTaggedWord[] | null,
  options: { allowWordImages?: boolean; wordFallbackPos?: "noun-only" | "any" } = {},
): ResolvedPracticeImage | null {
  const allowWordImages = options.allowWordImages ?? PRACTICE_WORD_IMAGE_FALLBACK_ENABLED
  const sentenceUrl = getSentenceImage(sentenceEnglish, available)
  if (sentenceUrl) return { url: sentenceUrl, kind: "sentence" }

  // 词图兜底默认关（2026-11-30 P0）：缺句图就到此为止，宁可不显示图，
  // 也不拿「奶好」「搬箱子的女人」这种说了另一件事的图去误导用户。
  if (!allowWordImages) return null

  // 句图没有就退到词图。短语阶段用短语挑词（更贴当前在敲的内容，语义中心靠后），
  // 整句阶段用整句挑（主语是第一个名词，见 lib/fragment-image 的 nounOrder）。
  const pick = fragmentImagePick(fragmentText || sentenceEnglish, words, {
    nounOrder: fragmentText ? "rightmost" : "leftmost",
    allowLemmaFallback: options.wordFallbackPos === "any",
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

    2026-12-02 放宽口径：热度课传 `wordFallbackPos: "any"`（见
    `lib/course-image-tier`）后整句阶段也接受非名词实词 —— 用户反馈
    「没有画面」的功能句（如 `I noticed that.`）靠它兜住。 noun-only 仍是
    默认值，冷门课与老调用方行为不变。
  */
  if (!fragmentText && words && words.length > 0 && pick.pos !== "noun" && options.wordFallbackPos !== "any") return null

  const wordUrl = getWordImage(pick.word)
  if (wordUrl) return { url: wordUrl, kind: "word" }

  return null
}
