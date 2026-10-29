import { createHash, randomUUID } from "crypto"

/**
 * 有道智云「词典」API（v2/dict）—— 查词的第二条上游。
 *
 * ── 为什么要有它 ────────────────────────────────────────────────
 * 主上游 freedictionaryapi 是 Wiktionary 派生：中文是**翻译式的直译**，而且相当多的
 * 词条一条中文都没有，要靠 DeepSeek 现补（见 `src/lib/dict-chinese.ts`）。对 K12
 * 宝妈这类用户来说，「中文说得清楚、音标能读、有例句」比「收了 200 种语言的翻译」
 * 重要得多 —— 有道正好补的是这一块。
 *
 * ── 两个必须先知道的硬约束（2026-11 实测确认）────────────────────
 * 1. **不能自助开通**。官方文档写明「此服务暂不支持您在控制台自助开通」，必须工作日
 *    10:00–18:00 电话 010-8255-8901 或邮件 AIcloud_Business@corp.youdao.com。
 *    用生产 key 实测返回 `errorCode=110`（无相关服务的有效应用）—— 签名是对的
 *    （否则会是 202），只是词典实例还没建。
 * 2. **返回数据严禁缓存**。「我们返回给您的数据严禁缓存、再利用与转卖，我们将通过
 *    技术手段巡查您是否有缓存数据等违规行为」—— 这一条直接封死了把结果写进
 *    `word_dictionary_cache` 的做法，而那张表正是现在查词的缓存层。
 *
 * ── 因此这两处是刻意的设计，不要"优化"掉 ──────────────────────────
 * · 整个能力挂在 env 开关 `YOUDAO_DICT` 上，默认关闭：没开通时线上一个字节都不变，
 *   也不会白发一次注定返回 110 的请求（那是白等 6 秒超时）。
 * · 有道的解析结果**不落库**，只在当前这条请求里存在；调用方（route）必须自己保证
 *   不把它写进 cache。要缓存就回退到 Wiktionary 那条路。
 */

const ENDPOINT = "https://openapi.youdao.com/v2/dict"

/** 与 `/api/dict/word` 的返回字段同名，前端不需要为换源改任何东西 */
export interface YoudaoDictResult {
  phonetic: string | null
  phoneticUk: string | null
  pos: { pos: string; meaning: string }[]
  translations: string[]
  synonyms: string[]
  antonyms: string[]
  forms: { word: string; tags: string[] }[]
  variants: { text: string; tags: string[] }[]
  examples: { en: string; zh: string }[]
  sourceUrl: string | null
}

/**
 * 开关判定。三个条件缺一不可：显式打开 + 两个 key 都在。
 *
 * 为什么不写成「有 key 就用」：生产环境的 `YOUDAO_APP_KEY` 是给 TTS 与语音评测用的，
 * 它一直都在；如果按"有 key 就调"来判断，等于线上每次查词都先打一次注定 110 的接口，
 * 白白多等一个超时。
 */
export function isYoudaoDictEnabled(): boolean {
  const flag = (process.env.YOUDAO_DICT ?? "").trim().toLowerCase()
  if (flag !== "1" && flag !== "true" && flag !== "on") return false
  return Boolean(process.env.YOUDAO_APP_KEY && process.env.YOUDAO_APP_SECRET)
}

/**
 * v3 签名的输入串：≤20 字符用原文，超过则「前 10 + 长度 + 后 10」。
 *
 * 这条规则出自有道官方文档，写错会得到 202（签名检验失败），而不是参数错误，
 * 很容易误判成 key 不对。
 */
export function youdaoSignInput(q: string): string {
  const s = q.trim()
  return s.length <= 20 ? s : s.slice(0, 10) + s.length + s.slice(-10)
}

/** v3 签名：sha256(appKey + input + salt + curtime + appSecret) */
export function youdaoSign(
  appKey: string,
  input: string,
  salt: string,
  curtime: string,
  appSecret: string,
): string {
  return createHash("sha256").update(appKey + input + salt + curtime + appSecret).digest("hex")
}

type Json = Record<string, unknown>

const asObj = (v: unknown): Json =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {}
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "")
const hasKeys = (o: Json): boolean => Object.keys(o).length > 0

/**
 * 有道把词性写成 `adj.` / `n.` / `vt.` 这类缩写，而站内词性一律用
 * `pos-labels.ts` 那套**全称**（NOUN / ADJECTIVE …，再翻成中文）。
 * 不转换的话前端只会显示原样缩写，`vt.` 与 `vi.` 还会被当成两个不同的词性。
 */
const POS_ALIASES: Record<string, string> = {
  n: "NOUN",
  v: "VERB",
  vt: "VERB",
  vi: "VERB",
  adj: "ADJECTIVE",
  adv: "ADVERB",
  prep: "PREPOSITION",
  conj: "CONJUNCTION",
  pron: "PRONOUN",
  art: "ARTICLE",
  num: "NUMERAL",
  int: "INTERJECTION",
  aux: "AUXILIARY VERB",
  modal: "MODAL VERB",
  abbr: "ABBREVIATION",
  phr: "PHRASE",
}

/** `<b>good</b>` → `good`：例句里用来高亮查询词的标签不是正文 */
function stripTags(s: string): string {
  return s
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * 找到 `ec`（英汉）词条本体。
 *
 * 文档说 `result` 是 JSONArray，里面再挂 `ec/json/kc`；但线上不同产品线返回过
 * `{ result: { ec: … } }` 甚至词条直接摊在顶层。这里按三种形状依次试，
 * 而不是写死一种 —— 换源最怕的就是「形状和文档不一致就整条链路 502」。
 */
export function pickYoudaoEntry(raw: unknown): Json {
  const root = asObj(raw)
  const result = root.result
  const candidates: Json[] = []
  for (const item of asArray(result)) candidates.push(asObj(item))
  if (result && typeof result === "object" && !Array.isArray(result)) candidates.push(asObj(result))
  candidates.push(root)

  for (const c of candidates) {
    const ec = asObj(c.ec)
    if (hasKeys(ec)) return ec
  }
  // 再退一步：有些返回把词条字段直接摊在顶层（没有 ec 这一层包装）
  if (hasKeys(asObj(root.basic)) || hasKeys(asObj(root.web)) || Array.isArray(root.explains)) {
    return root
  }
  return {}
}

function pushUnique(list: string[], value: string, cap: number): void {
  if (!value || list.length >= cap) return
  if (!list.includes(value)) list.push(value)
}

/**
 * 把有道响应映射成 `/api/dict/word` 的既有字段。
 *
 * 取不到任何释义就返回 `null` —— 调用方据此回退到主上游，而不是给用户一个空词条。
 */
export function parseYoudaoDict(raw: unknown, word: string): YoudaoDictResult | null {
  const ec = pickYoudaoEntry(raw)
  const basic = hasKeys(asObj(ec.basic)) ? asObj(ec.basic) : ec

  const phonetic = str(basic.usPhonetic) || str(basic.phonetic) || null
  const phoneticUk = str(basic.ukPhonetic) || str(basic.phonetic) || null

  const pos: YoudaoDictResult["pos"] = []
  const translations: string[] = []

  // 简明释义：`explains` 是「词性缩写 + 中文」，一条一个义项
  for (const line of asArray(basic.explains)) {
    const text = str(line)
    if (!text) continue
    const m = text.match(/^([a-z]{1,6})\.\s*(.+)$/i)
    const abbr = m ? m[1].toLowerCase() : ""
    const meaning = m ? m[2].trim() : text
    const mapped = POS_ALIASES[abbr]
    if (mapped && meaning) pos.push({ pos: mapped, meaning })
    pushUnique(translations, meaning, 30)
  }

  // 网络释义：口语化、有时比简明释义更贴用例，但噪声也多 —— 只在有位置时补
  for (const item of asArray(ec.web)) {
    pushUnique(translations, str(asObj(item).meaning), 30)
  }

  const forms: YoudaoDictResult["forms"] = []
  for (const item of asArray(basic.wordFormats ?? ec.wordFormats)) {
    const o = asObj(item)
    // 字段名在文档里只给了 `name`，实际取值形如 {name:"复数", value:"goods"}；
    // 也有版本用 {name:"复数", desc:"goods"}，两个都认。
    const value = str(o.value) || str(o.desc)
    if (!value || !/[a-z]/i.test(value)) continue
    if (value.toLowerCase() === word.toLowerCase()) continue
    if (forms.some((f) => f.word === value)) continue
    forms.push({ word: value, tags: str(o.name) ? [str(o.name)] : [] })
  }

  const synonyms: string[] = []
  const antonyms: string[] = []
  for (const item of asArray(ec.synonyms)) {
    for (const w of asArray(asObj(item).words)) pushUnique(synonyms, str(w), 20)
  }
  for (const item of asArray(ec.antonyms)) {
    for (const w of asArray(asObj(item).words)) pushUnique(antonyms, str(w), 20)
  }

  const examples: YoudaoDictResult["examples"] = []
  for (const item of asArray(ec.sentenceSample)) {
    const o = asObj(item)
    // sentenceBold 与 sentence 内容相同，只是前者把查询词包在 <b> 里
    const en = stripTags(str(o.sentenceBold) || str(o.sentence))
    if (!en) continue
    const zh = str(o.translation)
    if (examples.some((e) => e.en === en)) continue
    examples.push({ en, zh })
    if (examples.length >= 6) break
  }

  if (pos.length === 0 && translations.length === 0) return null

  return {
    phonetic,
    phoneticUk,
    pos,
    translations,
    synonyms,
    antonyms,
    forms,
    // 有道不返回「地区变体读音」，这个字段保持空数组，前端自然不渲染
    variants: [],
    examples,
    // 有道给了词典页 deeplink 就用它当出处，否则留空（不再冒充 Wiktionary）
    sourceUrl: str(ec.webDict) || null,
  }
}

/**
 * 单次查询。失败一律返回 `{ ok: false, code }`，**不抛异常** ——
 * 查词是高频路径，上游的任何抖动都不该把 500 抛给用户，调用方据此静默回退。
 */
export async function fetchYoudaoDict(
  word: string,
): Promise<{ ok: true; data: YoudaoDictResult } | { ok: false; code: string }> {
  const appKey = process.env.YOUDAO_APP_KEY
  const appSecret = process.env.YOUDAO_APP_SECRET
  if (!appKey || !appSecret) return { ok: false, code: "unconfigured" }

  const salt = randomUUID()
  const curtime = Math.floor(Date.now() / 1000).toString()
  const sign = youdaoSign(appKey, youdaoSignInput(word), salt, curtime, appSecret)

  const body = new URLSearchParams({
    q: word,
    langType: "en",
    dicts: "ec",
    appKey,
    salt,
    sign,
    signType: "v3",
    curtime,
    docType: "json",
  })

  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      // 查词页有主上游兜底，这条路的超时比主上游更短：卡住就立刻回退
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
    })
    if (!res.ok) return { ok: false, code: `http_${res.status}` }

    const json = (await res.json()) as Json
    const code = str(json.errorCode) || "unknown"
    if (code !== "0") return { ok: false, code }

    const parsed = parseYoudaoDict(json, word)
    if (!parsed) return { ok: false, code: "empty" }
    return { ok: true, data: parsed }
  } catch (e) {
    const timedOut = e instanceof Error && e.name === "TimeoutError"
    return { ok: false, code: timedOut ? "timeout" : "network" }
  }
}
