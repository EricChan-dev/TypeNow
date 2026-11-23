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
 * · 清单现在 8,309 个词（换源前 10,501）。少掉的 2,192 个是外部池里没有的
 *   （`school`/`cat`/`zoo`/`family`/`sister`/`go` 这类常见词都在里面），
 *   属于这次换源的净损失，补图要靠后续自己生成。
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
 * 取某个词的配图地址；没有就返回 null。
 *
 * 返回 null 时**不要渲染占位块** —— 空占位比没有图更难看（这条是 WordDetailCard
 * 早先删掉 16:9 灰块时定下的，见该文件头注释）。
 */
export function getWordImage(word: string | null | undefined): string | null {
  const key = String(word ?? "").trim().toLowerCase()
  if (!key) return null
  return WORD_IMAGES[key]?.url ?? null
}

/** 供单测/审计：当前有多少个词有图。 */
export function wordImageCount(): number {
  return Object.keys(WORD_IMAGES).length
}
