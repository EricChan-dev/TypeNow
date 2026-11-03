import { readFileSync } from "node:fs"
import { join } from "node:path"
import { splitPhonetic } from "@/lib/phonetic-split"

/**
 * ECDICT 本地词库（`db/seed/ecdict-words.tsv`）。
 *
 * ── 为什么要有它 ──────────────────────────────────────────────────────────
 * 主上游 freedictionaryapi（Wiktionary 派生）的中文极薄：`arm` 五个义项里
 * 只有一条中文「武器」。而 ECDICT 给的是 `n. 手臂, 袖子, 狭长港湾, 武器 /
 * vt. 武装, 装备 / vi. 武装起来`，还附带考纲、柯林斯星级、词频序号、完整变位。
 *
 * ── 为什么是本地文件而不是接口 ─────────────────────────────────────────────
 * 查词是高频路径，出网一次抖一下用户就多等两秒。本地查表是零网络、零限流、
 * 毫秒级，而且断外网也能用。文件按我们的语料裁过（43,758 个词形里能解析的
 * 33,702 个），不是 ECDICT 全量库 —— 全量 770,609 条里大部分我们永远用不到。
 *
 * ── 音标为什么是"有条件地给"──────────────────────────────────────────────
 * ECDICT 的音标不属于本站那套 48 音标表：它用 `i`/`u`/`a`/`ɔ` 这类写法
 * （`now` 是 `nau`、`eyes` 是 `ai`），`splitPhonetic()` 认不出来，界面上会
 * 变成一串"未知符号"。实测 33,702 行里只有 **31.37%** 能被完整切分。
 *
 * 所以这里**只放行能完整切分的**（`phonetic`），切不了的原样留在
 * `phoneticRaw` 里备查。宁可少给，也不给一串连不上点的符号 ——
 * 要真正提覆盖率得先做一套经过校验的音素映射表，那是另一件事。
 *
 * 数据来源与授权见 `db/seed/README.md`（ECDICT，MIT，© 2025 Linwei）。
 */

export type EcdictSource = "ecdict" | "lemma" | "morph"

export interface EcdictForm {
  /** 中文标签，如「复数」「过去式」 */
  label: string
  word: string
}

export interface EcdictEntry {
  /** 按词性分组的中文释义，如 ["n. 手臂, 袖子", "vt. 武装, 装备"] */
  zh: string[]
  /** 本站 48 音标体系下可完整切分的音标；切不了就是 null */
  phonetic: string | null
  /** ECDICT 原样音标，仅供排查，**不要直接渲染** */
  phoneticRaw: string | null
  /** 柯林斯星级 1–5，0/空表示没有 */
  collins: number | null
  /** 牛津 3000 核心词 */
  oxford: boolean
  /** 原始考纲码：zk gk cet4 cet6 ky toefl ielts gre */
  tags: string[]
  /** 考纲中文标签：中考 / 高考 / 四级 … */
  tagLabels: string[]
  /** 词频序号（bnc 与 frq 里较小且非零的那个） */
  rank: number | null
  bnc: number | null
  frq: number | null
  /** 词形变化，已去重、已翻成中文标签 */
  forms: EcdictForm[]
  source: EcdictSource
}

/** 考纲码 → 中文。顺序即展示顺序。 */
const TAG_LABELS: Record<string, string> = {
  zk: "中考",
  gk: "高考",
  cet4: "四级",
  cet6: "六级",
  ky: "考研",
  toefl: "托福",
  ielts: "雅思",
  gre: "GRE",
}
const TAG_ORDER = ["zk", "gk", "cet4", "cet6", "ky", "toefl", "ielts", "gre"]

/**
 * `exchange` 字段的形变类型码。
 *
 * 只收有中文说法的；`0`（原形）和 `1`（原形的变体标记）不展示 ——
 * 前者是自身，后者是给程序做反查用的，对用户没有信息量。
 */
const FORM_LABELS: Record<string, string> = {
  p: "过去式",
  d: "过去分词",
  i: "现在分词",
  "3": "第三人称单数",
  s: "复数",
  r: "比较级",
  t: "最高级",
}

function parseForms(exchange: string): EcdictForm[] {
  if (!exchange) return []
  const byWord = new Map<string, string[]>()
  for (const part of exchange.split("/")) {
    const idx = part.indexOf(":")
    if (idx <= 0) continue
    const code = part.slice(0, idx)
    const word = part.slice(idx + 1).trim()
    const label = FORM_LABELS[code]
    if (!label || !word) continue
    const labels = byWord.get(word) ?? []
    if (!labels.includes(label)) labels.push(label)
    byWord.set(word, labels)
  }
  return [...byWord.entries()].map(([word, labels]) => ({ label: labels.join("/"), word }))
}

function parseTags(raw: string): string[] {
  const codes = raw.split(/\s+/).filter(Boolean)
  return TAG_ORDER.filter((t) => codes.includes(t))
}

function toNumber(raw: string): number | null {
  const n = Number(raw)
  // ECDICT 用 0 表示"没有这个词频"，不是"第 0 名"
  return Number.isFinite(n) && n > 0 ? n : null
}

/** 音标能否被本站切分器完整认出来（有 `unknown` 就不算） */
function tokenizable(phonetic: string): boolean {
  if (!phonetic) return false
  const tokens = splitPhonetic(phonetic)
  if (tokens.length === 0) return false
  // 必须至少含一个真正的音素，否则 `ɔː` 这种只有一个音的也算过了
  return tokens.every((t) => t.kind !== "unknown")
}

let cache: Map<string, EcdictEntry> | null = null
let loadFailed = false

function load(): Map<string, EcdictEntry> {
  if (cache) return cache
  if (loadFailed) return new Map()

  const map = new Map<string, EcdictEntry>()
  try {
    const path = join(process.cwd(), "db", "seed", "ecdict-words.tsv")
    const text = readFileSync(path, "utf8")
    const lines = text.split("\n")
    lines.shift() // header
    for (const line of lines) {
      if (!line) continue
      const cols = line.split("\t")
      const word = cols[0]
      if (!word) continue
      const raw = cols[1] ?? ""
      const tags = parseTags(cols[6] ?? "")
      const bnc = toNumber(cols[7] ?? "")
      const frq = toNumber(cols[8] ?? "")
      const ranks = [bnc, frq].filter((x): x is number => x !== null)
      map.set(word, {
        zh: (cols[3] ?? "").split("¦").filter(Boolean),
        phonetic: tokenizable(raw) ? raw : null,
        phoneticRaw: raw || null,
        collins: toNumber(cols[4] ?? ""),
        oxford: (cols[5] ?? "") === "1",
        tags,
        tagLabels: tags.map((t) => TAG_LABELS[t]),
        rank: ranks.length > 0 ? Math.min(...ranks) : null,
        bnc,
        frq,
        forms: parseForms(cols[9] ?? ""),
        source: (cols[2] as EcdictSource) || "ecdict",
      })
    }
  } catch {
    // 文件缺失不该让查词挂掉：降级成"没有补充数据"，主链路照常。
    loadFailed = true
    return new Map()
  }

  cache = map
  return map
}

/** 精确查（调用方应先把词归一成小写）。查不到返回 null。 */
export function lookupEcdict(word: string | null | undefined): EcdictEntry | null {
  const w = (word ?? "").trim().toLowerCase()
  if (!w) return null
  return load().get(w) ?? null
}

/** 词库规模，给测试和排查用 */
export function ecdictSize(): number {
  return load().size
}
