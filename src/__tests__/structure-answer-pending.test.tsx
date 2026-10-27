import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import { StructuredAnswerView } from "@/components/home/learn/StructuredAnswerView"
import { buildStructuredAnswer } from "@/lib/structured-answer"
import type { Sentence, SentenceComponent } from "@/types"

/**
 * 成分行在「等翻译」阶段渲染什么（2026-10-26 第三次修复）。
 *
 * 背景：`hideGuesses` 只压住了逐词拼装的**猜测**，渲染层还有一条回落到
 * `explanation` 的分支 —— 那一格从来不会是空的，会先显示语法说明
 * （「这是介词短语，表示地点，作状语」），等正式翻译回来再整行换掉，
 * 用户看到的就是「先一句解释、马上变一句翻译」。
 *
 * 这里锁三条：
 *   1. 在途（`pendingTranslations`）时不显示语法说明，只留一行看不见的占位；
 *   2. 在途时**库里已有的翻译照常显示**（不能为了按住猜测把答案也按掉）；
 *   3. 结算后（没有在途标记）该回落说明的仍然回落 —— 失败时宁可晚一点出内容，
 *      也不能让成分永远空着。
 */

const comp = (
  start: number,
  end: number,
  text: string,
  extra: Partial<SentenceComponent> = {},
): SentenceComponent => ({
  start,
  end,
  role: "状语",
  type: "adverbial",
  text,
  explanation: "这是介词短语，表示地点，作状语",
  ...extra,
})

const sentence = (structure: SentenceComponent[]): Sentence =>
  ({
    id: "s1",
    chinese: "他在图书馆学习。",
    english: "He studies in the library",
    words_count: 5,
    category: "c",
    difficulty: 1,
    tags: [],
    sentenceStructure: structure,
    chunks: null,
    // 故意不给 words：没有逐词中文，翻译只剩「库里那份 / LLM 那份」两条路
    words: null,
  }) as unknown as Sentence

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el)

describe("StructuredAnswerView：成分翻译在途时的占位", () => {
  const s = sentence([
    comp(0, 0, "He"),
    comp(1, 1, "studies"),
    comp(2, 4, "in the library"),
  ])
  // 在途：没有 AI 结果、按住猜测 → 三个成分的 translation 全空
  const pendingAnswer = buildStructuredAnswer(s, "us", false, null, { hideGuesses: true })
  // 结算后：接口回来了正式翻译
  const settledAnswer = buildStructuredAnswer(
    s,
    "us",
    false,
    { he: "他", studies: "学习", "in the library": "在图书馆" },
    { hideGuesses: true },
  )

  it("在途时渲染空白占位，不渲染语法说明", () => {
    const out = html(
      <StructuredAnswerView answer={pendingAnswer} pendingTranslations />,
    )
    expect(out).toContain("component-meaning pending")
    // 只断言「不作为可见文字渲染」——说明现在挂在 title 属性上
    expect(out).not.toMatch(/>[^<]*这是介词短语/)
    expect(out).not.toContain("fallback-explain")
    // 占位是 aria-hidden 的：读屏不该念一个空行
    expect(out).toMatch(/class="component-meaning pending" aria-hidden="true"/)
  })

  it("没有在途标记时也不内联显示语法说明，说明只进 title 悬浮层", () => {
    // 2026-11 用户：「解释（这是一个介词…）放到悬浮展示就行，不要展示出来」。
    const out = html(<StructuredAnswerView answer={pendingAnswer} />)
    expect(out).not.toContain(">这是介词短语")
    expect(out).not.toContain("fallback-explain")
    // 说明仍然在：挂到成分块的 title 上，鼠标停上去由浏览器浮层显示
    expect(out).toContain('title="这是介词短语，表示地点，作状语"')
    // 该格只留一行看不见的占位，不再显示说明文字
    expect(out).toContain("component-meaning explain-tip")
    expect(out).not.toContain("component-meaning pending")
  })

  it("在途时库里已有的翻译照常显示（只按住猜测，不按住答案）", () => {
    const s2 = sentence([
      comp(0, 0, "He", { translation: "他" }),
      comp(2, 4, "in the library"),
    ])
    const answer = buildStructuredAnswer(s2, "us", false, null, { hideGuesses: true })
    const out = html(<StructuredAnswerView answer={answer} pendingTranslations />)
    // 第一块有库里的翻译 → 正常出字；第二块没有 → 占位
    expect(out).toContain(">他<")
    expect(out).toContain("component-meaning pending")
    // 占位只出现在没有翻译的那一块
    expect(out.match(/component-meaning pending/g)).toHaveLength(1)
  })

  it("翻译到了之后是正式译文，既不是说明也不是占位", () => {
    const out = html(
      <StructuredAnswerView answer={settledAnswer} pendingTranslations={false} />,
    )
    expect(out).toContain("在图书馆")
    // 只断言「不作为可见文字渲染」——说明现在挂在 title 属性上
    expect(out).not.toMatch(/>[^<]*这是介词短语/)
    expect(out).not.toContain("component-meaning pending")
  })

  it("纯文本降级分支不受影响", () => {
    const plain = buildStructuredAnswer(sentence([]), "us", false)
    const out = html(<StructuredAnswerView answer={plain} pendingTranslations />)
    expect(out).toContain("answer-text-plain")
    expect(out).not.toContain("component-meaning")
  })
})
