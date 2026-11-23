#!/usr/bin/env tsx
/**
 * 重建 `src/lib/word-image-keys.ts`（CDN 词图清单）。
 *
 * 用法：
 *   npx tsx scripts/rebuild-word-image-keys.ts            # 只算差异，不写文件
 *   npx tsx scripts/rebuild-word-image-keys.ts --apply    # 真写
 *
 * ── 为什么是「并集」而不是「重扫 OSS」 ──────────────────────────────────────
 *
 * 清单的语义是「CDN 上确实有图」。老清单里的 8,309 个词是上一个脚本逐个 HEAD
 * 校验过的，重扫一遍要发 8,000+ 次 HEAD、还可能被限流。这次补图只新增词、不删词，
 * 所以「老清单 ∪ 本次上传的词」在语义上等价，而且幂等 —— 重跑多少遍都不变。
 *
 * ── 为什么要重新排版 ────────────────────────────────────────────────────────
 *
 * 文件是给人看也给人 diff 的：加几百个词如果挤在末尾，git diff 会变成一整块。
 * 排序 + 每行不超过 86 字，新增的词会落在字母序位置，review 时一眼能看出加了什么。
 */

import fs from "node:fs"
import path from "node:path"

const ROOT = path.join(__dirname, "..")
const KEYS_FILE = path.join(ROOT, "src", "lib", "word-image-keys.ts")
const BUILD_DIR = path.join(ROOT, ".word-images-build")
const LINE_WIDTH = 86

const APPLY = process.argv.includes("--apply")

function readExisting(): string[] {
  const text = fs.readFileSync(KEYS_FILE, "utf8")
  const m = /CDN_WORD_KEYS = `([\s\S]*?)`\.trim\(\)\.split/.exec(text)
  if (!m) throw new Error("解析不出 CDN_WORD_KEYS，文件结构变了？")
  return m[1].trim().split(/\s+/).filter(Boolean)
}

function wrap(words: string[]): string {
  const lines: string[] = []
  let cur = ""
  for (const w of words) {
    if (!cur) cur = w
    else if (cur.length + 1 + w.length <= LINE_WIDTH) cur += " " + w
    else {
      lines.push(cur)
      cur = w
    }
  }
  if (cur) lines.push(cur)
  return lines.join("\n")
}

function main() {
  const existing = readExisting()
  const fresh = fs.existsSync(BUILD_DIR)
    ? fs
        .readdirSync(BUILD_DIR)
        .filter((n) => n.endsWith(".webp"))
        .map((n) => n.slice(0, -5))
    : []

  const before = new Set(existing)
  const added = fresh.filter((w) => !before.has(w)).sort()
  const merged = [...new Set([...existing, ...fresh])].sort()

  console.log(`[main] 现有 ${existing.length}，本次产物 ${fresh.length}，新增 ${added.length}，合并后 ${merged.length}`)
  if (added.length) console.log(`[main] 新增：${added.join(" ")}`)

  if (!APPLY) {
    console.log("[main] 这是 dry-run，加 --apply 才写文件")
    return
  }

  const header = `/**
 * CDN 词图清单（**自动生成，别手改**）。
 *
 * 生成方式：\`scripts/import-typlingo-images.mts --plan\` 探测 typlingo by-text 池、
 * \`--apply\` 镜像到自家 OSS，再用 \`/tmp/verify.mjs\` 逐个 HEAD 校验后写出本文件。
 * 数据来源：OSS \`typenow-covers\` 桶 \`words-v2/\` 前缀的实际对象
 * （即「CDN 上确实有图」的词，不是「应该有的词」）。
 *
 * 2026-11 换源：从哇学社课件词典（\`words/\`，10,451 词）换成 typlingo 镜像
 * （\`words-v2/\`，8,309 词）。少了 2,142 个词——typlingo 那边本来就是随机的，
 * 11 个词返回的是 1.5KB 占位图，镜像时已剔除。
 *
 * 2026-11 补图：换源后教材主干词反而没有图（\`dog\`/\`school\`/\`day\` 全缺），
 * 按生产库语料频次补了 ${added.length} 个高频词（glm-image 自产 + 上传 \`words-v2/\`），
 * 清单由 8,309 涨到 ${merged.length}。
 *
 * 版权：图片是 typlingo 生成并托管的资产，法务结论出来前只做技术接入，不对外宣传。
 */

/** 空格分隔的词表，运行时拆成数组。 */
export const CDN_WORD_KEYS = \`
${wrap(merged)}
\`.trim().split(/\\s+/)
`
  fs.writeFileSync(KEYS_FILE, header)
  console.log(`[main] 已写入 ${path.relative(ROOT, KEYS_FILE)}（${merged.length} 个词）`)
}

void main()
