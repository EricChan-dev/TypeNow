/**
 * 48 个音标 → ASCII slug。
 *
 * ── 为什么需要这张表 ────────────────────────────────────────────────────────
 *
 * 音标符号（`iː` `ɜː` `θ` `ð` `ʃ` `ʒ` `ŋ` …）不是 ASCII。拿它们直接当文件名或
 * OSS 对象名会遇到三个麻烦：URL 里要百分号编码（`i%CB%90.mp4`）、部分 CDN /
 * 对象存储对非 ASCII key 的签名与回源行为不一致、命令行里随手一敲就对不上。
 *
 * 所以站内**一律用 slug 做文件名和对象名**，IPA 只留在 JSON 里当 label。
 * 这张表是唯一的真源：转码脚本、上传脚本、前端播放器都从它取，改名只改这里。
 *
 * ── 命名口径 ────────────────────────────────────────────────────────────────
 *
 * 优先用「拼写直觉」而不是语音学术语：`iː` → `i-long`（不是 `close-front`），
 * 因为出错时要靠文件名反推是哪个音，语音学术语对不上人的第一反应。
 * 只有无法用拼写表达的才用描述：`θ` → `th-voiceless`、`ð` → `th-voiced`、
 * `ə` → `schwa`、`ʌ` → `u-wedge`。
 *
 * ── 与 BBC 44 音标素材的差异 ────────────────────────────────────────────────
 *
 * 本站是**国内教材 48 音标**口径（20 元音 + 28 辅音），比英式 44 多四个破擦音：
 * `ts` `dz` `tr` `dr`。凡是只按 44 音标录的素材，这四个必然缺 —— 转码脚本会把
 * 它们列成「缺失」而不是报错，前端拿不到视频就回落成 SVG 口型图。
 */

/** IPA → URL/文件名安全的 slug。48 条，键必须在 `PHONEME_GROUPS` 里存在。 */
export const PHONEME_SLUGS: Record<string, string> = {
  // ── 单元音 12 ──
  "iː": "i-long",
  "ɪ": "i-short",
  "e": "e",
  "æ": "ae",
  "ɜː": "er-long",
  "ə": "schwa",
  "ʌ": "u-wedge",
  "ɔː": "o-long",
  "ɒ": "o-short",
  "ɑː": "a-long",
  "ʊ": "u-short",
  "uː": "u-long",
  // ── 双元音 8 ──
  "eɪ": "ei",
  "aɪ": "ai",
  "ɔɪ": "oi",
  "aʊ": "au",
  "əʊ": "ou",
  "ɪə": "ia",
  "eə": "ea",
  "ʊə": "ua",
  // ── 辅音 28 ──
  "p": "p",
  "b": "b",
  "t": "t",
  "d": "d",
  "k": "k",
  "g": "g",
  "f": "f",
  "v": "v",
  "s": "s",
  "z": "z",
  "θ": "th-voiceless",
  "ð": "th-voiced",
  "ʃ": "sh",
  "ʒ": "zh",
  "h": "h",
  "ts": "ts",
  "dz": "dz",
  "tr": "tr",
  "dr": "dr",
  "tʃ": "ch",
  "dʒ": "j",
  "l": "l",
  "r": "r",
  "m": "m",
  "n": "n",
  "ŋ": "ng",
  "j": "y",
  "w": "w",
}

/** 反查表，模块加载时一次性建好（48 条，成本可忽略）。 */
const SLUG_TO_IPA = new Map<string, string>(
  Object.entries(PHONEME_SLUGS).map(([ipa, slug]) => [slug, ipa]),
)

/** 48 个音标的规范顺序（与 `PHONEME_GROUPS` 一致：单元音 → 双元音 → 辅音）。 */
export const PHONEME_IPA_ORDER: string[] = Object.keys(PHONEME_SLUGS)

/** 取 slug；音标不在表里返回 `null`（调用方决定是报错还是跳过）。 */
export function slugOf(ipa: string): string | null {
  return PHONEME_SLUGS[ipa] ?? null
}

/** 反查：slug → IPA；不认识返回 `null`。 */
export function ipaOfSlug(slug: string): string | null {
  return SLUG_TO_IPA.get(slug) ?? null
}
