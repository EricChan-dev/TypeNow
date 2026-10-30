/**
 * 音标口型图（静态资源）
 *
 * 素材来源：用户提供的《CC English 音标表》PDF（Lesson 2-9，共 48 个音标）。
 * 每张图是 PDF 里「发音要领」整格的无损截图 —— 左边是口腔剖面（口型图），
 * 右边是「请记住：字母组合」与两条 ★ 发音说明，所以它自带文字描述，
 * 不需要再单独配一段文案。
 *
 * 为什么不放 CDN：48 张 webp 合计约 1.4MB，跟 Next 静态资源一起发即可；
 * 放 CDN 反而要额外维护一份上传流程（口型视频/音频在 CDN 是因为体积大）。
 *
 * 文件名用 ASCII slug（IPA 字符做文件名在部分静态服务/CDN 上会被转义或截断），
 * 映射表就是下面这张 SLUG —— 新增音标时两处一起加，别在 JSX 里手拼路径。
 */

/** IPA → 文件名（不含目录与扩展名） */
const SLUG: Record<string, string> = {
  // 单元音 12
  "iː": "ee",
  "ɪ": "ih",
  "e": "e",
  "æ": "ae",
  "ɑː": "aa",
  "ʌ": "ah",
  "ɔː": "aw",
  "ɒ": "o",
  "ɜː": "er",
  "ə": "uh",
  "uː": "oo",
  "ʊ": "uu",
  // 双元音 8
  "eɪ": "ei",
  "aɪ": "ai",
  "ɔɪ": "oi",
  "aʊ": "au",
  "əʊ": "ou",
  "ɪə": "ia",
  "eə": "ea",
  "ʊə": "ua",
  // 辅音 28
  p: "p",
  b: "b",
  t: "t",
  d: "d",
  k: "k",
  g: "g",
  f: "f",
  v: "v",
  s: "s",
  z: "z",
  "θ": "th",
  "ð": "dh",
  "ʃ": "sh",
  "ʒ": "zh",
  h: "h",
  r: "r",
  "tʃ": "ch",
  "dʒ": "j",
  ts: "ts",
  dz: "dz",
  tr: "tr",
  dr: "dr",
  m: "m",
  n: "n",
  "ŋ": "ng",
  l: "l",
  j: "y",
  w: "w",
}

/** 口型图目录（放在 public 下，随 Next 静态资源一起发） */
const MOUTH_BASE = "/phonetics/mouth"

/** 取某个音标的口型图地址；没有素材的音标返回 null（调用方自己决定要不要留白） */
export function phonemeMouthImage(ipa: string): string | null {
  const slug = SLUG[ipa]
  return slug ? `${MOUTH_BASE}/${slug}.webp` : null
}

/** 已配口型图的音标数量，用于「48 个音标都有口型图」这类文案和自检 */
export function phonemeMouthCount(): number {
  return Object.keys(SLUG).length
}
