import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

/**
 * 练习页软键盘（安卓/鸿蒙输入法）能不能把字打进格子。
 *
 * 这一条被修过、又被整体回退过（`bfd0572` 逐字：「用户反馈：软键盘仍然打不进，
 * 且空格变成了「确认」（本该是跳到下一词），要求把今晚的改动整体回退。」），
 * 所以用源码断言把两件事同时锁住：
 *
 *   1. 文本必须能进格子 —— 组词期间也要认 `input` 里的文本，权威值闸门在触屏上让开。
 *   2. 空格 / 回车 / 跳词的语义一个字都不能改 —— 那正是上次被回退的诱因。
 *
 * 渲染行为在 node 环境跑不起来（无 jsdom），沿用仓库既有做法：读源码文本断言。
 */

const ROOT = process.cwd()
const FILE = "src/components/home/learn/DictationPractice.tsx"
const read = () => fs.readFileSync(path.join(ROOT, FILE), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("练习页 · 软键盘能打进字", () => {
  const code = stripComments(read())

  it("触屏上不用 kdValueRef 的权威值覆盖输入法上屏的文本", () => {
    // 安卓输入法把 keydown 全接走（keyCode 229 / key="Unidentified"），
    // 页面走不到 keydown 的追加分支，kdValueRef 在触屏上永远是空的。
    // 闸门留着只会在「先接过物理键盘」的设备上把输入法文本改回旧值。
    expect(code).toMatch(
      /const authoritative = coarsePointerRef\.current\s*\?\s*undefined\s*:\s*kdValueRef\.current\.get\(index\)/
    )
  })

  it("不再有「组词中一律丢弃」的早退闸", () => {
    // 安卓的部分输入法不会补发 compositionend。一律 return 的后果是文本被
    // 永久丢弃；而输入框是受控组件、本页每秒计时器重渲染一次，于是刚打进去的
    // 字母一秒内被 React 抹掉 —— 用户看到的就是「输入不了 / 字自己消失」。
    expect(code).not.toMatch(/if \(imeComposingRef\.current\) return/)
    expect(code).toMatch(/if \(imeComposingRef\.current\) \{/)
  })

  it("组词期间同步文本进格子（覆盖式，不叠字）", () => {
    expect(code).toMatch(/const composing = raw\.replace\(\/\\s\+\/g, ""\)/)
    expect(code).toMatch(/setSlotValue\(index, composing\)/)
  })

  it("组词中看到空白就当作已上屏，把组词标记让开", () => {
    // 否则 imeComposingRef 停在 true，下面的空格分支永远进不去，
    // 表现是「词打进去了，但空格不跳词」。
    expect(code).toMatch(/if \(composing === raw\) return\s*\n\s*imeComposingRef\.current = false/)
  })

  it("compositionend 先清组词标记，再做目标判断", () => {
    // 2026-11 事故：先判 target 再清标记，只要那一次事件目标不是答题框
    // （节点被重渲染换掉、事件来自别的输入控件、输入法丢事件），标记就永远
    // 停在 true —— 之后每次 input 都被当成「组词中」丢掉，整页彻底打不进字。
    expect(code).toMatch(
      /onCompositionEnd=\{\(e\) => \{\s*imeComposingRef\.current = false\s*compositionStateRef\.current = finishPracticeComposition/
    )
  })

  it("compositionend 收尾提交最终文本（幂等），中文只在英文模式被拦", () => {
    expect(code).toMatch(/slotsRef\.current\[idx\]\?\.value !== committed/)
    // 最终文本走共享的提交函数：空文本归 null、去首尾空白
    expect(code).toMatch(/acceptCommittedPracticeText\(/)
    // 拦中文是**显式设置**驱动的行为，不再是「一律拦」
    expect(code).toMatch(
      /externalKeyboardEnglishOnlyRef\.current && containsDisallowedEnglishInput\(raw\)/
    )
    expect(code).toContain("showImeHintOnce()")
  })

  it("焦点切换兜底清组词标记", () => {
    // 输入法不发 compositionend、或输入框被重渲染替换时，标记不能残留。
    expect(code).toMatch(/onBlurCapture=\{\(\) => \{\s*imeComposingRef\.current = false/)
    expect(code).toMatch(/onFocusCapture=\{\(e\) => \{\s*imeComposingRef\.current = false/)
  })

  it("空格仍然只做「跳下一词 / 末格提交」", () => {
    // 回退事件里「空格变成确认」是被整体撤销的直接诱因，这里守住原语义。
    expect(code).toMatch(/if \(isLastEditableSlot\(index\)\) \{[\s\S]{0,200}checkAnswerRef\.current\?\.\(\)/)
    expect(code).toMatch(/focusSlot\(index, 1\)/)
  })
})
