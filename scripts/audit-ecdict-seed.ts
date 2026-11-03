/**
 * 体检 `db/seed/ecdict-words.tsv` 的音标能不能被本站切分器认出来。
 *
 * 为什么需要它：ECDICT 的音标列混着多种编码（ASCII 冒号、西里尔 schwa、
 * 甚至用 `ai`/`au` 这种 ASCII 双字母代替 `aɪ`/`aʊ`）。字符级检查看不出
 * 这类问题——`a` 和 `i` 各自都是合法字符——必须按 `splitPhonetic` 的
 * 切分结果看有没有 `unknown` 令牌。
 *
 * 用法：npx tsx scripts/audit-ecdict-seed.ts [--top 20]
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { splitPhonetic } from "../src/lib/phonetic-split"

const SEED = join(process.cwd(), "db", "seed", "ecdict-words.tsv")
const topArg = process.argv.indexOf("--top")
const TOP = topArg > -1 ? Number(process.argv[topArg + 1]) : 20

const lines = readFileSync(SEED, "utf8").split("\n")
const header = lines.shift()!.split("\t")
const phIdx = header.indexOf("phonetic")

let total = 0
let clean = 0
const bad: { word: string; phonetic: string; unknowns: string[] }[] = []
const unknownCounter = new Map<string, number>()

for (const line of lines) {
  if (!line) continue
  const cols = line.split("\t")
  const word = cols[0]
  const phonetic = cols[phIdx] ?? ""
  total += 1
  if (!phonetic) continue
  const tokens = splitPhonetic(phonetic)
  const unknowns = tokens.filter((t) => t.kind === "unknown").map((t) => t.raw)
  if (unknowns.length === 0) {
    clean += 1
    continue
  }
  bad.push({ word, phonetic, unknowns })
  for (const u of unknowns) unknownCounter.set(u, (unknownCounter.get(u) ?? 0) + 1)
}

const withPhonetic = total - lines.filter((l) => l && !(l.split("\t")[phIdx] ?? "")).length
console.log(`种子里共 ${total} 行，其中带音标 ${withPhonetic} 行`)
console.log(`可完整切分 ${clean} 行 = ${((clean / withPhonetic) * 100).toFixed(2)}%`)
console.log(`含 unknown 令牌 ${bad.length} 行`)
console.log("\nunknown 字符 top：")
;[...unknownCounter.entries()]
  .sort((a, b) => b[1] - a[1])
  .slice(0, TOP)
  .forEach(([ch, n]) => console.log(`  ${JSON.stringify(ch)}  ${n}`))
console.log("\n样例：")
bad.slice(0, 10).forEach((b) => console.log(`  ${b.word.padEnd(14)} ${b.phonetic}   → ${b.unknowns.join(" ")}`))
