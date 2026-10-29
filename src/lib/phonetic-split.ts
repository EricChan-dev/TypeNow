import { PHONEME_GROUPS, type Phoneme } from "./phonetics"

/**
 * 把一个词的音标串切成「一个个可点的音素」。
 *
 * 存在的理由：站内的音标以前都是一整串死文本（`/ɡʊd/`），用户看得出是音标，
 * 但看不出**哪个符号发什么音**。切成一格一格之后，点 `ʊ` 就能单独听到它，
 * 这是「不会读 → 记不住 → 默写全错」这条链上最便宜的一环。
 *
 * 切分要点只有两条，都是踩过的坑：
 *   1. **最长匹配优先**：`tʃ` 必须抢在 `t` 前面、`iː` 必须抢在 `i` 前面，
 *      否则 `tʃɜːtʃ` 会被切成 t/ʃ/ɜ/ː/t/ʃ 六个碎片。
 *   2. **`ɡ` 与 `g` 是两个码位**：音标惯例写 U+0261 `ɡ`，而我们的 48 音标表里
 *      存的是 ASCII `g`。不归一的话，词典返回的 `ɡʊd` 里那个 `ɡ` 会变成"未知符号"。
 */

export type PhoneticTokenKind = "phoneme" | "stress" | "break" | "unknown"

export interface PhoneticToken {
  kind: PhoneticTokenKind
  /** 原样字符（渲染保留原字形，`ɡ` 不要被写成 `g`） */
  raw: string
  /** 归一后的音标，只有 `kind === "phoneme"` 才有 */
  ipa?: string
}

/**
 * 码位别名：原样字符 → 音标表里的规范写法。
 *
 * 只收真正会出现的差异：`ɡ`(U+0261) 是英式词典的常规写法，`ɹ` 是严式记音的 r。
 * 不做"近似音"归并（`ɚ` 不当 `ə`）—— 那会让用户点到一个发音并不对应的音素。
 */
const ALIAS: Record<string, string> = {
  "ɡ": "g",
  "ɹ": "r",
}

/** 重音符号：不发音，只影响节奏，所以单独成一类（渲染时轻一点） */
const STRESS = new Set(["ˈ", "ˌ"])
/** 分隔与括注：原样渲染，不可点 */
const BREAK = new Set([".", "-", "‿", "/", "[", "]", "(", ")", " "])

const SYMBOLS = new Map<string, string>()
for (const group of PHONEME_GROUPS) {
  for (const item of group.items) SYMBOLS.set(item.ipa, item.ipa)
}

/** 按长度倒序，保证 `tʃ` / `iː` / `eɪ` 这类双码位音素先被匹配 */
const SYMBOL_KEYS = [...SYMBOLS.keys()].sort((a, b) => b.length - a.length)

const PHONEME_BY_IPA = new Map<string, Phoneme>()
for (const group of PHONEME_GROUPS) {
  for (const item of group.items) PHONEME_BY_IPA.set(item.ipa, item)
}

/** 按音标取音素数据（拿它的名字、记忆法、示例词） */
export function phonemeFor(ipa: string): Phoneme | null {
  return PHONEME_BY_IPA.get(ALIAS[ipa] ?? ipa) ?? null
}

/**
 * 切分。`/ɡʊd/` 这种带斜杠的输入会把斜杠切成 `break`，
 * 由调用方决定显示不显示 —— 这里不擅自吞掉，否则「有斜杠/没斜杠」的两种
 * 数据源渲染出来会不一样。
 */
export function splitPhonetic(input: string | null | undefined): PhoneticToken[] {
  const text = (input ?? "").trim()
  if (!text) return []

  const tokens: PhoneticToken[] = []
  let i = 0

  while (i < text.length) {
    let matched: string | null = null
    for (const key of SYMBOL_KEYS) {
      if (text.startsWith(key, i)) {
        matched = key
        break
      }
    }
    if (matched) {
      tokens.push({ kind: "phoneme", raw: matched, ipa: matched })
      i += matched.length
      continue
    }

    const ch = text[i]
    const alias = ALIAS[ch]
    if (alias) {
      tokens.push({ kind: "phoneme", raw: ch, ipa: alias })
    } else if (STRESS.has(ch)) {
      tokens.push({ kind: "stress", raw: ch })
    } else if (BREAK.has(ch)) {
      tokens.push({ kind: "break", raw: ch })
    } else {
      tokens.push({ kind: "unknown", raw: ch })
    }
    i += 1
  }

  return tokens
}
