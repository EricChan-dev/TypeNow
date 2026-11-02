import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { buildAnnotation } from "@/lib/annotated-sentence"
import type { Sentence, Word } from "@/types"

/**
 * 拆句重组态的「显示答案」必须和整句一样带标注（2026-11 用户反馈）。
 *
 * 原话：「有的课程，显示答案，显示的就是 I am currently pursuing a degree in
 * environmental science，这种素句子，没有任何元素」。
 *
 * 根因不是数据（那句的 words / sentence_structure 都是全的），而是答案浮层对
 * 拆句重组态**刻意短路**成 `<span class="answer-text-plain">{片段}</span>`；
 * 而拆句重组只在有 chunks 的句子上生效，于是同一句在不同课程里一个素、一个带标注。
 * 现在片段也走 `AnnotatedSentence`，靠「把片段文本当成一句 english」复用同一套注音。
 *
 * 这组断言盯的就是那条复用路径能不能成立：`buildAnnotation` 用游标按顺序在
 * english 里找词，找不到就跳过 —— 所以传整句词表也不会把片段外的词串进来。
 */

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
const PRACTICE = "src/components/home/learn/DictationPractice.tsx"

const FULL = "I am currently pursuing a degree in environmental science, which I find both challenging and rewarding."
function word(english: string, pos: string, chinese: string, phonetic: string): Word {
  return { english, pos, chinese, phonetic } as unknown as Word
}
const WORDS: Word[] = [
  word("I", "代词", "我", "/aɪ/"),
  word("am", "动词", "是", "/æm/"),
  word("currently", "副词", "目前", "/ˈkɜːrəntli/"),
  word("pursuing", "动词", "攻读", "/pərˈsuːɪŋ/"),
  word("a", "冠词", "一个", "/ə/"),
  word("degree", "名词", "学位", "/dɪˈɡriː/"),
  word("in", "介词", "在", "/ɪn/"),
  word("environmental", "形容词", "环境的", "/ɪnˌvaɪrənˈmentl/"),
  word("science", "名词", "科学", "/ˈsaɪəns/"),
  word("which", "代词", "这", "/wɪtʃ/"),
  word("I", "代词", "我", "/aɪ/"),
  word("find", "动词", "觉得", "/faɪnd/"),
  word("both", "副词", "既", "/boʊθ/"),
  word("challenging", "形容词", "有挑战性的", "/ˈtʃælɪndʒɪŋ/"),
  word("and", "连词", "和", "/ænd/"),
  word("rewarding", "形容词", "有收获的", "/rɪˈwɔːrdɪŋ/"),
]

const sentence = { id: "s1", english: FULL, chinese: "…", words: WORDS } as unknown as Sentence
/** 与组件里 `fragmentSentence` 同构：只换 english，词表原样保留。 */
const fragmentSentence = { ...sentence, english: "I am currently pursuing a degree in environmental science" }

describe("拆句重组：答案浮层带标注（不是素句子）", () => {
  it("片段文本上仍然产出标注，而不是退回纯文本", () => {
    const ann = buildAnnotation(fragmentSentence)
    const wordsOnly = ann.segments.filter((s) => s.kind === "word")
    expect(wordsOnly.length).toBe(9) // I/am/currently/pursuing/a/degree/in/environmental/science
    expect(ann.hasPhonetics).toBe(true)
  })

  it("片段外的词不会串进来（游标只前进，找不到就跳过）", () => {
    const ann = buildAnnotation(fragmentSentence)
    const texts = ann.segments
      .filter((s) => s.kind === "word")
      .map((s) => (s as { word: { text: string } }).word.text.toLowerCase())
    expect(texts).toContain("environmental")
    expect(texts).not.toContain("rewarding")
    expect(texts).not.toContain("challenging")
  })

  it("整句视图不受影响（回归）", () => {
    const ann = buildAnnotation(sentence)
    expect(ann.segments.filter((s) => s.kind === "word").length).toBe(WORDS.length)
  })
})

describe("接线：答案浮层的拆句重组分支走 AnnotatedSentence", () => {
  const src = read(PRACTICE)

  it("不再短路成 answer-text-plain", () => {
    // 该分支原来的写法：<span className="answer-text-plain">{currentFragment.text}</span>
    expect(src).not.toMatch(/answer-text-plain[^\n]*currentFragment\.text/)
  })

  it("传的是 fragmentSentence（只换 english、保留词表）", () => {
    expect(src).toContain("<AnnotatedSentence sentence={fragmentSentence} />")
    expect(src).toMatch(/english:\s*currentFragment\?\.text \?\? sentence\.english/)
  })
})
