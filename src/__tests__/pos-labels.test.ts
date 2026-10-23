/**
 * 词性标签中文映射（src/lib/pos-labels.ts）。
 *
 * 为什么值得测：这个映射的输入是**生产库里真实存在的 UD 标签**（我从 3 万行
 * 样本里统计出来的 18 种），任何一个漏掉都会在界面上露出英文 ——
 * 而"界面上露出 VerB"正是用户报的问题。所以这里把那份清单钉死。
 */
import { describe, it, expect } from "vitest"
import { posAbbr, posLabel, posText } from "@/lib/pos-labels"

/** 生产库 3 万行样本里实际出现的全部标签（按出现次数降序）。 */
const PRODUCTION_POS = [
  "NOUN",
  "VERB",
  "PRON",
  "DET",
  "ADP",
  "ADJ",
  "AUX",
  "ADV",
  "PART",
  "CCONJ",
  "PROPN_PERSON",
  "SCONJ",
  "NUM",
  "INTJ",
  "PROPN",
  "SYM",
  "X",
  "CONJ",
] as const

describe("posLabel：生产库出现过的标签全部有中文", () => {
  it("一个都不漏，且都不是原文", () => {
    for (const tag of PRODUCTION_POS) {
      const zh = posLabel(tag)
      expect(zh, `${tag} 没有中文映射`).toBeTruthy()
      expect(zh, `${tag} 仍显示英文`).not.toBe(tag)
      // 中文标签里不该再混进拉丁字母
      expect(zh).not.toMatch(/[A-Za-z]/)
    }
  })

  it("几个高频标签的具体译名", () => {
    expect(posLabel("NOUN")).toBe("名词")
    expect(posLabel("VERB")).toBe("动词")
    expect(posLabel("PRON")).toBe("代词")
    expect(posLabel("PROPN_PERSON")).toBe("人名")
  })
})

describe("posLabel：健壮性", () => {
  it("大小写混写也能命中（历史/导入数据出现过 'VerB' 这类写法）", () => {
    // 用户原话里看到的就是 "VerB"
    expect(posLabel("VerB")).toBe("动词")
    expect(posLabel("noun")).toBe("名词")
  })

  it("库里用来标记不可输入位的「标点」保持中文", () => {
    // getInputWords 用 `pos === "标点"` 判定是否可输入，展示层同样要认得它
    expect(posLabel("标点")).toBe("标点")
  })

  it("内部哨兵 `词` 不能漏进界面", () => {
    // word-align.ts 用 `词` 表示「是词但词性未知」——它不是词性，是
    // alignWordsWithEnglish 区分「可输入的词 / 不可输入的标点」用的内部标记。
    // expandSentences 会把这份 words 交给 CompletedSentence，若原样露出，
    // 用户会在词卡下方看到一个孤零零的「词」字。
    expect(posLabel("词")).toBe("")
  })

  it("空白返回空串（调用方据此决定要不要渲染这一块）", () => {
    expect(posLabel("")).toBe("")
    expect(posLabel("   ")).toBe("")
    expect(posLabel(null)).toBe("")
    expect(posLabel(undefined)).toBe("")
  })

  it("未登记的新标签**原样返回**而不是糊成「未知」", () => {
    // UD 标签本身是标准化且有信息量的：露出原文比一律显示"未知"更有助于
    // 发现"上游加了新标签"，也让排查有线索
    expect(posLabel("NEW_TAG_2030")).toBe("NEW_TAG_2030")
  })

  it("不会因为前后空格而丢失映射", () => {
    expect(posLabel(" NOUN ")).toBe("名词")
  })
})

describe("posAbbr：词典体缩写", () => {
  it("高频标签给出词典里的那个缩写", () => {
    expect(posAbbr("NOUN")).toBe("n.")
    expect(posAbbr("VERB")).toBe("v.")
    expect(posAbbr("ADJ")).toBe("adj.")
    expect(posAbbr("ADV")).toBe("adv.")
    expect(posAbbr("PRON")).toBe("pron.")
    expect(posAbbr("ADP")).toBe("prep.")
  })

  it("大小写混写同样命中", () => {
    expect(posAbbr("Noun")).toBe("n.")
    expect(posAbbr(" aDj ")).toBe("adj.")
  })

  it("哨兵 `词` 与空白返回空串（缩写位不该出现非词性内容）", () => {
    expect(posAbbr("词")).toBe("")
    expect(posAbbr("")).toBe("")
    expect(posAbbr(null)).toBe("")
    expect(posAbbr(undefined)).toBe("")
  })

  it("未登记标签返回**空串**，与 posLabel 的原样返回刻意不同", () => {
    // 缩写位只有 `adj.` 那么宽，露出 `clitic` 这种半截英文比只写中文更糟，
    // 调用方（posText）据此自动退回纯中文。
    expect(posAbbr("clitic")).toBe("")
    expect(posAbbr("NEW_TAG_2030")).toBe("")
  })

  it("X（其他）只给中文不给缩写", () => {
    expect(posAbbr("X")).toBe("")
    expect(posText("X")).toBe("其他")
  })
})

describe("posText：缩写 + 中文的一体展示", () => {
  it("两边都在时拼成 `n. 名词`", () => {
    expect(posText("NOUN")).toBe("n. 名词")
    expect(posText("ADJ")).toBe("adj. 形容词")
    expect(posText("ADP")).toBe("prep. 介词")
    expect(posText("CCONJ")).toBe("conj. 并列连词")
    expect(posText("INTJ")).toBe("int. 感叹词")
  })

  it("只有中文时只显示中文（不出现空缩写加空格）", () => {
    expect(posText("X")).toBe("其他")
    expect(posText("标点")).toBe("punct. 标点")
  })

  it("哨兵与空白返回空串", () => {
    expect(posText("词")).toBe("")
    expect(posText("")).toBe("")
  })

  it("未登记标签退回 posLabel 的原文（不带缩写前缀）", () => {
    expect(posText("clitic")).toBe("clitic")
  })
})

describe("posText：缩写表与中文表必须配套", () => {
  /**
   * 这道用例是给 `PREP` 那次真 bug 收的口。
   *
   * 当时只把 PREP 加进了 POS_ABBR、忘了加进 POS_LABELS，于是
   *   abbr = "prep."  label = "PREP"（回落原文）
   *   → posText 拼出 "prep. PREP"
   * 正好是注释里说要避免的"半截英文"。逐个标签过一遍就不会再漏。
   */
  const REAL_TAGS = [
    "NOUN", "VERB", "PRON", "DET", "ADP", "ADJ", "AUX", "ADV", "PART",
    "CCONJ", "PROPN_PERSON", "SCONJ", "NUM", "INTJ", "PROPN", "SYM", "X",
    "CONJ", "PREP", "标点",
  ]

  it("有缩写的标签，中文侧也必须有映射（否则会拼出 `prep. PREP`）", () => {
    for (const tag of REAL_TAGS) {
      const abbr = posAbbr(tag)
      if (!abbr) continue
      const label = posLabel(tag)
      // 中文标签（如「标点」）的 label 就是它自己，这是对的；
      // 要防的是**英文标签**回落成原文（PREP → "PREP"）。
      if (!/[A-Za-z]/.test(tag)) {
        expect(label).toBe(tag)
        continue
      }
      expect(label, `${tag} 有缩写 ${abbr} 但没有中文映射`).not.toBe(tag)
      expect(label, `${tag} 的中文里不该有拉丁字母`).not.toMatch(/[A-Za-z]/)
      expect(posText(tag)).not.toContain(tag.toUpperCase())
    }
  })

  it("拼出来的文本左半是缩写、右半是纯中文", () => {
    for (const tag of REAL_TAGS) {
      const text = posText(tag)
      if (!text) continue
      const parts = text.split(" ")
      const zh = parts[parts.length - 1]
      expect(zh, `${tag} → ${text} 的末段不是中文`).toMatch(/[\u4e00-\u9fa5]/)
    }
  })
})
