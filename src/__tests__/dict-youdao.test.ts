import { afterEach, describe, expect, it, vi } from "vitest"
import {
  isYoudaoDictEnabled,
  parseYoudaoDict,
  youdaoSign,
  youdaoSignInput,
} from "@/lib/dict-youdao"

/**
 * 有道词典的上游适配。
 *
 * 这里全部用**合成快照**，不发真请求：服务还没开通（`errorCode=110`），
 * 而且条款禁止缓存返回数据 —— 测试如果依赖线上响应，既跑不起来也不合规。
 * 形状照抄官方文档的字段表（`basic.explains` / `wordFormats` / `sentenceSample` /
 * `synonyms.words` …）。
 */

const SNAPSHOT = {
  errorCode: "0",
  requestId: "req-1",
  result: {
    ec: {
      basic: {
        phonetic: "ɡʊd",
        ukPhonetic: "ɡʊd",
        usPhonetic: "ɡʊd",
        explains: ["adj. 好的；优良的", "n. 好处；善行", "adv. 好地", "int. 好"],
        wordFormats: [
          { name: "比较级", value: "better" },
          { name: "最高级", value: "best" },
          { name: "复数", value: "goods" },
        ],
      },
      web: [
        { phrase: "good", meaning: "好的" },
        { phrase: "for good", meaning: "永远" },
      ],
      synonyms: [{ pos: "adj", trans: "好的", words: ["fine", "nice"] }],
      antonyms: [{ pos: "adj", trans: "坏的", words: ["bad"] }],
      sentenceSample: [
        {
          sentence: "This is a good book.",
          sentenceBold: "This is a <b>good</b> book.",
          translation: "这是一本好书。",
        },
      ],
      webDict: "https://dict.youdao.com/result?word=good&lang=en",
    },
  },
}

describe("youdaoSignInput", () => {
  it("20 字符以内原样返回", () => {
    expect(youdaoSignInput("good")).toBe("good")
    expect(youdaoSignInput("abcdefghijklmnopqrst")).toBe("abcdefghijklmnopqrst")
  })

  it("超过 20 字符用「前10 + 长度 + 后10」", () => {
    // 这条规则写错会得到 202（签名失败）而不是参数错误，很容易误判成 key 不对
    expect(youdaoSignInput("extraordinarily long word here")).toBe("extraordin30 word here")
  })

  it("先 trim，避免首尾空格改变签名", () => {
    expect(youdaoSignInput("  good  ")).toBe("good")
  })
})

describe("youdaoSign", () => {
  it("与 sha256(appKey+input+salt+curtime+secret) 一致", () => {
    expect(youdaoSign("testKey", "good", "abc", "1700000000", "testSecret")).toBe(
      "da7e62a166f9c5e225e4ade39fa13e961fb57fdfde3d5cd5e0fd94332283af91",
    )
  })

  it("salt 变化会改变签名（防重放）", () => {
    const a = youdaoSign("k", "good", "salt-a", "1700000000", "s")
    const b = youdaoSign("k", "good", "salt-b", "1700000000", "s")
    expect(a).not.toBe(b)
  })
})

describe("parseYoudaoDict", () => {
  it("把简明释义拆成词性 + 中文，并转成站内的全称词性", () => {
    const r = parseYoudaoDict(SNAPSHOT, "good")
    expect(r).not.toBeNull()
    // adj./n./adv./int. → pos-labels 那套全称；vt./vi. 都归 VERB，不能算两个词性
    expect(r!.pos).toEqual([
      { pos: "ADJECTIVE", meaning: "好的；优良的" },
      { pos: "NOUN", meaning: "好处；善行" },
      { pos: "ADVERB", meaning: "好地" },
      { pos: "INTERJECTION", meaning: "好" },
    ])
  })

  it("中文释义去重，且网络释义补在后面", () => {
    const r = parseYoudaoDict(SNAPSHOT, "good")!
    expect(r.translations[0]).toBe("好的；优良的")
    expect(r.translations).toContain("永远")
    // "好的" 在简明释义与网络释义里都出现，只留一份
    expect(r.translations.filter((t) => t === "好的")).toHaveLength(1)
  })

  it("英美音标分别取 usPhonetic / ukPhonetic", () => {
    const r = parseYoudaoDict(SNAPSHOT, "good")!
    expect(r.phonetic).toBe("ɡʊd")
    expect(r.phoneticUk).toBe("ɡʊd")
  })

  it("词形变化取自 wordFormats，并丢掉与词条同形的", () => {
    const r = parseYoudaoDict(SNAPSHOT, "good")!
    expect(r.forms.map((f) => f.word)).toEqual(["better", "best", "goods"])
    expect(r.forms[0].tags).toEqual(["比较级"])
  })

  it("例句剥掉 <b> 高亮标签", () => {
    const r = parseYoudaoDict(SNAPSHOT, "good")!
    expect(r.examples).toEqual([{ en: "This is a good book.", zh: "这是一本好书。" }])
  })

  it("同/反义词从 words 数组摊平", () => {
    const r = parseYoudaoDict(SNAPSHOT, "good")!
    expect(r.synonyms).toEqual(["fine", "nice"])
    expect(r.antonyms).toEqual(["bad"])
  })

  it("出处用有道自己的 deeplink，不冒充 Wiktionary", () => {
    const r = parseYoudaoDict(SNAPSHOT, "good")!
    expect(r.sourceUrl).toBe("https://dict.youdao.com/result?word=good&lang=en")
  })

  it("result 是数组时也能取到 ec（文档说它是 JSONArray）", () => {
    const r = parseYoudaoDict({ errorCode: "0", result: [SNAPSHOT.result] }, "good")
    expect(r?.translations[0]).toBe("好的；优良的")
  })

  it("词条直接摊在顶层时也能解析", () => {
    const r = parseYoudaoDict({ errorCode: "0", ...SNAPSHOT.result.ec }, "good")
    expect(r?.pos.length).toBe(4)
  })

  it("一条释义都没有时返回 null，交给调用方回退主上游", () => {
    expect(parseYoudaoDict({ errorCode: "0", result: { ec: { basic: {} } } }, "good")).toBeNull()
    expect(parseYoudaoDict({ errorCode: "0" }, "good")).toBeNull()
    expect(parseYoudaoDict(null, "good")).toBeNull()
  })

  it("没有 wordFormats 时 forms 是空数组而不是 undefined", () => {
    const r = parseYoudaoDict(
      { errorCode: "0", result: { ec: { basic: { explains: ["n. 苹果"] } } } },
      "apple",
    )!
    expect(r.forms).toEqual([])
    expect(r.variants).toEqual([])
    expect(r.examples).toEqual([])
  })
})

describe("isYoudaoDictEnabled", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("默认关闭", () => {
    vi.stubEnv("YOUDAO_DICT", "")
    vi.stubEnv("YOUDAO_APP_KEY", "k")
    vi.stubEnv("YOUDAO_APP_SECRET", "s")
    expect(isYoudaoDictEnabled()).toBe(false)
  })

  it("开关打开但没有 key 也关闭", () => {
    vi.stubEnv("YOUDAO_DICT", "1")
    vi.stubEnv("YOUDAO_APP_KEY", "")
    vi.stubEnv("YOUDAO_APP_SECRET", "")
    expect(isYoudaoDictEnabled()).toBe(false)
  })

  it("开关打开且两个 key 都在才启用", () => {
    vi.stubEnv("YOUDAO_DICT", "1")
    vi.stubEnv("YOUDAO_APP_KEY", "k")
    vi.stubEnv("YOUDAO_APP_SECRET", "s")
    expect(isYoudaoDictEnabled()).toBe(true)
  })

  it("接受 true / on 两种写法", () => {
    vi.stubEnv("YOUDAO_APP_KEY", "k")
    vi.stubEnv("YOUDAO_APP_SECRET", "s")
    vi.stubEnv("YOUDAO_DICT", "on")
    expect(isYoudaoDictEnabled()).toBe(true)
    vi.stubEnv("YOUDAO_DICT", "TRUE")
    expect(isYoudaoDictEnabled()).toBe(true)
  })
})
