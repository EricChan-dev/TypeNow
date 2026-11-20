import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { parseDictionary, readAiChinese } from "@/app/api/dict/word/route"
import { findContextZh } from "@/components/home/learn/WordDetailCard"

/**
 * 「点单词看详情」的字段契约。
 *
 * 用户的原话：
 *   「点击单词显示详情，不需要显示图片，只显示查单词的那些详情，尽可能详细，
 *     这是调的有道吗，有多少信息显示多少信息」
 *
 * 事实是：上游是 freedictionaryapi.com（Wiktionary 派生），**不是有道** ——
 * 有道只负责 TTS 发音。它给的信息比界面上原来展示的多得多，
 * 只是 `parseDictionary` 把 forms / antonyms / subsenses / 其他读音 /
 * 出处全丢了。这份测试锁住"该收的都收了、以及收的时候别把脏数据带进来"。
 */

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

/** 一份最小的上游快照，形状照抄 freedictionaryapi 的真实响应 */
const RAW = {
  word: "work",
  source: {
    url: "https://en.wiktionary.org/wiki/work",
    license: { name: "CC BY-SA 4.0", url: "https://creativecommons.org/licenses/by-sa/4.0/" },
  },
  entries: [
    {
      language: { code: "en", name: "English" },
      partOfSpeech: "noun",
      pronunciations: [
        { type: "ipa", text: "/wɝk/", tags: ["General American"] },
        { type: "ipa", text: "/wɜːk/", tags: ["Received Pronunciation"] },
        { type: "ipa", text: "/wɛɹk/", tags: ["Southern American"] },
        { type: "ipa", text: "/wɐːk/", tags: [] },
      ],
      forms: [
        { word: "works", tags: ["plural"] },
        { word: "work", tags: ["plural"] },
        { word: "no-table-tags", tags: ["table-tags"] },
        { word: "glossary", tags: ["inflection-template"] },
        { word: "-", tags: ["imperative"] },
        { word: "worked", tags: ["participle", "past"] },
      ],
      synonyms: ["labour", "taxonomic names: Canis familiaris", "job"],
      antonyms: ["rest"],
      senses: [
        {
          definition: "Employment.",
          tags: ["uncountable"],
          examples: ["I've been looking for work."],
          antonyms: ["leisure"],
          translations: [
            { language: { code: "cmn", name: "Chinese Mandarin" }, word: "工作" },
            { language: { code: "zh", name: "Chinese" }, word: "明仔日" },
            { language: { code: "zh", name: "Chinese" }, word: "мир" },
          ],
          subsenses: [{ definition: "The place where one is employed." }],
        },
      ],
    },
  ],
}

describe("parseDictionary：以前被丢掉的那些字段", () => {
  const r = parseDictionary(RAW as never)

  it("词形变化（forms）收全了，中文标签映射之前先不加工", () => {
    expect(r.forms.map((f) => f.word)).toEqual(["works", "worked"])
    expect(r.forms[1].tags).toEqual(["participle", "past"])
  })

  it("过滤维基模板占位（table-tags / inflection-template）和没有字母的占位值", () => {
    const words = r.forms.map((f) => f.word)
    expect(words).not.toContain("no-table-tags")
    expect(words).not.toContain("glossary")
    expect(words).not.toContain("-")
  })

  it("同形的词形不要（work → work 是同一行信息）", () => {
    expect(r.forms.map((f) => f.word)).not.toContain("work")
  })

  it("反义词：词目级的收了", () => {
    expect(r.antonyms).toContain("rest")
  })

  it("分义（subsenses）也算释义，不能只取顶层义项", () => {
    expect(r.pos.map((p) => p.meaning)).toContain("The place where one is employed.")
  })

  it("同义词里带冒号的分类条目要扔掉（不然会铺一串拉丁学名）", () => {
    expect(r.synonyms).toContain("labour")
    expect(r.synonyms.some((s) => s.includes(":"))).toBe(false)
  })

  it("其他读音：只要带地区标签的，且不与美音/英音重复", () => {
    expect(r.variants.map((v) => v.text)).toEqual(["/wɛɹk/"])
    expect(r.variants[0].tags).toEqual(["Southern American"])
  })

  it("词条出处带出来（Wiktionary 是 CC BY-SA，界面上要署名）", () => {
    expect(r.sourceUrl).toBe("https://en.wiktionary.org/wiki/work")
  })

  it("中文释义仍然只取普通话，不被闽南语污染", () => {
    expect(r.translations).toContain("工作")
    expect(r.translations).not.toContain("明仔日")
    expect(r.translations).not.toContain("мир")
  })
})

describe("parseDictionary：上限", () => {
  it("释义 20 条、其他读音 8 条、词形 16 条", () => {
    const many = {
      word: "x",
      entries: [
        {
          partOfSpeech: "noun",
          forms: Array.from({ length: 40 }, (_, i) => ({ word: `form${i}`, tags: ["plural"] })),
          pronunciations: Array.from({ length: 40 }, (_, i) => ({
            type: "ipa",
            text: `/v${i}/`,
            tags: ["Somewhere"],
          })),
          senses: Array.from({ length: 40 }, (_, i) => ({ definition: `def ${i}` })),
        },
      ],
    }
    const r = parseDictionary(many as never)
    expect(r.pos).toHaveLength(20)
    expect(r.forms).toHaveLength(16)
    expect(r.variants).toHaveLength(8)
  })
})

describe("弹窗：词典字段 + 词图（有图才渲染）", () => {
  const code = stripComments(read("src/components/home/learn/WordDetailCard.tsx"))

  it("词图按 imageUrl 条件渲染，没图时整块不出现", () => {
    // 2026-10-24 用户要求把词图加回来（首批 50 个三年级高频词）。
    // 但「无图不留空占位」这条不能丢：曾经是灰底 ImageOff 占位块，
    // 没图时永远空着，用户投诉过。
    expect(code).not.toContain("ImageOff")

    // 两处容器都必须挂在 imageUrl 三元里，且各只出现一次
    // （无条件渲染的裸容器 = 空白块）。
    expect(code).toMatch(/data\.imageUrl \? \([\s\S]{0,200}?word-card-image/)
    expect(code).toMatch(/modalData\.imageUrl \? \([\s\S]{0,200}?word-modal-image/)
    expect(code.match(/word-card-image/g)).toHaveLength(1)
    expect(code.match(/word-modal-image/g)).toHaveLength(1)
  })

  it("详情弹窗把词典字段都铺出来（释义/词形/其他读音/例句/同反义词/出处）", () => {
    // 「英文原释义」2026-11 起是折叠标题（用户要求中文优先）
    for (const section of ["英文释义（", "其他读音", "例句", "同义词", "反义词"]) {
      expect(code).toContain(section)
    }
    expect(code).toContain("查看 Wiktionary 原词条")
    expect(code).toContain("word-modal-forms")
  })

  it("有数据才渲染那一段，空的时候不留空壳标题", () => {
    expect(code).toMatch(/modalForms\.length > 0 &&/)
    expect(code).toMatch(/modalVariants\.length > 0 &&/)
    expect(code).toMatch(/modalSynonyms\.length > 0 &&/)
    expect(code).toMatch(/modalAntonyms\.length > 0 &&/)
    expect(code).toMatch(/modalExamples\.length > 0 &&/)
  })

  it("详情面的音标统一成斜杠（同一行不会一半 /x/ 一半 [x]）", () => {
    expect(code).toContain('wrapPhonetic(modalData.phonetic, "slash")')
    expect(code).toContain('wrapPhonetic(modalData.phoneticUk, "slash")')
  })
})

describe("复习页的悬浮卡（WordDetailPopover）也要详细", () => {
  const code = stripComments(read("src/components/home/learn/WordDetailPopover.tsx"))

  it("接了反义词 / 词形变化 / 例句（接口早就有，以前只用了中文释义+同义词）", () => {
    expect(code).toContain("反义词")
    expect(code).toContain("词形变化")
    expect(code).toContain("例句")
    expect(code).toMatch(/data\.antonyms && data\.antonyms\.length > 0/)
    expect(code).toMatch(/data\.forms && data\.forms\.length > 0/)
    expect(code).toMatch(/data\.examples && data\.examples\.length > 0/)
  })

  it("音标同样走斜杠形态", () => {
    expect(code).toContain('wrapPhonetic(data.phonetic, "slash")')
    expect(code).toContain('wrapPhonetic(data.phoneticUk, "slash")')
  })

  it("每个词性给的释义条数比原来多（2 → 4）", () => {
    expect(code).toMatch(/groupSensesByPos\(\(data\?\.pos \?\? \[\]\) as DictSense\[\], 4\)/)
  })
})

describe("本句中的意思：句子词表里的中文", () => {
  const words = [
    { english: "\"", chinese: null },
    { english: "left", chinese: "leave（过去式）: 离开", definition: null },
    { english: "the", chinese: "定冠词", definition: "冠词：特指" },
    { english: "stopped", chinese: "stop（过去式）: 停止" },
  ]

  it("大小写/撇号归一化后精确命中（句子里的词是 Cat，查词键是 cat）", () => {
    expect(findContextZh(words, ["left"])?.zh).toBe("leave（过去式）: 离开")
    expect(findContextZh([{ english: "You're", chinese: "你是" }], ["you're"])?.zh).toBe("你是")
  })

  it("definition 优先于 chinese（更详细的释义）", () => {
    expect(findContextZh(words, ["the"])?.zh).toBe("冠词：特指")
  })

  it("显示文本优先于查词键：结构视图里点 stopped，词表里也是 stopped", () => {
    expect(findContextZh(words, ["stopped", "stop"])?.zh).toBe("stop（过去式）: 停止")
  })

  it("查不到就返回 null，交给词典那一路兜底", () => {
    expect(findContextZh(words, ["unknown"])).toBeNull()
    expect(findContextZh([], ["left"])).toBeNull()
    expect(findContextZh(null, ["left"])).toBeNull()
  })

  it("没有中文的词条不算命中（标点条目 chinese 为 null）", () => {
    expect(findContextZh([{ english: "\"", chinese: null }], ['"'])).toBeNull()
  })
})

describe("词典源没中文时用 AI 补一份（按词缓存）", () => {
  const route = stripComments(read("src/app/api/dict/word/route.ts"))

  it("只读自己写的那个键，脏数据不炸", () => {
    expect(readAiChinese([{ key: "zh-ai", value: ["n. 猫"] }])).toEqual(["n. 猫"])
    expect(readAiChinese([{ key: "other", value: ["x"] }])).toEqual([])
    expect(readAiChinese(null)).toEqual([])
    expect(readAiChinese("oops")).toEqual([])
    expect(readAiChinese([{ key: "zh-ai", value: [1, null, "  ", "v. 走"] }])).toEqual(["v. 走"])
  })

  it("上游中文少于 2 条就补（一条错的中文不该顶掉整块「中文释义」）", () => {
    // 2026-11 用户反馈：卡片上还是只有英文。原判据是「一条都没有才补」，
    // 而上游经常只剩 1 条（或全是会被清洗闸剔掉的闽南语），于是永远不触发。
    expect(route).toMatch(
      /parsed\.translations\.length < MIN_UPSTREAM_ZH \? await generateAiChinese\(word, parsed\.pos\) : \[\]/,
    )
    expect(route).toContain("const MIN_UPSTREAM_ZH = 2")
  })

  it("有超时竞速，且失败静默返回空数组（中文是增强项，不能把查词打成 500）", () => {
    expect(route).toContain("AI_ZH_TIMEOUT_MS")
    expect(route).toContain("Promise.race([run, timeout])")
    expect(route).toMatch(/catch \(e\) \{[\s\S]{0,200}return \[\]/)
  })

  it("结果随词落库（web_translations 这列本来就有，不需要 DDL）", () => {
    expect(route).toContain('{ key: AI_ZH_KEY, value: aiTranslations }')
    expect(route).toContain("webTranslations: aiTranslations.length > 0")
  })

  it("缓存命中时也会补齐历史行（老行本来只有英文）", () => {
    expect(route).toMatch(/if \(aiTranslations\.length === 0 && upstreamZh\.length < MIN_UPSTREAM_ZH\)/)
    expect(route).toContain(".update(wordDictionaryCache)")
  })

  it("详情卡 / 词典页 / 悬浮卡都接上了 aiTranslations", () => {
    const card = stripComments(read("src/components/home/learn/WordDetailCard.tsx"))
    expect(card).toContain("aiTranslations")
    expect(card).toContain("词典源无该词中文")
    // 词典页与悬浮卡统一走 mergeChineseGlosses（AI 在前、词典直译兜底）
    const page = stripComments(read("src/components/home/DictionaryClient.tsx"))
    expect(page).toContain("mergeChineseGlosses(data?.translations, data?.aiTranslations")
    expect(page).toContain("该词词典源无中文，此处为 AI 生成的补充释义")
    const popover = stripComments(read("src/components/home/learn/WordDetailPopover.tsx"))
    expect(popover).toContain("mergeChineseGlosses(data?.translations, data?.aiTranslations")
  })

  it("小卡片按 2026-11 分层：只留音标/中文/变位/考纲，例句与近义下沉详情", () => {
    const card = stripComments(read("src/components/home/learn/WordDetailCard.tsx"))
    // 其余释义逐条成行，不再用「；」挤一行
    expect(card).toContain("word-card-gloss-item")

    // 变位 + 考纲/词频上了卡片（ECDICT 侧的数据）
    expect(card).toContain("data?.ecdict?.forms")
    expect(card).toContain("cardForms")
    expect(card).toContain("cardBadges")

    // 例句与近义必须**不在**卡片层：前者练习页里有上下文，后者信息密度低，
    // 挤在 300px 浮层里会把卡片撑到盖住它指向的那个词
    expect(card).not.toContain("cardExample")
    expect(card).not.toContain("word-card-example-en")
    expect(card).not.toContain("cardSynonyms")
    expect(card).not.toContain("word-card-syn")

    // 但它们要还在详情里，否则是"下沉"变成了"删掉"
    expect(card).toContain("modalExamples")
    expect(card).toContain("modalSynonyms")
    expect(card).toContain("word-modal-sentence")

    // 中文：ECDICT 整组优先；没有 ECDICT 词条时回落到 AI + 上游合并（老口径）
    expect(card).toContain("const ecdictZh = data?.ecdict?.zh ?? []")
    expect(card).toContain("mergeChineseGlosses(translations, data?.aiTranslations")
  })

  it("详情卡把「本句中的意思」排在最前（正文第一个 section）", () => {
    const card = stripComments(read("src/components/home/learn/WordDetailCard.tsx"))
    const body = card.indexOf('className="word-modal-body"')
    const first = card.indexOf("本句中的意思", body)
    // 英文释义标题 2026-11 改成可折叠的「英文释义（N 条）」
    const defs = card.indexOf("英文释义（", body)
    expect(first).toBeGreaterThan(body)
    expect(defs).toBeGreaterThan(first)
  })
})
