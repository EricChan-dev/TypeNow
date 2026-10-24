/**
 * 句子配图清单（静态）。
 *
 * ── 与词图（lib/word-images）的本质差别 ──────────────────────────────────────
 *
 * 词图按词去重、全站复用；**句图一句一张、不可复用**，所以它只适合少量精选句：
 * 这批 10 句是三年级下册里画面感最强的 10 句，用来验证「练习中显示配图」的效果。
 *
 * ── key 为什么是句子文本而不是 id ─────────────────────────────────────────────
 *
 * 句子 id 是 UUID，内容重新导入就会变；按「归一化后的英文」做 key，只要句子
 * 文本不变就还能命中。归一化口径见下方的 normalizeSentenceKey，必须与生成
 * 脚本 scripts/gen-sentence-images.ts 里的一模一样。
 *
 * ── 图片 ────────────────────────────────────────────────────────────────────
 *
 * 960×540 WebP（q82），单张约 45KB；源图是 glm-image 生成的卡通插画，
 * 风格对齐哇学社（扁平、粗描边、浅色背景、无文字）。
 */

/** 句子文本归一化：小写、标点折空格、压空格、trim。改这里必须同步重新生成图片。 */
export function normalizeSentenceKey(sentence: string | null | undefined): string {
  return String(sentence ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9' ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

const SENTENCE_IMAGES: Record<string, string> = {
  "nice to see you after school":
    "/images/sentences/f61dd99ff7.webp",
  "we are students in the same class":
    "/images/sentences/c91cc26baf.webp",
  "the bear is big and fat":
    "/images/sentences/842330d5a5.webp",
  "the duck has a fat body and short legs":
    "/images/sentences/81533d8411.webp",
  "look at the book on your desk":
    "/images/sentences/c0d0ab890a.webp",
  "i see a pen and two books":
    "/images/sentences/f135e7ad5a.webp",
  "have some bread and milk":
    "/images/sentences/b74f674235.webp",
  "there is some rice in the bowl":
    "/images/sentences/5c1fa094bd.webp",
  "whose toy boat is this":
    "/images/sentences/1290af8b50.webp",
  "i have fifteen books and two bags":
    "/images/sentences/13a294957c.webp",
}

/**
 * 取某句的配图；没有就返回 null。
 *
 * 返回 null 时**不要渲染占位块** —— 空占位比没图更难看，这条与词图一致。
 */
export function getSentenceImage(sentence: string | null | undefined): string | null {
  const key = normalizeSentenceKey(sentence)
  if (!key) return null
  return SENTENCE_IMAGES[key] ?? null
}

/** 供单测/审计：当前有多少句带图。 */
export function sentenceImageCount(): number {
  return Object.keys(SENTENCE_IMAGES).length
}
