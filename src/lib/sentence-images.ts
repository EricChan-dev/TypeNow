/**
 * 句子配图的**命名约定与查找**。
 *
 * ── 设计目标：素材放进去就显示，不改代码 ────────────────────────────────────
 *
 * 句图是「一句一张、不可复用」的资产，数量会随课程增长到成千上万。
 * 如果用静态清单（`{ 句子: 文件名 }`），每加一批图就要改一次代码并重新构建 ——
 * 这在「先攒素材、后批量上线」的节奏里是纯摩擦。
 *
 * 所以改成**约定式命名**：
 *
 *   文件名 = `hash(normalizeSentenceKey(句子))` + 扩展名
 *
 * 例如 `Whose toy boat is this?` → `a1b2c3d4e5f6.webp`。
 * 图片本体存 OSS（`typenow-covers` 桶 `sentences/` 前缀，经 cdn.typenow.cn），
 * 运行时从 `/api/sentence-images` 拿到清单里有哪些文件名，命中就用，
 * 没命中就返回 null（**不渲染占位块**）。
 *
 * 为什么不用「运行时拼 URL 让 404 兜底」：`next/image` 会先走 `/_next/image`
 * 让服务端去取文件，缺图时每条都是**一次服务端往返**。按目录清单先判存在，
 * 缺图时一个请求都不发。
 *
 * ── key 为什么是句子文本而不是 id ───────────────────────────────────────────
 *
 * 句子 id 是 UUID，内容重新导入就会变；按「归一化后的英文」做 key，只要句子
 * 文本不变就还能命中。归一化口径必须与生成脚本逐字一致，否则图全对不上。
 */

/**
 * 句图 CDN 地址前缀（OSS `typenow-covers` 桶 `sentences/` 前缀，经 cdn.typenow.cn）。
 *
 * 2026-10-26 起句图不再放 `public/images/sentences/`：1.18 万张 ≈ 684MB 会把
 * 仓库和部署产物撑大，而且主站没有 CDN，每张图都要走 ECS 的公网带宽。
 * 改存 OSS：文件名内容寻址、不可变 → `Cache-Control: immutable` 缓存一年。
 * 命名约定与清单机制不变；上传脚本
 * `docs/waxueshe-compare/oss-upload-sentences.mjs` 传图并生成
 * `public/sentence-image-manifest.json`（清单文件随仓库部署）。
 */
import { cdnUrl } from "./cdn"

/**
 * 2026-11 图源换成外部句图池（`sentences-v2/`）。
 *
 * 旧图集（`sentences/`，两万多张扁平插画）一个字节没删，只是不再被引用；
 * 回滚把目录名改回 `sentences` 即可。换源前统计过：外部池全站 13,585 张
 * 唯一句图里，只有 1,426 张的句子文本在我们库中，所以清单从 21,644 掉到 1,426。
 */
export const SENTENCE_IMAGE_BASE = cdnUrl("sentences-v2")

/** 支持的扩展名，按优先级排列（同一句有多种格式时取最靠前的）。 */
export const SENTENCE_IMAGE_EXTS = ["webp", "jpg", "png"] as const

/**
 * 句子文本归一化：小写、把非字母数字折成空格、压空格、trim。
 *
 * 撇号保留（`it's` 与 `its` 是两句不同的意思）；其余标点一律抹掉，
 * 因为导入源里同一个句子可能带弯引号、破折号、多余句点。
 */
export function normalizeSentenceKey(sentence: string | null | undefined): string {
  return (
    String(sentence ?? "")
      // 先把弯引号折成 ASCII 再过滤。少了这一步，`It’s` 会被下面的字符类
      // 折成 `it s`，与 `It's` 变成两个不同的 key —— 同一句话因为导入源的
      // 引号样式不同而查不到图，而且完全没有报错。
      .replace(/[\u2018\u2019\u201B\u2032]/g, "'")
      .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
      .toLowerCase()
      .replace(/[^a-z0-9' ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  )
}

/**
 * 句子 → 文件名主干：两个独立的 32 位 FNV-1a 拼成 16 位十六进制，取前 12 位。
 *
 * 为什么不用 32 位：句图规模按万计，32 位在 1 万条时的生日碰撞概率约 1%，
 * 一旦碰撞就是「A 句显示 B 句的图」，而且完全静默。两段独立 32 位合成 64 位，
 * 1 万条的碰撞概率约 3e-9，可以当不存在。
 *
 * 为什么不用 BigInt 的 64 位 FNV：`tsconfig` 的 target 低于 ES2020，
 * BigInt 字面量直接编译不过；为一个哈希去抬 target 不值得。
 * 也不用 `crypto.subtle`：它是异步的，而这里在 render/memo 里同步求值。
 */
function fnv1a32(str: string, seed: number): number {
  let h = seed >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    // Math.imul 保证 32 位乘法不丢精度（普通 * 会溢出到 double）
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

export function hashSentenceKey(key: string): string {
  // 第二段换一个种子，让两段的碰撞互不相关。
  const a = fnv1a32(key, 2166136261)
  const b = fnv1a32(key, (2166136261 ^ 0x9e3779b9) >>> 0)
  return (
    a.toString(16).padStart(8, "0") +
    b.toString(16).padStart(8, "0")
  ).slice(0, 12)
}

/** 某个句子对应的文件名主干（不含扩展名）。生成脚本与运行时共用。 */
export function sentenceImageStem(sentence: string | null | undefined): string | null {
  const key = normalizeSentenceKey(sentence)
  return key ? hashSentenceKey(key) : null
}

/**
 * 取某句的配图地址；目录里没有就返回 null。
 *
 * @param available 目录里实际存在的文件名集合（来自 `/api/sentence-images`）。
 *                  传空集合等价于「一张图都没有」。
 *
 * 返回 null 时**不要渲染占位块** —— 空占位比没图更难看，这条与词图一致。
 */
export function getSentenceImage(
  sentence: string | null | undefined,
  available: ReadonlySet<string>,
): string | null {
  if (available.size === 0) return null
  const stem = sentenceImageStem(sentence)
  if (!stem) return null
  for (const ext of SENTENCE_IMAGE_EXTS) {
    const name = `${stem}.${ext}`
    if (available.has(name)) return `${SENTENCE_IMAGE_BASE}/${name}`
  }
  return null
}

/**
 * 课时级开图门槛（2026-10-26 用户决议）。
 *
 * 句图按句匹配落地，覆盖天然稀疏——一门课里往往只有部分句子有图。用户反馈
 * 「有的句子有图有的句子没图，还不如没有」：碎图比没图更难看。所以练习端按
 * **课时**做全有或全无：课时内覆盖率 ≥ 门槛才整课开图，否则一句都不渲染。
 *
 * 门槛取 0.6 而不是更高：句图在课时内常成簇（同一单元的句子同源），60% 已能
 * 挡住「零星几张」的碎图态，又不至于把七成覆盖的好课时错杀。
 *
 * ── 2026-11 换图源后临时归零 ────────────────────────────────────────────────
 *
 * 新图集只有 1,426 张（旧 21,644 张的 6.6%），任何正门槛都会让**全部课时**不达标
 * —— 门槛在这里等于「一律不显示」。用户这一版明确要「能用哪些就用哪些」，
 * 所以先归零、有图就出；等图量补回来再恢复 0.6 的碎图保护。
 */
export const SENTENCE_IMAGE_LESSON_MIN_COVERAGE = 0

/**
 * 课时内能命中清单的句子占比。空清单或空课时返回 0（不开图）。
 * 纯函数：练习端在 memo 里对当前课时的句子数组整体求值一次，O(n) 哈希。
 */
export function lessonImageCoverage(
  sentences: ReadonlyArray<string | null | undefined>,
  available: ReadonlySet<string>,
): number {
  if (sentences.length === 0 || available.size === 0) return 0
  let withImage = 0
  for (const s of sentences) if (getSentenceImage(s, available)) withImage += 1
  return withImage / sentences.length
}

/**
 * 课时是否开图：覆盖率 ≥ {@link SENTENCE_IMAGE_LESSON_MIN_COVERAGE}。
 *
 * 先判「有图」（覆盖率 > 0）再比门槛：门槛归零后 `0 >= 0` 会让空清单/空课时
 * 也返回 true，练习端就会去渲染一个必然 404 的图位。
 */
export function lessonImagesEnabled(
  sentences: ReadonlyArray<string | null | undefined>,
  available: ReadonlySet<string>,
): boolean {
  const coverage = lessonImageCoverage(sentences, available)
  return coverage > 0 && coverage >= SENTENCE_IMAGE_LESSON_MIN_COVERAGE
}
