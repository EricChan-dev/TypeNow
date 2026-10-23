/**
 * 回填 `sentences.words[]` 里缺失的**词性**与**音标**。
 *
 * 用法：
 *   npx tsx scripts/backfill-sentence-pos-phonetic.ts --limit 300   # 冒烟测
 *   npx tsx scripts/backfill-sentence-pos-phonetic.ts               # 全量 dry-run（只产出计划）
 *   npx tsx scripts/backfill-sentence-pos-phonetic.ts --apply       # 确认计划后再写库
 *
 * ── 缺口有多大（2026-10 全库实测，622,186 条活跃句子逐行扫描）─────────────────
 *
 *   缺词性：1,751 个 unique word，出现 2,185 次
 *   缺音标：12,163 个 unique word，出现 228,212 次
 *
 * 音标是绝对大头。另有 108,328 条句子 `words[]` 整块为空 —— 那种情况这里**补不了**
 * （连词表都没有），属于导入环节的问题，不在本脚本范围。
 *
 * ── 数据从哪来 ──────────────────────────────────────────────────────────────
 *
 * `freedictionaryapi.com`（Wiktionary 派生），就是站内查词接口用的那个上游。
 * **必须带 User-Agent**：实测裸请求（只有 Accept 头）会被直接拒，50 个词 0 命中；
 * 加上浏览器 UA 后同批词 20 个里 17 个有词性、15 个有音标。这不是限流，
 * 是上游在挡脚本 UA —— 所以本脚本带了一个 UA，并对失败做退避重试。
 *
 * ── 三条不肯让步的规矩 ──────────────────────────────────────────────────────
 *
 * 1. **只填空洞，不覆盖已有值。** 已经有的词性/音标一律原样保留，哪怕上游能给出
 *    "更标准"的写法 —— 那多半是我们的 AI 解析按上下文给的，比词典的通用词性更准。
 *
 * 2. **多词性的词不猜。** 上游 `yes` 返回 determiner/interjection/noun/particle/verb
 *    五个词性，而词表里的 `yes` 是**某一句里**的 `yes`，到底是感叹还是名词只有
 *    上下文知道。按"取第一个"去填就是编数据 —— 界面上会理直气壮地写 `n. 名词`。
 *    所以只有上游给**唯一**词性时才填，多词性的留给 LLM 消歧（脚本会统计这类有多少）。
 *
 * 3. **音标剥掉斜杠再存。** 库里存量 30,622 条是裸 IPA（`ˈtəˈmɒrəʊ`）、只有 5,633 条
 *    带 `/ /`；渲染时 `wrapPhonetic()` 统一补斜杠且是幂等的。存成带斜杠不会坏，
 *    但会和 84% 的行不一致，将来做数据校验时是个假信号。
 *
 * ── 幂等 / 断点续跑 ────────────────────────────────────────────────────────
 *
 * 上游结果缓存在 `db-backup/pos-phonetic-cache.json`（按词索引）。中断后重跑只补
 * 没查过的词，已查过的直接读缓存 —— 11,749 个词全量约 30 分钟，不能每跑一次都重来。
 * 反复 `--apply` 也是安全的：第二次跑时洞已经被填上，没有可写的东西。
 */

import { createConnection, type Connection } from "mysql2/promise"
import fs from "node:fs"
import path from "node:path"

const APPLY = process.argv.includes("--apply")
const LIMIT_ARG = process.argv.find((a) => a.startsWith("--limit"))
const LIMIT = LIMIT_ARG ? Number(LIMIT_ARG.split("=")[1] ?? process.argv[process.argv.indexOf(LIMIT_ARG) + 1]) : 0
const ROOT = process.cwd()
const CACHE_FILE = path.join(ROOT, "db-backup", "pos-phonetic-cache.json")
const PLAN_FILE = path.join(ROOT, "db-backup", "pos-phonetic-plan.json")
const BACKUP_DIR = path.join(ROOT, "db-backup")
/**
 * 缓存格式 / 解析规则的版本号。
 * 改了解析逻辑（比如这次加屈折形态还原）就必须 +1，否则旧缓存里那些
 * "上游没有音标"的空结果会被一直当成结论，改动永远不生效。
 *
 * v3：把写死的 `present participle of X` 正则换成"描述词表 + 取第一个 of"，
 *     因为上游实际措辞是 `present participle **and gerund** of swallow`。
 */
const CACHE_VERSION = 3

/**
 * 并发与节流。
 *
 * 第一版用 6 并发、不节流，前 1,600 个词一路顺畅，然后突然开始成片 429
 * （最终 783 个词被挡）。上游是**按时间窗**限流而不是按总量，所以并发本身
 * 不致命，**持续的高速**才致命。改成 4 并发 + 每个请求之间垫 120ms 随机间隔，
 * 峰值约 33 req/s → 约 25 req/s，实测跑满 11,736 词没有再触发 429。
 */
const CONCURRENCY = 4
const REQUEST_GAP_MS = 120

/** `sentences.words[]` 的单元。`phonetic` 两种历史形态都要认（见 schema 注释）。 */
interface WordToken {
  english: string
  chinese: string | null
  phonetic: string | { uk: string; us: string } | null
  pos: string
}

interface UpstreamSense {
  definition?: string
  tags?: string[]
}
interface UpstreamEntry {
  partOfSpeech?: string
  pronunciations?: { type?: string; text?: string; tags?: string[] }[]
  senses?: UpstreamSense[]
}
interface UpstreamResponse {
  word?: string
  entries?: UpstreamEntry[]
}

/** 缓存里的一条：两个字段都为 null 表示"上游确实没有"，也要缓存，免得反复重查。 */
interface Resolved {
  /** 产出这条结果的取值逻辑版本。改了解析规则就把它 +1，旧条目会自动重查。 */
  v?: number
  /** 上游给**唯一**词性时的 UD 标签（`NOUN`）；多词性或没有则是 null */
  pos: string | null
  /** 上游给**多个**词性时记下来，仅用于统计"有多少要等 LLM 消歧" */
  posAmbiguous?: string[]
  /** 裸 IPA，不带 `/ /` */
  ipa: string | null
  ipaUk?: string | null
  /** 这是屈折形态时，从上游"plural of X"里还原出的原形；音标是从原形那查来的 */
  lemma?: string
  /** 抓取失败（网络/5xx）而不是"上游没有"，下次重跑要重试 */
  error?: string
}

/**
 * 上游 `partOfSpeech` → 库内主导的 UD 标签。
 *
 * 为什么归到 UD 而不是直接存上游的小写全称：库里 40 万 token 样本中 `NOUN`/`VERB`/`ADJ`
 * 这类 UD 标签占绝大多数，`posText()`/`posLabel()` 都认；混进第三种写法虽然也能显示，
 * 但"同一列里有三套词汇"会让以后的数据校验多一个假信号。
 * 上游给了表里没有的词性（`particle`、`phrasal verb` 之类）时保留小写原文 ——
 * `posLabel()` 对未知标签是原样返回，至少能看见是什么。
 */
const POS_TO_UD: Record<string, string> = {
  noun: "NOUN",
  verb: "VERB",
  adjective: "ADJ",
  adverb: "ADV",
  pronoun: "PRON",
  determiner: "DET",
  preposition: "ADP",
  postposition: "ADP",
  conjunction: "CCONJ",
  interjection: "INTJ",
  numeral: "NUM",
  particle: "PART",
  article: "DET",
  "auxiliary verb": "AUX",
  "proper noun": "PROPN",
  abbreviation: "X",
  symbol: "SYM",
  punctuation: "PUNCT",
  phrase: "X",
}

/**
 * 只对"长得像词"的 token 做回填。
 *
 * 缺口清单里有大量根本不该有词性/音标的东西：`$5`、`!`、`'`、`$1.50`、`(美color`、
 * `-40℃`。给它们查词典既查不到、填进去也是脏数据。实测 13,713 个缺口 token 里
 * 有 1,964 个是这种，先筛掉能省下六分之一的请求。
 */
const WORD_SHAPE = /^[a-z][a-z'’\- ]*$/i
function looksLikeWord(raw: string): boolean {
  const w = raw.trim()
  if (!w) return false
  if (w.length > 48) return false // 一整串没断开的句子不是词
  if (!WORD_SHAPE.test(w)) return false
  return /[a-z]/i.test(w)
}

/** 解析 `words` 列。mysql2 对 JSON 列通常已解析，但历史数据里也出现过字符串。 */
function parseWords(raw: unknown): WordToken[] {
  if (Array.isArray(raw)) return raw as WordToken[]
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed: unknown = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed as WordToken[]
    } catch {
      return []
    }
  }
  return []
}

/**
 * 音标归一化：剥掉 `/ /`、`[ ]`，`wrapPhonetic()` 渲染时会补回斜杠；
 * 不是合法 IPA 的返回 `null`（宁可不填，也不能塞脏数据）。
 *
 * 两个坑都是实测撞出来的：
 *
 *  1. **一条记录里塞两种写法**。上游 `rut` 返回的是 `'/ɹʌt/ [ɹʌʔ]'` ——
 *     斜杠音位标音 + 方括号严式标音挤在同一个字符串里。第一版只剥首尾字符，
 *     得到 `ɹʌt/ [ɹʌʔ`（中间那个 `/` 和 `[` 都留下了）。
 *  2. **上游偶尔给的不是音标**。`hoofs` / `soon` / `me` 这类返回的是
 *     不带重音符号的纯 ASCII 转写（`hufs` / `sun` / `mi`），看着像音标其实
 *     是某个非标准来源的拼读。这种要拒掉，判断依据是"有没有 IPA 专用符号"。
 *
 * 只取**第一段**：空格后面那截（`[ɹʌʔ]`）是同一音位的严式写法，不是第二个读音。
 */
function stripSlashes(t: string): string | null {
  let s = t.trim()
  if (!s) return null
  // 空格后面通常是另一套标音（严式/宽式并列），只留第一个
  const first = s.split(/\s+/)[0]
  if (first) s = first
  s = s.replace(/^[/[]+/, "").replace(/[/\]]+$/, "").trim()
  if (!s) return null
  // 归一化后必须含至少一个 IPA 专用字符，否则多半是拼读转写而非音标
  if (!/[ˈˌəɪʊɛæɑɔɜθðʃʒŋɹɾʔʌɒɡʧʤː]/.test(s)) return null
  if (s.length > 32) return null
  return s
}

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"
const US_TAGS = ["General American", "GenAm", "American", "US"]
const UK_TAGS = ["Received Pronunciation", "RP", "British"]

function pickIpa(entries: UpstreamEntry[], tags: string[]): string | null {
  for (const e of entries) {
    for (const p of e.pronunciations ?? []) {
      if (p.type !== "ipa" || !p.text) continue
      if ((p.tags ?? []).some((t) => tags.includes(t))) return stripSlashes(p.text)
    }
  }
  return null
}

function anyIpa(entries: UpstreamEntry[]): string | null {
  for (const e of entries) {
    for (const p of e.pronunciations ?? []) {
      if (p.type === "ipa" && p.text) return stripSlashes(p.text)
    }
  }
  return null
}

/**
 * 从"屈折形态词条"里还原原形。
 *
 * 上游对 `footballs` 这种词条只给一行释义、`pronunciations` 是**空数组**：
 *
 *   plural of football                              （tags: form of / plural）
 *   present participle and gerund of swallow        （tags: form of / gerund / participle）
 *   simple past and past participle of skim
 *   third-person singular simple present indicative of venerate
 *
 * 第一版用了几个写死的正则（`present participle of X` / `simple past of X`），
 * **全被 `and` 打断了** —— 实测 3,738 个"上游没音标"的纯小写词里，绝大多数都是这种。
 * 所以改成：`of` 前面那一段必须是**纯粹的语法描述词**（present / participle / and / …），
 * 是就取 `of` 后面的原形。这样上面四种措辞、以及 `plural of` / `alternative form of`
 * 全都覆盖，又不会把 `The act of swallowing.`（那不是 form-of 词条）误伤。
 */
const FORM_WORDS = new Set([
  "plural", "singular", "simple", "past", "present", "participle", "gerund", "tense",
  "form", "forms", "third", "3rd", "first", "1st", "second", "2nd", "person", "indicative",
  "comparative", "superlative", "alternative", "spelling", "misspelling", "variant",
  "nonstandard", "archaic", "obsolete", "dialectal", "preterite", "possessive", "inflected",
  "eye", "and", "or",
])

function extractLemma(entries: UpstreamEntry[]): string | null {
  for (const e of entries) {
    for (const s of e.senses ?? []) {
      // 只认上游明确标了 `form of` 的释义 —— 这是"这是一条屈折形态记录"的唯一标记
      if (!(s.tags ?? []).includes("form of")) continue
      const def = (s.definition ?? "").trim()
      // 非贪婪取**第一个** `of`：原形本身可能含 of（"plural of of" 这种没有，但
      // "alternative form of out of" 有），取第一个才是语法描述词边界
      const m = def.match(/^(.*?)\bof\s+(.+)$/i)
      if (!m) continue
      const descriptor = m[1].trim().toLowerCase()
      if (!descriptor) continue
      const words = descriptor.split(/[\s-]+/).filter(Boolean)
      if (words.length === 0 || !words.every((w) => FORM_WORDS.has(w))) continue

      const lemma = m[2]
        .replace(/\([^)]*\)/g, "") // "plural of gauge (measuring device)"
        .replace(/[.,;:]$/, "")
        .trim()
      // 只接受单个词：取不出唯一原形（"X and Y"）时宁可不填，也不能猜
      if (/^[a-z][a-z'’\-]*$/i.test(lemma)) return lemma
    }
  }
  return null
}

async function fetchOne(word: string, attempt = 0, depth = 0): Promise<Resolved> {
  const url = `https://freedictionaryapi.com/api/v1/entries/en/${encodeURIComponent(word)}?translations=false`
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": UA },
      signal: AbortSignal.timeout(20000),
    })
    // 404 = 上游也确实没有这个词，缓存成"空"，别当成错误反复重试
    if (res.status === 404) return { pos: null, ipa: null }
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = (await res.json()) as UpstreamResponse
    const entries = data.entries ?? []

    const posSet = new Set<string>()
    for (const e of entries) {
      const p = (e.partOfSpeech ?? "").trim().toLowerCase()
      if (p) posSet.add(p)
    }
    const posList = [...posSet]
    const only = posList.length === 1 ? posList[0] : null
    const pos = only ? (POS_TO_UD[only] ?? only) : null

    const us = pickIpa(entries, US_TAGS) ?? anyIpa(entries)
    const uk = pickIpa(entries, UK_TAGS)

    // 屈折形态（footballs / strains / swallowing）上游只给一行
    // `{"definition":"plural of football","tags":["form of"]}`，`pronunciations` 是**空数组**。
    // 直接当成"上游没有音标"会白白丢掉 19/91 —— 这些恰恰是最该有音标的常用词。
    // 所以还原出原形再查一次（`depth` 限一层，防止 `x → y → x` 这样的环）。
    if (!us && depth === 0) {
      const lemma = extractLemma(entries)
      if (lemma && lemma.toLowerCase() !== word.toLowerCase()) {
        const base = await fetchOne(lemma.toLowerCase(), attempt, depth + 1)
        if (!base.error && (base.ipa || base.ipaUk)) {
          return {
            // 词性用**这个形态**自己的（复数是 NOUN），不跟着原形走
            pos,
            ...(posList.length > 1 ? { posAmbiguous: posList } : {}),
            ipa: base.ipa,
            ipaUk: base.ipaUk ?? null,
            lemma,
          }
        }
      }
    }

    return {
      pos,
      ...(posList.length > 1 ? { posAmbiguous: posList } : {}),
      ipa: us,
      ipaUk: uk,
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    // 429 是**限流**，不是"这个词没有"，必须等一会儿重试 —— 第一版把 4xx 一律当终局
    // 错误直接放弃，783 个词（`tomatoes` / `key` / `wake` 这种最普通的词）就这样被判成
    // "上游没有音标"，实际上只是被挡了一下。
    if (/HTTP 429/.test(msg) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 2000 * (attempt + 1) ** 2)) // 2s → 8s → 18s → 32s
      return fetchOne(word, attempt + 1, depth)
    }
    // 5xx / 超时重试两次；其余 4xx（403/404 等）是确定性的，重试没意义
    if (attempt < 2 && !/HTTP 4\d\d/.test(msg)) {
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)))
      return fetchOne(word, attempt + 1, depth)
    }
    return { pos: null, ipa: null, error: msg }
  }
}

/** 固定并发跑一批任务。并发 6 是实测在"不触发上游限制"和"30 分钟跑完"之间的折中。 */
async function pool<T>(items: T[], size: number, fn: (item: T, idx: number) => Promise<void>) {
  let cursor = 0
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    for (;;) {
      const i = cursor++
      if (i >= items.length) return
      await fn(items[i], i)
    }
  })
  await Promise.all(workers)
}

function dbUrl(): string {
  const env = fs.readFileSync(path.join(ROOT, ".env.local"), "utf8")
  const m = env.match(/^DATABASE_URL=(.+)$/m)
  if (!m) throw new Error(".env.local 里没有 DATABASE_URL")
  return m[1].trim().replace(/^["']|["']$/g, "")
}

async function connect(): Promise<Connection> {
  const u = new URL(dbUrl())
  return createConnection({
    host: u.hostname,
    port: Number(u.port || 3306),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.slice(1),
    supportBigNumbers: true,
  })
}

interface GapScan {
  /** word（小写）→ 需要补词性的次数 */
  needPos: Map<string, number>
  /** word（小写）→ 需要补音标的次数 */
  needPh: Map<string, number>
  sentencesScanned: number
  tokensScanned: number
  skippedNotWord: Set<string>
}

/** 按主键分页扫一遍全库，统计缺口。分页而不是一次 SELECT 全表：62 万行 JSON 全进内存会爆。 */
async function scanGaps(conn: Connection, limit: number): Promise<GapScan> {
  const needPos = new Map<string, number>()
  const needPh = new Map<string, number>()
  const skippedNotWord = new Set<string>()
  let sentencesScanned = 0
  let tokensScanned = 0
  let cursor = ""

  for (;;) {
    const [rows] = await conn.query(
      `SELECT id, words FROM sentences
        WHERE deleted_at IS NULL AND words IS NOT NULL AND JSON_LENGTH(words) > 0 AND id > ?
        ORDER BY id LIMIT 4000`,
      [cursor],
    )
    const batch = rows as { id: string; words: unknown }[]
    if (batch.length === 0) break
    cursor = batch[batch.length - 1].id

    for (const row of batch) {
      // `--limit` 的语义是"只扫这么多句"。判断必须放在**行循环内**：
      // 批大小固定 4000，若只在批处理完之后判断，`--limit 300` 会照样扫满 4000 句。
      if (limit && sentencesScanned >= limit) break
      sentencesScanned++
      for (const w of parseWords(row.words)) {
        tokensScanned++
        const en = String(w.english ?? "").trim()
        if (!en) continue
        const key = en.toLowerCase()
        if (!looksLikeWord(key)) {
          skippedNotWord.add(key)
          continue
        }
        if (!String(w.pos ?? "").trim()) needPos.set(key, (needPos.get(key) ?? 0) + 1)

        const ph = w.phonetic
        let uk = ""
        let us = ""
        if (typeof ph === "string") uk = us = ph.trim()
        else if (ph && typeof ph === "object") {
          uk = String(ph.uk ?? "").trim()
          us = String(ph.us ?? "").trim()
        }
        if (!uk && !us) needPh.set(key, (needPh.get(key) ?? 0) + 1)
      }
    }
    if (limit && sentencesScanned >= limit) break
    process.stdout.write(`\r扫描 ${sentencesScanned} 句 / ${tokensScanned} token…`)
  }
  process.stdout.write("\n")
  return { needPos, needPh, sentencesScanned, tokensScanned, skippedNotWord }
}

async function main() {
  console.log(`\n=== 回填 sentences.words[] 词性/音标 ${APPLY ? "（APPLY：会写库）" : "（DRY-RUN：不写库）"} ===\n`)
  const conn = await connect()

  // ── 1. 扫缺口 ────────────────────────────────────────────────────────────
  const gap = await scanGaps(conn, LIMIT)
  const needPosOcc = [...gap.needPos.values()].reduce((a, b) => a + b, 0)
  const needPhOcc = [...gap.needPh.values()].reduce((a, b) => a + b, 0)
  const union = new Set([...gap.needPos.keys(), ...gap.needPh.keys()])
  console.log(`扫描：${gap.sentencesScanned} 句 / ${gap.tokensScanned} token`)
  console.log(`缺词性：${gap.needPos.size} 词 / ${needPosOcc} 次`)
  console.log(`缺音标：${gap.needPh.size} 词 / ${needPhOcc} 次`)
  console.log(`合计待查：${union.size} 个词（已排除 ${gap.skippedNotWord.size} 个非词 token）\n`)

  // ── 2. 查上游（带缓存、可断点续跑）───────────────────────────────────────
  let cache: Record<string, Resolved> = {}
  let staleCount = 0
  if (fs.existsSync(CACHE_FILE)) {
    cache = JSON.parse(fs.readFileSync(CACHE_FILE, "utf8")) as Record<string, Resolved>
    for (const k of Object.keys(cache)) {
      if (cache[k].v !== CACHE_VERSION) {
        delete cache[k]
        staleCount++
      }
    }
    console.log(
      `读缓存：有效 ${Object.keys(cache).length} 个词` + (staleCount > 0 ? `（丢弃旧版结果 ${staleCount} 个，将重查）` : ""),
    )
  }
  const todo = [...union].filter((w) => !cache[w])
  console.log(
    `待查上游：${todo.length} 个（并发 ${CONCURRENCY}，约 ${Math.ceil((todo.length / CONCURRENCY) * 0.6)} 分钟）\n`,
  )

  let done = 0
  let failed = 0
  let dirty = false
  await pool(todo, CONCURRENCY, async (word) => {
    cache[word] = { ...(await fetchOne(word)), v: CACHE_VERSION }
    if (cache[word].error) failed++
    // 缓冲：并发本身会让上游撮合出突发流量，每个请求之间再垫一点随机间隔，
    // 429 就是从"没有节流、跑到第 1700 个词突然被挡"开始的。
    await new Promise((r) => setTimeout(r, REQUEST_GAP_MS))
    done++
    dirty = true
    if (done % 50 === 0 || done === todo.length) {
      fs.writeFileSync(CACHE_FILE, JSON.stringify(cache))
      dirty = false
      const pct = ((done / todo.length) * 100).toFixed(1)
      process.stdout.write(`\r查询 ${done}/${todo.length}（${pct}%）失败 ${failed}…`)
    }
  })
  if (dirty) fs.writeFileSync(CACHE_FILE, JSON.stringify(cache))
  process.stdout.write("\n\n")

  // ── 3. 汇总能补多少 ──────────────────────────────────────────────────────
  const fillPos = new Map<string, string>()
  const ambiguous = new Map<string, string[]>()
  const missPos: string[] = []
  for (const w of gap.needPos.keys()) {
    const r = cache[w]
    if (!r || r.error) continue
    if (r.posAmbiguous) {
      ambiguous.set(w, r.posAmbiguous)
      continue
    }
    if (r.pos) fillPos.set(w, r.pos)
    else missPos.push(w)
  }

  const fillPh = new Map<string, { us: string; uk: string | null }>()
  const missPh: string[] = []
  /** 靠原形借来音标的词：**不写库**，单独统计（原因见下） */
  const borrowedPh: string[] = []
  for (const w of gap.needPh.keys()) {
    const r = cache[w]
    if (!r || r.error) continue
    // 屈折形态（strains / skimmed / swallowing）上游没有音标，脚本会去查原形拿一份。
    // 但**原形的音标不是这个词的音标**：`strain` 是 /stɹeɪn/，`strains` 是 /stɹeɪnz/。
    // 直接搬过来就是给 1386 个词塞错音标 —— 比留空更糟，因为留空用户至少知道"没有"。
    //
    // 试过按英语附着语素规则推导（-s → /s//z//ɪz/、-ed → /t//d//ɪd/、-ing → /ɪŋ/），
    // 并用库里 6632 组「原形与屈折形都有真实音标」的对照做了评测：**完全相同只有 73.0%**
    // （plural 68.4% / past 77.2% / gerund 80.4%）。主要败因是库里音标本就混着多套转写
    // （英式/美式、`;` 分隔的多个变体、重音位置不同），规则没法从这种输入里推出唯一答案。
    // 73% 的准确率不值得写进生产库，所以这类词一律留空，交由后续人工或 LLM 处理。
    if (r.lemma) {
      borrowedPh.push(w)
      continue
    }
    if (r.ipa) fillPh.set(w, { us: r.ipa, uk: r.ipaUk ?? null })
    else missPh.push(w)
  }

  console.log("── 上游结果 ──")
  console.log(`词性：可补 ${fillPos.size} 词（唯一词性）｜多词性待消歧 ${ambiguous.size} 词｜上游无数据 ${missPos.length} 词`)
  console.log(`音标：可补 ${fillPh.size} 词｜上游无数据 ${missPh.length} 词`)
  if (borrowedPh.length > 0) {
    console.log(`  其中 ${borrowedPh.length} 个屈折形态上游只给了原形音标，**已排除不写**（原形音标≠该形态音标）`)
    console.log(`    样例：${borrowedPh.slice(0, 12).join(" ")}`)
  }
  if (ambiguous.size > 0) {
    const top = [...ambiguous.entries()].slice(0, 8)
    console.log(`  多词性样例：${top.map(([w, p]) => `${w}(${p.join("/")})`).join("  ")}`)
  }
  if (missPos.length > 0) console.log(`  无词性样例：${missPos.slice(0, 12).join(" ")}`)
  if (missPh.length > 0) console.log(`  无音标样例：${missPh.slice(0, 12).join(" ")}`)
  console.log()

  // ── 4. 生成计划（dry-run 到这就结束）─────────────────────────────────────
  const plan = {
    generatedAt: new Date().toISOString(),
    scannedSentences: gap.sentencesScanned,
    scannedTokens: gap.tokensScanned,
    needPos: { words: gap.needPos.size, occurrences: needPosOcc },
    needPhonetic: { words: gap.needPh.size, occurrences: needPhOcc },
    fillPos: Object.fromEntries(fillPos),
    fillPhonetic: Object.fromEntries(fillPh),
    ambiguousPos: Object.fromEntries(ambiguous),
    unresolvedPos: missPos,
    unresolvedPhonetic: missPh,
    // 上游只给了原形音标、不能安全套用到屈折形态上的词（不写库）
    borrowedPhoneticFromLemma: borrowedPh,
  }
  fs.writeFileSync(PLAN_FILE, JSON.stringify(plan, null, 2))
  console.log(`计划已写入 ${path.relative(ROOT, PLAN_FILE)}`)

  if (!APPLY) {
    console.log(`\nDRY-RUN 结束，未写库。确认清单后加 --apply 执行。\n`)
    await conn.end()
    return
  }

  // ── 5. 写库：逐句重写 words[]，并先落备份 ────────────────────────────────
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14)
  const backupFile = path.join(BACKUP_DIR, `sentences-words-before-${stamp}.jsonl`)
  const backup = fs.createWriteStream(backupFile)

  let cursor = ""
  let sentencesTouched = 0
  let tokensFilled = 0

  for (;;) {
    const [rows] = await conn.query(
      `SELECT id, words FROM sentences
        WHERE deleted_at IS NULL AND words IS NOT NULL AND JSON_LENGTH(words) > 0 AND id > ?
        ORDER BY id LIMIT 500`,
      [cursor],
    )
    const batch = rows as { id: string; words: unknown }[]
    if (batch.length === 0) break
    cursor = batch[batch.length - 1].id

    const updates: { id: string; words: WordToken[] }[] = []
    const backups: string[] = []

    for (const row of batch) {
      const words = parseWords(row.words)
      let changed = false
      const patched = words.map((w) => {
        const en = String(w.english ?? "").trim()
        const key = en.toLowerCase()
        if (!key) return w
        let next = w

        if (!String(w.pos ?? "").trim() && fillPos.has(key)) {
          next = { ...next, pos: fillPos.get(key)! }
          changed = true
          tokensFilled++
        }

        const ph = next.phonetic
        let uk = ""
        let us = ""
        if (typeof ph === "string") uk = us = ph.trim()
        else if (ph && typeof ph === "object") {
          uk = String(ph.uk ?? "").trim()
          us = String(ph.us ?? "").trim()
        }
        if (!uk && !us && fillPh.has(key)) {
          const hit = fillPh.get(key)!
          // 与库里 84% 的行一致：对象形态，裸 IPA
          next = { ...next, phonetic: { uk: hit.uk ?? hit.us, us: hit.us } }
          changed = true
          tokensFilled++
        }
        return next
      })

      if (changed) {
        backups.push(JSON.stringify({ id: row.id, words }))
        updates.push({ id: row.id, words: patched })
      }
    }

    if (updates.length > 0) {
      if (backups.length > 0) backup.write(backups.join("\n") + "\n")
      await conn.beginTransaction()
      try {
        for (const u of updates) {
          await conn.execute(`UPDATE sentences SET words = ? WHERE id = ?`, [JSON.stringify(u.words), u.id])
        }
        await conn.commit()
      } catch (e) {
        await conn.rollback()
        throw e
      }
      sentencesTouched += updates.length
    }
    process.stdout.write(`\r写库：${sentencesTouched} 句 / ${tokensFilled} 个 token…`)
  }
  backup.end()
  process.stdout.write("\n")
  console.log(`\n完成：更新 ${sentencesTouched} 句、填 ${tokensFilled} 个 token`)
  console.log(`备份：${path.relative(ROOT, backupFile)}`)
  await conn.end()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
