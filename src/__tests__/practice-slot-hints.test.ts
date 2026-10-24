import { afterEach, describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import {
  buildSlotHints,
  dictationTokens,
  splitPracticeWords,
} from "@/lib/dictation-tokens"
import { loadSlotHint, saveSlotHint, SLOT_HINT_KEY } from "@/lib/practice-prefs"
import type { Word } from "@/types"

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8")
const practice = read("src/components/home/learn/DictationPractice.tsx")
const tuningCss = read("src/app/home/learn/practice-ui-tuning.css")

/**
 * 「标点 + 人名」提示（练习页设置里的开关，键 `slot_hint`）。
 *
 * 两条硬约束必须锁住：
 *   1. `splitPracticeWords` 的词序列与 `dictationTokens()` **逐字一致** ——
 *      判题是按下标逐位比 expected 的，切分漂一个词整句答案就错位；
 *   2. 人名判定只认人名词性；`PROPN`（China/English/Saturday）不能被误判成
 *      只读，否则等于替用户跳过了该练的词。
 */

/** 词性构造器：`words` 只需要 english + pos。 */
function w(english: string, pos: string): Word {
  return { english, chinese: null, phonetic: null, pos }
}

describe("splitPracticeWords：切分与 dictationTokens 同源", () => {
  const corpus = [
    "",
    "   ",
    "Hello world",
    "Good work, Kim!",
    "What day is today ?",
    '" Hide-and-seek !" said Dog',
    "I don't like well-known writer's block.",
    "It costs 3.14 dollars (maybe).",
    "Wait—what?",
    "A.M. or P.M.?",
    "don’t stop", // 弯撇号
    "“Quoted” text",
    "wait…", // 省略号留在词里（既定口径）
    "well–known fact", // en dash 留在词里
    "writer's",
    "!!!",
    "12:30",
  ]

  it("词序列与词数都与 dictationTokens 完全一致", () => {
    for (const sentence of corpus) {
      const words = splitPracticeWords(sentence).map((t) => t.word)
      expect(words, sentence).toEqual(dictationTokens(sentence))
    }
  })

  it("标点贴在前一个词的右侧，句首标点挂到后一个词的左侧", () => {
    const tokens = splitPracticeWords('" Hide-and-seek !" said Dog')
    expect(tokens.map((t) => t.word)).toEqual(["hide-and-seek", "said", "dog"])
    expect(tokens[0].prefix).toBe('"')
    expect(tokens[0].suffix).toBe('!"')
    expect(tokens[1].suffix).toBe("")
  })

  it("逗号/句号/问号按原句落到对应词的右侧", () => {
    const commas = splitPracticeWords("Good work, Kim!")
    expect(commas.map((t) => [t.word, t.prefix, t.suffix])).toEqual([
      ["good", "", ""],
      ["work", "", ","],
      ["kim", "", "!"],
    ])

    const question = splitPracticeWords("What day is today ?")
    expect(question[3]).toMatchObject({ word: "today", suffix: "?" })
  })

  it("小括号与引号这类「左半边」跟着后一个词", () => {
    const tokens = splitPracticeWords("It costs 3.14 dollars (maybe).")
    expect(tokens.map((t) => t.word)).toEqual(["it", "costs", "3", "14", "dollars", "maybe"])
    expect(tokens[2]).toMatchObject({ word: "3", suffix: "." })
    expect(tokens[5]).toMatchObject({ word: "maybe", prefix: "(", suffix: ")." })
  })

  it("em dash 被当作标点拆开（与 dictationTokens 抹 em dash 同口径）", () => {
    const tokens = splitPracticeWords("Wait—what?")
    expect(tokens.map((t) => t.word)).toEqual(["wait", "what"])
    expect(tokens[0].suffix).toBe("—")
  })

  it("en dash / 省略号当标点拆开，撇号留在词里", () => {
    // 2026-10-24 改口径（与 dictationTokens 同步）：U+2013 与 U+2026 键盘打不出来，
    // 留在词里等于要求用户输入一个打不出的字符。现在 en dash 当分隔符、省略号
    // 归成 "..." 再被抹掉，两者都只作为后缀提示出现。
    expect(splitPracticeWords("well–known")).toMatchObject([
      { word: "well", suffix: "–" },
      { word: "known", suffix: "" },
    ])
    expect(splitPracticeWords("wait…")).toMatchObject([{ word: "wait", suffix: "..." }])
    expect(splitPracticeWords("don't")).toMatchObject([{ word: "don't", suffix: "" }])
  })

  it("原句大小写保留在 surface 里（人名兜底要用）", () => {
    expect(splitPracticeWords("I met Tom.")[2]).toMatchObject({ word: "tom", surface: "Tom" })
  })
})

describe("buildSlotHints：人名直接填好", () => {
  it("PROPN_PERSON / 人名 两种线上标签都认", () => {
    const words = [w("My", "PRON"), w("name", "NOUN"), w("is", "AUX"), w("Tom", "PROPN_PERSON")]
    const hints = buildSlotHints("My name is Tom.", words)
    expect(hints.map((h) => h.isName)).toEqual([false, false, false, true])
    // 句号照旧显示
    expect(hints[3].suffix).toBe(".")

    const zh = buildSlotHints("Good work, Kim!", [
      w("Good", "形容词"),
      w("work", "名词"),
      w("Kim", "人名"),
    ])
    expect(zh.map((h) => h.isName)).toEqual([false, false, true])
  })

  it("多词人名逐个 token 都算人名", () => {
    const hints = buildSlotHints("I met Jeremy Short yesterday.", [
      w("I", "PRON"),
      w("met", "VERB"),
      w("Jeremy Short", "PROPN_PERSON"),
      w("yesterday", "NOUN"),
    ])
    expect(hints.map((h) => h.isName)).toEqual([false, false, true, true, false])
  })

  it("PROPN / 专有名词 不算人名（China / English / Saturday 该由用户敲）", () => {
    const hints = buildSlotHints("I live in China.", [
      w("I", "PRON"),
      w("live", "VERB"),
      w("in", "ADP"),
      w("China", "PROPN"),
    ])
    expect(hints.every((h) => !h.isName)).toBe(true)

    const zh = buildSlotHints("I study English on Saturday.", [
      w("I", "PRON"),
      w("study", "动词"),
      w("English", "专有名词"),
      w("on", "介词"),
      w("Saturday", "专有名词"),
    ])
    expect(zh.every((h) => !h.isName)).toBe(true)
  })

  it("没有词性数据时，句中首字母大写的词兜底算人名", () => {
    // 教材同步新课常常 words 全 NULL —— 此时 Tom 仍要能自动填好
    const hints = buildSlotHints("I met Tom yesterday")
    expect(hints.map((h) => h.isName)).toEqual([false, false, true, false])
  })

  it("兜底不误伤人称代词 I / 句首词 / 纯数字", () => {
    const hints = buildSlotHints("I'm fine and I know May")
    expect(splitPracticeWords("I'm fine and I know May").map((t) => t.word)).toEqual([
      "i'm", "fine", "and", "i", "know", "may",
    ])
    // 句尾的 May 是人名（大写且不在句首）→ 兜底命中；I / I'm 不是
    expect(hints.map((h) => h.isName)).toEqual([false, false, false, false, false, true])
    /*
      句首的 Tom：2026-11 起改由 `person-names.ts` 的跨句人名表认得。
      「靠大写猜」仍然不管句首（`Colorful flowers` 不能被当人名），但
      「词表知道这是人名」和「猜」是两件事 —— `Sarah, is this your pencil?`
      这种人名在句首的句子就靠这一条。
    */
    expect(buildSlotHints("Tom is here")[0].isName).toBe(true)
    expect(buildSlotHints("Colorful flowers smell sweet")[0].isName).toBe(false)
  })

  it("有词性数据时不再走大写兜底，避免把专有名词变成只读", () => {
    const hints = buildSlotHints("I live in China.", [
      w("I", "PRON"),
      w("live", "VERB"),
      w("in", "ADP"),
      w("China", "PROPN"),
    ])
    expect(hints[3].isName).toBe(false)
  })

  it("空句子返回空数组（渲染层据此不画标点）", () => {
    expect(buildSlotHints("")).toEqual([])
    expect(buildSlotHints("!!!")).toEqual([])
  })

  it("返回值与 dictationTokens 等长（渲染按下标取用）", () => {
    for (const sentence of ["Good work, Kim!", '" Hi !" said Dog', "What day is today ?"]) {
      expect(buildSlotHints(sentence).length).toBe(dictationTokens(sentence).length)
    }
  })
})

describe("slot_hint 偏好：默认开", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function stubStorage(initial: Record<string, string> = {}) {
    const store = new Map(Object.entries(initial))
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
        removeItem: (key: string) => void store.delete(key),
      },
    })
    return store
  }

  it("首次访问（没有任何记录）视为开", () => {
    const store = stubStorage()
    expect(loadSlotHint()).toBe(true)
    expect(store.has(SLOT_HINT_KEY)).toBe(false)
  })

  it("关掉后写 'off'，读回来是 false；脏值回落为开", () => {
    const store = stubStorage()
    saveSlotHint(false)
    expect(store.get(SLOT_HINT_KEY)).toBe("off")
    expect(loadSlotHint()).toBe(false)

    store.set(SLOT_HINT_KEY, "0")
    expect(loadSlotHint()).toBe(true)

    saveSlotHint(true)
    expect(store.get(SLOT_HINT_KEY)).toBe("on")
    expect(loadSlotHint()).toBe(true)
  })

  it("localStorage 抛异常时回落为开（隐私模式不该让练习页崩掉）", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("denied")
        },
        setItem: () => {
          throw new Error("denied")
        },
      },
    })
    expect(loadSlotHint()).toBe(true)
    expect(() => saveSlotHint(false)).not.toThrow()
  })
})

describe("练习页接线：设置卡片 + 槽位初始化 + 样式", () => {
  it("设置面板里有「标点与人名」卡片，点击写回 slot_hint", () => {
    expect(practice).toContain('id="slotHintCard"')
    expect(practice).toContain('label="标点与人名"')
    expect(practice).toContain("saveSlotHint(next)")
    // 首屏默认开、挂载后读偏好（与其它偏好同口径）
    expect(practice).toContain("useState(true)")
    expect(practice).toContain("setSlotHint(loadSlotHint())")
  })

  it("槽位初始化按 slotHints 判只读，且开关进依赖（翻开关立即生效）", () => {
    const init = practice.slice(practice.indexOf("── 初始化当前句的输入槽"))
    expect(init).toContain("slotHints[i]?.isName === true")
    expect(init).toContain("|| isAutoFilledToken(t)")
    expect(init.slice(0, 4000)).toContain("inFragmentPractice, slotHint]")
  })

  it("两个渲染分支都挂了标点 span（分段练习 / 整句练习）", () => {
    const prefix = practice.split('className="slot-punct slot-punct-prefix"').length - 1
    const suffix = practice.split('className="slot-punct slot-punct-suffix"').length - 1
    expect(prefix).toBe(2)
    expect(suffix).toBe(2)
  })

  it("标点绝对定位在框外侧，不参与 flex 布局（换行时不会掉到下一行行首）", () => {
    expect(tuningCss).toContain(".practice-shell .slot-punct {")
    expect(tuningCss).toContain("position: absolute")
    expect(tuningCss).toContain(".practice-shell .slot-punct-suffix {")
    expect(tuningCss).toContain("left: calc(100% + 4px)")
  })
})
