#!/usr/bin/env tsx
/**
 * 算出句子配图的文件名。
 *
 * 用法：
 *   pnpm images:sentence-name "Whose toy boat is this?"
 *   pnpm images:sentence-name "句子一" "句子二"
 *
 * 句图用约定式命名（文件名 = 句子归一化后的哈希），生成脚本必须用**同一个**
 * 函数命名，否则运行时就找不到图。这里直接 import 运行时的实现，
 * 保证「打印出来的名字」与「练习页查找的名字」逐字一致 —— 不要在这里另写一份。
 */
import { SENTENCE_IMAGE_EXTS, normalizeSentenceKey, sentenceImageStem } from "../src/lib/sentence-images"

const args = process.argv.slice(2)
if (args.length === 0) {
  console.error("用法: pnpm images:sentence-name \"句子\" [更多句子...]")
  process.exit(1)
}

const ext = SENTENCE_IMAGE_EXTS[0]
for (const sentence of args) {
  const key = normalizeSentenceKey(sentence)
  const stem = sentenceImageStem(sentence)
  if (!key || !stem) {
    console.log(`(空句子) ${JSON.stringify(sentence)}  =>  跳过`)
    continue
  }
  console.log(`${key}  =>  ${stem}.${ext}`)
}
