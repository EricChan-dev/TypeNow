import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { buildAnnotation } from "@/lib/annotated-sentence"
import { buildStructuredAnswer } from "@/lib/structured-answer"
import { wrapPhonetic } from "@/lib/dict-display"
import type { Sentence, SentenceComponent, Word } from "@/types"

/**
 * 练完一句后，答案里的音标要带斜杠。
 *
 * 用户反馈原文：「练完句子显示的答案，音标要有 // 包含起来」。
 *
 * 线上数据是 `{uk, us}` 且**不带斜杠**（生产库 3,201,427 条词音标实测，
 * 只有极少数自带 `/…/`），所以斜杠必须在展示链上加。这里锁三件事：
 *   1. 两个答案视图模型（单词视图 / 语法结构视图）产出的音标都已带斜杠；
 *   2. 幂等 —— 本来就带斜杠的不会被包成 `//x//`；
 *   3. 渲染层不再自己包一遍（包在两层就容易出 `//`）。
 */

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

const word = (english: string, phonetic: Word["phonetic"], pos = "NOUN"): Word => ({
  english,
  chinese: "",
  phonetic,
  pos,
})

const sentence = (
  english: string,
  words: Word[],
  structure: SentenceComponent[] | null = null,
): Sentence =>
  ({
    id: "s1",
    chinese: "译文",
    english,
    words_count: words.length,
    category: "c",
    difficulty: 1,
    tags: [],
    sentenceStructure: structure,
    words,
  }) as unknown as Sentence

const comp = (
  start: number,
  end: number,
  type: string,
  role: string,
  text: string,
): SentenceComponent => ({ start, end, type, role, text, explanation: "" })

describe("单词视图（annotated-sentence）的音标带斜杠", () => {
  it("库里 {uk,us} 不带斜杠 → 注释词带斜杠", () => {
    const a = buildAnnotation(
      sentence("Cat sat", [word("Cat", { uk: "kæt", us: "kæt" }), word("sat", { uk: "sæt", us: "sæt" })]),
      "us",
    )
    expect(a.words.map((w) => w.phonetic)).toEqual(["/kæt/", "/sæt/"])
    expect(a.hasPhonetics).toBe(true)
  })

  it("纯文本片段（plain piece）也带斜杠", () => {
    // 词序与句子顺序不一致时，句首那段会走 plainPieces 分支
    const a = buildAnnotation(
      sentence("dog Cat", [word("Cat", { uk: "kæt", us: "kæt" }), word("dog", { uk: "dɒɡ", us: "dɔːɡ" })]),
      "us",
    )
    const plain = a.segments[0] as { kind: string; pieces: { kind: string; phonetic?: string }[] }
    expect(plain.kind).toBe("plain")
    expect(plain.pieces.filter((p) => p.kind === "phonetic").map((p) => p.phonetic)).toEqual([
      "/dɔːɡ/",
    ])
  })

  it("本来就有斜杠的不重复包裹（否则界面上是 //kæt//）", () => {
    const a = buildAnnotation(sentence("Cat", [word("Cat", "/kæt/")]), "us")
    expect(a.words[0].phonetic).toBe("/kæt/")
  })

  it("没有音标的词仍然是空串（占位对齐逻辑靠它判断）", () => {
    const a = buildAnnotation(sentence("Cat", [word("Cat", null)]), "us")
    expect(a.words[0].phonetic).toBe("")
    expect(a.hasPhonetics).toBe(false)
  })
})

describe("语法结构视图（structured-answer）的音标带斜杠", () => {
  const structured = (words: Word[], structure?: SentenceComponent[]) =>
    buildStructuredAnswer(
      sentence("Cat sat", words, structure ?? [comp(0, 0, "subject", "主语", "Cat")]),
      "us",
    )

  it("成分音标带斜杠", () => {
    const r = structured([word("Cat", { uk: "kæt", us: "kæt" })])
    expect(r.structured).toBe(true)
    expect(r.parts[0].phonetics).toEqual(["/kæt/"])
  })

  it("方括号写法在答案里也换成斜杠（跟其它词统一）", () => {
    const r = structured([word("Cat", "[kæt]")])
    expect(r.parts[0].phonetics).toEqual(["/kæt/"])
  })

  it("没有音标时音标数组为空（占位 span 靠 length 判断）", () => {
    const r = structured([word("Cat", null)])
    expect(r.parts[0].phonetics).toEqual([])
  })
})

describe("wrapPhonetic 的 square 选项", () => {
  it("默认保留方括号（词典卡那一套）", () => {
    expect(wrapPhonetic("[wɒt]")).toBe("[wɒt]")
    expect(wrapPhonetic("wɒt")).toBe("/wɒt/")
  })

  it("slash 模式把方括号转成斜杠，且仍然幂等", () => {
    expect(wrapPhonetic("[wɒt]", "slash")).toBe("/wɒt/")
    expect(wrapPhonetic(wrapPhonetic("[wɒt]", "slash"), "slash")).toBe("/wɒt/")
    expect(wrapPhonetic("[]", "slash")).toBe("")
  })
})

describe("渲染层不重复包斜杠", () => {
  it("单词视图直接用视图模型里的字符串", () => {
    // 2026-10 起单词视图抽到 AnnotatedSentence（复习屏与「看答案」浮层共用），
    // 断言随之改指新文件 —— 语义不变：音标由视图模型处理好，渲染层不能再包一层。
    const code = stripComments(read("src/components/home/learn/AnnotatedSentence.tsx"))
    // 包在渲染层，就会和视图模型那一层叠加成 //x//
    expect(code).toContain('<span className="word-phonetic">{piece.phonetic}</span>')
    expect(code).toContain('<div className="word-phonetic">{seg.word.phonetic}</div>')
    expect(code).not.toContain("wrapPhonetic(")
  })

  it("语法结构视图也不包（音标已由 buildStructuredAnswer 处理好）", () => {
    const code = stripComments(read("src/components/home/learn/StructuredAnswerView.tsx"))
    expect(code).toContain('{part.phonetics.join(" ")}')
    expect(code).not.toContain("wrapPhonetic")
  })
})

describe("复习页的词块列表（CompletedSentence）", () => {
  it("同样用斜杠形态，方括号也统一", () => {
    const code = stripComments(read("src/components/home/learn/CompletedSentence.tsx"))
    expect(code).toContain('wrapPhonetic(phonetic, "slash")')
    expect(code).toContain('wrapPhonetic(phonetic.uk || phonetic.us, "slash")')
    // hover 提示里的美式音标跟主显示一致
    expect(code).toContain('wrapPhonetic(phonetic.us, "slash")')
  })

  it("缺音标时仍然返回一个空格（改空串会让 grid 行高塌陷、文字上下跳）", () => {
    const code = stripComments(read("src/components/home/learn/CompletedSentence.tsx"))
    expect(code).toMatch(/if \(!phonetic\) return " "/)
  })
})
