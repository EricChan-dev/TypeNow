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
 * · 清单现在 8,309 个词（换源前 10,501；`word-image-keys.ts` 头部写的 10,451 是同一批资产的
 *   旧统计口径，两处对不上，但都不影响 8,309 这个当前值）。
 * · 少掉的 2,192 个恰恰是**入门词**：`school`/`cat`/`zoo`/`family`/`sister`/`go`/`day`/`dog`
 *   一个都没有（2026-11 拿生产库语料实测过）。外部池的选词口径和我们的教材词表是错位的，
 *   不是「池子小」而是「池子挑错了词」，所以主干词只能自己出图补。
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
 * 回滚只需把前缀改回 `words`。新池覆盖 8,309 个词。
 */
const REMOTE_BASE = cdnUrl("words-v2")

/**
 * 词图清单（2026-11 起只来自 typlingo 镜像）。
 *
 * 本地那 50 张（`public/images/words/`）按「取消我们现有词图」的要求从映射里摘掉，
 * 文件保留，恢复显示只需把 FILES 那段映射加回来。
 */
const REMOTE: readonly string[] = CDN_WORD_KEYS

export const WORD_IMAGES: Record<string, WordImageRef> = Object.fromEntries(
  REMOTE.map((word) => [word, { url: `${REMOTE_BASE}/${word}.webp`, width: W, height: H }] as const),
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
 * 把一个可能带词尾的词拆回原形候选，**按可信度排序**。
 *
 * 只做复数、-ing、-ed 三种，**不做 -er / -est**：那两条规则误伤率太高
 * （`flower` → `flow`、`grover` → `grove`，图会变成「流动」和「小树林」），
 * 而比较级本来就是低频词，不值得为它冒错图的风险。
 *
 * 复数先试：`houses` 既可能剥 `es` 也可能只剥 `s`，两个候选都给出，命中哪个用哪个。
 */
export function lemmaCandidates(key: string): string[] {
  if (LEMMA_DENY.has(key)) return []
  const out: string[] = []
  const push = (w: string) => {
    if (w.length >= 2 && w !== key && !out.includes(w)) out.push(w)
  }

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
export function getWordImage(word: string | null | undefined): string | null {
  const key = String(word ?? "").trim().toLowerCase()
  if (!key) return null
  const direct = WORD_IMAGES[key]?.url
  if (direct) return direct
  for (const candidate of lemmaCandidates(key)) {
    const url = WORD_IMAGES[candidate]?.url
    if (url) return url
  }
  return null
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
