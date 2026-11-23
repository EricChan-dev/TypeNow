#!/usr/bin/env tsx
/**
 * 词图补齐生成器（智谱 glm-image）。
 *
 * 用法：
 *   npx tsx scripts/gen-word-images.ts --list=.word-images-build/list.json            # 跑整份清单
 *   npx tsx scripts/gen-word-images.ts --list=... --limit=5                            # 先跑 5 张看风格
 *   npx tsx scripts/gen-word-images.ts --list=... --only=dog,cat                       # 只重跑指定词
 *   npx tsx scripts/gen-word-images.ts --list=... --force                              # 重跑已存在的
 *
 * ── 为什么单独一个脚本，不复用 gen-sentence-images.ts ────────────────────────
 *
 * 句图脚本的输入是「手写的画面描述」，词图这边是「一次补上百个高频词」：
 * 场景描述靠 ecdict 释义自动拼（`buildScene`），人要管的只有「这个词到底该画什么」
 * 这一层的例外表（SCENE_OVERRIDES）。两者的续跑键、输出命名、失败重试口径都不同，
 * 硬塞进同一个脚本会让句图那条已经在跑的流水线变脆。
 *
 * ── 尺寸为什么是 620×349 ────────────────────────────────────────────────────
 *
 * 线上 `words-v2/` 里已有的 8,309 张就是这个尺寸（620×349，WebP，25~36KB），
 * 单词卡按 620 宽渲染。新图必须同尺寸同比例，否则同页几张图高度不一。
 * glm-image 只出 1280x704（≈16:9），先 3:2 出图再 cover 裁到 620×349。
 *
 * ── 为什么 8 秒一张 ─────────────────────────────────────────────────────────
 *
 * 2026-10-18 实测：glm-image 并发或快于 8s 连续请求会被限流（返回 429/空图）。
 * 串行 + gap 是这套流水线唯一稳的跑法，别为了快改小。
 */

import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { config as loadEnv } from "dotenv"

const ROOT = path.join(__dirname, "..")
loadEnv({ path: path.join(ROOT, ".env.local") })

// sharp 走 next 的 optionalDependency 锚点，与 gen-sentence-images.ts 同口径
const cwdRequire = createRequire(path.join(ROOT, "scripts", ".resolve-anchor.cjs"))
const sharp = createRequire(cwdRequire.resolve("next/package.json"))("sharp") as typeof import("sharp")

const OUT_DIR = path.join(ROOT, ".word-images-build")

const arg = (name: string): string | undefined => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit?.slice(name.length + 3)
}

const LIST_FILE = arg("list") ?? path.join(OUT_DIR, "list.json")
const MODEL = arg("model") ?? "glm-image"
const LIMIT = arg("limit") ? Number(arg("limit")) : Infinity
const ONLY = arg("only")?.split(",").map((s) => s.trim()).filter(Boolean)
const FORCE = process.argv.includes("--force")
const GAP_MS = Number(arg("gap") ?? 8000)

/** 与哇学社/句图同一套风格基线：深色粗描边、扁平纯色、浅色背景。 */
const STYLE_LEAD = "扁平卡通插画，深色粗描边，明亮纯色，浅色干净背景"

/** 输出规格，对齐 `words-v2/` 里已有的 8,309 张。 */
const OUT_W = 620
const OUT_H = 349

type Item = { word: string; zh: string; scene: string }

/**
 * 少数词的释义直接拼会画出错的东西，这里手工兜。
 * 键是词，值覆盖自动拼出来的 scene（只覆盖 scene，不动 zh）。
 */
const SCENE_OVERRIDES: Record<string, string> = {
  // 「just」的词典首义是「正好/仅仅」，直接画会变成抽象符号，改画一个明确场景
  just: "一个人刚好赶到公交车站，伸手拦下正要开走的公交车",
  some: "桌上摆着几颗糖果，一只手伸过去拿走其中两颗",
  all: "一排彩色气球整整齐齐挂满整面墙",
  more: "一个孩子抱着一大堆苹果，比旁边的小朋友多很多",
  very: "一个孩子举着一张画满星星的纸，笑得很夸张",
  too: "一个孩子背的书包鼓得快要撑破，东西装得太多了",
  then: "一条从左到右的时间线，左边是早晨的太阳，右边是夜晚的月亮",
  also: "两个孩子同时举起手，都在回答老师的问题",
  only: "一排小凳子中只有一把是红色的，其余都是灰的",
  each: "四个孩子每人手里各拿一个气球，颜色各不相同",
  even: "一个孩子把高高的积木塔搭得又稳又直，一块都没有倒",
  still: "一个孩子坐在椅子上安静地看书，窗外很吵闹",
  such: "一个孩子指着一朵特别大的向日葵，露出惊讶的表情",
  both: "两个孩子并排站着，双手同时举起两个相同的玩具",
  own: "一个孩子抱着一只属于自己的小狗，狗戴着自己的项圈",
  same: "两个孩子穿着完全一样的两件条纹上衣并排站着",
  enough: "一个碗里装满了米饭，米饭堆到碗口正好不再加",
  without: "一个孩子空着手站在雨中，没有伞",
  ever: "一个孩子仰头看着夜空，天上有很多过去的星星连成线",
  few: "桌子上只放了三颗草莓，显得很空",
  lots: "一张桌子上堆满了各种水果，多到放不下",
  ok: "一个孩子竖起大拇指，笑得很开心",
  lot: "一个空地上堆着一大堆彩色的球",
  hello: "一个孩子举起手向对面的人挥手打招呼",
  hi: "一个孩子抬起手向对面的人挥手打招呼",
  welcome: "一个人张开双臂站在门口欢迎客人进屋",
  thank: "一个孩子双手接过礼物，弯腰向对方道谢",
  please: "一个孩子双手合十，期待地看着妈妈手里的冰淇淋",
  yes: "一个孩子用力点头，同时竖起大拇指",
  best: "一个孩子站在领奖台最高处，举着金色的奖杯",
  most: "一个孩子抱着的糖果堆比另外两个孩子加起来还多",
  first: "一个孩子第一个冲过终点线，手里拿着写着 1 的号码牌",
  second: "一个孩子站在写着 2 的领奖台上，胸前挂着银牌",
  other: "一只手伸向三只并排的杯子，拿起最右边那一只",
  any: "一个孩子在一排水果前摊开双手，随意挑选其中任何一个",
  never: "一个孩子对着一块写着禁止符号的牌子摇头",
  always: "一个孩子每天早晨都在同一时间起床刷牙，窗外太阳升起",
  usually: "一个孩子放学后沿着同一条路走回家",
  often: "一个孩子一周里多次在同一张书桌前写作业",
  really: "一个孩子睁大眼睛，一脸非常惊讶的表情",
  again: "一个孩子把球捡回来，重新站回起点准备再投一次",
  almost: "一个杯子里的水快装到杯口，只差一点点",
  still: "一个孩子安静地坐着看书，身后是热闹的操场",
  // 动词里「一个人正在X」拼不通的（X 是裸语素、不是动作）：改写成具体场景
  go: "一个孩子背着书包朝前走路，脚步迈向前方",
  like: "一个孩子抱着一只小猫，脸上露出喜欢的表情",
  see: "一个孩子睁大眼睛望向远处的山和云",
  get: "一个孩子伸手从桌上拿起一个苹果",
  keep: "一个孩子双手小心地护着一只小鸟",
  show: "一个孩子把画好的画举起来给妈妈看",
  // 名词里释义太抽象、直接画会画成符号的
  name: "一个孩子指着门牌上写着自己名字的牌子",
  day: "太阳升起的白天，明亮的天空和街道",
  order: "一个人坐在餐厅里指着菜单点餐",
  present: "一个孩子双手捧着包装好的礼物盒递给妈妈",
  art: "一个孩子站在画架前用彩色笔画画",
  english: "一本翻开的书和一支铅笔，书上写着英文字母",
  // 数词：画数字本身没有意义，画「数出来的东西」更像一张词图
  one: "桌面上摆着一颗红苹果",
  two: "桌面上摆着两颗红苹果",
  three: "桌面上摆着三颗红苹果",
  four: "桌面上摆着四颗红苹果",
  five: "桌面上摆着五颗红苹果",
  six: "桌面上摆着六颗红苹果",
  seven: "桌面上摆着七颗红苹果",
  eight: "桌面上摆着八颗红苹果",
  nine: "桌面上摆着九颗红苹果",
  ten: "桌面上摆着十颗红苹果",
}

/** 释义里取第一个义项，去掉词性前缀与括号注释。 */
function firstSense(zh: string): string {
  // ecdict 的多义项用英文逗号分隔（`n. 学校, 鱼群, 门派`），第一个逗号前才是首义，
  // 不切会把一长串义项塞进提示词，模型就开始自由发挥。
  const raw = zh.split(/[,，；;¦|]/)[0] ?? zh
  return raw
    .replace(/^\s*(n|v|vt|vi|adj|adv|prep|pron|conj|num|art|int|aux|abbr|a|ad)\.\s*/i, "")
    .replace(/[（(][^）)]*[）)]/g, "")
    .replace(/\s+/g, "")
    .trim()
}

/** 从 zh 里认出词性，决定用哪种句式把释义变成画面。 */
function posOf(zh: string): "n" | "v" | "adj" | "adv" | "other" {
  // ecdict 里形容词还写作 `a.`、副词还写作 `ad.`，漏掉就会全部掉进 other 分支
  const m = /^\s*(n|v|vt|vi|adj|adv|a|ad)\./i.exec(zh)
  if (!m) return "other"
  const p = m[1].toLowerCase()
  if (p === "n") return "n"
  if (p === "v" || p === "vt" || p === "vi") return "v"
  if (p === "adj" || p === "a") return "adj"
  if (p === "adv" || p === "ad") return "adv"
  return "other"
}

/**
 * 释义 → 20~30 字的画面描述。
 *
 * 长度是硬的：句图那边用 464 张封面换来的教训是，提示词一长模型就开始自由发挥，
 * 30 字左右最稳。所以这里只在释义外面套一层最短的句式，不额外堆形容词。
 */
export function buildScene(word: string, zh: string): string {
  const override = SCENE_OVERRIDES[word]
  if (override) return override
  // 释义本身常以「的/地」结尾（`快乐的`、`小心地`），套进句式会变成「快乐的的」，
  // 所以先剥掉尾巴上的助词再拼。
  const sense = firstSense(zh).replace(/[的地得]+$/, "")
  if (!sense) return `用简洁画面表现英文单词 ${word} 的含义`
  const pos = posOf(zh)
  if (pos === "n") return `画面内容：${sense}`
  if (pos === "v") return `画面内容：一个人正在${sense}`
  if (pos === "adj") return `画面内容：一个${sense}的场景`
  if (pos === "adv") return `画面内容：一个人${sense}地做一件事`
  return `画面内容：${sense}的样子`
}

function apiKey(): string {
  const key = process.env.ZHIPU_API_KEY?.trim()
  if (!key) throw new Error("在 .env.local 里找不到 ZHIPU_API_KEY（智谱生图用这个，不是 DASHSCOPE）")
  return key
}

/** 出图。glm-image 只有固定几档尺寸，1280x704 是最接近 16:9 的一档。 */
async function genOne(item: Item): Promise<Buffer> {
  const prompt = `${STYLE_LEAD}。${item.scene}。画面铺满全幅。`
  const res = await fetch("https://open.bigmodel.cn/api/paas/v4/images/generations", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: MODEL, prompt, size: "1280x704", watermark_enabled: false }),
  })
  const json: any = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`HTTP ${res.status} ${JSON.stringify(json).slice(0, 240)}`)
  const url = json?.data?.[0]?.url
  if (!url) throw new Error(`响应里没有图片地址：${JSON.stringify(json).slice(0, 240)}`)
  return Buffer.from(await (await fetch(url)).arrayBuffer())
}

/** 1280x704 → 620×349 cover 裁切 + WebP，比例与既有词图一致。 */
async function toWebp(input: Buffer): Promise<Buffer> {
  return sharp(input)
    .resize({ width: OUT_W, height: OUT_H, fit: "cover", position: "centre" })
    .webp({ quality: 82 })
    .toBuffer()
}

async function main() {
  if (!fs.existsSync(LIST_FILE)) throw new Error(`清单不存在：${LIST_FILE}`)
  // 清单只要求 word + zh，scene 缺省时用 buildScene 现拼（例外表就留在本文件里，不散落到 JSON）
  const raw = JSON.parse(fs.readFileSync(LIST_FILE, "utf8")) as Array<Partial<Item>>
  const items: Item[] = raw.map((i) => ({
    word: String(i.word ?? "").toLowerCase(),
    zh: String(i.zh ?? ""),
    scene: i.scene?.trim() || buildScene(String(i.word ?? "").toLowerCase(), String(i.zh ?? "")),
  }))
  fs.mkdirSync(OUT_DIR, { recursive: true })

  let todo = items
  if (ONLY?.length) todo = items.filter((i) => ONLY.includes(i.word))
  if (!FORCE) todo = todo.filter((i) => !fs.existsSync(path.join(OUT_DIR, `${i.word}.webp`)))
  todo = todo.slice(0, LIMIT)

  console.log(`[main] 清单 ${items.length} 个词，本次待跑 ${todo.length} 个（model=${MODEL}，gap=${GAP_MS}ms）`)
  let ok = 0
  const failed: string[] = []

  for (let i = 0; i < todo.length; i++) {
    const item = todo[i]
    try {
      const buf = await genOne(item)
      fs.writeFileSync(path.join(OUT_DIR, `${item.word}.png`), buf)
      fs.writeFileSync(path.join(OUT_DIR, `${item.word}.webp`), await toWebp(buf))
      ok++
      console.log(`[${i + 1}/${todo.length}] ${item.word} ✓  ${item.scene}`)
    } catch (err) {
      failed.push(item.word)
      console.error(`[${i + 1}/${todo.length}] ${item.word} ✗  ${(err as Error).message}`)
    }
    if (i < todo.length - 1) await new Promise((r) => setTimeout(r, GAP_MS))
  }

  console.log(`\n[main] 成功 ${ok}/${todo.length}`)
  if (failed.length) {
    console.error(`[main] 失败：${failed.join(", ")}`)
    process.exit(1)
  }
}

// 只有被直接执行时才跑流水线；被 import（比如检查 scene 拼得对不对）时只导出函数
if (process.argv[1]?.includes("gen-word-images")) void main()
