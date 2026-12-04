import { describe, expect, it } from "vitest"
import { buildSlotHints, dictationTokens } from "@/lib/dictation-tokens"
import { isKnownPersonName, PERSON_NAME_SURFACES } from "@/lib/person-names"
import type { Word } from "@/types"

/**
 * 人名「直接填好、不要求敲」的判定。
 *
 * 全部用**线上真实 payload**做夹具（`sentences.words` 原样复制），因为这条
 * 判定吃的就是词性标注，而线上标注是两套口径混用的：同一个 Lily 在
 * `Is this your pencil, Lily?` 里是 `PROPN`，在别的句子里是 `人名`。
 * 用造出来的数据测，测不出「PROPN 名字被漏掉」这个真问题。
 */

const word = (english: string, pos: string): Word => ({ english, chinese: null, phonetic: null, pos })

/** 只保留人名槽（下标 + 词形），断言时更好读。 */
function nameSlots(text: string, words: Word[]) {
  return buildSlotHints(text, words)
    .map((hint, i) => ({ i, word: dictationTokens(text)[i], isName: hint.isName }))
    .filter((x) => x.isName)
    .map((x) => x.word)
}

describe("人名默认填好（线上 PROPN 漏判修复）", () => {
  it("句尾人名被标成 PROPN 时也要填好（Lily）", () => {
    const text = "Is this your pencil, Lily?"
    const words = ["Is", "this", "your", "pencil", "Lily"].map((w, i) =>
      word(w, ["AUX", "PRON", "PRON", "NOUN", "PROPN"][i]),
    )
    expect(nameSlots(text, words)).toEqual(["lily"])
    // 虚词/普通名词不能被误判
    const hints = buildSlotHints(text, words)
    expect(hints.slice(0, 4).every((h) => !h.isName)).toBe(true)
    // 槽位与判题词表仍然等长同序（人名只读靠下标对齐）
    expect(hints).toHaveLength(dictationTokens(text).length)
  })

  it("句首人名 + 逗号（「萨拉，这是你的铅笔吗？」这类）也要填好", () => {
    const text = "Lily, is this your pencil?"
    const words = ["Lily", "is", "this", "your", "pencil"].map((w, i) =>
      word(w, ["PROPN", "AUX", "PRON", "PRON", "NOUN"][i]),
    )
    expect(nameSlots(text, words)).toEqual(["lily"])
  })

  it("人名标签是「人名」时原本就对（Alan）", () => {
    const words = [
      word("Is", "动词"),
      word("this", "代词"),
      word("your", "限定词"),
      word("pencil", "名词"),
      word(",", "标点"),
      word("Alan", "人名"),
      word("?", "标点"),
    ]
    expect(nameSlots("Is this your pencil, Alan?", words)).toEqual(["alan"])
  })

  it("地名/语言/节日仍然要用户自己敲", () => {
    const text = "Sara and her friends went to a summer camp in Beijing this August."
    const words = [
      word("Sara", "人名"),
      word("and", "并列连词"),
      word("her", "代词"),
      word("friends", "名词"),
      word("went", "动词"),
      word("to", "介词"),
      word("a", "冠词"),
      word("summer", "名词"),
      word("camp", "名词"),
      word("in", "介词"),
      word("Beijing", "专有名词"),
      word("this", "限定词"),
      word("August", "专有名词"),
      word("", "标点"),
    ]
    // Sara 是人名（填好），Beijing / August 是专有名词（该练）
    expect(nameSlots(text, words)).toEqual(["sara"])
  })

  it("PROPN 里的 China 与情态动词 may 都不能进人名", () => {
    const text =
      "Many of the things you see , hear , or even taste in China may be symbols with special meanings !"
    const words = [
      ["Many", "DET"], ["of", "ADP"], ["the", "DET"], ["things", "NOUN"], ["you", "PRON"],
      ["see", "VERB"], ["hear", "VERB"], ["or", "CCONJ"], ["even", "ADV"], ["taste", "VERB"],
      ["in", "ADP"], ["China", "PROPN"], ["may", "AUX"], ["be", "AUX"], ["symbols", "NOUN"],
      ["with", "ADP"], ["special", "ADJ"], ["meanings", "NOUN"],
    ].map(([w, p]) => word(w, p))
    expect(nameSlots(text, words)).toEqual([])
  })

  it("人名表里混进了普通形容词时，按本句词性一票否决（big）", () => {
    // 单词课的 `big`：pos 就是 ADJ。人名表里确实有 big（Big Ben / 那条叫 Big 的狗），
    // 但这一句它是形容词 —— 必须留给用户自己敲。
    const words = [word("big", "ADJ")]
    expect(nameSlots("big", words)).toEqual([])
    // 同一句里名词/形容词混排时也只挡掉那一个词
    const sentence = "My cousin has a big dog."
    const mixed = [
      word("My", "PRON"),
      word("cousin", "NOUN"),
      word("has", "VERB"),
      word("a", "DET"),
      word("big", "形容词"),
      word("dog", "NOUN"),
    ]
    expect(nameSlots(sentence, mixed)).toEqual([])
    // 但「Big」被标成 PROPN_PERSON 时（Big Ben 那种专名）仍然算人名
    expect(nameSlots("Big Ben is a famous clock.", [
      word("Big", "PROPN_PERSON"),
      word("Ben", "PROPN_PERSON"),
      word("is", "AUX"),
      word("a", "DET"),
      word("famous", "ADJ"),
      word("clock", "NOUN"),
    ])).toEqual(["big", "ben"])
  })

  it("没有词性数据时：词表命中 / 句中大写都能兜住", () => {
    // words 为 null 的句子（线上教材新课常见）
    // 句中大写 + 词性未知 → 兜底规则命中
    expect(nameSlots("I saw Zebulon yesterday.", [])).toEqual(["zebulon"])
    // 句首的大写人名：兜底规则**故意**不管句首（大写是句首规定动作），
    // 但跨句人名表认得 Tom，所以这里仍然填好 —— 这正是「萨拉，这是你的…
    // 铅笔吗？」那种句首人名的修法。
    expect(nameSlots("Tom is my friend.", [])).toEqual(["tom"])
    // 句首的普通形容词不能被当成人名
    expect(nameSlots("Colorful flowers smell sweet.", [])).toEqual([])
    // 无词性数据时，句中大写的节日/地名/星期/语言/称呼不能误判为人名
    expect(nameSlots("Merry Christmas!", [])).toEqual([])
    expect(nameSlots("I live in China and speak English on Monday.", [])).toEqual([])
  })

  it("同句大写人名（Zheng He / Sun Wukong）不能污染小写普通词（he / sun）", () => {
    const words = [
      word("Sun", "PROPN_PERSON"),
      word("Wukong", "PROPN_PERSON"),
      word("stood", "VERB"),
      word("under", "ADP"),
      word("the", "DET"),
      word("sun", "NOUN"),
    ]
    const hints = buildSlotHints("Sun Wukong stood under the sun.", words)
    expect(hints[0].isName).toBe(true)
    expect(hints[1].isName).toBe(true)
    expect(hints[5].isName).toBe(false)
  })
})

describe("跨句人名表", () => {
  it("收得住常见教材人名", () => {
    for (const n of ["lily", "sam", "tom", "sarah", "amy", "alan", "wukong", "mike"]) {
      expect(isKnownPersonName(n), n).toBe(true)
    }
  })

  it("挡得住地名/语言/星期/月份/大学机构与普通词", () => {
    for (const n of [
      "china", "english", "beijing", "london", "shanghai", "sunday", "monday",
      "august", "christmas", "may", "will", "mark", "bill", "rose", "day", "sun", "us",
      "boston", "rome", "suzhou", "harvard", "nasa", "big",
    ]) {
      expect(isKnownPersonName(n), n).toBe(false)
    }
  })

  it("表是生成物：规模在合理区间（防止生成器被改坏后悄悄清空）", () => {
    expect(PERSON_NAME_SURFACES.size).toBeGreaterThan(800)
    expect(PERSON_NAME_SURFACES.size).toBeLessThan(2000)
  })
})
