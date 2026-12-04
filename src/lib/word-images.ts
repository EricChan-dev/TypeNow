/**
 * 单词配图清单（静态）。
 *
 * ── 2026-11 换源（当前状态）──────────────────────────────────────────────────
 *
 * 用户决定：**停用我们自己的词图，改用外部词图池**。映射现在只有一个来源：
 * `words-v2/` 下的词（按 `sha256(词)` 内容寻址，我们按自己的词表逐个 HEAD 探测后
 * 镜像到自家 OSS；清单见 `word-image-keys.ts`，由核对脚本逐个确认 CDN 200 后生成）。
 *
 * 旧的三批从映射里摘掉、OSS 文件一个没删：
 *   ① 本地 50 张（glm-image 生成，扁平粗描边）——`public/images/words/`；
 *   ② 早期课程场景图 54 张；③ 早期课件词典图 8000+（`words/` 前缀）。
 * 回滚 = 把 `REMOTE_BASE` 改回 `words`，并把 ①②③ 的映射加回 `WORD_IMAGES`。
 *
 * ── 规格与约定 ────────────────────────────────────────────────────────────────
 *
 * · 新图是 620×349 WebP（约 30–50KB），3D 卡通/Pixar 风格，画面无文字；
 * · **按词去重**：一个词全站共用一张，句子再怎么复用都不增加成本；
 * · 词条 key 一律小写；查词时先 normalize 再查表；
 * · 我们的词表本来就不收虚词（`the` 从来不在清单里），只有实词；
 *   即便哪天收进来，`fragment-image.ts` 的 SKIP 集合也会挡住它们，
 *   不会拿「给 the 配一个指书场景」这类装饰图去凑数。
 * · 2026-12-01 起清单 = typlingo 池 ∪ 自产 3D 词图 3,255 词（`word-image-manifest.json`，
 *   同键覆盖了 typlingo 里的旧图并新增了它缺的入门词）；两处统计口径见下文换源说明，
 *   运行时只需知道：manifest 词条按 1248×702 报，其余仍按 typlingo 的 620×349。
 * · typlingo 池原本缺的**入门词**：`school`/`cat`/`zoo`/`family`/`sister`/`go`/`day`/`dog`
 *   （2026-11 拿生产库语料实测过）——这些正是 12-01 词图批的选词来源（曝光表 3,323 词），
 *   现已由自产 3D 版补齐。
 * · `getWordImage` 会先用 `lemmaCandidates` 做词形回退（`watching`→`watch`、`rates`→`rate`），
 *   白捡一批变体；回退救不了的那些才是真要补的图。
 *
 * ── 为什么是一张静态映射，而不是数据库表 ──────────────────────────────────────
 *
 * 生产库给本地开发账号的权限是「仅 DML、无 DDL」（见 docs/ops-server-notes.md），
 * 建不了新表；而清单是静态的，用文件最省事、也能一条 revert 回滚。
 * 接口字段固定为 `imageUrl`，将来换到 `content_images` 表时前端不用改。
 *
 * ── 版权 ──────────────────────────────────────────────────────────────────────
 *
 * 外部图池的授权范围尚未书面确认，商用前需要法务过一遍；
 * 与旧批次同样属于未决状态。
 */
import { CDN_WORD_KEYS } from "./word-image-keys"
import { cdnUrl } from "./cdn"
import wordImageManifest from "../../public/word-image-manifest.json"

export interface WordImageRef {
  url: string;
  width: number;
  height: number;
}

/** 统一规格。新图源是 620×349（仍是 16:9，比旧图小一圈）。 */
const W = 620
const H = 349

/**
 * 词图 CDN 前缀（OSS `typenow-covers` 桶 `words-v2/` 前缀，经 cdn.typenow.cn）。
 *
 * 2026-11 换源：旧 `words/` 下的一万多张不再引用，文件仍留在桶里，
 * 回滚只需把前缀改回 `words`。
 * 2026-12-01：`words-v2/` 里同键覆盖了自产 3D 词图（见下），前缀不变。
 */
const REMOTE_BASE = cdnUrl("words-v2")

/**
 * 词图清单（两层来源，同前缀）：
 *
 * ① typlingo 镜像池（2026-11 起的唯一来源，620×349）——`CDN_WORD_KEYS`；
 * ② 自产 3D 词图（2026-12-01 批量生成 3,255 词，1248×702，`word-image-manifest.json`）。
 *
 * 两层在桶里**同键覆盖**：凡 manifest 里的词，`words-v2/<词>.webp` 已被 3D 版覆盖
 * （promote COPY + CDN 目录刷新），所以 manifest 词条的宽高必须按 1248×702 报，
 * 否则 `<img>` 会按旧尺寸渲染新图。没被覆盖的词仍是 typlingo 原图。
 */
const REMOTE: readonly string[] = CDN_WORD_KEYS

/** 自产 3D 词图清单（manifest names 是带 .webp 的文件名，去后缀得词）。 */
export const WORD_IMAGE_3D: readonly string[] = wordImageManifest.names.map((n) =>
  n.replace(/\.webp$/, ""),
)

/** 3D 词图统一规格（gpt-image-2.6 生成，1248×702 收窄）。 */
const W3D = 1248
const H3D = 702

/**
 * 2026-12-04 内容安全黑名单（中小学教育合规）：
 * 以下词图因存在暴露/内衣/抽烟/酗酒/武器/恐怖等问题已从 OSS 隔离下线，
 * 无论是否在 CDN_WORD_KEYS 或 word-image-manifest.json 中均禁止展示，
 * 直到经过人工审核的健康版本重新上线后再移出。
 */
export const WORD_IMAGE_DENY = new Set<string>([
  "hair", "breast", "underwear", "swimsuit", "bank",
  "door", "eh", "forget", "hallway", "hawaii", "limit", "locker", "newspaper", "ocean", "profitable",
  "slim", "somebody", "speechless", "stream", "textbook", "wins",
  "smoke", "smoking", "cigarette", "cigar", "drunk", "gun", "bomb", "ghost", "skull", "evil", "murderer", "vulgar",
])

export const WORD_IMAGES: Record<string, WordImageRef> = Object.fromEntries(
  [
    ...REMOTE.map((word) => [word, { url: `${REMOTE_BASE}/${word}.webp`, width: W, height: H }] as const),
    ...WORD_IMAGE_3D.map((word) => [word, { url: `${REMOTE_BASE}/${word}.webp`, width: W3D, height: H3D }] as const),
  ].filter(([word]) => !WORD_IMAGE_DENY.has(word)),
)

/**
 * 词形回退时**禁止**套用的词：规则会把它们切成另一个真词，图就完全错了。
 *
 * `daming`（大明，教材人名）按 -ing 规则会切出 `dam`（水坝）；
 * 这类误伤只能逐个记下来，靠规则本身分不清「人名」和「现在分词」。
 * 加词时务必确认「切出来的原形」确实是这张图想表达的东西。
 */
const LEMMA_DENY = new Set(["daming", "bing", "ming", "ling", "qing"])

/**
 * 比较级 / 最高级回退只认这份**白名单**里的原形。
 *
 * 为什么不用通用 `-er`/`-est` 规则：规则分不清「比较级」和「以 er 结尾的名词/动词」——
 * `flower` 会切成 `flow`（流动）、`teacher` 切成 `teach`（教）、`cleaner` 切成 `clean`。
 * 白名单 = 明确可分级、且清单里有图的形容词；新增前先确认 `hasWordImage(原形)` 为真，
 * 否则加了也拿不到图。`thin`/`fat`/`pretty` 虽可分级但清单里没有原形图，故不在白名单。
 */
const COMPARABLE = new Set([
  "big", "small", "long", "short", "tall", "high", "low", "deep", "fast", "slow",
  "old", "young", "warm", "cold", "hot", "cool", "dry", "wet", "dirty", "easy",
  "hard", "soft", "strong", "weak", "rich", "poor", "happy", "sad", "busy", "full",
  "cheap", "expensive", "nice", "great", "lovely", "cute", "smart", "clever", "quiet",
  "loud", "bright", "dark", "clear", "simple", "famous", "lucky", "healthy", "tired",
  "hungry", "thirsty", "heavy", "safe", "dangerous", "interesting", "boring", "funny",
  "huge", "quick", "wide", "narrow", "calm", "brave", "gentle", "lazy", "noisy", "sleepy", "angry", "fresh", "polite",
])

/**
 * `-ly` 里语义已经跑偏、不能套白名单原形的那几个。
 * `hardly` 是「几乎不」不是「努力地」，`highly` 是「非常」不是「高地」——这类必须显式挡住。
 */
const LY_DENY = new Set([
  "hardly", "highly", "shortly", "greatly", "lately", "nearly", "mostly", "barely", "merely", "rarely",
])

/**
 * 缺图词 → 清单里已有的词（同一所指才允许借图）。
 *
 * 清单只有 8,444 个原形，句子里的实词却有一万多种；**不新出图**的前提下，能做的只有
 * 把「同一个东西换了个说法」的词接到已有图上：`supermarket` 用 `shop`、`grandfather`
 * 用 `grandpa`、`sneakers` 用 `shoe`（下位但指的是同一类东西）。
 *
 * 判据只有一条 —— **用户看着词卡释义，这张图能不能代表这个词**。所以近义但不同所指的
 * 一律不收：`buffalo`↔`cow`（水牛不是奶牛）、`throne`↔`chair`（王座不是椅子）、
 * `fuzzy`↔`fur`（毛茸茸不是毛皮）、`eyecatching`↔`colorful`、`season`↔`spring`。
 * 宁可不配图，也不配错图（和 `flower`→`flow` 是同一条底线）。
 *
 * 词表来自 2026-11-23 的 2 万句抽样（`/tmp/word-image-gaps.csv`）里「真·实词」高频段。
 * 加词时确认 `hasWordImage(目标)` 为真，单测会逐条校验，避免写了空映射。
 */
export const WORD_IMAGE_ALIASES: Record<string, string> = {
  // 名词
  supermarket: "shop",
  test: "exam",
  classmate: "student",
  grandfather: "grandpa",
  grandmother: "grandma",
  flower: "rose",
  "t-shirt": "shirt",
  sneakers: "shoe",
  medication: "medicine",
  "e-pal": "friend",
  bookshop: "bookstore",
  "paper-cutting": "scissors",
  "part-time": "job",
  globalization: "earth",
  "high-speed": "train",
  demon: "monster",
  // 序数 → 数字（third 配 3 的图，比空白好，且不会指错概念）
  third: "three",
  fourth: "four",
  fifth: "five",
  seventh: "seven",
  // 形容词/动词
  pretty: "beautiful",
  rainy: "rain",
  snowy: "snow",
  chant: "sing",
}

/**
 * 不规则复数：`-s`/`-es` 规则切不出原形的那几个。
 *
 * 只收**单义**的（`leaves` 既是 leaf 的复数也是 leave 的三单，`halves` 同理，所以不收），
 * 否则「她离开家」会被配上叶子图。
 */
const IRREGULAR_PLURAL: Record<string, string> = {
  wolves: "wolf",
  teeth: "tooth",
  feet: "foot",
  mice: "mouse",
  geese: "goose",
  knives: "knife",
  wives: "wife",
  loaves: "loaf",
  men: "man",
  women: "woman",
  children: "child",
  oxen: "ox",
}

/**
 * 把一个可能带词尾的词拆回原形候选，**按可信度排序**。
 *
 * 只做复数、-ing、-ed，以及**白名单内**的 -er / -est。通用 -er/-est 规则误伤率太高
 * （`flower` → `flow`、`teacher` → `teach`），所以比较级只在 `COMPARABLE` 命中时才回退 ——
 * 这样 `colder` → `cold` 能出图，而 `flower` 依旧拿不到 `flow` 的图。
 *
 * 复数先试：`houses` 既可能剥 `es` 也可能只剥 `s`，两个候选都给出，命中哪个用哪个。
 */
export function lemmaCandidates(key: string): string[] {
  if (LEMMA_DENY.has(key)) return []
  const out: string[] = []
  const push = (w: string) => {
    if (w.length >= 2 && w !== key && !out.includes(w)) out.push(w)
  }

  // 不规则复数先走（`wolves` 用 -s 规则只会切出 `wolve`）。
  const irregular = IRREGULAR_PLURAL[key]
  if (irregular) push(irregular)

  // 复数。顺序有讲究：`rates` 剥 s 得 `rate`（对）、剥 es 得 `rat`（错图）；
  // 而 `boxes`/`passes`/`watches` 必须剥 es。所以先看词尾是不是咝音再决定优先剥哪个，
  // 两条候选都留着 —— 池子里常常只有其中一条命中。
  if (key.endsWith("ies")) push(key.slice(0, -3) + "y")
  if (key.endsWith("s") && !key.endsWith("ss")) {
    const sibilant = /(?:s|x|z|ch|sh)es$/.test(key)
    if (sibilant) {
      push(key.slice(0, -2))
      push(key.slice(0, -1))
    } else {
      push(key.slice(0, -1))
      push(key.slice(0, -2))
    }
  }

  if (key.endsWith("ing")) {
    const b = key.slice(0, -3)
    // 先试 +e：`hoping` → `hope` 是对的，若先试 `hop` 就会拿到「跳」的图。
    push(b + "e")
    // running → runn → run（双写辅音）
    if (b.length > 2 && b[b.length - 1] === b[b.length - 2]) push(b.slice(0, -1))
    push(b)
  }
  if (key.endsWith("ed")) {
    const b = key.slice(0, -2)
    // 先试只剥 d：`ranged` → `range`、`fined` → `fine`、`hoped` → `hope`；
    // 若先试剥 ed 会得到 `rang`/`fin`/`hop`，全是错图。
    push(key.slice(0, -1))
    if (b.length > 2 && b[b.length - 1] === b[b.length - 2]) push(b.slice(0, -1))
    push(b)
    push(b + "e")
  }

  // 比较级 / 最高级：只认白名单原形（见 COMPARABLE 注释）。
  // `happier`/`happiest` 先把 i 还原成 y；`nicer` 先试 +e（`nice`），`bigger` 再试双写脱一个。
  if (key.endsWith("ier") || key.endsWith("iest")) {
    const base = key.slice(0, key.endsWith("iest") ? -4 : -3) + "y"
    if (COMPARABLE.has(base)) push(base)
  }
  if (key.endsWith("er") || key.endsWith("est")) {
    const b = key.slice(0, key.endsWith("est") ? -3 : -2)
    for (const c of [b + "e", b, b.slice(0, -1)]) {
      if (COMPARABLE.has(c)) {
        push(c)
        break
      }
    }
  }

  // -ly 副词：同样只认白名单原形。`slowly`→`slow` 对，但 `hardly`/`highly`/`shortly`/`greatly`
  // 的语义已经跑偏（几乎不/非常/不久/大大地），必须排除，否则「几乎不」会被配上「努力」的图。
  if (key.endsWith("ly") && !LY_DENY.has(key)) {
    if (key.endsWith("ily")) {
      const adj = key.slice(0, -3) + "y"
      if (COMPARABLE.has(adj)) push(adj)
    }
    const adj = key.slice(0, -2)
    if (COMPARABLE.has(adj)) push(adj)
  }
  return out
}

/**
 * 取某个词的配图地址；没有就返回 null。
 *
 * 先查原词，再按 `lemmaCandidates` 回退到原形 —— 池子里有 `watch` 没有 `watching`，
 * 回退能让同一张图覆盖它的各种词形（2026-11 实测：详解池 903 张缺图里 504 张是这种）。
 *
 * 返回 null 时**不要渲染占位块** —— 空占位比没有图更难看（这条是 WordDetailCard
 * 早先删掉 16:9 灰块时定下的，见该文件头注释）。
 */
/**
 * 解析某个词最终命中的词图键名（直接命中 → 同指别名 → 词形还原）；都未命中返回 null。
 */
export function resolveWordImageKey(word: string | null | undefined): string | null {
  const key = String(word ?? "").trim().toLowerCase()
  if (!key) return null
  if (WORD_IMAGES[key]) return key
  const alias = WORD_IMAGE_ALIASES[key]
  if (alias && WORD_IMAGES[alias]) return alias
  for (const candidate of lemmaCandidates(key)) {
    if (WORD_IMAGES[candidate]) return candidate
  }
  return null
}

export function getWordImage(word: string | null | undefined): string | null {
  const resolved = resolveWordImageKey(word)
  return resolved ? WORD_IMAGES[resolved].url : null
}

/**
 * 这个词**本身**在不在清单里（不做词形回退）。
 *
 * 和 `getWordImage` 的区别是「查得到」vs「这个词自己有图」。拆句重组挑配图词时
 * 要的是后者：`apples` 靠回退能拿到 `apple` 的图，但挑词阶段应该收敛成 `apple`
 * 这个原形（清单只收原形），否则返回的词和清单对不上、覆盖率统计也会重复计数。
 */
export function hasWordImage(word: string | null | undefined): boolean {
  const key = String(word ?? "").trim().toLowerCase()
  return Boolean(key && WORD_IMAGES[key])
}

/** 供单测/审计：当前有多少个词有图。 */
export function wordImageCount(): number {
  return Object.keys(WORD_IMAGES).length
}
