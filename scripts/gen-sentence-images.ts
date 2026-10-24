#!/usr/bin/env tsx
/**
 * 句子配图「小样」生成器（智谱），用于先验证风格、再决定要不要扩量。
 *
 * 用法：
 *   npx tsx scripts/gen-sentence-images.ts --preset=grade3-pep              # 跑预设的 10 句
 *   npx tsx scripts/gen-sentence-images.ts --preset=grade3-pep --force      # 重跑已存在的
 *   npx tsx scripts/gen-sentence-images.ts --preset=grade3-pep --only=1,4   # 只重跑指定序号
 *   npx tsx scripts/gen-sentence-images.ts --preset=grade3-pep --model=glm-image
 *   npx tsx scripts/gen-sentence-images.ts --preset=grade3-pep --style=water|gouache
 *
 * ── 风格基线从哪来（2026-10-25 实测）─────────────────────────────────────────
 *
 * 用户否掉了第一版水彩，要求「对齐哇学社」。实测哇学社的做法是：
 *
 *   GET https://api.waxueshe.com/api/v2/dictionary/manual/get?word=cat
 *   → data.pic = https://res.waxueshe.com/data/images/cat/<hash>.jpg
 *
 * 抽了 cat / apple / run / happy / teacher / the / about 七张，结论：
 *   · 1408×768（≈1.83:1），JPEG，60~90KB；
 *   · **2D 卡通插画**：深色粗描边、扁平明亮纯色、背景极简、无文字；
 *   · 是「**每个单词一张**」，不是「每个句子一张」—— 连 the/about 这种虚词都有图
 *     （内容无意义，纯装饰），所以它不按「可画性」筛词；
 *   · 图片挂在词典/单词卡上，复用于所有含该词的句子。
 *
 * 所以本脚本既能做句图、也能做词图；风格默认 cartoon（见 STYLES）。
 * 注意：cogview-3-flash 对「浅色干净背景」这句很敏感，不写就会出成深色静物。
 *
 * ── 为什么提示词这么短 ──────────────────────────────────────────────────────
 *
 * 这是 scripts/gen-remaining-covers.ts 用 464 张封面换来的教训：给万相写的那套
 * 「风格 + 场景 + 构图 + 空白约束 + 风格复述」约 290 字，在 cogview-3-flash 上
 * **整段失效**；130 字会把「老师带孩子看蜗牛」画成无关的水彩小镇，35 字反而准。
 * 所以这里只拼「风格 + 场景 + 画面铺满全幅」，并且把场景压到 20~30 字。
 *
 * ── 为什么不做「整句塞进提示词」 ────────────────────────────────────────────
 *
 * 直接喂英文原句，模型会试图把句子"写"进画面（CogView 画字基本是糊的），
 * 或者在多人多物的句子上崩掉。所以每一句都手工写一个「画面描述」，
 * 这一步是人工的、也是这套流程真正的成本所在 —— 不是 API 费。
 *
 * ── 输出 ────────────────────────────────────────────────────────────────────
 *
 *   .sentence-images-build/<preset>/<no>.png     原图（1248x832，3:2）
 *   .sentence-images-build/<preset>/<no>.webp    16:9 裁切（1248x702），给练习页用
 *   退出码非 0 = 有图没生成成功，已成功的保留、可续跑。
 */

import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { config as loadEnv } from "dotenv"

const ROOT = path.join(__dirname, "..")
loadEnv({ path: path.join(ROOT, ".env.local") })

// sharp 走 next 的 optionalDependency 锚点，与 gen-course-covers.ts 同口径
const cwdRequire = createRequire(path.join(ROOT, "scripts", ".resolve-anchor.cjs"))
const sharp = createRequire(cwdRequire.resolve("next/package.json"))("sharp") as typeof import("sharp")

const OUT_ROOT = path.join(ROOT, ".sentence-images-build")

const arg = (name: string): string | undefined => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit?.slice(name.length + 3)
}
const PRESET = arg("preset") ?? "grade3-pep"
const MODEL = arg("model") ?? "cogview-3-flash"
const STYLE_OVERRIDE = arg("style")
const FORCE = process.argv.includes("--force")
/** 输出子目录后缀。换风格对比时用 --tag=cartoon，别把上一批覆盖掉。 */
const TAG = arg("tag")
/** 从 JSON 读词表：[{word, zh, pos, scene}]，用于批量跑词图。 */
const WORDS_FILE = arg("words")
const ONLY = arg("only")?.split(",").map((s) => Number(s.trim())).filter(Number.isFinite)

/**
 * 风格基线。**短**是硬约束（见文件头）。
 * 词汇刻意避开「构图/留白/特写」这类导演术语 —— CogView 不认，还挤占场景描述的字数。
 */
const STYLES = {
  water: { name: "水彩手绘", lead: "水彩手绘插画，温暖治愈" },
  gouache: { name: "水粉厚涂", lead: "水粉厚涂插画，色彩明快" },
  flat: { name: "扁平矢量", lead: "扁平矢量插画，干净明快" },
  /**
   * 对齐哇学社。实测其词典配图（res.waxueshe.com/data/images/<词>/*.jpg）是
   * 1408×768 的 **2D 卡通插画**：深色粗描边、扁平明亮纯色、背景极简、无文字、
   * 单一主体居中。不是写实摄影，也不是水彩 —— 第一版按水彩做被用户否掉了。
   * 关键词刻意用「粗描边 / 扁平 / 纯色」这三个模型认识的说法。
   */
  cartoon: { name: "卡通插画", lead: "扁平卡通插画，深色粗描边，明亮纯色，浅色干净背景" },
}
type StyleKey = keyof typeof STYLES

interface Frame {
  no: number
  /** 原句（只做留档与人工核对，不进提示词） */
  en: string
  zh: string
  /** 画面描述：20~30 字，一个人/物/动作，别堆元素 */
  scene: string
  /** 画里有人物时必须写明「中国」，否则 CogView 默认出欧美人 */
  chinese: boolean
  style: StyleKey
}

/**
 * 预设：人教版三年级下册（PEP）—— 全站 learner_count 第一名（5,657 人）。
 *
 * 选句标准：**画面感**，不是句子难度。所以刻意跳过了 "What about your new class?"
 * 这类抽象问句，只留能一眼画出来的人/动物/食物/文具/玩具。
 * 10 句覆盖 Unit 1~6，用来检测「同一门课里风格会不会漂」。
 */
const PRESETS: Record<string, Frame[]> = {
  "grade3-pep": [
    {
      no: 1,
      en: "Nice to see you after school!",
      zh: "放学后见到你真高兴！",
      scene: "中国小学校门口，两个背书包的小学生放学后开心挥手",
      chinese: true,
      style: "cartoon",
    },
    {
      no: 2,
      en: "We are students in the same class.",
      zh: "我们是同一个班的学生。",
      scene: "中国小学教室，几个小学生坐在课桌前举手",
      chinese: true,
      style: "cartoon",
    },
    {
      no: 3,
      en: "The bear is big and fat.",
      zh: "这只熊又大又胖。",
      scene: "森林里一只又大又胖的棕熊坐着",
      chinese: false,
      style: "cartoon",
    },
    {
      no: 4,
      en: "The duck has a fat body and short legs.",
      zh: "这只鸭子身体胖胖的，腿短短的。",
      scene: "池塘边一只胖胖的白鸭子，腿很短",
      chinese: false,
      style: "cartoon",
    },
    {
      no: 5,
      en: "Look at the book on your desk.",
      zh: "看你桌子上的那本书。",
      scene: "明亮的书桌，桌面上一本摊开的彩色图画书",
      chinese: false,
      style: "cartoon",
    },
    {
      no: 6,
      en: "I see a pen and two books.",
      zh: "我看见一支钢笔和两本书。",
      scene: "木桌上放着一支钢笔和两本叠起来的书",
      chinese: false,
      style: "cartoon",
    },
    {
      no: 7,
      en: "Have some bread and milk.",
      zh: "吃些面包，喝点牛奶吧。",
      scene: "餐桌上放着切片面包和一杯牛奶",
      chinese: false,
      style: "cartoon",
    },
    {
      no: 8,
      en: "There is some rice in the bowl.",
      zh: "碗里有一些米饭。",
      scene: "暖米色背景，一只白瓷碗里盛满白米饭",
      chinese: false,
      style: "cartoon",
    },
    {
      no: 9,
      en: "Whose toy boat is this?",
      zh: "这是谁的玩具船？",
      // 第一版只写「木架子上放着一只旧木玩具船」，模型画成了一艘真人大小的大帆船
      // 停在海上 —— 没有参照物时它不会理解「玩具」的尺度。加上积木与「巴掌大」才收住。
      scene: "儿童房架子上摆着一只巴掌大的小木头玩具船，旁边有几块积木",
      chinese: false,
      style: "cartoon",
    },
    {
      no: 10,
      en: "I have fifteen books and two bags.",
      zh: "我有十五本书和两个包。",
      scene: "中国小学生的书桌，一摞书旁边放着两个书包",
      chinese: true,
      style: "cartoon",
    },
  ],
  /**
   * 与哇学社逐词对照。这 6 个词是直接从它公开词典接口抓到的同款
   * （cat/apple/run/happy/teacher/she），用来做「同词不同图」的并排比较。
   *
   * 刻意不含 the / about 这类虚词：哇学社给它们也配了图（the 是一碗苹果、
   * about 是玩耍的小男孩），但图与词毫无关系，纯装饰。我们的结论是虚词不配。
   */
  "words-waxueshe": [
    { no: 1, en: "cat", zh: "猫", scene: "一只橘色的猫趴在软垫上睡觉", chinese: false, style: "cartoon" },
    { no: 2, en: "apple", zh: "苹果", scene: "木桌上一个红苹果和一杯牛奶", chinese: false, style: "cartoon" },
    { no: 3, en: "run", zh: "跑", scene: "一只小狗在草地上奔跑", chinese: false, style: "cartoon" },
    { no: 4, en: "happy", zh: "开心的", scene: "一个开心的孩子笑着举起双手", chinese: false, style: "cartoon" },
    { no: 5, en: "teacher", zh: "老师", scene: "一位女老师拿着书站在教室黑板前", chinese: false, style: "cartoon" },
    { no: 6, en: "she", zh: "她", scene: "一个女孩在公园里笑着挥手", chinese: false, style: "cartoon" },
  ],
}

function apiKey(): string {
  const key = process.env.ZHIPU_API_KEY?.trim()
  if (!key) {
    throw new Error("在 .env.local 里找不到 ZHIPU_API_KEY（智谱生图用这个，不是 DASHSCOPE）")
  }
  return key
}

/** 出图。cogview-3-flash 只有固定几档尺寸，1248*832 是 3:2，后面再裁 16:9。 */
async function genOne(f: Frame): Promise<Buffer> {
  const style = (STYLE_OVERRIDE as StyleKey | undefined) ?? f.style
  const lead = STYLES[style]?.lead
  if (!lead) throw new Error(`未知风格：${style}（可选 ${Object.keys(STYLES).join(" / ")}）`)

  // 有人物的场景必须自带「中国」，否则 CogView 默认出欧美人（实测）。
  // 这里只做校验、不自动拼接 —— 拼错位置会把「中国小学教室」变成「教室中国小学」。
  if (f.chinese && !f.scene.includes("中国")) {
    throw new Error(`第 ${f.no} 句标了 chinese=true，但场景描述里没有「中国」`)
  }

  // 顺序固定：风格 → 场景 → 收尾句式。
  // 收尾用「画面铺满全幅」而不是「中景/特写」—— 后者实测会出过多留白和过暗画面。
  const prompt = `${lead}。${f.scene}。画面铺满全幅。`

  const res = await fetch("https://open.bigmodel.cn/api/paas/v4/images/generations", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey()}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      prompt,
      size: MODEL === "glm-image" ? "1280x704" : "1248x832",
      watermark_enabled: false,
    }),
  })
  const json: any = await res.json().catch(() => null)
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${JSON.stringify(json).slice(0, 240)}`)
  }
  const url = json?.data?.[0]?.url
  if (!url) throw new Error(`响应里没有图片地址：${JSON.stringify(json).slice(0, 240)}`)
  return Buffer.from(await (await fetch(url)).arrayBuffer())
}

/** 3:2 原图 → 16:9 裁切 + WebP。练习页槽位是 480px 宽，1248 已够 @2x。 */
async function toWebp(input: Buffer): Promise<Buffer> {
  const meta = await sharp(input).metadata()
  const w = meta.width ?? 1248
  const h = Math.round((w * 9) / 16)
  return sharp(input)
    .resize({ width: w, height: h, fit: "cover", position: "centre" })
    .webp({ quality: 82 })
    .toBuffer()
}

async function main() {
  let frames: Frame[]
  let name = PRESET
  if (WORDS_FILE) {
    const abs = path.resolve(ROOT, WORDS_FILE)
    const raw = JSON.parse(fs.readFileSync(abs, "utf8")) as Array<{ word: string; zh?: string; scene: string }>
    frames = raw.map((w, i) => ({
      no: i + 1,
      en: w.word,
      zh: w.zh ?? "",
      scene: w.scene,
      // 场景里已经写了「中国」才置 true，校验器会再确认一次，避免拼错位置
      chinese: String(w.scene ?? "").includes("中国"),
      style: "cartoon" as StyleKey,
    }))
    if (!frames.length) throw new Error(`${abs} 里没有词`)
    name = path.basename(abs, ".json")
  } else {
    const preset = PRESETS[PRESET]
    if (!preset) throw new Error(`没有这个预设：${PRESET}（有 ${Object.keys(PRESETS).join(" / ")}）`)
    frames = preset
  }
  const dir = path.join(OUT_ROOT, TAG ? `${name}-${TAG}` : name)
  fs.mkdirSync(dir, { recursive: true })

  const todo = frames.filter((f) => (ONLY ? ONLY.includes(f.no) : true))
  console.log(`[${name}] 共 ${todo.length} 张，模型 ${MODEL}，输出 ${dir}`)

  let ok = 0
  const failed: number[] = []
  for (let i = 0; i < todo.length; i++) {
    const f = todo[i]
    const pngPath = path.join(dir, `${f.no}.png`)
    const webpPath = path.join(dir, `${f.no}.webp`)

    if (!FORCE && fs.existsSync(webpPath)) {
      console.log(`  - ${f.no}. 已存在，跳过（--force 重跑）`)
      ok++
      continue
    }

    try {
      const buf = await genOne(f)
      fs.writeFileSync(pngPath, buf)
      fs.writeFileSync(webpPath, await toWebp(buf))
      ok++
      console.log(
        `  ✓ ${String(f.no).padStart(2)}. ${(MODEL === "glm-image" ? "" : "")}${f.en.slice(0, 46)}`,
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      failed.push(f.no)
      console.log(`  ✗ ${String(f.no).padStart(2)}. ${f.en.slice(0, 34)} → ${msg.split("\n")[0]}`)
      // 额度/限流类错误直接停，别把剩下几张各失败一遍
      if (/quota|额度|balance|Arrearage|too many|rate|429|1302/i.test(msg)) {
        console.log("\n[main] 判定为额度/限流问题，终止（已生成的保留，可续跑）")
        break
      }
    }

    // 串行节流。glm-image 必须 8s —— 2026-10-18 实测并发/过快会把账户打进
    // 1302「账户速率限制」窗口，之后即使单进程也会连续 429（见 gen-exam-covers.ts）。
    const gap = MODEL === "glm-image" ? 8000 : 3000
    if (i < todo.length - 1) await new Promise((r) => setTimeout(r, gap))
  }

  const webps = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((n) => n.endsWith(".webp")).sort((a, b) => parseInt(a) - parseInt(b))
    : []
  console.log(`\n[main] 成功 ${ok}/${todo.length}，目录现有 ${webps.length} 张 WebP`)
  if (failed.length) {
    console.log(`[main] 失败序号：${failed.join(",")}（可 --only=${failed.join(",")} 重跑）`)
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
